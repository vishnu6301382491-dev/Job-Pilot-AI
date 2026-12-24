import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'http';
import request from 'supertest';
import app from '../../server/app.js';
import { AgentSettings } from '../../server/models/AgentSettings.js';
import { AgentTask } from '../../server/models/AgentTask.js';
import { Application } from '../../server/models/Application.js';
import { Notification } from '../../server/models/Notification.js';
import { PlatformSession } from '../../server/models/PlatformSession.js';
import { enqueueTask } from '../../server/services/agent/taskQueue.js';
import { runWorkerTick } from '../../worker/index.js';
import {
  runPlatformSearchAndApply,
  submitBrowserApplicationTask,
} from '../../worker/services/playwrightJobAutomator.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Step 3 LinkedIn & Naukri Browser Automation Integration Tests', () => {
  let mockPortalServer;
  let portalBaseUrl;
  let submittedFormCount = 0;

  beforeAll(async () => {
    await connectTestDb('platform_autoapply');

    mockPortalServer = http.createServer((req, res) => {
      const urlObj = new URL(req.url, 'http://127.0.0.1');
      if (urlObj.pathname === '/login') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><title>Mock Platform Login</title></head>
            <body>
              <div class="nI-gNb-drawer"><div class="nI-gNb-menuItems">Jobs | Companies</div></div>
              <h1>Sign in to Mock Portal</h1>
              <form method="POST" action="/login">
                <input name="username" />
                <input name="password" type="password" />
                <button type="submit">Sign In</button>
              </form>
            </body>
          </html>
        `);
        return;
      }

      if (urlObj.pathname === '/jobs') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><title>LinkedIn Jobs Search Mock</title></head>
            <body>
              <div data-logged-in="true">Welcome Candidate</div>
              <div class="job-card-container"
                data-job-card="true"
                data-job-id="li-java-1"
                data-job-title="Junior Java Developer"
                data-job-company="CloudStack Mock"
                data-job-location="Hyderabad"
                data-salary-min="500000"
                data-salary-max="700000"
                data-experience-min="0"
                data-experience-max="2"
                data-skills="Java,Spring Boot,SQL"
                data-work-mode="Hybrid"
                data-apply-url="${portalBaseUrl}/jobs/li-java-1">
                <h2 data-job-title>Junior Java Developer</h2>
                <div data-job-company>CloudStack Mock</div>
                <div data-job-location>Hyderabad</div>
                <p data-job-description>Looking for a Junior Java Developer with Java, Spring Boot, SQL (0-2 years).</p>
                <a href="/jobs/li-java-1">Apply</a>
              </div>
              <div class="job-card-container"
                data-job-card="true"
                data-job-id="li-java-1b"
                data-job-title="Junior Java Developer II"
                data-job-company="CloudStack Mock"
                data-job-location="Hyderabad"
                data-salary-min="500000"
                data-salary-max="700000"
                data-experience-min="0"
                data-experience-max="2"
                data-skills="Java,Spring Boot,SQL"
                data-work-mode="Hybrid"
                data-apply-url="${portalBaseUrl}/jobs/li-java-1b">
                <h2 data-job-title>Junior Java Developer II</h2>
                <div data-job-company>CloudStack Mock</div>
                <div data-job-location>Hyderabad</div>
                <p data-job-description>Second Junior Java Developer role at CloudStack Mock.</p>
                <a href="/jobs/li-java-1b">Apply</a>
              </div>
              <div class="job-card-container"
                data-job-card="true"
                data-job-id="li-rust-2"
                data-job-title="Principal Rust Architect"
                data-job-company="DeepCore Systems"
                data-job-location="Bengaluru"
                data-salary-min="2000000"
                data-salary-max="3000000"
                data-experience-min="8"
                data-experience-max="12"
                data-skills="Rust,Kubernetes,LLVM"
                data-work-mode="Work From Office"
                data-apply-url="${portalBaseUrl}/jobs/li-rust-2">
                <h2 data-job-title>Principal Rust Architect</h2>
                <div data-job-company>DeepCore Systems</div>
                <div data-job-location>Bengaluru</div>
                <p data-job-description>Requires 8+ years experience in Rust and LLVM.</p>
                <a href="/jobs/li-rust-2">Apply</a>
              </div>
            </body>
          </html>
        `);
        return;
      }

      if (urlObj.pathname === '/jobs/li-java-1') {
        if (req.method === 'POST') {
          submittedFormCount++;
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <!DOCTYPE html>
            <html>
              <body>
                <div data-application-confirmed="true" data-confirmation-id="LI-CONF-${submittedFormCount}">
                  Application Submitted Successfully
                </div>
              </body>
            </html>
          `);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><title>Apply - Junior Java Developer</title></head>
            <body>
              <h1>Junior Java Developer at CloudStack Mock</h1>
              <form method="POST" action="/jobs/li-java-1">
                <input name="fullName" />
                <input name="email" type="email" />
                <input name="phone" type="tel" />
                <textarea name="coverLetter"></textarea>
                <button type="submit" data-submit-application="true">Submit Application</button>
              </form>
            </body>
          </html>
        `);
        return;
      }

      if (urlObj.pathname === '/captcha-gate') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><title>Security Verification - Verify you are human</title></head>
            <body>
              <div class="g-recaptcha" data-sitekey="mock-sitekey">Please verify you are human</div>
            </body>
          </html>
        `);
        return;
      }

      if (urlObj.pathname === '/career/external-form') {
        if (req.method === 'POST') {
          submittedFormCount++;
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <!DOCTYPE html>
            <html><body>
              <div data-application-confirmed="true" data-confirmation-id="EXT-CONF-${submittedFormCount}">
                Application Submitted Successfully
              </div>
            </body></html>
          `);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><title>External Career Apply</title></head>
            <body>
              <form method="POST" action="/career/external-form" enctype="multipart/form-data">
                <input name="fullName" />
                <input name="email" type="email" />
                <input name="phone" type="tel" />
                <label for="expected_ctc">Expected Annual CTC</label>
                <input id="expected_ctc" name="expected_ctc" required />
                <input type="file" name="resume" />
                <textarea name="coverLetter"></textarea>
                <button type="submit" data-submit-application="true">Submit Application</button>
              </form>
            </body>
          </html>
        `);
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    });

    await new Promise((resolve) => mockPortalServer.listen(0, '127.0.0.1', resolve));
    const port = mockPortalServer.address().port;
    portalBaseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await clearTestDb();
    submittedFormCount = 0;
  });

  afterAll(async () => {
    await new Promise((resolve) => mockPortalServer.close(resolve));
    await teardownTestDb();
  });

  async function setupCandidateAndSession(email = 'browser.user@example.com') {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Browser Candidate',
      email,
      password: 'Password123!',
    });
    const token = reg.body.token;
    const userId = reg.body.user._id;

    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: {
          fullName: 'Browser Candidate',
          email,
          phone: '+91-98888-77777',
          currentLocation: 'Hyderabad',
          preferredLocations: ['Hyderabad', 'Remote'],
        },
        education: {
          degree: 'B.Tech',
          branch: 'Computer Science',
          college: 'Tech Institute',
          graduationYear: 2025,
          scoreType: 'CGPA',
          scoreValue: 8.6,
        },
        employment: { status: 'Fresher', totalExperienceYears: 0 },
        technicalSkills: {
          languages: ['Java', 'SQL', 'Python'],
          backend: ['Spring Boot'],
        },
        additionalInfo: {
          preferredJobRoles: ['Junior Java Developer', 'Java Developer'],
          keywords: ['Java', 'Spring Boot'],
          preferredSalaryMin: 300000,
        },
      });

    // Requires ToS acceptance first
    const noTos = await request(app)
      .post('/api/integrations/platforms/linkedin/import-session')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionData: {
          cookies: [{ name: 'li_at', value: 'secret-session-cookie-value', domain: '127.0.0.1', path: '/' }],
          origins: [],
        },
        tosAccepted: false,
      });
    expect(noTos.status).toBe(400);

    const importRes = await request(app)
      .post('/api/integrations/platforms/linkedin/import-session')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionData: {
          cookies: [{ name: 'li_at', value: 'secret-session-cookie-value', domain: '127.0.0.1', path: '/' }],
          origins: [],
        },
        accountLabel: 'Dummy LinkedIn',
        portalBaseUrl,
        tosAccepted: true,
      });
    expect(importRes.status).toBe(201);
    expect(importRes.body.session.encryptedSessionData).toBeUndefined();

    // Verify encrypted at rest and redacted in GET /platforms
    const dbSession = await PlatformSession.findOne({ userId, platform: 'linkedin' }).select(
      '+encryptedSessionData'
    );
    expect(dbSession.encryptedSessionData).toBeTruthy();
    expect(dbSession.encryptedSessionData).not.toContain('secret-session-cookie-value');

    const listRes = await request(app)
      .get('/api/integrations/platforms')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(JSON.stringify(listRes.body)).not.toContain('secret-session-cookie-value');

    return { token, userId };
  }

  it('runs Playwright automation worker end-to-end against mock portal: applies to matched job and records Skipped for ineligible and company-capped jobs', async () => {
    const { token, userId } = await setupCandidateAndSession('e2e.worker@example.com');

    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ maxApplicationsPerCompany: 1 });

    await enqueueTask({
      userId,
      type: 'SEARCH_AND_APPLY_PLATFORM',
      payload: {
        platform: 'linkedin',
        options: { minDelayMs: 10, maxDelayMs: 20, headless: true },
      },
      idempotencyKey: `TEST_SEARCH_${Date.now()}`,
    });

    const tick = await runWorkerTick();
    expect(tick.status).toBe('Completed');
    expect(tick.result.outcome).toBe('COMPLETED');
    expect(submittedFormCount).toBe(1);

    const appsRes = await request(app)
      .get('/api/applications')
      .set('Authorization', `Bearer ${token}`);
    expect(appsRes.status).toBe(200);
    const apps = appsRes.body.applications;
    const submittedApp = apps.find((a) => a.status === 'Submitted');
    const skippedApps = apps.filter((a) => a.status === 'Skipped');

    expect(submittedApp).toBeTruthy();
    expect(submittedApp.submissionMode).toBe('BROWSER_AUTOMATION_CONFIRMED');
    expect(submittedApp.submissionMethod).toBe('LinkedIn Browser');
    expect(submittedApp.submissionConfirmation.confirmationId).toBe('LI-CONF-1');

    expect(skippedApps.length).toBe(2);
    expect(skippedApps.some((a) => /Per-company limit/i.test(a.skipReason))).toBe(true);
    expect(skippedApps.some((a) => !/Per-company limit/i.test(a.skipReason) && a.skipReason)).toBe(true);

    // Disconnect wipes session
    const disc = await request(app)
      .delete('/api/integrations/platforms/linkedin')
      .set('Authorization', `Bearer ${token}`);
    expect(disc.status).toBe(200);
    expect(disc.body.session.status).toBe('Disconnected');
  });

  it('supports reviewBeforeSubmit hold + approve-submit and enforces hourly rate limit', async () => {
    const { token, userId } = await setupCandidateAndSession('review.hold@example.com');

    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ reviewBeforeSubmit: true, maxApplicationsPerHour: 1 });

    const runRes = await runPlatformSearchAndApply({
      userId,
      platform: 'linkedin',
      options: { minDelayMs: 10, maxDelayMs: 20, headless: true },
    });
    expect(runRes.outcome).toBe('COMPLETED');
    expect(submittedFormCount).toBe(0);

    const pendingApp = await Application.findOne({ userId, status: 'Ready for Submission' });
    expect(pendingApp).toBeTruthy();
    expect(pendingApp.awaitingReview).toBe(true);

    const reviewNotif = await Notification.findOne({ userId, type: 'REVIEW_BEFORE_SUBMIT' });
    expect(reviewNotif).toBeTruthy();

    // User clicks Approve & Submit -> enqueues SUBMIT_BROWSER_APPLICATION -> worker executes
    const approveRes = await request(app)
      .post(`/api/applications/${pendingApp._id}/approve-submit`)
      .set('Authorization', `Bearer ${token}`);
    expect(approveRes.status).toBe(202);
    expect(approveRes.body.queued).toBe(true);

    const tick = await runWorkerTick();
    expect(tick.status).toBe('Completed');
    expect(tick.result.outcome).toBe('SUBMITTED');
    expect(submittedFormCount).toBe(1);

    // Hourly rate limit = 1 now blocks a second browser submission within the hour
    const secondJobRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer 2',
        company: 'CloudStack Two',
        location: 'Hyderabad',
        description: 'Java, Spring Boot, SQL developer.',
        originalUrl: `${portalBaseUrl}/jobs/li-java-1?v=2`,
        submissionSupport: {
          supported: true,
          method: 'linkedin_browser',
          endpointUrl: `${portalBaseUrl}/jobs/li-java-1`,
        },
        enqueueForAgent: false,
      });
    const prepSecond = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: secondJobRes.body.job._id });
    expect(prepSecond.status).toBe(201);

    await enqueueTask({
      userId,
      type: 'SUBMIT_BROWSER_APPLICATION',
      payload: {
        applicationId: String(prepSecond.body.application._id),
        options: { minDelayMs: 10, maxDelayMs: 20, headless: true },
      },
      idempotencyKey: `TEST_HOURLY_${Date.now()}`,
    });
    const hourlyTick = await runWorkerTick();
    expect(hourlyTick.result.outcome).toBe('HOURLY_LIMIT_REACHED');
  });

  it('detects CAPTCHA without bypassing, immediately pauses agent, updates PlatformSession, and emits CAPTCHA_DETECTED notification', async () => {
    const { token, userId } = await setupCandidateAndSession('captcha.stop@example.com');

    const res = await runPlatformSearchAndApply({
      userId,
      platform: 'linkedin',
      searchUrlOverride: `${portalBaseUrl}/captcha-gate`,
      options: { minDelayMs: 10, maxDelayMs: 20, headless: true },
    });

    expect(res.outcome).toBe('CAPTCHA_PAUSED');
    expect(res.captchaDetected).toBe(true);
    expect(submittedFormCount).toBe(0);

    const [settings, session, notif] = await Promise.all([
      AgentSettings.findOne({ userId }),
      PlatformSession.findOne({ userId, platform: 'linkedin' }),
      Notification.findOne({ userId, type: 'CAPTCHA_DETECTED' }),
    ]);

    expect(settings.isPaused).toBe(true);
    expect(settings.captchaPaused).toBe(true);
    expect(settings.currentStatus).toBe('CAPTCHA Paused');
    expect(session.status).toBe('CAPTCHA Paused');
    expect(notif).toBeTruthy();

    // User resumes after solving CAPTCHA manually
    const resumeRes = await request(app)
      .post('/api/agent/resume')
      .set('Authorization', `Bearer ${token}`);
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.settings.captchaPaused).toBe(false);
    expect(resumeRes.body.settings.isPaused).toBe(false);
  });

  it('auto-applies to an external career form via POST /api/applications/:id/auto-apply, captures unknown required screening questions, and submits after user answers', async () => {
    const { token, userId } = await setupCandidateAndSession('external.agent@example.com');

    const jobRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Backend Java Engineer',
        company: 'Acme Cloud Career',
        location: 'Hyderabad',
        description: 'Java Spring Boot backend role.',
        originalUrl: `${portalBaseUrl}/career/external-form`,
        sourceType: 'company_career',
        enqueueForAgent: false,
      });
    expect(jobRes.status).toBe(201);

    const prepRes = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: jobRes.body.job._id });
    expect(prepRes.status).toBe(201);
    const appId = prepRes.body.application._id;

    // 1. Trigger single-job Auto-Apply Agent -> worker extracts "Expected Annual CTC"
    const firstAuto = await request(app)
      .post(`/api/applications/${appId}/auto-apply`)
      .set('Authorization', `Bearer ${token}`)
      .send({ headless: true });
    expect(firstAuto.status).toBe(202);
    expect(firstAuto.body.queued).toBe(true);

    const firstTick = await runWorkerTick();
    expect(firstTick.status).toBe('Completed');
    expect(firstTick.result.outcome).toBe('MISSING_REQUIRED_ANSWERS');
    expect(submittedFormCount).toBe(0);

    const pausedApp = await Application.findById(appId);
    expect(pausedApp.status).toBe('Preparing');
    expect(pausedApp.missingRequiredFields).toContain('Expected Annual CTC');

    const missingNotif = await Notification.findOne({
      userId,
      type: 'APPLICATION_PREPARING',
      'metadata.applicationId': appId,
    });
    expect(missingNotif).toBeTruthy();

    // 2. Candidate fills extracted question & retries Auto-Apply -> Submitted!
    const ansRes = await request(app)
      .put(`/api/applications/${appId}/answers`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        answers: [{ fieldKey: 'expected_ctc', answer: '8 LPA' }],
      });
    expect(ansRes.status).toBe(200);
    expect(ansRes.body.application.missingRequiredFields).toEqual([]);

    const secondAuto = await request(app)
      .post(`/api/applications/${appId}/auto-apply`)
      .set('Authorization', `Bearer ${token}`)
      .send({ headless: true });
    expect(secondAuto.status).toBe(202);

    const secondTick = await runWorkerTick();
    expect(secondTick.status).toBe('Completed');
    expect(secondTick.result.outcome).toBe('SUBMITTED');
    expect(submittedFormCount).toBe(1);

    const finalApp = await Application.findById(appId);
    expect(finalApp.status).toBe('Submitted');
    expect(finalApp.submissionMethod).toBe('Browser Auto-Apply');
    expect(finalApp.submissionMode).toBe('BROWSER_AUTOMATION_CONFIRMED');
  });

  it('immediately enqueues platform search on POST /api/agent/enable and falls back .example URLs to Needs Manual Submission', async () => {
    const { token, userId } = await setupCandidateAndSession('immediate.queue@example.com');

    const enableRes = await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.queuedTasksCount).toBeGreaterThanOrEqual(1);

    // Verify placeholder .example URL safely falls back without launching failing DNS lookup
    const placeholderJob = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Sample Link Job',
        company: 'CloudBridge Tech',
        location: 'Hyderabad',
        description: 'Java role.',
        originalUrl: 'https://careers.cloudbridge.example/jobs/java-1',
        enqueueForAgent: false,
      });
    const prepPlaceholder = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: placeholderJob.body.job._id });
    const autoPlaceholder = await request(app)
      .post(`/api/applications/${prepPlaceholder.body.application._id}/auto-apply`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(autoPlaceholder.status).toBe(200);
    expect(autoPlaceholder.body.manualRequired).toBe(true);
    expect(autoPlaceholder.body.application.status).toBe('Needs Manual Submission');

    // Clean any queued task left for this user
    await enqueueTask({
      userId,
      type: 'PROCESS_JOB',
      payload: { jobId: String(placeholderJob.body.job._id) },
      idempotencyKey: `NOOP_CLEAN_${Date.now()}`,
    });
  });

  it('zero-click auto-applies eligible external jobs via PROCESS_JOB -> SUBMIT_BROWSER_APPLICATION without user click', async () => {
    const { token, userId } = await setupCandidateAndSession('zero.click@example.com');

    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tosAutomationAccepted: true,
        reviewBeforeSubmit: false,
      });

    // Clear any immediate queue tasks from setup
    await AgentTask.deleteMany({ userId });

    // Import a generic external career job with no REST API adapter (submissionSupport.supported=false)
    const imp = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'ZeroClick Systems',
        location: 'Hyderabad',
        description: 'Java, Spring Boot, SQL fresher role (0-2 years).',
        originalUrl: `${portalBaseUrl}/jobs/li-java-1`,
        submissionSupport: { supported: false, method: 'none' },
        enqueueForAgent: true,
      });
    expect(imp.status).toBe(201);

    // Tick 1: PROCESS_JOB prepares application and auto-queues SUBMIT_BROWSER_APPLICATION
    const tick1 = await runWorkerTick();
    expect(tick1.status).toBe('Completed');
    expect(tick1.result.outcome).toBe('BROWSER_AUTO_APPLY_QUEUED');

    // Tick 2: Worker automatically submits via Playwright without manual approval click
    const tick2 = await runWorkerTick();
    expect(tick2.status).toBe('Completed');
    expect(tick2.result.outcome).toBe('SUBMITTED');
    expect(submittedFormCount).toBe(1);

    const submittedApp = await Application.findOne({ userId, jobId: imp.body.job._id });
    expect(submittedApp.status).toBe('Submitted');
    expect(submittedApp.submissionMethod).toBe('Browser Auto-Apply');
    expect(submittedApp.submissionMode).toBe('BROWSER_AUTOMATION_CONFIRMED');
  });

  it('supports non-blocking interactive browser-login/start -> status -> capture validation -> cancel and cookie quick-paste import', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Session Flow User',
      email: 'session.flow@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;

    // 1. Cookie quick-paste string (li_at=...) saves encrypted LinkedIn session cleanly
    const quickImport = await request(app)
      .post('/api/integrations/platforms/linkedin/import-session')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionData: 'li_at=AQED_QUICK_PASTE_TOKEN_VALUE_123; JSESSIONID="ajax:999"',
        accountLabel: 'Quick Cookie LinkedIn',
        tosAccepted: true,
      });
    expect(quickImport.status).toBe(201);
    expect(quickImport.body.session.status).toBe('Connected');

    const statuses = await request(app)
      .get('/api/integrations/platforms')
      .set('Authorization', `Bearer ${token}`);
    const li = statuses.body.platforms.find((p) => p.platform === 'linkedin');
    expect(li.status).toBe('Connected');

    // 2. Non-blocking browser-login/start returns 202 immediately, status reports active, capture enforces login, cancel closes cleanly
    const startRes = await request(app)
      .post('/api/integrations/platforms/naukri/browser-login/start')
      .set('Authorization', `Bearer ${token}`)
      .send({
        tosAccepted: true,
        portalBaseUrl,
        headless: true,
        timeoutMs: 60000,
      });
    expect(startRes.status).toBe(202);
    expect(startRes.body.started).toBe(true);

    const statusRes = await request(app)
      .get('/api/integrations/platforms/naukri/browser-login/status')
      .set('Authorization', `Bearer ${token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.active).toBe(true);
    expect(statusRes.body.currentUrl).toContain('/login');

    const earlyCapture = await request(app)
      .post('/api/integrations/platforms/naukri/browser-login/capture')
      .set('Authorization', `Bearer ${token}`);
    expect(earlyCapture.status).toBe(400);

    const cancelRes = await request(app)
      .post('/api/integrations/platforms/naukri/browser-login/cancel')
      .set('Authorization', `Bearer ${token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.cancelled).toBe(true);
  });

  it('fails fast with 400 and falls back gracefully without retrying when LinkedIn session is disconnected', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Disconnected Session User',
      email: 'disconnected.li@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;
    const userId = reg.body.user._id;

    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: {
          fullName: 'Disconnected Session User',
          email: 'disconnected.li@example.com',
          phone: '+91-90000-00001',
        },
        education: { degree: 'B.Tech', branch: 'CS', scoreValue: 8.5, scoreType: 'CGPA' },
        employment: { status: 'Fresher', totalExperienceYears: 0 },
        technicalSkills: { languages: ['Java', 'SQL'], backend: ['Spring Boot'] },
      });

    const jobRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Software Engineer',
        company: 'Disconnected Corp',
        location: 'Hyderabad',
        description: 'Java, Spring Boot, SQL fresher role.',
        originalUrl: 'https://in.linkedin.com/jobs/view/java-software-engineer-123456',
        submissionSupport: { supported: false, method: 'none' },
        enqueueForAgent: false,
      });
    expect(jobRes.status).toBe(201);

    const prepRes = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: jobRes.body.job._id });
    expect(prepRes.status).toBe(201);
    const appId = prepRes.body.application._id;

    // 1. Direct API call fails fast with 400 instead of queueing a doomed worker task
    const autoRes = await request(app)
      .post(`/api/applications/${appId}/auto-apply`)
      .set('Authorization', `Bearer ${token}`)
      .send({ headless: true });
    expect(autoRes.status).toBe(400);
    expect(autoRes.body.error).toMatch(/LinkedIn session is not connected/i);

    const updatedApp = await Application.findById(appId);
    expect(updatedApp.status).toBe('Needs Manual Submission');
    expect(updatedApp.skipReason).toMatch(/LinkedIn session is not connected/i);

    // 2. Worker invocation also falls back gracefully without throwing/retrying
    const workerRes = await submitBrowserApplicationTask({
      userId,
      applicationId: appId,
      options: { headless: true },
    });
    expect(workerRes.outcome).toBe('NEEDS_MANUAL_SUBMISSION');
    expect(workerRes.reason).toMatch(/LinkedIn session is not connected/i);
  });

  it('queues >5 eligible jobs via POST /api/agent/run-auto-apply and reports disconnected session and search-URL skips', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Batch Apply User',
      email: 'batch.apply@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;
    const userId = reg.body.user._id;

    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: {
          fullName: 'Batch Apply User',
          email: 'batch.apply@example.com',
          phone: '+91-90000-00002',
        },
        education: { degree: 'B.Tech', branch: 'CS', scoreValue: 8.5, scoreType: 'CGPA' },
        employment: { status: 'Fresher', totalExperienceYears: 0 },
        technicalSkills: { languages: ['Java', 'SQL'], backend: ['Spring Boot'] },
      });

    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ maxApplicationsPerDay: 20, minMatchPercentage: 50, tosAutomationAccepted: true });

    // Import 7 eligible external jobs
    for (let i = 1; i <= 7; i++) {
      await request(app)
        .post('/api/jobs/import')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: `Junior Java Engineer ${i}`,
          company: `Batch Corp ${i}`,
          location: 'Hyderabad',
          description: 'Java, Spring Boot, SQL fresher role.',
          originalUrl: `${portalBaseUrl}/jobs/batch-${i}`,
          submissionSupport: { supported: false, method: 'none' },
          enqueueForAgent: false,
        });
    }

    // Import 1 disconnected LinkedIn job & 1 search listing URL job
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Engineer LI',
        company: 'LinkedIn Blocked Co',
        location: 'Hyderabad',
        description: 'Java, Spring Boot, SQL fresher role.',
        originalUrl: 'https://in.linkedin.com/jobs/view/999888777',
        submissionSupport: { supported: false, method: 'none' },
        enqueueForAgent: false,
      });

    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Search Page Listing',
        company: 'Search URL Co',
        location: 'Hyderabad',
        description: 'Java, Spring Boot, SQL fresher role.',
        originalUrl: 'https://www.linkedin.com/jobs/search/?keywords=Java',
        submissionSupport: { supported: false, method: 'none' },
        enqueueForAgent: false,
      });

    const batchRes = await request(app)
      .post('/api/agent/run-auto-apply')
      .set('Authorization', `Bearer ${token}`)
      .send({ enqueueOnly: true });

    expect(batchRes.status).toBe(202);
    expect(batchRes.body.queuedJobCount).toBe(7);
    expect(batchRes.body.blockedBySession.linkedin).toBe(1);
    expect(batchRes.body.skippedSearchUrls).toBe(1);
    expect(batchRes.body.message).toMatch(/7 Auto-Apply task/i);
    expect(batchRes.body.message).toMatch(/1 LinkedIn/i);

    await AgentTask.deleteMany({ userId });
  });

  it('isolates WAF Access Denied to the blocked platform without pausing AgentSettings globally', async () => {
    const { handleCaptchaDetected } = await import(
      '../../server/services/automation/platformSessionService.js'
    );
    const { userId } = await setupCandidateAndSession('waf.isolation@example.com');
    await AgentSettings.updateOne(
      { userId },
      { $set: { autonomousModeEnabled: true, isPaused: false, captchaPaused: false, currentStatus: 'Monitoring Jobs' } }
    );

    const res = await handleCaptchaDetected({
      userId,
      platform: 'naukri',
      url: 'https://www.naukri.com/jobs-in-india',
      reason: 'CAPTCHA / security gate detected in page title: "Access Denied"',
      pauseAgent: false,
    });
    expect(res.captchaDetected).toBe(true);
    expect(res.pauseAgent).toBe(false);

    const [nk, settings] = await Promise.all([
      PlatformSession.findOne({ userId, platform: 'naukri' }),
      AgentSettings.findOne({ userId }),
    ]);
    expect(nk.status).toBe('CAPTCHA Paused');
    expect(settings.captchaPaused).toBe(false);
    expect(settings.isPaused).toBe(false);
    expect(settings.currentStatus).toBe('Monitoring Jobs');
  });

  it('strips spaces from Gmail App Passwords and rejects invalid recipientEmail on PUT /api/auth/settings', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Gmail Trim User',
      email: 'gmail.trim@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;

    const badEmail = await request(app)
      .put('/api/auth/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ emailNotificationPrefs: { recipientEmail: 'not-an-email', digestMode: 'immediate' } });
    expect(badEmail.status).toBe(400);

    const saveRes = await request(app)
      .put('/api/auth/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        smtpConfig: {
          host: 'smtp.gmail.com',
          port: 587,
          secure: false,
          user: 'gmail.trim@example.com',
          pass: 'abcd efgh ijkl mnop',
        },
      });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.user.smtpSummary.configured).toBe(true);

    const { User } = await import('../../server/models/User.js');
    const { decryptSecret } = await import('../../server/utils/crypto.js');
    const doc = await User.findById(reg.body.user._id).select('+encryptedSmtpConfig');
    const cfg = JSON.parse(decryptSecret(doc.encryptedSmtpConfig));
    expect(cfg.pass).toBe('abcdefghijklmnop');
  });
});
