import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AgentSettings } from '../models/AgentSettings.js';
import { AgentActivity } from '../models/AgentActivity.js';
import { AgentTask } from '../models/AgentTask.js';
import { CandidateProfile } from '../models/CandidateProfile.js';
import { Job } from '../models/Job.js';
import { PlatformSession } from '../models/PlatformSession.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  logAgentActivity,
  processJobThroughAgentWorkflow,
  updateAgentStatus,
} from '../services/agent/agentWorkflow.js';
import { enqueueTask } from '../services/agent/taskQueue.js';
import { enqueueImmediateAgentRuns } from '../../worker/schedulers/sourceScheduler.js';
import { runJobFinderAgent } from '../services/agent/jobFinderAgent.js';
import { runRequiredDemoScenario } from '../services/demo/demoService.js';
import { runPlatformSearchAndApply } from '../../worker/services/playwrightJobAutomator.js';
import {
  PLATFORM_CONFIGS,
  sessionHasValidAuthCookie,
} from '../services/automation/platformSessionService.js';
import { validateExternalUrlSync } from '../utils/urlValidator.js';

const router = express.Router();

const agentSettingsUpdateSchema = z
  .object({
    minMatchPercentage: z.number().min(0).max(100).optional(),
    maxApplicationsPerDay: z.number().int().min(1).max(100).optional(),
    maxApplicationsPerHour: z.number().int().min(1).max(50).optional(),
    maxApplicationsPerCompany: z.number().int().min(1).max(20).optional(),
    preferredJobRoles: z.array(z.string().trim()).optional(),
    preferredLocations: z.array(z.string().trim()).optional(),
    keywords: z.array(z.string().trim()).optional(),
    minSalary: z.number().min(0).optional(),
    experienceLevel: z.enum(['Any', 'Fresher', '0-2 Years', '2-5 Years', '5+ Years']).optional(),
    employmentTypes: z
      .array(z.enum(['Full-time', 'Internship', 'Contract', 'Part-time']))
      .optional(),
    excludedCompanies: z.array(z.string().trim()).optional(),
    excludedIndustries: z.array(z.string().trim()).optional(),
    postedWithinHours: z.union([z.literal(24), z.literal(72), z.literal(168), z.literal(0)]).optional(),
    resumePreference: z.enum(['tailored_per_job', 'default_resume', 'highest_ats']).optional(),
    preferredWorkMode: z.array(z.enum(['Remote', 'Hybrid', 'Work From Office'])).optional(),
    reviewBeforeSubmit: z.boolean().optional(),
    tosAutomationAccepted: z.boolean().optional(),
    consentGranted: z.boolean().optional(),
  })
  .strict();

const runPlatformSchema = z.object({
  platform: z.enum(['linkedin', 'naukri']),
  searchUrl: z
    .string()
    .trim()
    .refine((v) => {
      if (!v) return true;
      try {
        validateExternalUrlSync(v);
        return true;
      } catch {
        return false;
      }
    }, 'searchUrl must be a valid public http:// or https:// URL')
    .optional(),
  enqueueOnly: z.boolean().optional(),
});

const findJobsSchema = z.object({
  role: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  keywords: z.array(z.string().trim()).optional(),
  postedWithinHours: z.union([z.literal(24), z.literal(72), z.literal(168), z.literal(0)]).optional(),
  channels: z
    .array(
      z.enum([
        'remotive',
        'arbeitnow',
        'linkedin_public',
        'naukri',
        'company_boards',
        'rss_and_apis',
      ])
    )
    .optional(),
  companyBoards: z.array(z.string().trim().max(240)).optional(),
  enqueueForApply: z.boolean().optional(),
  enqueueOnly: z.boolean().optional(),
  maxResults: z.number().int().min(1).max(60).optional(),
});

async function getOrCreateSettings(userId, isDemo = false) {
  let settings = await AgentSettings.findOne({ userId });
  if (!settings) {
    settings = await AgentSettings.create({ userId, isDemo });
  }
  return settings;
}

router.get('/status', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    const [pendingTasks, processingTasks, failedTasks, completedTasks] = await Promise.all([
      AgentTask.countDocuments({ userId: req.userId, status: { $in: ['Pending', 'Retry Scheduled'] } }),
      AgentTask.countDocuments({ userId: req.userId, status: 'Processing' }),
      AgentTask.countDocuments({ userId: req.userId, status: 'Failed' }),
      AgentTask.countDocuments({ userId: req.userId, status: 'Completed' }),
    ]);

    res.json({
      settings,
      queueStats: {
        pending: pendingTasks,
        processing: processingTasks,
        failed: failedTasks,
        completed: completedTasks,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/enable', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    const consentGranted = Boolean(req.body.consentGranted ?? settings.consentGranted);
    if (!consentGranted) {
      throw new AppError(
        'Explicit workflow authorization consent is required before enabling Autonomous Mode',
        400
      );
    }

    settings.autonomousModeEnabled = true;
    settings.isPaused = false;
    settings.captchaPaused = false;
    settings.emergencyStopped = false;
    settings.consentGranted = true;
    if (!settings.consentGrantedAt) settings.consentGrantedAt = new Date();
    settings.currentStatus = 'Monitoring Jobs';
    await settings.save();

    await updateAgentStatus(req.userId, 'Monitoring Jobs');
    const queuedImmediate = await enqueueImmediateAgentRuns({
      userId: req.userId,
      tosAutomationAccepted: Boolean(settings.tosAutomationAccepted),
      isDemo: Boolean(req.user.isDemo),
    }).catch(() => []);

    await logAgentActivity({
      userId: req.userId,
      stage: 'Enabled',
      level: 'success',
      message:
        queuedImmediate.length > 0
          ? `Autonomous AI Apply Agent enabled and queued ${queuedImmediate.length} immediate search/sync task(s).`
          : 'Autonomous AI Apply Agent enabled with user authorization consent.',
      isDemo: Boolean(req.user.isDemo),
    });

    res.json({ settings, queuedTasksCount: queuedImmediate.length });
  } catch (err) {
    next(err);
  }
});

router.post('/disable', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    settings.autonomousModeEnabled = false;
    settings.currentStatus = 'Idle';
    await settings.save();

    await updateAgentStatus(req.userId, 'Idle');
    await logAgentActivity({
      userId: req.userId,
      stage: 'Disabled',
      level: 'info',
      message: 'Autonomous Mode disabled by user.',
      isDemo: Boolean(req.user.isDemo),
    });

    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.post('/pause', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    settings.isPaused = true;
    settings.currentStatus = 'Paused';
    await settings.save();

    await updateAgentStatus(req.userId, 'Paused');
    await logAgentActivity({
      userId: req.userId,
      stage: 'Paused',
      level: 'warning',
      message: 'Autonomous Agent paused by user.',
      isDemo: Boolean(req.user.isDemo),
    });

    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.post('/resume', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    if (settings.emergencyStopped) {
      settings.emergencyStopped = false;
    }
    const wasCaptchaPaused = Boolean(settings.captchaPaused);
    settings.isPaused = false;
    settings.captchaPaused = false;
    settings.captchaDetails = { platform: '', url: '', message: '' };
    settings.currentStatus = settings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle';
    await settings.save();

    if (wasCaptchaPaused) {
      const pausedSessions = await PlatformSession.find({
        userId: req.userId,
        status: 'CAPTCHA Paused',
      }).select('+encryptedSessionData');
      for (const s of pausedSessions) {
        const valid =
          Boolean(s.portalBaseUrl) || sessionHasValidAuthCookie(s.platform, s.encryptedSessionData);
        const cfg = PLATFORM_CONFIGS[s.platform];
        await PlatformSession.updateOne(
          { _id: s._id },
          {
            $set: valid
              ? { status: 'Connected', lastError: '' }
              : {
                  status: 'Session Expired',
                  lastError: `${cfg?.displayName || s.platform} session cookie missing or expired. Reconnect via Browser Login.`,
                },
          }
        );
      }
    }

    await updateAgentStatus(req.userId, settings.currentStatus);
    await logAgentActivity({
      userId: req.userId,
      stage: 'Resumed',
      level: 'success',
      message: wasCaptchaPaused
        ? 'Autonomous Agent resumed after manual CAPTCHA resolution.'
        : 'Autonomous Agent resumed.',
      isDemo: Boolean(req.user.isDemo),
    });

    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.post('/emergency-stop', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    settings.autonomousModeEnabled = false;
    settings.isPaused = true;
    settings.emergencyStopped = true;
    settings.emergencyStoppedAt = new Date();
    settings.currentStatus = 'Emergency Stopped';
    await settings.save();

    const cancelled = await AgentTask.updateMany(
      {
        userId: req.userId,
        status: { $in: ['Pending', 'Retry Scheduled'] },
      },
      {
        $set: {
          status: 'Cancelled',
          lastError: 'Cancelled by Global Emergency Stop',
        },
      }
    );

    await updateAgentStatus(req.userId, 'Emergency Stopped');
    await logAgentActivity({
      userId: req.userId,
      stage: 'Emergency Stopped',
      level: 'error',
      message: `EMERGENCY STOP triggered! Disabled autonomous mode and cancelled ${cancelled.modifiedCount} queued tasks.`,
      isDemo: Boolean(req.user.isDemo),
    });

    res.json({
      settings,
      cancelledTasks: cancelled.modifiedCount,
      message: 'Emergency stop activated. No new tasks or submissions will start.',
    });
  } catch (err) {
    next(err);
  }
});

router.put('/settings', requireAuth, validateBody(agentSettingsUpdateSchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    const updatableFields = [
      'minMatchPercentage',
      'maxApplicationsPerDay',
      'maxApplicationsPerHour',
      'maxApplicationsPerCompany',
      'preferredJobRoles',
      'preferredLocations',
      'keywords',
      'minSalary',
      'experienceLevel',
      'employmentTypes',
      'excludedCompanies',
      'excludedIndustries',
      'postedWithinHours',
      'resumePreference',
      'preferredWorkMode',
      'reviewBeforeSubmit',
      'tosAutomationAccepted',
      'consentGranted',
    ];

    for (const field of updatableFields) {
      if (body[field] !== undefined) {
        settings[field] = body[field];
      }
    }
    if (body.consentGranted === true && !settings.consentGrantedAt) {
      settings.consentGrantedAt = new Date();
    }
    if (body.consentGranted === false) {
      settings.autonomousModeEnabled = false;
      settings.currentStatus = 'Idle';
    }
    if (body.tosAutomationAccepted === true && !settings.tosAutomationAcceptedAt) {
      settings.tosAutomationAcceptedAt = new Date();
    }

    await settings.save();

    // Sync overlapping preferences to CandidateProfile
    const profileSync = {};
    if (body.preferredLocations !== undefined) {
      profileSync['personalInfo.preferredLocations'] = body.preferredLocations;
    }
    if (body.preferredJobRoles !== undefined) {
      profileSync['additionalInfo.preferredJobRoles'] = body.preferredJobRoles;
    }
    if (body.minSalary !== undefined) {
      profileSync['additionalInfo.preferredSalaryMin'] = body.minSalary;
    }
    if (body.preferredWorkMode !== undefined) {
      profileSync['additionalInfo.workMode'] = body.preferredWorkMode;
    }
    if (body.keywords !== undefined) {
      profileSync['additionalInfo.keywords'] = body.keywords;
    }
    if (Object.keys(profileSync).length > 0) {
      await CandidateProfile.updateOne({ userId: req.userId }, { $set: profileSync });
    }

    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.get('/activity', requireAuth, async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50) || 50));
    const activities = await AgentActivity.find({ userId: req.userId })
      .populate('jobId', 'title company')
      .sort({ createdAt: -1 })
      .limit(limit);
    res.json({ activities });
  } catch (err) {
    next(err);
  }
});

router.get('/tasks', requireAuth, async (req, res, next) => {
  try {
    const tasks = await AgentTask.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(50);
    res.json({ tasks });
  } catch (err) {
    next(err);
  }
});

router.post('/run-cycle', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    if (settings.emergencyStopped) {
      throw new AppError('Cannot run agent while Emergency Stop is active. Resume agent first.', 400);
    }

    const { jobId, enqueueOnly } = req.body || {};
    if (jobId !== undefined && jobId !== '') {
      if (typeof jobId !== 'string' || !mongoose.Types.ObjectId.isValid(jobId)) {
        throw new AppError('Invalid jobId', 400);
      }
    }
    const jobs = jobId
      ? await Job.find({ _id: jobId, userId: req.userId })
      : await Job.find({ userId: req.userId }).sort({ detectedAt: -1 }).limit(5);

    if (enqueueOnly) {
      const queued = [];
      for (const job of jobs) {
        const q = await enqueueTask({
          userId: req.userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(job._id) },
          idempotencyKey: `PROCESS_JOB:${req.userId}:${job._id}:${Date.now()}`,
          isDemo: Boolean(req.user.isDemo),
        });
        queued.push(q.task);
      }
      return res.json({ queuedCount: queued.length, tasks: queued });
    }

    const results = [];
    for (const job of jobs) {
      const r = await processJobThroughAgentWorkflow({
        userId: req.userId,
        jobId: job._id,
      });
      results.push({
        jobId: job._id,
        title: job.title,
        company: job.company,
        outcome: r.outcome,
        matchScore: r.match?.overallScore,
        eligibility: r.match?.eligibilityStatus,
        applicationStatus: r.application?.status,
      });
    }

    res.json({ processedCount: results.length, results });
  } catch (err) {
    next(err);
  }
});

router.post('/run-platform', requireAuth, validateBody(runPlatformSchema), async (req, res, next) => {
  try {
    const { platform, searchUrl, enqueueOnly } = req.validatedBody;
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);

    if (settings.emergencyStopped) {
      throw new AppError('Cannot run platform automation while Emergency Stop is active.', 400);
    }
    if (settings.captchaPaused) {
      throw new AppError(
        'Agent is paused due to a CAPTCHA challenge. Resolve it manually and click Resume After Solving CAPTCHA.',
        409
      );
    }
    if (!settings.tosAutomationAccepted) {
      throw new AppError(
        'Please acknowledge the LinkedIn/Naukri Terms-of-Service risk notice before running platform automation.',
        400
      );
    }

    const session = await PlatformSession.findOne({ userId: req.userId, platform });
    if (!session || session.status === 'Disconnected') {
      throw new AppError(
        `No connected ${platform} session found. Connect ${platform} in Integrations first.`,
        400
      );
    }
    if (session.status === 'CAPTCHA Paused') {
      throw new AppError(
        `${platform} session is paused due to CAPTCHA. Resolve it manually and resume first.`,
        409
      );
    }

    if (enqueueOnly) {
      const q = await enqueueTask({
        userId: req.userId,
        type: 'SEARCH_AND_APPLY_PLATFORM',
        payload: { platform, ...(searchUrl ? { searchUrl } : {}) },
        idempotencyKey: `SEARCH_AND_APPLY:${req.userId}:${platform}:${Date.now()}`,
        isDemo: Boolean(req.user.isDemo),
      });
      return res.status(202).json({ queued: true, task: q.task });
    }

    const result = await runPlatformSearchAndApply({
      userId: req.userId,
      platform,
      searchUrlOverride: searchUrl || '',
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/run-auto-apply', requireAuth, async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    if (settings.emergencyStopped) {
      throw new AppError('Cannot run Auto-Apply Agent while Emergency Stop is active.', 400);
    }
    if (settings.captchaPaused) {
      throw new AppError(
        'Agent is paused due to a CAPTCHA challenge. Resolve it manually and click Resume After Solving CAPTCHA.',
        409
      );
    }

    const { enqueueOnly = true } = req.body || {};
    if (enqueueOnly) {
      const tasks = await enqueueImmediateAgentRuns({
        userId: req.userId,
        tosAutomationAccepted: Boolean(settings.tosAutomationAccepted),
        isDemo: Boolean(req.user.isDemo),
      });

      const validSessions = new Set();
      if (settings.tosAutomationAccepted) {
        const connected = await PlatformSession.find({
          userId: req.userId,
          status: 'Connected',
          tosAccepted: true,
        }).select('+encryptedSessionData');
        for (const ps of connected) {
          const valid =
            Boolean(ps.portalBaseUrl) || sessionHasValidAuthCookie(ps.platform, ps.encryptedSessionData);
          if (valid) validSessions.add(ps.platform);
        }
      }

      const { Application } = await import('../models/Application.js');
      const { JobMatch } = await import('../models/JobMatch.js');
      const maxBatch = Math.min(100, Math.max(10, Number(settings.maxApplicationsPerDay || 50)));
      const [allJobs, existingApps, existingMatches] = await Promise.all([
        Job.find({ userId: req.userId }).sort({ detectedAt: -1 }),
        Application.find({ userId: req.userId }).select('jobId status missingRequiredFields skipReason'),
        JobMatch.find({ userId: req.userId }).select('jobId eligibilityStatus overallScore'),
      ]);

      const appByJob = new Map(existingApps.map((a) => [String(a.jobId), a]));
      const matchByJob = new Map(existingMatches.map((m) => [String(m.jobId), m]));
      const terminalStatuses = new Set(['Submitted', 'Skipped', 'Interview', 'Rejected', 'Offer Received']);
      const blockedBySession = { linkedin: 0, naukri: 0 };
      let skippedSearchUrls = 0;
      let skippedCaptchaCount = 0;
      let queuedJobCount = 0;

      for (const job of allJobs) {
        if (queuedJobCount >= maxBatch) break;
        const app = appByJob.get(String(job._id));
        if (app && terminalStatuses.has(app.status)) continue;
        if (app?.missingRequiredFields?.length > 0) continue;
        if (app && /captcha|hcaptcha|recaptcha|security verification gate|no longer accepting/i.test(app.skipReason || '')) {
          skippedCaptchaCount++;
          continue;
        }

        const match = matchByJob.get(String(job._id));
        if (match && match.eligibilityStatus !== 'Eligible') continue;
        if (match && match.overallScore < Number(settings.minMatchPercentage || 0)) continue;

        const url = String(job.submissionSupport?.endpointUrl || job.originalUrl || '').toLowerCase();
        const isRestOrDemo =
          Boolean(job.isDemo || req.user.isDemo) ||
          ['demo_simulation', 'employer_ats_api', 'authorized_partner_api'].includes(
            job.submissionSupport?.method || ''
          );

        if (!isRestOrDemo) {
          if (/\/jobs\/search\/?/i.test(url)) {
            skippedSearchUrls++;
            continue;
          }
          if (url.includes('linkedin.com') && !validSessions.has('linkedin')) {
            blockedBySession.linkedin++;
            continue;
          }
          if (url.includes('naukri.com') && !validSessions.has('naukri')) {
            blockedBySession.naukri++;
            continue;
          }
        }

        const q = await enqueueTask({
          userId: req.userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(job._id) },
          idempotencyKey: `PROCESS_JOB_AUTO:${req.userId}:${job._id}:${Date.now()}`,
          isDemo: Boolean(req.user.isDemo),
        });
        if (q.created) {
          tasks.push(q.task);
          queuedJobCount++;
        }
      }

      const blockedParts = [];
      if (blockedBySession.linkedin > 0) {
        blockedParts.push(`${blockedBySession.linkedin} LinkedIn (session disconnected)`);
      }
      if (blockedBySession.naukri > 0) {
        blockedParts.push(`${blockedBySession.naukri} Naukri (session disconnected)`);
      }
      const blockedTotal = blockedBySession.linkedin + blockedBySession.naukri;
      const msgParts = [`Queued ${tasks.length} Auto-Apply task(s).`];
      if (blockedTotal > 0) {
        msgParts.push(
          `${blockedTotal} eligible job(s) waiting for session login: ${blockedParts.join(', ')}. Connect in Integrations to auto-apply to all of them.`
        );
      }
      if (skippedSearchUrls > 0) {
        msgParts.push(`${skippedSearchUrls} job(s) skipped (search listing URL instead of direct job link).`);
      }
      if (skippedCaptchaCount > 0) {
        msgParts.push(`${skippedCaptchaCount} job(s) already flagged for manual submission (CAPTCHA / closed posting).`);
      }

      return res.status(202).json({
        queued: true,
        queuedCount: tasks.length,
        queuedJobCount,
        blockedBySession,
        blockedTotal,
        skippedSearchUrls,
        skippedCaptchaCount,
        tasks,
        message: msgParts.join(' '),
      });
    }

    const sessions = settings.tosAutomationAccepted
      ? await PlatformSession.find({
          userId: req.userId,
          status: 'Connected',
          tosAccepted: true,
        }).select('+encryptedSessionData')
      : [];

    const platformResults = [];
    for (const ps of sessions) {
      const valid =
        Boolean(ps.portalBaseUrl) || sessionHasValidAuthCookie(ps.platform, ps.encryptedSessionData);
      if (!valid) continue;
      const r = await runPlatformSearchAndApply({
        userId: req.userId,
        platform: ps.platform,
      });
      platformResults.push(r);
    }

    res.json({
      queued: false,
      platformResults,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/find-jobs', requireAuth, validateBody(findJobsSchema), async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings(req.userId, req.user.isDemo);
    if (settings.emergencyStopped) {
      throw new AppError('Cannot run Job Finder while Emergency Stop is active.', 400);
    }

    const {
      role,
      location,
      keywords,
      postedWithinHours,
      channels,
      companyBoards = [],
      enqueueForApply = false,
      enqueueOnly = false,
      maxResults = 30,
    } = req.validatedBody;

    for (const board of companyBoards) {
      if (board.startsWith('http://') || board.startsWith('https://')) {
        validateExternalUrlSync(board);
      }
    }

    if (enqueueOnly) {
      const q = await enqueueTask({
        userId: req.userId,
        type: 'DISCOVER_JOBS',
        payload: {
          role,
          location,
          keywords,
          postedWithinHours,
          channels,
          companyBoards,
          enqueueForApply,
          maxResults,
        },
        idempotencyKey: `DISCOVER_JOBS:${req.userId}:${Date.now()}`,
        isDemo: Boolean(req.user.isDemo),
      });
      return res.status(202).json({
        queued: true,
        task: q.task,
        message: 'Queued Job Finder Agent discovery run.',
      });
    }

    const result = await runJobFinderAgent({
      userId: req.userId,
      role,
      location,
      keywords,
      postedWithinHours,
      channels,
      companyBoards,
      enqueueForApply,
      maxResults,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/run-demo', requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.isDemo) {
      throw new AppError(
        'Demo workflow endpoint is restricted to Guest Demo accounts.',
        403
      );
    }
    const result = await runRequiredDemoScenario(req.userId);
    res.json({
      message: 'Demo autonomous job application workflow completed.',
      scenario: {
        job: result.job,
        outcome: result.outcome,
        match: result.match,
        application: result.application,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
