import 'dotenv/config';
import { connectDB, disconnectDB } from '../server/config/db.js';
import { AgentSettings } from '../server/models/AgentSettings.js';
import { Application } from '../server/models/Application.js';
import { Job } from '../server/models/Job.js';
import { PlatformSession } from '../server/models/PlatformSession.js';
import { User } from '../server/models/User.js';
import { runJobFinderAgent } from '../server/services/agent/jobFinderAgent.js';
import { enqueueTask } from '../server/services/agent/taskQueue.js';
import { scheduleDueSourceSyncs } from '../worker/schedulers/sourceScheduler.js';
import { runWorkerTick } from '../worker/index.js';
import { closeSharedBrowser } from '../worker/services/playwrightJobAutomator.js';

async function main() {
  await connectDB();

  const summary = {
    startedAt: new Date().toISOString(),
    activeUsers: 0,
    scheduledDueTasks: 0,
    finderRuns: [],
    queuedPendingJobs: 0,
    workerTicksProcessed: 0,
    outcomes: {},
    sessionWarnings: [],
  };

  try {
    const activeSettings = await AgentSettings.find({
      autonomousModeEnabled: true,
      consentGranted: true,
      isPaused: false,
      emergencyStopped: false,
      $or: [{ captchaPaused: false }, { captchaPaused: { $exists: false } }],
      isDemo: { $ne: true },
    });

    summary.activeUsers = activeSettings.length;

    const nowBucket = Math.floor(Date.now() / (15 * 60 * 1000));
    summary.scheduledDueTasks = await scheduleDueSourceSyncs();

    for (const settings of activeSettings) {
      const user = await User.findById(settings.userId).select('email isDemo');
      if (!user || user.isDemo || /(@example\.com|@jobpilot\.demo)$/i.test(user.email || '')) {
        continue;
      }

      const sessions = await PlatformSession.find({ userId: settings.userId });
      for (const ps of sessions) {
        if (ps.status === 'Session Expired' || ps.status === 'CAPTCHA Paused') {
          summary.sessionWarnings.push({
            userEmail: user.email,
            platform: ps.platform,
            status: ps.status,
            message: ps.lastError || `${ps.platform} requires manual reconnection.`,
          });
        }
      }

      if (settings.tosAutomationAccepted) {
        const finderRes = await runJobFinderAgent({
          userId: settings.userId,
          postedWithinHours: settings.postedWithinHours || 24,
          enqueueForApply: !settings.reviewBeforeSubmit,
        });
        summary.finderRuns.push({
          userEmail: user.email,
          discoveredCount: finderRes.discoveredCount,
          newlyImportedCount: finderRes.newlyImportedCount,
          eligibleCount: finderRes.eligibleCount,
          queuedForApplyCount: finderRes.queuedForApplyCount,
        });
      }

      const submittedAppJobIds = await Application.find({
        userId: settings.userId,
        status: 'Submitted',
      }).distinct('jobId');

      const pendingJobs = await Job.find({
        userId: settings.userId,
        _id: { $nin: submittedAppJobIds },
        isDemo: { $ne: true },
      })
        .sort({ detectedAt: -1 })
        .limit(10);

      for (const job of pendingJobs) {
        const existingApp = await Application.findOne({
          userId: settings.userId,
          jobId: job._id,
        }).select('status missingRequiredFields');
        if (existingApp?.missingRequiredFields?.length > 0) continue;

        const q = await enqueueTask({
          userId: settings.userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(job._id) },
          idempotencyKey: `CRON_SWEEP:${settings.userId}:${job._id}:${nowBucket}`,
          isDemo: false,
        });
        if (q.created) summary.queuedPendingJobs++;
      }
    }

    for (let i = 0; i < 25; i++) {
      const tick = await runWorkerTick();
      if (!tick) break;
      summary.workerTicksProcessed++;
      const outcomeKey = tick.result?.outcome || tick.status || 'UNKNOWN';
      summary.outcomes[outcomeKey] = (summary.outcomes[outcomeKey] || 0) + 1;
    }

    summary.finishedAt = new Date().toISOString();
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await closeSharedBrowser().catch(() => {});
    await disconnectDB().catch(() => {});
  }
}

main()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Auto-apply sweep failed:', err);
    await closeSharedBrowser().catch(() => {});
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
