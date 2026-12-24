import { JobSource } from '../../server/models/JobSource.js';
import { AgentSettings } from '../../server/models/AgentSettings.js';
import { PlatformSession } from '../../server/models/PlatformSession.js';
import { enqueueTask } from '../../server/services/agent/taskQueue.js';
import {
  PLATFORM_CONFIGS,
  sessionHasValidAuthCookie,
} from '../../server/services/automation/platformSessionService.js';

export async function enqueueImmediateAgentRuns({
  userId,
  tosAutomationAccepted = false,
  isDemo = false,
  idempotencySuffix = Date.now(),
}) {
  const queuedTasks = [];

  const sources = await JobSource.find({
    userId,
    enabled: true,
    status: 'Connected',
    type: { $in: ['rss_feed', 'authorized_api', 'employer_ats', 'company_career', 'gmail_oauth'] },
  });

  for (const source of sources) {
    if (source.type === 'authorized_api' && !source.config?.apiEndpoint) continue;
    if (source.type === 'rss_feed' && !source.config?.feedUrl) continue;
    const res = await enqueueTask({
      userId,
      type: 'SYNC_SOURCE',
      payload: { sourceId: String(source._id) },
      idempotencyKey: `SYNC_SOURCE_NOW:${source._id}:${idempotencySuffix}`,
      isDemo: Boolean(isDemo || source.isDemo),
    });
    if (res.created) queuedTasks.push(res.task);
  }

  if (tosAutomationAccepted) {
    const sessions = await PlatformSession.find({
      userId,
      status: 'Connected',
      tosAccepted: true,
    }).select('+encryptedSessionData');

    for (const ps of sessions) {
      const valid =
        Boolean(ps.portalBaseUrl) || sessionHasValidAuthCookie(ps.platform, ps.encryptedSessionData);
      if (!valid) {
        const cfg = PLATFORM_CONFIGS[ps.platform];
        await PlatformSession.updateOne(
          { _id: ps._id },
          {
            $set: {
              status: 'Session Expired',
              lastError: `${cfg?.displayName || ps.platform} session cookie missing or expired. Reconnect via Browser Login.`,
            },
          }
        ).catch(() => {});
        continue;
      }
      const res = await enqueueTask({
        userId,
        type: 'SEARCH_AND_APPLY_PLATFORM',
        payload: { platform: ps.platform },
        idempotencyKey: `SEARCH_AND_APPLY_NOW:${userId}:${ps.platform}:${idempotencySuffix}`,
        isDemo: Boolean(isDemo || ps.isDemo),
      });
      if (res.created) queuedTasks.push(res.task);
    }
  }

  return queuedTasks;
}

export async function scheduleDueSourceSyncs() {
  const activeSettings = await AgentSettings.find({
    autonomousModeEnabled: true,
    isPaused: false,
    emergencyStopped: false,
    $or: [{ captchaPaused: false }, { captchaPaused: { $exists: false } }],
  }).select('userId tosAutomationAccepted reviewBeforeSubmit lastDiscoveryAt isDemo');

  const activeUserIds = activeSettings.map((s) => s.userId);
  if (activeUserIds.length === 0) return 0;

  const sources = await JobSource.find({
    userId: { $in: activeUserIds },
    enabled: true,
    status: 'Connected',
    type: { $in: ['rss_feed', 'authorized_api', 'employer_ats', 'company_career', 'gmail_oauth'] },
  });

  let scheduled = 0;
  const now = Date.now();
  for (const source of sources) {
    if (source.type === 'authorized_api' && !source.config?.apiEndpoint) continue;
    if (source.type === 'rss_feed' && !source.config?.feedUrl) continue;

    const intervalMs = (source.config?.pollingIntervalMinutes || 15) * 60 * 1000;
    const lastSync = source.lastSyncAt ? new Date(source.lastSyncAt).getTime() : 0;
    if (now - lastSync >= intervalMs) {
      const timeBucket = Math.floor(now / intervalMs);
      const res = await enqueueTask({
        userId: source.userId,
        type: 'SYNC_SOURCE',
        payload: { sourceId: String(source._id) },
        idempotencyKey: `SYNC_SOURCE:${source._id}:${timeBucket}`,
        isDemo: Boolean(source.isDemo),
      });
      if (res.created) scheduled++;
    }
  }

  // Schedule Playwright search & auto-apply for connected LinkedIn / Naukri sessions
  const tosAcceptedUsers = new Set(
    activeSettings.filter((s) => s.tosAutomationAccepted).map((s) => String(s.userId))
  );
  if (tosAcceptedUsers.size > 0) {
    const platformSessions = await PlatformSession.find({
      userId: { $in: Array.from(tosAcceptedUsers) },
      status: 'Connected',
      tosAccepted: true,
    }).select('+encryptedSessionData');
    const platformIntervalMs = 10 * 60 * 1000;
    for (const ps of platformSessions) {
      const valid =
        Boolean(ps.portalBaseUrl) || sessionHasValidAuthCookie(ps.platform, ps.encryptedSessionData);
      if (!valid) {
        const cfg = PLATFORM_CONFIGS[ps.platform];
        await PlatformSession.updateOne(
          { _id: ps._id },
          {
            $set: {
              status: 'Session Expired',
              lastError: `${cfg?.displayName || ps.platform} session cookie missing or expired. Reconnect via Browser Login.`,
            },
          }
        ).catch(() => {});
        continue;
      }

      const lastSync = ps.lastSyncAt ? new Date(ps.lastSyncAt).getTime() : 0;
      if (now - lastSync >= platformIntervalMs) {
        const timeBucket = Math.floor(now / platformIntervalMs);
        const res = await enqueueTask({
          userId: ps.userId,
          type: 'SEARCH_AND_APPLY_PLATFORM',
          payload: { platform: ps.platform },
          idempotencyKey: `SEARCH_AND_APPLY:${ps.userId}:${ps.platform}:${timeBucket}`,
          isDemo: Boolean(ps.isDemo),
        });
        if (res.created) scheduled++;
      }
    }

    // Periodically run multi-channel Job Finder + zero-click Auto-Apply queue every 10 min
    // (also catches up jobs posted in the last 24h immediately after laptop wake / server restart)
    const discoveryIntervalMs = 10 * 60 * 1000;
    for (const s of activeSettings) {
      if (!s.tosAutomationAccepted || s.reviewBeforeSubmit || s.isDemo) continue;
      const lastDisc = s.lastDiscoveryAt ? new Date(s.lastDiscoveryAt).getTime() : 0;
      if (now - lastDisc >= discoveryIntervalMs) {
        const discBucket = Math.floor(now / discoveryIntervalMs);
        const res = await enqueueTask({
          userId: s.userId,
          type: 'DISCOVER_JOBS',
          payload: {
            postedWithinHours: 24,
            enqueueForApply: true,
          },
          idempotencyKey: `AUTO_DISCOVER:${s.userId}:${discBucket}`,
          isDemo: false,
        });
        if (res.created) scheduled++;
      }
    }
  }

  return scheduled;
}
