import { env } from '../../config/env.js';
import { AgentSettings } from '../../models/AgentSettings.js';
import { AgentActivity } from '../../models/AgentActivity.js';
import { AgentTask } from '../../models/AgentTask.js';
import { Application } from '../../models/Application.js';
import { CandidateProfile } from '../../models/CandidateProfile.js';
import { Job } from '../../models/Job.js';
import { JobMatch } from '../../models/JobMatch.js';
import { Notification } from '../../models/Notification.js';
import { PlatformSession } from '../../models/PlatformSession.js';
import { Resume } from '../../models/Resume.js';
import { User } from '../../models/User.js';
import { aiProvider } from '../ai/aiProvider.js';
import { prepareApplicationForJob } from '../applications/applicationPrepService.js';
import { submitPreparedApplication } from '../applications/submissionService.js';
import { sessionHasValidAuthCookie } from '../automation/platformSessionService.js';
import { broadcastEventToUser, createNotification } from '../notifications/notificationService.js';
import { enqueueTask } from './taskQueue.js';

function isPlaceholderJobUrlLocal(url) {
  try {
    const u = new URL(String(url || ''));
    const h = u.hostname.toLowerCase();
    return (
      h.endsWith('.example') ||
      h === 'example.com' ||
      h === 'example.org' ||
      h === 'example.net' ||
      u.protocol === 'demo:'
    );
  } catch {
    return false;
  }
}

function inferPlatformFromJob(job) {
  const method = job?.submissionSupport?.method || '';
  const url = String(job?.submissionSupport?.endpointUrl || job?.originalUrl || '').toLowerCase();
  if (method === 'naukri_browser' || url.includes('naukri.com')) return 'naukri';
  if (method === 'linkedin_browser' || url.includes('linkedin.com')) return 'linkedin';
  return 'generic';
}

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

export async function logAgentActivity({
  userId,
  jobId = null,
  applicationId = null,
  taskId = null,
  stage,
  level = 'info',
  message,
  details = {},
  isDemo = false,
}) {
  const entry = await AgentActivity.create({
    userId,
    jobId,
    applicationId,
    taskId,
    stage,
    level,
    message,
    details,
    isDemo,
  });
  broadcastEventToUser(userId, 'agent_activity', entry.toObject());
  return entry;
}

export async function updateAgentStatus(userId, status) {
  const settings = await AgentSettings.findOneAndUpdate(
    { userId },
    { $set: { currentStatus: status } },
    { new: true }
  );
  if (settings) {
    broadcastEventToUser(userId, 'agent_status', {
      currentStatus: settings.currentStatus,
      autonomousModeEnabled: settings.autonomousModeEnabled,
      isPaused: settings.isPaused,
      emergencyStopped: settings.emergencyStopped,
      captchaPaused: settings.captchaPaused,
      captchaDetails: settings.captchaDetails,
    });
  }
  return settings;
}

export function checkUserPreferences(settings, job) {
  const excludedCompanies = (settings.excludedCompanies || []).map((c) => c.toLowerCase());
  if (excludedCompanies.some((c) => job.company.toLowerCase().includes(c))) {
    return { ok: false, reason: `Company "${job.company}" is in Excluded Companies.` };
  }

  const excludedIndustries = (settings.excludedIndustries || []).map((i) => i.toLowerCase());
  if (job.industry && excludedIndustries.some((i) => job.industry.toLowerCase().includes(i))) {
    return { ok: false, reason: `Industry "${job.industry}" is in Excluded Industries.` };
  }

  if (settings.minSalary > 0 && job.salaryMax > 0 && job.salaryMax < settings.minSalary) {
    return {
      ok: false,
      reason: `Job salary (${job.salaryMax}) is below minimum configured salary (${settings.minSalary}).`,
    };
  }

  if (settings.experienceLevel && settings.experienceLevel !== 'Any') {
    const minExp = Number(job.experienceMin ?? 0);
    const maxExp = Number(job.experienceMax ?? 99);
    if (settings.experienceLevel === 'Fresher' && minExp > 1) {
      return {
        ok: false,
        reason: `Job requires ${minExp}+ years experience, outside configured "${settings.experienceLevel}" preference.`,
      };
    }
    if (settings.experienceLevel === '0-2 Years' && minExp > 2) {
      return {
        ok: false,
        reason: `Job requires ${minExp}+ years experience, outside configured "${settings.experienceLevel}" preference.`,
      };
    }
    if (settings.experienceLevel === '2-5 Years' && (maxExp < 2 || minExp > 5)) {
      return {
        ok: false,
        reason: `Job experience range (${minExp}-${maxExp} yrs) is outside configured "2-5 Years" preference.`,
      };
    }
    if (settings.experienceLevel === '5+ Years' && maxExp < 5) {
      return {
        ok: false,
        reason: `Job experience range (${minExp}-${maxExp} yrs) is below configured "5+ Years" preference.`,
      };
    }
  }

  if (settings.preferredJobRoles?.length > 0) {
    const titleLower = String(job.title || '').toLowerCase();
    const roleMatches = settings.preferredJobRoles.some((r) => {
      const role = String(r || '').toLowerCase().trim();
      if (!role) return false;
      return (
        titleLower.includes(role) ||
        role.includes(titleLower) ||
        role.split(/\s+/).some((w) => w.length > 3 && titleLower.includes(w))
      );
    });
    if (!roleMatches) {
      return {
        ok: false,
        reason: `Role "${job.title}" does not match configured Preferred Job Roles.`,
      };
    }
  }

  if (settings.employmentTypes?.length > 0 && !settings.employmentTypes.includes(job.employmentType)) {
    return {
      ok: false,
      reason: `Employment type "${job.employmentType}" is outside configured preferences.`,
    };
  }

  if (settings.preferredWorkMode?.length > 0 && !settings.preferredWorkMode.includes(job.workMode)) {
    return {
      ok: false,
      reason: `Work mode "${job.workMode}" is outside configured preferences.`,
    };
  }

  if (settings.preferredLocations?.length > 0 && job.workMode !== 'Remote') {
    const LOCATION_ALIASES = {
      bengaluru: ['bengaluru', 'bangalore'],
      bangalore: ['bengaluru', 'bangalore'],
      mumbai: ['mumbai', 'bombay'],
      bombay: ['mumbai', 'bombay'],
      chennai: ['chennai', 'madras'],
      madras: ['chennai', 'madras'],
      kolkata: ['kolkata', 'calcutta'],
      calcutta: ['kolkata', 'calcutta'],
      gurugram: ['gurugram', 'gurgaon'],
      gurgaon: ['gurugram', 'gurgaon'],
      delhi: ['delhi', 'new delhi', 'ncr'],
      'new delhi': ['delhi', 'new delhi', 'ncr'],
      hyderabad: ['hyderabad', 'hyd'],
      hyd: ['hyderabad', 'hyd'],
    };
    const jobLoc = String(job.location || '').toLowerCase();
    const locOk = settings.preferredLocations.some((loc) => {
      const target = String(loc || '').toLowerCase().trim();
      if (!target) return false;
      const variants = LOCATION_ALIASES[target] || [target];
      return variants.some((v) => jobLoc.includes(v) || (jobLoc && v.includes(jobLoc)));
    });
    if (!locOk) {
      return {
        ok: false,
        reason: `Location "${job.location}" does not match preferred locations.`,
      };
    }
  }

  if (settings.keywords?.length > 0) {
    const haystack = [
      job.title || '',
      job.description || '',
      ...(job.requiredSkills || []),
      ...(job.preferredSkills || []),
    ]
      .join(' ')
      .toLowerCase();
    const keywordMatches = settings.keywords.some((kw) => {
      const k = String(kw || '').toLowerCase().trim();
      return k && haystack.includes(k);
    });
    if (!keywordMatches) {
      return {
        ok: false,
        reason: `Job does not match configured search keywords (${settings.keywords.join(', ')}).`,
      };
    }
  }

  return { ok: true, reason: 'Matches all user preferences.' };
}

export async function processJobThroughAgentWorkflow({ userId, jobId, taskId = null, forceAuto = false }) {
  const [user, profile, job, settings, defaultResume] = await Promise.all([
    User.findById(userId),
    CandidateProfile.findOne({ userId }),
    Job.findOne({ _id: jobId, userId }),
    AgentSettings.findOne({ userId }),
    Resume.findOne({ userId, isTailored: false }).sort({ isDefault: -1, createdAt: -1 }),
  ]);

  if (!user || !job) {
    throw new Error('User or Job not found for autonomous workflow');
  }
  if (!profile) {
    throw new Error('Candidate profile is required before running AI matching');
  }

  const activeSettings =
    settings ||
    (await AgentSettings.create({
      userId,
      isDemo: Boolean(user.isDemo),
    }));

  // Reset daily counter if date rolled over
  const today = getTodayDateString();
  if (activeSettings.dailyCountDate !== today) {
    activeSettings.dailyCountDate = today;
    activeSettings.dailyApplicationsCount = 0;
    await activeSettings.save();
  }

  await updateAgentStatus(userId, 'New Job Detected');
  await logAgentActivity({
    userId,
    jobId: job._id,
    taskId,
    stage: 'New Job Detected',
    message: `Detected "${job.title}" at ${job.company} (${job.location}).`,
    isDemo: Boolean(job.isDemo),
  });

  // Step 1: Analyze & Match
  await updateAgentStatus(userId, 'Analyzing');
  const matchData = aiProvider.matchCandidateToJob({
    profile,
    resume: defaultResume,
    job,
  });

  const match = await JobMatch.findOneAndUpdate(
    { userId, jobId: job._id },
    {
      $set: {
        ...matchData,
        analyzedAt: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  await logAgentActivity({
    userId,
    jobId: job._id,
    taskId,
    stage: 'Analyzing',
    message: `Match score ${match.overallScore}% — Eligibility: ${match.eligibilityStatus}.`,
    details: {
      overallScore: match.overallScore,
      strongMatches: match.strongMatches,
      missingSkills: match.missingSkills,
      eligibilityStatus: match.eligibilityStatus,
    },
    isDemo: Boolean(job.isDemo),
  });

  // Step 2: Check mandatory eligibility & threshold & preferences
  const prefCheck = checkUserPreferences(activeSettings, job);

  if (match.eligibilityStatus !== 'Eligible') {
    await updateAgentStatus(userId, 'Not Eligible');
    await logAgentActivity({
      userId,
      jobId: job._id,
      taskId,
      stage: 'Not Eligible',
      level: 'warning',
      message: `Skipped "${job.title}" at ${job.company}: ${match.mandatoryFailureReason || match.eligibilityStatus}`,
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'NOT_ELIGIBLE', match, application: null };
  }

  if (match.overallScore < activeSettings.minMatchPercentage) {
    await updateAgentStatus(userId, 'Not Eligible');
    await logAgentActivity({
      userId,
      jobId: job._id,
      taskId,
      stage: 'Not Eligible',
      level: 'warning',
      message: `Match score ${match.overallScore}% is below minimum threshold (${activeSettings.minMatchPercentage}%).`,
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'BELOW_THRESHOLD', match, application: null };
  }

  if (!prefCheck.ok) {
    await updateAgentStatus(userId, 'Not Eligible');
    await logAgentActivity({
      userId,
      jobId: job._id,
      taskId,
      stage: 'Not Eligible',
      level: 'warning',
      message: `Preference rule rejected "${job.title}": ${prefCheck.reason}`,
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'PREFERENCE_REJECTED', reason: prefCheck.reason, match, application: null };
  }

  await updateAgentStatus(userId, 'Eligible');
  const existingNewJobNotif = await Notification.exists({
    userId,
    type: 'NEW_JOB_DETECTED',
    'metadata.jobId': job._id,
  });
  if (!existingNewJobNotif) {
    await createNotification({
      userId,
      type: 'NEW_JOB_DETECTED',
      title: 'NEW JOB DETECTED',
      message: `Job: ${job.title} | Company: ${job.company} | Match Score: ${match.overallScore}% | Eligibility: ${match.eligibilityStatus}`,
      metadata: {
        jobId: job._id,
        company: job.company,
        jobTitle: job.title,
        matchScore: match.overallScore,
        eligibility: match.eligibilityStatus,
        agentStatus: 'Application Preparing',
        originalUrl: job.originalUrl,
      },
      isDemo: Boolean(job.isDemo),
    });
  }

  // Step 3: Check Duplicate Application
  const existingApp = await Application.findOne({ userId, jobId: job._id });
  if (existingApp && existingApp.status === 'Submitted') {
    await logAgentActivity({
      userId,
      jobId: job._id,
      applicationId: existingApp._id,
      taskId,
      stage: 'System',
      level: 'info',
      message: `Duplicate application prevented for "${job.title}" at ${job.company}.`,
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'DUPLICATE_PREVENTED', match, application: existingApp };
  }

  // Step 4: Check Autonomous Mode / Pause / Emergency Stop / Consent
  if (!forceAuto) {
    if (activeSettings.emergencyStopped) {
      await updateAgentStatus(userId, 'Emergency Stopped');
      return { outcome: 'EMERGENCY_STOPPED', match, application: existingApp };
    }
    if (activeSettings.isPaused || activeSettings.captchaPaused) {
      await updateAgentStatus(userId, activeSettings.captchaPaused ? 'CAPTCHA Paused' : 'Paused');
      return {
        outcome: activeSettings.captchaPaused ? 'CAPTCHA_PAUSED' : 'PAUSED',
        match,
        application: existingApp,
      };
    }
    if (!activeSettings.autonomousModeEnabled || !activeSettings.consentGranted) {
      await updateAgentStatus(userId, 'Idle');
      await logAgentActivity({
        userId,
        jobId: job._id,
        taskId,
        stage: 'System',
        level: 'info',
        message: `Job is eligible (${match.overallScore}%), but Autonomous Mode or Authorization Consent is not enabled.`,
        isDemo: Boolean(job.isDemo),
      });
      return { outcome: 'AUTONOMOUS_DISABLED', match, application: existingApp };
    }
  }

  // Step 5: Check Daily Limit & Per-Company Limit
  if (activeSettings.dailyApplicationsCount >= activeSettings.maxApplicationsPerDay) {
    await logAgentActivity({
      userId,
      jobId: job._id,
      taskId,
      stage: 'System',
      level: 'warning',
      message: `Daily application limit (${activeSettings.maxApplicationsPerDay}) reached. Application deferred.`,
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'DAILY_LIMIT_REACHED', match, application: existingApp };
  }

  const escapedCompany = job.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const companyJobs = await Job.find({
    userId,
    company: new RegExp(`^${escapedCompany}$`, 'i'),
  }).select('_id');
  const companyJobIds = companyJobs.map((j) => j._id);
  const companySubmittedCount = await Application.countDocuments({
    userId,
    jobId: { $in: companyJobIds },
    status: 'Submitted',
  });
  if (companySubmittedCount >= activeSettings.maxApplicationsPerCompany) {
    await logAgentActivity({
      userId,
      jobId: job._id,
      taskId,
      stage: 'System',
      level: 'warning',
      message: `Per-company limit (${activeSettings.maxApplicationsPerCompany}) reached for ${job.company}.`,
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'COMPANY_LIMIT_REACHED', match, application: existingApp };
  }

  // Step 6: Prepare Resume, Cover Letter, and Application Answers
  await updateAgentStatus(userId, 'Preparing Resume');
  await logAgentActivity({
    userId,
    jobId: job._id,
    taskId,
    stage: 'Preparing Resume',
    message: `Selecting/generating ATS-friendly resume for ${job.title} at ${job.company}.`,
    isDemo: Boolean(job.isDemo),
  });

  await updateAgentStatus(userId, 'Preparing Application');
  const application = await prepareApplicationForJob({
    userId,
    profile,
    job,
    match,
    resumePreference: activeSettings.resumePreference,
    actor: 'agent',
  });

  if (application.missingRequiredFields.length > 0) {
    await updateAgentStatus(userId, 'Needs Manual Submission');
    await logAgentActivity({
      userId,
      jobId: job._id,
      applicationId: application._id,
      taskId,
      stage: 'Preparing Application',
      level: 'warning',
      message: `Missing verified answers for required fields: ${application.missingRequiredFields.join(', ')}.`,
      isDemo: Boolean(job.isDemo),
    });
    await createNotification({
      userId,
      type: 'MANUAL_SUBMISSION_REQUIRED',
      title: 'APPLICATION READY – USER INPUT REQUIRED',
      message: `Application for ${job.title} at ${job.company} requires verified answers for: ${application.missingRequiredFields.join(', ')}.`,
      metadata: {
        jobId: job._id,
        applicationId: application._id,
        company: job.company,
        jobTitle: job.title,
        matchScore: match.overallScore,
        applicationStatus: application.status,
        originalUrl: job.originalUrl,
      },
      isDemo: Boolean(job.isDemo),
    });
    return { outcome: 'MISSING_REQUIRED_ANSWERS', match, application };
  }

  // Step 7: Auto-route real external/platform jobs to Playwright Browser Auto-Apply when authorized
  const subMethod = job.submissionSupport?.method || 'none';
  const usesRestOrDemo =
    Boolean(job.isDemo || user?.isDemo) ||
    ['demo_simulation', 'employer_ats_api', 'authorized_partner_api'].includes(subMethod);
  const browserTargetUrl = job.submissionSupport?.endpointUrl || job.originalUrl || '';
  const isSearchListingUrl = /\/jobs\/search\/?/i.test(browserTargetUrl);
  let sessionBlockReason = '';

  if (
    !usesRestOrDemo &&
    activeSettings.autonomousModeEnabled &&
    activeSettings.consentGranted &&
    activeSettings.tosAutomationAccepted &&
    browserTargetUrl &&
    !isPlaceholderJobUrlLocal(browserTargetUrl) &&
    !isSearchListingUrl
  ) {
    const targetPlatform = inferPlatformFromJob(job);
    let canDispatchBrowser = targetPlatform === 'generic';

    if (targetPlatform === 'linkedin' || targetPlatform === 'naukri') {
      const ps = await PlatformSession.findOne({
        userId,
        platform: targetPlatform,
        status: 'Connected',
        tosAccepted: true,
      }).select('+encryptedSessionData');
      const hasValidSession = Boolean(
        ps && (ps.portalBaseUrl || sessionHasValidAuthCookie(targetPlatform, ps.encryptedSessionData))
      );
      if (hasValidSession) {
        canDispatchBrowser = true;
      } else {
        const label = targetPlatform === 'linkedin' ? 'LinkedIn' : 'Naukri';
        sessionBlockReason = `${label} session is missing or expired. Reconnect via Browser Login in Integrations for automatic zero-click submission.`;
      }
    }

    if (canDispatchBrowser) {
      const maxPerHour = Math.min(
        Number(activeSettings.maxApplicationsPerHour || 10),
        Number(env.AUTOMATION_MAX_PER_HOUR || 10)
      );
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const lastHourCount = await Application.countDocuments({
        userId,
        appliedAt: { $gte: oneHourAgo },
        status: { $in: ['Submitted', 'Interview', 'Rejected', 'Offer Received'] },
      });
      if (lastHourCount >= maxPerHour) {
        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Browser Automation',
          level: 'warning',
          message: `Hourly rate limit (${maxPerHour}/hour) reached — deferred ${job.title} at ${job.company} until the rolling 1-hour window clears.`,
          isDemo: Boolean(job.isDemo),
        });
        return {
          outcome: 'HOURLY_LIMIT_REACHED',
          match,
          application,
        };
      }

      const activeBrowserTask = await AgentTask.findOne({
        userId,
        type: 'SUBMIT_BROWSER_APPLICATION',
        'payload.applicationId': String(application._id),
        status: { $in: ['Pending', 'Processing', 'Retry Scheduled'] },
      });
      const q = activeBrowserTask
        ? { task: activeBrowserTask, created: false }
        : await enqueueTask({
            userId,
            type: 'SUBMIT_BROWSER_APPLICATION',
            payload: {
              applicationId: String(application._id),
              options: {
                pauseBeforeSubmit: Boolean(activeSettings.reviewBeforeSubmit),
              },
            },
            idempotencyKey: `AUTO_SUBMIT_BROWSER:${userId}:${application._id}:${Date.now()}`,
            isDemo: Boolean(job.isDemo),
          });

      await updateAgentStatus(userId, 'Browser Automation');
      await logAgentActivity({
        userId,
        jobId: job._id,
        applicationId: application._id,
        taskId,
        stage: 'Browser Automation',
        level: 'info',
        message: `Auto-queued ${targetPlatform === 'generic' ? 'external career form' : targetPlatform} Playwright submission for ${job.title} at ${job.company} (${activeSettings.reviewBeforeSubmit ? 'pausing for review' : 'zero-click auto-submit'}).`,
        isDemo: Boolean(job.isDemo),
      });

      return {
        outcome: 'BROWSER_AUTO_APPLY_QUEUED',
        match,
        application,
        task: q.task,
      };
    }
  }

  // Step 8: Atomically reserve daily quota slot (if supported) & attempt synchronous API/demo submission
  let reservedSlot = false;
  if (job.submissionSupport?.supported && job.submissionSupport?.method !== 'none') {
    const reserved = await AgentSettings.findOneAndUpdate(
      {
        userId,
        emergencyStopped: false,
        $expr: { $lt: ['$dailyApplicationsCount', '$maxApplicationsPerDay'] },
      },
      { $inc: { dailyApplicationsCount: 1 } },
      { new: true }
    );
    if (!reserved) {
      const latest = await AgentSettings.findOne({ userId });
      if (latest?.emergencyStopped) {
        await updateAgentStatus(userId, 'Emergency Stopped');
        return { outcome: 'EMERGENCY_STOPPED', match, application };
      }
      await logAgentActivity({
        userId,
        jobId: job._id,
        applicationId: application._id,
        taskId,
        stage: 'System',
        level: 'warning',
        message: `Daily application limit (${activeSettings.maxApplicationsPerDay}) reached. Application deferred.`,
        isDemo: Boolean(job.isDemo),
      });
      return { outcome: 'DAILY_LIMIT_REACHED', match, application };
    }
    reservedSlot = true;
  }

  await updateAgentStatus(userId, 'Authorized Submission');
  let submitResult;
  try {
    submitResult = await submitPreparedApplication({
      application,
      job,
      user,
      actor: 'agent',
    });
  } catch (submitErr) {
    if (reservedSlot) {
      await AgentSettings.updateOne(
        { userId, dailyApplicationsCount: { $gt: 0 } },
        { $inc: { dailyApplicationsCount: -1 } }
      );
    }
    if (submitErr.message?.includes('Emergency Stop')) {
      await updateAgentStatus(userId, 'Emergency Stopped');
      return { outcome: 'EMERGENCY_STOPPED', match, application };
    }
    throw submitErr;
  }

  if (submitResult.submitted) {
    if (submitResult.alreadySubmitted && reservedSlot) {
      await AgentSettings.updateOne(
        { userId, dailyApplicationsCount: { $gt: 0 } },
        { $inc: { dailyApplicationsCount: -1 } }
      );
    }
    await AgentSettings.updateOne(
      { userId },
      { $set: { currentStatus: 'Submitted' } }
    );
    broadcastEventToUser(userId, 'agent_status', { currentStatus: 'Submitted' });

    const modeLabel = submitResult.isDemoSubmission
      ? 'DEMO SUBMISSION (Simulated)'
      : 'Authorized API';

    if (!submitResult.alreadySubmitted) {
      await logAgentActivity({
        userId,
        jobId: job._id,
        applicationId: application._id,
        taskId,
        stage: 'Submitted',
        level: 'success',
        message: `${submitResult.isDemoSubmission ? '[DEMO] ' : ''}Submitted application for ${job.title} at ${job.company} (${application.submissionConfirmation?.confirmationId}).`,
        isDemo: Boolean(job.isDemo),
      });

      await createNotification({
        userId,
        type: 'APPLICATION_SUCCESS',
        title: submitResult.isDemoSubmission
          ? 'DEMO AUTOMATIC APPLICATION SUCCESSFUL'
          : 'AUTOMATIC APPLICATION SUCCESSFUL',
        message: `Job: ${job.title} | Company: ${job.company} | Match Score: ${match.overallScore}% | Method: ${modeLabel} | Status: Submitted`,
        metadata: {
          jobId: job._id,
          applicationId: application._id,
          company: job.company,
          jobTitle: job.title,
          matchScore: match.overallScore,
          submissionMethod: application.submissionMethod,
          submissionMode: application.submissionMode,
          applicationStatus: 'Submitted',
          submissionTime: application.appliedAt,
          originalUrl: job.originalUrl,
        },
        isDemo: Boolean(job.isDemo),
      });
    }

    return { outcome: 'SUBMITTED', match, application: submitResult.application };
  }

  if (submitResult.manualRequired) {
    if (reservedSlot) {
      await AgentSettings.updateOne(
        { userId, dailyApplicationsCount: { $gt: 0 } },
        { $inc: { dailyApplicationsCount: -1 } }
      );
    }
    if (sessionBlockReason && submitResult.application) {
      submitResult.application.skipReason = sessionBlockReason;
      await submitResult.application.save();
    }
    await updateAgentStatus(userId, 'Needs Manual Submission');
    await logAgentActivity({
      userId,
      jobId: job._id,
      applicationId: application._id,
      taskId,
      stage: 'Needs Manual Submission',
      level: 'warning',
      message:
        sessionBlockReason ||
        `No authorized submission API for ${job.company}. Tailored resume & cover letter prepared for manual submission.`,
      isDemo: Boolean(job.isDemo),
    });

    const wasAlreadyManualSubmission =
      existingApp?.status === 'Needs Manual Submission' &&
      (existingApp?.missingRequiredFields?.length || 0) === 0 &&
      existingApp?.submissionMode === submitResult.application?.submissionMode &&
      Boolean(
        await Notification.exists({
          userId,
          type: 'MANUAL_SUBMISSION_REQUIRED',
          'metadata.jobId': job._id,
          'metadata.applicationStatus': 'Needs Manual Submission',
        })
      );

    if (!wasAlreadyManualSubmission) {
      await createNotification({
        userId,
        type: 'MANUAL_SUBMISSION_REQUIRED',
        title: 'APPLICATION READY – MANUAL SUBMISSION REQUIRED',
        message: sessionBlockReason
          ? `${sessionBlockReason} Prepared tailored resume and cover letter for ${job.title} at ${job.company} (${match.overallScore}% match).`
          : `Prepared tailored resume and cover letter for ${job.title} at ${job.company} (${match.overallScore}% match). Apply directly via the original job link.`,
        metadata: {
          jobId: job._id,
          applicationId: application._id,
          company: job.company,
          jobTitle: job.title,
          matchScore: match.overallScore,
          applicationStatus: 'Needs Manual Submission',
          originalUrl: job.originalUrl,
        },
        isDemo: Boolean(job.isDemo),
      });
    }

    return { outcome: 'NEEDS_MANUAL_SUBMISSION', match, application: submitResult.application };
  }

  if (reservedSlot) {
    await AgentSettings.updateOne(
      { userId, dailyApplicationsCount: { $gt: 0 } },
      { $inc: { dailyApplicationsCount: -1 } }
    );
  }
  await updateAgentStatus(userId, 'Submission Failed');
  await logAgentActivity({
    userId,
    jobId: job._id,
    applicationId: application._id,
    taskId,
    stage: 'Submission Failed',
    level: 'error',
    message: `Submission failed for ${job.title} at ${job.company}: ${submitResult.error || 'Unknown error'}`,
    isDemo: Boolean(job.isDemo),
  });

  await createNotification({
    userId,
    type: 'SUBMISSION_FAILED',
    title: 'APPLICATION SUBMISSION FAILED',
    message: `Failed submitting ${job.title} at ${job.company}: ${submitResult.error}`,
    metadata: {
      jobId: job._id,
      applicationId: application._id,
      company: job.company,
      jobTitle: job.title,
      applicationStatus: 'Failed',
      originalUrl: job.originalUrl,
    },
    isDemo: Boolean(job.isDemo),
  });

  return { outcome: 'SUBMISSION_FAILED', error: submitResult.error, match, application: submitResult.application };
}
