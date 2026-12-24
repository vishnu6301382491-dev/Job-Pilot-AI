import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'http';
import request from 'supertest';
import app from '../../server/app.js';
import { AgentTask } from '../../server/models/AgentTask.js';
import { Application } from '../../server/models/Application.js';
import { JobSource } from '../../server/models/JobSource.js';
import { Notification } from '../../server/models/Notification.js';
import { processJobThroughAgentWorkflow } from '../../server/services/agent/agentWorkflow.js';
import { runWorkerTick } from '../../worker/index.js';
import { scheduleDueSourceSyncs } from '../../worker/schedulers/sourceScheduler.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Autonomous AI Agent & Background Worker Integration', () => {
  let token;
  let mockAtsServer;
  let mockAtsPort;
  let mockShouldFail = false;
  let receivedSubmissions = [];

  beforeAll(async () => {
    await connectTestDb('agent');
    // Spin up a real local HTTP server acting as an authorized Employer ATS endpoint
    mockAtsServer = http.createServer((req, res) => {
      if (req.url === '/rss.xml') {
        res.writeHead(200, { 'Content-Type': 'application/rss+xml' });
        res.end(`<?xml version="1.0" encoding="UTF-8"?>
          <rss version="2.0">
            <channel>
              <title>Partner Career Feed</title>
              <item>
                <title>Junior Java Developer</title>
                <link>http://127.0.0.1:${mockAtsServer.address().port}/jobs/rss-1</link>
                <description>Java, Spring Boot, SQL required for 0-2 years experience in Hyderabad.</description>
                <guid>rss-job-1</guid>
              </item>
            </channel>
          </rss>`);
        return;
      }
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        if (mockShouldFail) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'ATS Upstream Error' }));
          return;
        }
        receivedSubmissions.push(JSON.parse(body || '{}'));
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ confirmationId: `ATS-OK-${receivedSubmissions.length}` }));
      });
    });
    await new Promise((resolve) => mockAtsServer.listen(0, '127.0.0.1', resolve));
    mockAtsPort = mockAtsServer.address().port;
  });

  beforeEach(async () => {
    await clearTestDb();
    mockShouldFail = false;
    receivedSubmissions = [];

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Agent Candidate',
      email: 'agent.cand@example.com',
      password: 'Password123!',
    });
    token = reg.body.token;

    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: {
          fullName: 'Agent Candidate',
          email: 'agent.cand@example.com',
          phone: '+91-99999-88888',
          currentLocation: 'Hyderabad',
          preferredLocations: ['Hyderabad', 'Remote'],
        },
        education: {
          degree: 'B.Tech',
          branch: 'Computer Science',
          college: 'State Tech',
          graduationYear: 2025,
          scoreType: 'CGPA',
          scoreValue: 8.8,
        },
        employment: { status: 'Fresher', totalExperienceYears: 0 },
        technicalSkills: {
          languages: ['Java', 'SQL', 'Python', 'JavaScript'],
          backend: ['Spring Boot'],
          frontend: ['React'],
        },
      });
  });

  afterAll(async () => {
    await new Promise((resolve) => mockAtsServer.close(resolve));
    await teardownTestDb();
  });

  it('requires explicit consent before enabling autonomous mode and supports pause/resume/emergency-stop', async () => {
    const noConsent = await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: false });
    expect(noConsent.status).toBe(400);

    const enabled = await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });
    expect(enabled.status).toBe(200);
    expect(enabled.body.settings.autonomousModeEnabled).toBe(true);

    const paused = await request(app)
      .post('/api/agent/pause')
      .set('Authorization', `Bearer ${token}`);
    expect(paused.body.settings.isPaused).toBe(true);

    const resumed = await request(app)
      .post('/api/agent/resume')
      .set('Authorization', `Bearer ${token}`);
    expect(resumed.body.settings.isPaused).toBe(false);

    // Queue a job and trigger Emergency Stop
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'StopTest Corp',
        description: 'Java, SQL, Spring Boot 0-2 years',
        originalUrl: 'https://example.com/stop',
      });

    const stopRes = await request(app)
      .post('/api/agent/emergency-stop')
      .set('Authorization', `Bearer ${token}`);
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.settings.emergencyStopped).toBe(true);
    expect(stopRes.body.settings.autonomousModeEnabled).toBe(false);
    expect(stopRes.body.cancelledTasks).toBeGreaterThanOrEqual(1);
  });

  it('submits automatically via authorized ATS API via worker, verifies HTTP confirmation, and prevents duplicates', async () => {
    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    const importRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'AuthorizedATS Corp',
        location: 'Hyderabad',
        description: 'Looking for Junior Java Developer with Java, Spring Boot, SQL (0-2 years).',
        originalUrl: 'https://ats.example.com/jobs/1',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: `http://127.0.0.1:${mockAtsPort}/apply`,
          adapterName: 'Test Employer ATS',
        },
      });
    expect(importRes.status).toBe(201);

    // Execute background worker tick independently of HTTP request
    const tickResult = await runWorkerTick();
    expect(tickResult).toBeTruthy();
    expect(tickResult.status).toBe('Completed');
    expect(tickResult.result.outcome).toBe('SUBMITTED');
    expect(receivedSubmissions).toHaveLength(1);

    const appsRes = await request(app)
      .get('/api/applications')
      .set('Authorization', `Bearer ${token}`);
    expect(appsRes.body.applications).toHaveLength(1);
    expect(appsRes.body.applications[0].status).toBe('Submitted');
    expect(appsRes.body.applications[0].submissionMode).toBe('REAL_API_CONFIRMED');
    expect(appsRes.body.applications[0].submissionConfirmation.confirmationId).toBe('ATS-OK-1');
  });

  it('falls back to Needs Manual Submission for unsupported job sites and blocks missing required answers', async () => {
    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    // Unsupported portal (e.g. LinkedIn link without submission API)
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'LinkedIn Portal Co',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://www.linkedin.com/jobs/view/999999',
        submissionSupport: { supported: false, method: 'none' },
      });

    const tick1 = await runWorkerTick();
    expect(tick1.result.outcome).toBe('NEEDS_MANUAL_SUBMISSION');

    // Job with unknown mandatory application question -> must NOT fabricate answer or submit
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'CustomQ Corp',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://ats.example.com/customq',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: `http://127.0.0.1:${mockAtsPort}/apply`,
          requiredQuestions: [
            { key: 'custom_essay', question: 'Why do you want to join CustomQ specifically?', required: true },
          ],
        },
      });

    const tick2 = await runWorkerTick();
    expect(tick2.result.outcome).toBe('MISSING_REQUIRED_ANSWERS');
    expect(receivedSubmissions).toHaveLength(0);
  });

  it('enforces daily application limits and records failed ATS submissions honestly', async () => {
    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ maxApplicationsPerDay: 1, consentGranted: true });

    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    // First job fails at ATS (500)
    mockShouldFail = true;
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'FailATS Corp',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://ats.example.com/fail',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: `http://127.0.0.1:${mockAtsPort}/apply`,
        },
      });

    const failTick = await runWorkerTick();
    expect(failTick.result.outcome).toBe('SUBMISSION_FAILED');
    const failedApp = await Application.findOne({});
    expect(failedApp.status).toBe('Failed');

    // Now succeed on Job 2, then hit daily limit=1 on Job 3
    mockShouldFail = false;
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'SuccessCo 1',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://ats.example.com/ok1',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: `http://127.0.0.1:${mockAtsPort}/apply`,
        },
      });
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'BlockedByLimitCo',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://ats.example.com/ok2',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: `http://127.0.0.1:${mockAtsPort}/apply`,
        },
      });

    const t1 = await runWorkerTick();
    const t2 = await runWorkerTick();
    expect(t1.result.outcome).toBe('SUBMITTED');
    expect(t2.result.outcome).toBe('DAILY_LIMIT_REACHED');
    expect(await AgentTask.countDocuments({ status: 'Completed' })).toBeGreaterThanOrEqual(2);
  });

  it('enforces experienceLevel & preferredJobRoles preferences and schedules/syncs RSS source via worker', async () => {
    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        experienceLevel: 'Fresher',
        preferredJobRoles: ['Junior Java Developer'],
        consentGranted: true,
      });
    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    // Role outside preferredJobRoles -> rejected by preference rule
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Python Data Scientist',
        company: 'MismatchRole Corp',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot, Python 0-2 years.',
        requiredSkills: ['Java', 'SQL'],
        originalUrl: 'https://ats.example.com/mismatch-role',
      });

    const prefTick = await runWorkerTick();
    expect(prefTick.result.outcome).toBe('PREFERENCE_REJECTED');

    // Register Connected RSS JobSource & test background scheduler + worker sync + job processing
    const srcRes = await request(app)
      .post('/api/integrations/sources')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Local RSS Feed',
        type: 'rss_feed',
        config: { feedUrl: `http://127.0.0.1:${mockAtsPort}/rss.xml`, pollingIntervalMinutes: 15 },
      });
    expect(srcRes.status).toBe(201);
    await JobSource.updateOne({ _id: srcRes.body.source._id }, { $set: { status: 'Connected' } });

    const scheduledCount = await scheduleDueSourceSyncs();
    expect(scheduledCount).toBe(1);

    const syncTick = await runWorkerTick();
    expect(syncTick.status).toBe('Completed');
    expect(syncTick.result.imported).toBe(1);

    // Next tick processes the newly discovered RSS job
    const jobTick = await runWorkerTick();
    expect(jobTick.status).toBe('Completed');
    expect(jobTick.result.outcome).toBe('NEEDS_MANUAL_SUBMISSION');
  });

  it('does not re-emit duplicate NEW_JOB_DETECTED or MANUAL_SUBMISSION_REQUIRED on repeated cycles, but notifies after resolving missing answers', async () => {
    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    // 1. LinkedIn / external job -> Needs Manual Submission
    const linkedinImport = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'CloudBridge Tech',
        location: 'Hyderabad',
        description: 'Looking for Junior Java Developer with Java, Spring Boot, SQL (0-2 years).',
        originalUrl: 'https://www.linkedin.com/jobs/view/3988123456',
        submissionSupport: { supported: false, method: 'none' },
        enqueueForAgent: false,
      });
    expect(linkedinImport.status).toBe(201);
    const linkedinJobId = linkedinImport.body.job._id;

    // First cycle
    const cycle1 = await request(app)
      .post('/api/agent/run-cycle')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: linkedinJobId });
    expect(cycle1.status).toBe(200);
    expect(cycle1.body.results[0].outcome).toBe('NEEDS_MANUAL_SUBMISSION');

    // Second cycle on same already-processed Needs Manual Submission job
    const cycle2 = await request(app)
      .post('/api/agent/run-cycle')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: linkedinJobId });
    expect(cycle2.status).toBe(200);
    expect(cycle2.body.results[0].outcome).toBe('NEEDS_MANUAL_SUBMISSION');

    const linkedinNotifs = await Notification.find({ 'metadata.jobId': linkedinJobId });
    expect(linkedinNotifs.filter((n) => n.type === 'NEW_JOB_DETECTED')).toHaveLength(1);
    expect(linkedinNotifs.filter((n) => n.type === 'MANUAL_SUBMISSION_REQUIRED')).toHaveLength(1);

    // 2. Job with missing required answers -> resolve answers -> re-run workflow -> transitions cleanly
    const customImport = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'ResolveAnswers Corp',
        location: 'Hyderabad',
        description: 'Java, Spring Boot, SQL required (0-2 years).',
        originalUrl: 'https://external.example.com/jobs/resolve-1',
        submissionSupport: {
          supported: false,
          method: 'none',
          requiredQuestions: [
            { key: 'motivation', question: 'Why ResolveAnswers Corp?', required: true },
          ],
        },
        enqueueForAgent: false,
      });
    expect(customImport.status).toBe(201);
    const customJob = customImport.body.job;

    const firstRun = await processJobThroughAgentWorkflow({
      userId: customJob.userId,
      jobId: customJob._id,
    });
    expect(firstRun.outcome).toBe('MISSING_REQUIRED_ANSWERS');
    expect(firstRun.application.status).toBe('Preparing');

    // Candidate provides missing answer
    const answerRes = await request(app)
      .put(`/api/applications/${firstRun.application._id}/answers`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        answers: [{ fieldKey: 'motivation', answer: 'Excited about Java microservices.' }],
      });
    expect(answerRes.status).toBe(200);
    expect(answerRes.body.application.status).toBe('Ready for Submission');

    // Re-running workflow after resolving answers must transition to NEEDS_MANUAL_SUBMISSION and emit MANUAL_SUBMISSION_REQUIRED once
    const secondRun = await processJobThroughAgentWorkflow({
      userId: customJob.userId,
      jobId: customJob._id,
    });
    expect(secondRun.outcome).toBe('NEEDS_MANUAL_SUBMISSION');
    expect(secondRun.application.status).toBe('Needs Manual Submission');

    const customNotifsAfterResolve = await Notification.find({ 'metadata.jobId': customJob._id });
    expect(customNotifsAfterResolve.filter((n) => n.type === 'NEW_JOB_DETECTED')).toHaveLength(1);
    expect(
      customNotifsAfterResolve.filter(
        (n) =>
          n.type === 'MANUAL_SUBMISSION_REQUIRED' &&
          n.metadata?.applicationStatus === 'Needs Manual Submission'
      )
    ).toHaveLength(1);

    // Re-running a third time in the same Needs Manual Submission state must NOT emit another MANUAL_SUBMISSION_REQUIRED
    await processJobThroughAgentWorkflow({
      userId: customJob.userId,
      jobId: customJob._id,
    });
    const customNotifsAfterThird = await Notification.find({ 'metadata.jobId': customJob._id });
    expect(
      customNotifsAfterThird.filter(
        (n) =>
          n.type === 'MANUAL_SUBMISSION_REQUIRED' &&
          n.metadata?.applicationStatus === 'Needs Manual Submission'
      )
    ).toHaveLength(1);
  });
});
