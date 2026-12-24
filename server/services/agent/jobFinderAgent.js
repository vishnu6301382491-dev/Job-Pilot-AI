import { AgentSettings } from '../../models/AgentSettings.js';
import { CandidateProfile } from '../../models/CandidateProfile.js';
import { JobMatch } from '../../models/JobMatch.js';
import { JobSource } from '../../models/JobSource.js';
import { PlatformSession } from '../../models/PlatformSession.js';
import { Resume } from '../../models/Resume.js';
import { User } from '../../models/User.js';
import { aiProvider } from '../ai/aiProvider.js';
import { checkUserPreferences, logAgentActivity } from './agentWorkflow.js';
import { enqueueTask } from './taskQueue.js';
import { importJobForUser } from '../jobs/jobImportService.js';
import { createNotification } from '../notifications/notificationService.js';
import {
  fetchArbeitnowJobs,
  fetchCompanyBoardJobs,
  fetchRemotiveJobs,
} from '../job-sources/publicJobBoardsAdapter.js';
import { fetchJobsFromRssSource } from '../job-sources/rssSourceAdapter.js';
import { fetchJobsFromAuthorizedApi } from '../job-sources/authorizedApiAdapter.js';
import { fetchLinkedInAlertsFromGmail } from '../job-sources/gmailOAuthService.js';
import { sessionHasValidAuthCookie } from '../automation/platformSessionService.js';
import { decryptSecret } from '../../utils/crypto.js';
import { discoverPlatformJobsOnly } from '../../../worker/services/playwrightJobAutomator.js';

export const DEFAULT_FINDER_CHANNELS = [
  'remotive',
  'arbeitnow',
  'linkedin_public',
  'rss_and_apis',
];

function normalizeChannels(channels) {
  if (!Array.isArray(channels) || channels.length === 0) {
    return DEFAULT_FINDER_CHANNELS;
  }
  return Array.from(new Set(channels.map((c) => String(c).trim()).filter(Boolean)));
}

function isWithinFreshnessWindow(postedAt, postedWithinHours) {
  if (!postedWithinHours || postedWithinHours <= 0 || !postedAt) return true;
  const ts = new Date(postedAt).getTime();
  if (Number.isNaN(ts)) return true;
  const cutoff = Date.now() - Number(postedWithinHours) * 60 * 60 * 1000;
  return ts >= cutoff;
}

export async function runJobFinderAgent({
  userId,
  role = '',
  location = '',
  keywords = [],
  postedWithinHours = null,
  channels = DEFAULT_FINDER_CHANNELS,
  companyBoards = [],
  enqueueForApply = false,
  maxResults = 30,
  taskId = null,
  overrides = {},
}) {
  const [user, profile, settingsDoc, defaultResume] = await Promise.all([
    User.findById(userId),
    CandidateProfile.findOne({ userId }),
    AgentSettings.findOne({ userId }),
    Resume.findOne({ userId, isTailored: false }).sort({ isDefault: -1, createdAt: -1 }),
  ]);

  if (!user) throw new Error('User not found');

  const activeSettings =
    settingsDoc || (await AgentSettings.create({ userId, isDemo: Boolean(user.isDemo) }));

  if (activeSettings.emergencyStopped) {
    return {
      outcome: 'EMERGENCY_STOPPED',
      discoveredCount: 0,
      newlyImportedCount: 0,
      duplicateCount: 0,
      eligibleCount: 0,
      queuedForApplyCount: 0,
      channelStats: [],
      topMatches: [],
    };
  }

  const queries = [];
  if (role && String(role).trim()) queries.push(String(role).trim());
  for (const kw of keywords || []) {
    const clean = String(kw || '').trim();
    if (clean && !queries.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      queries.push(clean);
    }
  }
  if (queries.length === 0) {
    const fallbackRoles =
      activeSettings.preferredJobRoles?.length > 0
        ? activeSettings.preferredJobRoles
        : profile?.additionalInfo?.preferredJobRoles || [];
    for (const r of fallbackRoles) {
      const clean = String(r || '').trim();
      if (clean && !queries.some((x) => x.toLowerCase() === clean.toLowerCase())) {
        queries.push(clean);
      }
    }
  }
  if (queries.length === 0) queries.push('Software Engineer');

  const isFresherTarget =
    String(activeSettings.experienceLevel || profile?.employment?.status || '').toLowerCase() ===
    'fresher';
  if (isFresherTarget && !String(role || '').trim()) {
    const fresherBoosters = [
      'Junior Java Developer',
      'Software Engineer Fresher',
      'Associate Software Engineer',
      'Graduate Engineer Trainee',
      'Entry Level Full Stack Developer',
    ];
    for (const q of fresherBoosters) {
      if (queries.length >= 5) break;
      if (!queries.some((x) => x.toLowerCase() === q.toLowerCase())) {
        queries.push(q);
      }
    }
  }

  const resolvedLocation =
    String(location || '').trim() ||
    activeSettings.preferredLocations?.[0] ||
    profile?.personalInfo?.preferredLocations?.[0] ||
    '';
  const resolvedFreshness =
    postedWithinHours !== null && postedWithinHours !== undefined
      ? Number(postedWithinHours)
      : Number(activeSettings.postedWithinHours ?? 24);

  const searchSettings = {
    ...(activeSettings.toObject ? activeSettings.toObject() : activeSettings),
    preferredJobRoles: queries,
    preferredLocations: resolvedLocation ? [resolvedLocation] : activeSettings.preferredLocations || [],
    postedWithinHours: resolvedFreshness,
  };

  const activeChannels = normalizeChannels(channels);
  // Automatically include Naukri when using default channels and a valid Naukri session is connected
  if ((!Array.isArray(channels) || channels.length === 0) && !activeChannels.includes('naukri')) {
    const naukriSess = await PlatformSession.findOne({
      userId,
      platform: 'naukri',
      status: 'Connected',
    }).select('+encryptedSessionData');
    if (
      naukriSess &&
      (naukriSess.portalBaseUrl ||
        sessionHasValidAuthCookie('naukri', naukriSess.encryptedSessionData))
    ) {
      activeChannels.push('naukri');
    }
  }
  const collected = [];
  const channelStats = [];

  const runChannel = async (channelName, fn) => {
    try {
      const rows = await fn();
      const list = Array.isArray(rows) ? rows : [];
      collected.push(...list);
      channelStats.push({ channel: channelName, status: 'ok', found: list.length, error: '' });
    } catch (err) {
      channelStats.push({
        channel: channelName,
        status: 'error',
        found: 0,
        error: err?.message || 'Channel fetch failed',
      });
    }
  };

  if (activeChannels.includes('remotive')) {
    await runChannel('remotive', () =>
      fetchRemotiveJobs({
        queries,
        limitPerQuery: Math.min(10, maxResults),
        ...(overrides.remotiveBaseUrl ? { baseUrl: overrides.remotiveBaseUrl } : {}),
      })
    );
  }

  if (activeChannels.includes('arbeitnow')) {
    await runChannel('arbeitnow', () =>
      fetchArbeitnowJobs({
        queries,
        location: resolvedLocation,
        limit: Math.min(15, maxResults),
        ...(overrides.arbeitnowBaseUrl ? { baseUrl: overrides.arbeitnowBaseUrl } : {}),
      })
    );
  }

  if (activeChannels.includes('company_boards') && companyBoards.length > 0) {
    await runChannel('company_boards', () =>
      fetchCompanyBoardJobs(companyBoards, { queries, limit: Math.min(15, maxResults) })
    );
  }

  if (activeChannels.includes('linkedin_public')) {
    await runChannel('linkedin_public', async () => {
      const session = await PlatformSession.findOne({ userId, platform: 'linkedin' }).select(
        '+encryptedSessionData'
      );
      let storageState;
      let portalBaseUrl = '';
      if (
        session &&
        session.status === 'Connected' &&
        (session.portalBaseUrl || sessionHasValidAuthCookie('linkedin', session.encryptedSessionData))
      ) {
        try {
          const raw = decryptSecret(session.encryptedSessionData);
          if (raw) storageState = JSON.parse(raw);
          portalBaseUrl = session.portalBaseUrl || '';
        } catch {
          storageState = undefined;
        }
      }

      const discRes = await discoverPlatformJobsOnly({
        platform: 'linkedin',
        settings: searchSettings,
        profile,
        storageState,
        portalBaseUrl,
        searchTargetsOverride: overrides.linkedinTargets || [],
        limit: Math.min(15, maxResults),
      });
      if (discRes.captchaDetected) {
        throw new Error(discRes.captcha?.reason || 'LinkedIn presented a security gate during search.');
      }
      return discRes.jobs || [];
    });
  }

  if (activeChannels.includes('naukri')) {
    await runChannel('naukri', async () => {
      const session = await PlatformSession.findOne({ userId, platform: 'naukri' }).select(
        '+encryptedSessionData'
      );
      if (
        !session ||
        session.status !== 'Connected' ||
        (!session.portalBaseUrl && !sessionHasValidAuthCookie('naukri', session.encryptedSessionData))
      ) {
        throw new Error('Naukri session is not connected. Connect Naukri in Integrations first.');
      }
      const raw = decryptSecret(session.encryptedSessionData);
      const storageState = raw ? JSON.parse(raw) : undefined;
      const discRes = await discoverPlatformJobsOnly({
        platform: 'naukri',
        settings: searchSettings,
        profile,
        storageState,
        portalBaseUrl: session.portalBaseUrl || '',
        searchTargetsOverride: overrides.naukriTargets || [],
        limit: Math.min(15, maxResults),
      });
      if (discRes.captchaDetected) {
        throw new Error(discRes.captcha?.reason || 'Naukri blocked automated search.');
      }
      return discRes.jobs || [];
    });
  }

  if (activeChannels.includes('rss_and_apis')) {
    const enabledSources = await JobSource.find({
      userId,
      enabled: true,
      type: { $in: ['rss_feed', 'authorized_api', 'employer_ats', 'company_career', 'gmail_oauth'] },
    });
    for (const src of enabledSources) {
      if (src.type === 'authorized_api' && !src.config?.apiEndpoint) continue;
      if (src.type === 'rss_feed' && !src.config?.feedUrl) continue;
      if (src.type === 'gmail_oauth' && src.status !== 'Connected') continue;

      await runChannel(`source:${src.name}`, async () => {
        let rows = [];
        if (src.type === 'rss_feed') {
          rows = await fetchJobsFromRssSource(src.config.feedUrl, src.name);
        } else if (src.type === 'gmail_oauth') {
          rows = await fetchLinkedInAlertsFromGmail(userId);
        } else {
          rows = await fetchJobsFromAuthorizedApi(src.config.apiEndpoint, src.name);
        }
        const filterKeywords = Array.isArray(src.config?.filterKeywords)
          ? src.config.filterKeywords.map((k) => String(k || '').toLowerCase().trim()).filter(Boolean)
          : [];
        if (filterKeywords.length > 0) {
          rows = rows.filter((j) => {
            const titleHay = `${j.title || ''} ${(j.requiredSkills || []).join(' ')}`.toLowerCase();
            return filterKeywords.some((kw) => titleHay.includes(kw));
          });
        }
        const maxItems = Number(src.config?.maxItems || 0);
        if (maxItems > 0 && rows.length > maxItems) {
          rows = rows.slice(0, maxItems);
        }
        return rows;
      });
    }
  }

  // Filter freshness & deduplicate across channels before importing
  const seenKeys = new Set();
  const uniqueFresh = [];
  for (const raw of collected) {
    if (!isWithinFreshnessWindow(raw.postedAt, resolvedFreshness)) continue;
    const dedupKey = `${String(raw.title || '').toLowerCase()}|${String(raw.company || '').toLowerCase()}|${String(raw.originalUrl || '').toLowerCase()}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    uniqueFresh.push(raw);
    if (uniqueFresh.length >= maxResults) break;
  }

  let newlyImportedCount = 0;
  let duplicateCount = 0;
  let eligibleCount = 0;
  let queuedForApplyCount = 0;
  const topMatches = [];

  for (const jobPayload of uniqueFresh) {
    const importRes = await importJobForUser(userId, jobPayload, {
      isDemo: Boolean(user.isDemo),
    });
    const job = importRes.job;
    if (importRes.duplicate) duplicateCount++;
    else newlyImportedCount++;

    let match = await JobMatch.findOne({ userId, jobId: job._id });
    if (!match && profile) {
      const matchData = aiProvider.matchCandidateToJob({
        profile,
        resume: defaultResume,
        job,
      });
      match = await JobMatch.findOneAndUpdate(
        { userId, jobId: job._id },
        { $set: { ...matchData, analyzedAt: new Date() } },
        { upsert: true, new: true }
      );
    }

    const prefCheck = checkUserPreferences(searchSettings, job);
    const isEligible =
      Boolean(match) &&
      match.eligibilityStatus === 'Eligible' &&
      match.overallScore >= Number(activeSettings.minMatchPercentage ?? 75) &&
      prefCheck.ok;

    if (isEligible) {
      eligibleCount++;
      topMatches.push({
        jobId: String(job._id),
        title: job.title,
        company: job.company,
        location: job.location,
        sourceName: job.sourceName,
        matchScore: match.overallScore,
        originalUrl: job.originalUrl,
      });

      if (importRes.created) {
        await createNotification({
          userId,
          type: 'NEW_JOB_DETECTED',
          title: `JOB FINDER MATCH: ${job.title}`,
          message: `Found ${job.title} at ${job.company} (${job.location}) via ${job.sourceName} — ${match.overallScore}% match.`,
          metadata: {
            jobId: job._id,
            company: job.company,
            jobTitle: job.title,
            matchScore: match.overallScore,
            eligibility: match.eligibilityStatus,
            originalUrl: job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });
      }

      if (enqueueForApply && activeSettings.autonomousModeEnabled && !activeSettings.emergencyStopped) {
        const q = await enqueueTask({
          userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(job._id) },
          idempotencyKey: `FINDER_APPLY:${userId}:${job._id}:${Date.now()}`,
          isDemo: Boolean(user.isDemo),
        });
        if (q.created) queuedForApplyCount++;
      }
    }
  }

  topMatches.sort((a, b) => b.matchScore - a.matchScore);

  await AgentSettings.updateOne(
    { _id: activeSettings._id },
    { $set: { lastDiscoveryAt: new Date() } }
  ).catch(() => {});

  await logAgentActivity({
    userId,
    taskId,
    stage: 'Source Sync',
    level: 'info',
    message: `Job Finder searched [${queries.join(', ')}]: ${uniqueFresh.length} scanned, ${newlyImportedCount} new, ${eligibleCount} eligible matches.`,
    details: { channelStats, newlyImportedCount, duplicateCount, eligibleCount, queuedForApplyCount },
    isDemo: Boolean(user.isDemo),
  });

  return {
    outcome: 'COMPLETED',
    queries,
    location: resolvedLocation,
    postedWithinHours: resolvedFreshness,
    discoveredCount: uniqueFresh.length,
    newlyImportedCount,
    duplicateCount,
    eligibleCount,
    queuedForApplyCount,
    channelStats,
    topMatches: topMatches.slice(0, 10),
  };
}
