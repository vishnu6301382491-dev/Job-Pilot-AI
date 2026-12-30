import express from 'express';
import { Application } from '../models/Application.js';
import { ApplicationLog } from '../models/ApplicationLog.js';
import { AgentSettings } from '../models/AgentSettings.js';
import { CandidateProfile } from '../models/CandidateProfile.js';
import { Job } from '../models/Job.js';
import { JobMatch } from '../models/JobMatch.js';
import { PlatformSession } from '../models/PlatformSession.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { prepareApplicationForJob } from '../services/applications/applicationPrepService.js';
import { submitPreparedApplication } from '../services/applications/submissionService.js';
import { enqueueTask } from '../services/agent/taskQueue.js';
import {
  PLATFORM_CONFIGS,
  sessionHasValidAuthCookie,
} from '../services/automation/platformSessionService.js';
import {
  inferApplicationPlatform,
  isPlaceholderJobUrl,
} from '../../worker/services/playwrightJobAutomator.js';

const router = express.Router();

async function assertPlatformSessionReadyForBrowser(userId, platform, application = null) {
  if (platform !== 'linkedin' && platform !== 'naukri') return;
  const label = PLATFORM_CONFIGS[platform]?.displayName || platform;
  const session = await PlatformSession.findOne({ userId, platform }).select(
    '+encryptedSessionData'
  );
  if (session?.status === 'CAPTCHA Paused') {
    throw new AppError(
      `${label} is paused due to a CAPTCHA challenge. Resolve it manually and click Resume After Solving CAPTCHA.`,
      409
    );
  }
  const hasValidSession = Boolean(
    session &&
      session.status === 'Connected' &&
      (session.portalBaseUrl || sessionHasValidAuthCookie(platform, session.encryptedSessionData))
  );
  if (!hasValidSession) {
    const msg = `${label} session is not connected or expired. Connect ${label} via Browser Login (or Cookie Quick-Paste) in Integrations or Job Sources before running browser auto-apply.`;
    if (application) {
      application.status = 'Needs Manual Submission';
      application.submissionMethod = 'Manual';
      application.submissionMode = 'MANUAL_REQUIRED';
      application.awaitingReview = false;
      application.skipReason = msg;
      await application.save();
    }
    throw new AppError(msg, 400);
  }
}

router.post('/prepare', requireAuth, async (req, res, next) => {
  try {
    const { jobId, resumePreference } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);

    const [profile, job, match] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Job.findOne({ _id: jobId, userId: req.userId }),
      JobMatch.findOne({ userId: req.userId, jobId }),
    ]);

    if (!profile) throw new AppError('Candidate profile required', 400);
    if (!job) throw new AppError('Job not found', 404);

    const application = await prepareApplicationForJob({
      userId: req.userId,
      profile,
      job,
      match,
      resumePreference: resumePreference || 'tailored_per_job',
      actor: 'user',
    });

    res.status(201).json({ application });
  } catch (err) {
    next(err);
  }
});

router.post('/submit', requireAuth, async (req, res, next) => {
  try {
    const { applicationId, jobId } = req.body;
    let application = null;
    if (applicationId) {
      application = await Application.findOne({ _id: applicationId, userId: req.userId });
    } else if (jobId) {
      application = await Application.findOne({ jobId, userId: req.userId });
    }

    if (!application) {
      throw new AppError('Prepared application not found. Prepare the application first.', 404);
    }

    const job = await Job.findOne({ _id: application.jobId, userId: req.userId });
    if (!job) throw new AppError('Associated job not found', 404);

    if (['linkedin_browser', 'naukri_browser'].includes(job.submissionSupport?.method)) {
      const platform = inferApplicationPlatform(job, application);
      await assertPlatformSessionReadyForBrowser(req.userId, platform, application);
      const q = await enqueueTask({
        userId: req.userId,
        type: 'SUBMIT_BROWSER_APPLICATION',
        payload: { applicationId: String(application._id) },
        idempotencyKey: `SUBMIT_BROWSER:${req.userId}:${application._id}:${Date.now()}`,
        isDemo: Boolean(req.user.isDemo),
      });
      return res.status(202).json({
        queued: true,
        message: 'Queued application for Playwright browser auto-apply.',
        application,
        task: q.task,
      });
    }

    const result = await submitPreparedApplication({
      application,
      job,
      user: req.user,
      actor: 'user',
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/auto-apply', requireAuth, async (req, res, next) => {
  try {
    const settings = await AgentSettings.findOne({ userId: req.userId });
    if (settings?.emergencyStopped) {
      throw new AppError('Submission aborted: Global Emergency Stop is active.', 400);
    }

    const application = await Application.findOne({ _id: req.params.id, userId: req.userId });
    if (!application) throw new AppError('Application not found', 404);

    if (application.status === 'Submitted') {
      return res.json({ alreadySubmitted: true, submitted: true, application });
    }

    if (application.missingRequiredFields && application.missingRequiredFields.length > 0) {
      throw new AppError(
        `Please complete required screening answers first: ${application.missingRequiredFields.join(', ')}`,
        400
      );
    }

    const job = await Job.findOne({ _id: application.jobId, userId: req.userId });
    if (!job) throw new AppError('Associated job not found', 404);

    // Demo or authorized REST ATS API routes use the deterministic API adapter directly
    if (
      job.isDemo ||
      req.user?.isDemo ||
      ['demo_simulation', 'employer_ats_api', 'authorized_partner_api'].includes(
        job.submissionSupport?.method
      )
    ) {
      const result = await submitPreparedApplication({
        application,
        job,
        user: req.user,
        actor: 'user',
      });
      return res.json(result);
    }

    const targetUrl = job.submissionSupport?.endpointUrl || job.originalUrl;
    if (!targetUrl || isPlaceholderJobUrl(targetUrl)) {
      const result = await submitPreparedApplication({
        application,
        job,
        user: req.user,
        actor: 'user',
      });
      return res.json(result);
    }

    const platform = inferApplicationPlatform(job, application);
    await assertPlatformSessionReadyForBrowser(req.userId, platform, application);
    const { pauseBeforeSubmit, headless } = req.body || {};

    application.awaitingReview = Boolean(pauseBeforeSubmit);
    application.skipReason = '';
    application.failureReason = '';
    await application.save();

    const q = await enqueueTask({
      userId: req.userId,
      type: 'SUBMIT_BROWSER_APPLICATION',
      payload: {
        applicationId: String(application._id),
        options: {
          ...(typeof pauseBeforeSubmit === 'boolean' ? { pauseBeforeSubmit } : {}),
          ...(typeof headless === 'boolean' ? { headless } : {}),
        },
      },
      idempotencyKey: `AUTO_APPLY:${req.userId}:${application._id}:${Date.now()}`,
      isDemo: Boolean(req.user.isDemo),
    });

    await ApplicationLog.create({
      userId: req.userId,
      applicationId: application._id,
      action: 'USER_QUEUED_AUTO_APPLY',
      actor: 'user',
      previousStatus: application.status,
      newStatus: application.status,
      details: { platform, taskId: String(q.task._id), targetUrl },
    });

    return res.status(202).json({
      queued: true,
      platform,
      message: `Auto-Apply Agent queued for ${job.title} at ${job.company} (${platform === 'generic' ? 'External Career Page' : platform}).`,
      application,
      task: q.task,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/approve-submit', requireAuth, async (req, res, next) => {
  try {
    const settings = await AgentSettings.findOne({ userId: req.userId });
    if (settings?.emergencyStopped) {
      throw new AppError('Submission aborted: Global Emergency Stop is active.', 400);
    }

    const application = await Application.findOne({ _id: req.params.id, userId: req.userId });
    if (!application) throw new AppError('Application not found', 404);

    if (application.status === 'Submitted') {
      return res.json({ alreadySubmitted: true, application });
    }

    const job = await Job.findOne({ _id: application.jobId, userId: req.userId });
    if (!job) throw new AppError('Associated job not found', 404);

    application.awaitingReview = false;
    await application.save();

    const isBrowserPlatform =
      ['linkedin_browser', 'naukri_browser'].includes(job.submissionSupport?.method) ||
      ['LinkedIn Browser', 'Naukri Browser'].includes(application.submissionMethod);

    if (isBrowserPlatform) {
      const platform = inferApplicationPlatform(job, application);
      await assertPlatformSessionReadyForBrowser(req.userId, platform, application);
      const q = await enqueueTask({
        userId: req.userId,
        type: 'SUBMIT_BROWSER_APPLICATION',
        payload: { applicationId: String(application._id) },
        idempotencyKey: `SUBMIT_BROWSER:${req.userId}:${application._id}:${Date.now()}`,
        isDemo: Boolean(req.user.isDemo),
      });

      await ApplicationLog.create({
        userId: req.userId,
        applicationId: application._id,
        action: 'USER_APPROVED_BROWSER_SUBMISSION',
        actor: 'user',
        previousStatus: application.status,
        newStatus: application.status,
        details: { taskId: String(q.task._id) },
      });

      return res.status(202).json({
        queued: true,
        message: 'Application approved and queued for Playwright browser submission.',
        application,
        task: q.task,
      });
    }

    const result = await submitPreparedApplication({
      application,
      job,
      user: req.user,
      actor: 'user',
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.put('/:id/answers', requireAuth, async (req, res, next) => {
  try {
    const application = await Application.findOne({ _id: req.params.id, userId: req.userId });
    if (!application) throw new AppError('Application not found', 404);

    const updates = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const savedToProfile = [];
    for (const u of updates) {
      if (!u || typeof u !== 'object') continue;
      const idx = application.preparedAnswers.findIndex((a) => a.fieldKey === u.fieldKey);
      if (idx >= 0) {
        const cleanAnswer = String(u.answer || '').trim();
        application.preparedAnswers[idx].answer = cleanAnswer;
        application.preparedAnswers[idx].requiresUserInput = !cleanAnswer;
        application.preparedAnswers[idx].verifiedFromProfile = Boolean(cleanAnswer);
        if (req.body.saveToProfile && cleanAnswer) {
          const fk = String(application.preparedAnswers[idx].fieldKey || '').trim();
          const q = String(application.preparedAnswers[idx].question || fk).trim();
          if (!['full_name', 'email', 'phone'].includes(fk)) {
            savedToProfile.push({ fieldKey: fk, question: q, answer: cleanAnswer });
          }
        }
      }
    }

    if (savedToProfile.length > 0) {
      const { CandidateProfile } = await import('../models/CandidateProfile.js');
      const profile = await CandidateProfile.findOne({ userId: req.userId });
      if (profile) {
        const existingBank = Array.isArray(profile.additionalInfo?.screeningAnswers)
          ? [...profile.additionalInfo.screeningAnswers]
          : [];
        for (const entry of savedToProfile) {
          const i = existingBank.findIndex((x) => x.fieldKey === entry.fieldKey);
          if (i >= 0) existingBank[i] = entry;
          else existingBank.push(entry);
        }
        profile.additionalInfo = {
          ...(profile.additionalInfo?.toObject?.() || profile.additionalInfo || {}),
          screeningAnswers: existingBank.slice(0, 100),
        };
        await profile.save();
      }
    }

    if (req.body.coverLetter !== undefined) {
      application.coverLetter = String(req.body.coverLetter);
    }

    application.missingRequiredFields = application.preparedAnswers
      .filter((a) => a.requiresUserInput)
      .map((a) => a.question);

    if (application.missingRequiredFields.length === 0 && application.status === 'Preparing') {
      application.status = 'Ready for Submission';
    }

    await application.save();
    res.json({ application });
  } catch (err) {
    next(err);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const filter = { userId: req.userId };
    if (req.query.status) filter.status = String(req.query.status);

    const applications = await Application.find(filter)
      .populate('jobId')
      .populate('jobMatchId')
      .populate('resumeId', 'title isTailored analysis')
      .sort({ updatedAt: -1 });

    res.json({ applications });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const application = await Application.findOne({ _id: req.params.id, userId: req.userId })
      .populate('jobId')
      .populate('jobMatchId')
      .populate('resumeId');
    if (!application) throw new AppError('Application not found', 404);

    const logs = await ApplicationLog.find({
      userId: req.userId,
      applicationId: application._id,
    }).sort({ createdAt: -1 });

    res.json({ application, logs });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/status', requireAuth, async (req, res, next) => {
  try {
    const allowedStatuses = [
      'New',
      'Analyzing',
      'Eligible',
      'Not Eligible',
      'Preparing',
      'Ready for Submission',
      'Submitted',
      'Needs Manual Submission',
      'Skipped',
      'Failed',
      'Interview',
      'Rejected',
      'Offer Received',
    ];
    const { status, notes } = req.body || {};
    if (status && !allowedStatuses.includes(status)) {
      throw new AppError('Invalid application status', 400);
    }

    const application = await Application.findOne({ _id: req.params.id, userId: req.userId });
    if (!application) throw new AppError('Application not found', 404);

    const prevStatus = application.status;
    if (status) {
      if (status === 'Submitted' && application.submissionMode === 'NONE') {
        application.submissionMethod = 'Manual';
        application.submissionMode = 'MANUAL_REQUIRED';
        if (!application.appliedAt) application.appliedAt = new Date();
      }
      application.status = status;
    }
    if (notes !== undefined) application.notes = String(notes);
    await application.save();

    await ApplicationLog.create({
      userId: req.userId,
      applicationId: application._id,
      action: 'STATUS_UPDATED_BY_USER',
      actor: 'user',
      previousStatus: prevStatus,
      newStatus: application.status,
      details: { notes: application.notes },
    });

    res.json({ application });
  } catch (err) {
    next(err);
  }
});

export default router;
