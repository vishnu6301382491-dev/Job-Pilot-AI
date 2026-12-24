import bcrypt from 'bcryptjs';
import {
  User,
  CandidateProfile,
  Resume,
  Job,
  JobSource,
  JobMatch,
  Application,
  Notification,
  Integration,
  AgentSettings,
  AgentTask,
  AgentActivity,
  ApplicationLog,
  DemoSession,
} from '../../models/index.js';
import { parseResumeText } from '../resume/resumeParser.js';
import { analyzeResume } from '../resume/resumeAnalyzer.js';
import { importJobForUser } from '../jobs/jobImportService.js';
import { aiProvider } from '../ai/aiProvider.js';
import { processJobThroughAgentWorkflow } from '../agent/agentWorkflow.js';
import {
  DEMO_ACCOUNT_EMAIL,
  getDemoJobsList,
  getDemoProfileData,
  getDemoRecruiterScenarioJob,
  getDemoResumesData,
} from './demoData.js';

export async function ensureDemoUser() {
  let user = await User.findOne({ email: DEMO_ACCOUNT_EMAIL });
  if (!user) {
    const passwordHash = await bcrypt.hash('DemoPass123!', 10);
    user = await User.create({
      name: 'Aarav Sharma (Demo)',
      email: DEMO_ACCOUNT_EMAIL,
      passwordHash,
      role: 'demo',
      isDemo: true,
      onboardingCompleted: true,
    });
  }
  return user;
}

export async function seedDemoDataForUser(userId, { resetExisting = false } = {}) {
  if (resetExisting) {
    await Promise.all([
      CandidateProfile.deleteMany({ userId }),
      Resume.deleteMany({ userId }),
      Job.deleteMany({ userId }),
      JobSource.deleteMany({ userId }),
      JobMatch.deleteMany({ userId }),
      Application.deleteMany({ userId }),
      Notification.deleteMany({ userId }),
      Integration.deleteMany({ userId }),
      AgentSettings.deleteMany({ userId }),
      AgentTask.deleteMany({ userId }),
      AgentActivity.deleteMany({ userId }),
      ApplicationLog.deleteMany({ userId }),
    ]);
  }

  const user = await User.findById(userId);
  const profilePayload = getDemoProfileData(user?.email || DEMO_ACCOUNT_EMAIL);

  const profile = await CandidateProfile.findOneAndUpdate(
    { userId },
    { $set: profilePayload },
    { upsert: true, new: true }
  );

  // Seed resumes if none exist
  const existingResumeCount = await Resume.countDocuments({ userId });
  if (existingResumeCount === 0) {
    const demoResumes = getDemoResumesData();
    for (const r of demoResumes) {
      const parsedData = parseResumeText(r.rawText);
      const analysis = analyzeResume({
        parsedData,
        rawText: r.rawText,
        targetRoleSkills: ['Java', 'Spring Boot', 'SQL', 'React', 'REST APIs'],
      });
      await Resume.create({
        userId,
        ...r,
        parsedData,
        analysis,
      });
    }
  }

  // Seed default AgentSettings
  const settings = await AgentSettings.findOneAndUpdate(
    { userId },
    {
      $setOnInsert: {
        userId,
        autonomousModeEnabled: false,
        isPaused: false,
        emergencyStopped: false,
        consentGranted: false,
        minMatchPercentage: 75,
        maxApplicationsPerDay: 10,
        maxApplicationsPerCompany: 2,
        preferredJobRoles: profilePayload.additionalInfo.preferredJobRoles,
        preferredLocations: ['Hyderabad', 'Bengaluru', 'Pune', 'Remote'],
        minSalary: 400000,
        experienceLevel: 'Fresher',
        employmentTypes: ['Full-time', 'Internship'],
        excludedCompanies: [],
        excludedIndustries: [],
        resumePreference: 'tailored_per_job',
        preferredWorkMode: ['Remote', 'Hybrid', 'Work From Office'],
        currentStatus: 'Idle',
        isDemo: true,
      },
    },
    { upsert: true, new: true }
  );

  // Seed realistic JobSources & Integrations (no fake connected OAuth!)
  const integrationCount = await Integration.countDocuments({ userId });
  if (integrationCount === 0) {
    await Integration.insertMany([
      {
        userId,
        provider: 'linkedin_alert_import',
        displayName: 'LinkedIn Job Alert Email Import',
        status: 'Authorization Required',
        scopes: ['Read-only job alert email import (manual paste or Gmail OAuth)'],
        config: { note: 'Does not store LinkedIn credentials or scrape LinkedIn.' },
        isDemo: true,
      },
      {
        userId,
        provider: 'gmail_oauth',
        displayName: 'Gmail OAuth (Read-Only)',
        status: process.env.GOOGLE_CLIENT_ID ? 'Authorization Required' : 'Integration Unavailable',
        scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
        lastSyncError: process.env.GOOGLE_CLIENT_ID
          ? ''
          : 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not configured in environment.',
        isDemo: true,
      },
      {
        userId,
        provider: 'authorized_job_api',
        displayName: 'Authorized Job APIs (Demo Sandbox)',
        status: 'Connected',
        scopes: ['jobs:read'],
        lastSyncAt: new Date(),
        importedJobCount: 20,
        isDemo: true,
      },
      {
        userId,
        provider: 'company_career',
        displayName: 'Company Career Integrations',
        status: 'Disconnected',
        scopes: ['careers:feed'],
        isDemo: true,
      },
      {
        userId,
        provider: 'rss_feed',
        displayName: 'RSS Job Feeds',
        status: 'Disconnected',
        scopes: ['rss:read'],
        isDemo: true,
      },
      {
        userId,
        provider: 'manual_import',
        displayName: 'Manual Job Import',
        status: 'Connected',
        scopes: ['manual:import'],
        lastSyncAt: new Date(),
        isDemo: true,
      },
      {
        userId,
        provider: 'employer_ats',
        displayName: 'Employer ATS Integrations (Demo Sandbox)',
        status: 'Connected',
        scopes: ['applications:submit (demo_sandbox)'],
        lastSyncAt: new Date(),
        isDemo: true,
      },
    ]);
  }

  const sourceCount = await JobSource.countDocuments({ userId });
  if (sourceCount === 0) {
    await JobSource.insertMany([
      {
        userId,
        name: 'Demo Authorized Job Feed',
        type: 'authorized_api',
        status: 'Connected',
        enabled: true,
        permissions: ['jobs:read', 'demo_simulation'],
        lastSyncAt: new Date(),
        importedCount: 20,
        isDemo: true,
      },
      {
        userId,
        name: 'LinkedIn Job Alert Import',
        type: 'linkedin_email_alert',
        status: 'Authorization Required',
        enabled: false,
        permissions: ['gmail.readonly (when authorized)'],
        isDemo: true,
      },
      {
        userId,
        name: 'Manual LinkedIn / Career Import',
        type: 'manual_import',
        status: 'Connected',
        enabled: true,
        permissions: ['manual:import'],
        lastSyncAt: new Date(),
        isDemo: true,
      },
    ]);
  }

  // Seed 20 sample jobs & compute AI matches for them
  const demoJobs = getDemoJobsList();
  const defaultResume = await Resume.findOne({ userId, isTailored: false }).sort({ isDefault: -1 });
  let importedNow = 0;

  for (const jobPayload of demoJobs) {
    const { created, job } = await importJobForUser(userId, jobPayload, { isDemo: true });
    if (created) importedNow++;

    const existingMatch = await JobMatch.findOne({ userId, jobId: job._id });
    if (!existingMatch) {
      const matchData = aiProvider.matchCandidateToJob({
        profile,
        resume: defaultResume,
        job,
      });
      await JobMatch.create({
        userId,
        jobId: job._id,
        ...matchData,
      });
    }
  }

  await DemoSession.findOneAndUpdate(
    { userId },
    {
      $set: {
        active: true,
        seededAt: new Date(),
        ...(resetExisting ? { lastResetAt: new Date() } : {}),
      },
    },
    { upsert: true, new: true }
  );

  return {
    profile,
    settings,
    jobsSeeded: demoJobs.length,
    newlyImported: importedNow,
  };
}

export async function runRequiredDemoScenario(userId) {
  await seedDemoDataForUser(userId, { resetExisting: false });

  // Enable Demo Autonomous Mode + grant consent
  await AgentSettings.findOneAndUpdate(
    { userId },
    {
      $set: {
        autonomousModeEnabled: true,
        isPaused: false,
        emergencyStopped: false,
        consentGranted: true,
        consentGrantedAt: new Date(),
        currentStatus: 'Monitoring Jobs',
      },
    },
    { upsert: true, new: true }
  );

  // Simulate new recruiter job notification arriving
  const scenarioJobPayload = getDemoRecruiterScenarioJob();
  const { job } = await importJobForUser(userId, scenarioJobPayload, { isDemo: true });

  // Execute the complete autonomous workflow
  const workflowResult = await processJobThroughAgentWorkflow({
    userId,
    jobId: job._id,
    forceAuto: false,
  });

  await DemoSession.findOneAndUpdate(
    { userId },
    {
      $inc: { scenarioRuns: 1 },
      $set: {
        lastScenarioResult: {
          jobId: String(job._id),
          title: job.title,
          company: job.company,
          outcome: workflowResult.outcome,
          matchScore: workflowResult.match?.overallScore,
          eligibility: workflowResult.match?.eligibilityStatus,
          applicationStatus: workflowResult.application?.status,
          submissionMode: workflowResult.application?.submissionMode,
          confirmationId: workflowResult.application?.submissionConfirmation?.confirmationId,
          ranAt: new Date(),
        },
      },
    },
    { upsert: true }
  );

  return {
    job,
    ...workflowResult,
  };
}
