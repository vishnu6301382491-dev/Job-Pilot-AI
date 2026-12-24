import { JobSource } from '../../server/models/JobSource.js';
import { Integration } from '../../server/models/Integration.js';
import { AgentSettings } from '../../server/models/AgentSettings.js';
import { processJobThroughAgentWorkflow, logAgentActivity } from '../../server/services/agent/agentWorkflow.js';
import { fetchJobsFromRssSource } from '../../server/services/job-sources/rssSourceAdapter.js';
import { fetchJobsFromAuthorizedApi } from '../../server/services/job-sources/authorizedApiAdapter.js';
import { fetchLinkedInAlertsFromGmail } from '../../server/services/job-sources/gmailOAuthService.js';
import { importJobForUser } from '../../server/services/jobs/jobImportService.js';
import { enqueueTask } from '../../server/services/agent/taskQueue.js';
import {
  runPlatformSearchAndApply,
  submitBrowserApplicationTask,
} from '../services/playwrightJobAutomator.js';
import { runJobFinderAgent } from '../../server/services/agent/jobFinderAgent.js';

export async function processQueuedTask(task) {
  const settings = await AgentSettings.findOne({ userId: task.userId });

  if (settings?.emergencyStopped) {
    return {
      skipped: true,
      reason: 'Emergency Stop is active for this user',
    };
  }

  if (task.type === 'PROCESS_JOB') {
    const jobId = task.payload?.jobId;
    if (!jobId) throw new Error('PROCESS_JOB task missing payload.jobId');

    const result = await processJobThroughAgentWorkflow({
      userId: task.userId,
      jobId,
      taskId: task._id,
    });
    return {
      outcome: result.outcome,
      matchScore: result.match?.overallScore,
      applicationStatus: result.application?.status || null,
    };
  }

  if (task.type === 'SEARCH_AND_APPLY_PLATFORM') {
    const platform = task.payload?.platform;
    if (!platform) throw new Error('SEARCH_AND_APPLY_PLATFORM task missing payload.platform');
    return runPlatformSearchAndApply({
      userId: task.userId,
      platform,
      taskId: task._id,
      searchUrlOverride: task.payload?.searchUrl || '',
      options: task.payload?.options || {},
    });
  }

  if (task.type === 'SUBMIT_BROWSER_APPLICATION') {
    const applicationId = task.payload?.applicationId;
    if (!applicationId) throw new Error('SUBMIT_BROWSER_APPLICATION task missing payload.applicationId');
    return submitBrowserApplicationTask({
      userId: task.userId,
      applicationId,
      taskId: task._id,
      options: task.payload?.options || {},
    });
  }

  if (task.type === 'DISCOVER_JOBS') {
    return runJobFinderAgent({
      userId: task.userId,
      taskId: task._id,
      ...(task.payload || {}),
    });
  }

  if (task.type === 'SYNC_SOURCE') {
    const sourceId = task.payload?.sourceId;
    const source = await JobSource.findOne({ _id: sourceId, userId: task.userId });
    if (!source || !source.enabled) {
      return { skipped: true, reason: 'JobSource missing or disabled' };
    }

    let jobs = [];
    try {
      if (source.type === 'rss_feed' && source.config?.feedUrl) {
        jobs = await fetchJobsFromRssSource(source.config.feedUrl, source.name);
      } else if (
        ['authorized_api', 'employer_ats', 'company_career'].includes(source.type) &&
        source.config?.apiEndpoint
      ) {
        jobs = await fetchJobsFromAuthorizedApi(source.config.apiEndpoint, source.name);
      } else if (source.type === 'gmail_oauth') {
        jobs = await fetchLinkedInAlertsFromGmail(task.userId);
      } else {
        return { skipped: true, reason: `Source type ${source.type} does not require background polling` };
      }
    } catch (syncErr) {
      source.lastSyncError = syncErr.message;
      source.status = 'Authorization Required';
      await source.save();
      throw syncErr;
    }

    const maxItems = Number(source.config?.maxItems || 0);
    const filterKeywords = Array.isArray(source.config?.filterKeywords)
      ? source.config.filterKeywords.map((k) => String(k || '').toLowerCase().trim()).filter(Boolean)
      : [];
    if (filterKeywords.length > 0) {
      jobs = jobs.filter((j) => {
        const titleHay = `${j.title || ''} ${(j.requiredSkills || []).join(' ')}`.toLowerCase();
        return filterKeywords.some((kw) => titleHay.includes(kw));
      });
    }
    if (maxItems > 0 && jobs.length > maxItems) {
      jobs = jobs.slice(0, maxItems);
    }

    let imported = 0;
    for (const j of jobs) {
      const res = await importJobForUser(
        task.userId,
        { ...j, sourceId: source._id, sourceType: source.type },
        { isDemo: Boolean(source.isDemo) }
      );
      if (res.created) {
        imported++;
        await enqueueTask({
          userId: task.userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(res.job._id) },
          idempotencyKey: `PROCESS_JOB:${task.userId}:${res.job._id}`,
          isDemo: Boolean(res.job.isDemo),
        });
      }
    }

    source.status = 'Connected';
    source.lastSyncAt = new Date();
    source.lastSyncError = '';
    source.importedCount += imported;
    await source.save();

    const SOURCE_TO_INTEGRATION_PROVIDER = {
      rss_feed: 'rss_feed',
      authorized_api: 'authorized_job_api',
      company_career: 'company_career',
      employer_ats: 'employer_ats',
      gmail_oauth: 'gmail_oauth',
      linkedin_email_alert: 'linkedin_alert_import',
      manual_import: 'manual_import',
    };
    const intgProvider = SOURCE_TO_INTEGRATION_PROVIDER[source.type];
    if (intgProvider) {
      await Integration.findOneAndUpdate(
        { userId: task.userId, provider: intgProvider },
        {
          $set: { status: 'Connected', lastSyncAt: source.lastSyncAt, lastSyncError: '' },
          $inc: { importedJobCount: imported },
        }
      );
    }

    await logAgentActivity({
      userId: task.userId,
      taskId: task._id,
      stage: 'Source Sync',
      message: `Synced "${source.name}": ${imported} new job(s) discovered.`,
      isDemo: Boolean(source.isDemo),
    });

    return { imported };
  }

  throw new Error(`Unsupported task type: ${task.type}`);
}
