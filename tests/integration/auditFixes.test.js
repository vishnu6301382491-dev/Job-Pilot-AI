import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import request from 'supertest';
import app from '../../server/app.js';
import { env } from '../../server/config/env.js';
import { AgentSettings } from '../../server/models/AgentSettings.js';
import { CandidateProfile } from '../../server/models/CandidateProfile.js';
import { Notification } from '../../server/models/Notification.js';
import { RevokedToken } from '../../server/models/RevokedToken.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Step 2 Audit Fixes Integration Tests', () => {
  beforeAll(async () => {
    await connectTestDb('audit_fixes');
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  async function registerRealUser(email = 'real.user@example.com') {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Real User',
      email,
      password: 'Password123!',
    });
    return res.body;
  }

  it('revokes JWT jti on logout and enforces short-lived SSE stream tickets', async () => {
    const { token } = await registerRealUser();

    const meBefore = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meBefore.status).toBe(200);

    // Issue short-lived SSE ticket
    const ticketRes = await request(app)
      .post('/api/notifications/stream-token')
      .set('Authorization', `Bearer ${token}`);
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.body.ticket).toBeTruthy();

    // SSE ticket must NOT work on regular API endpoints
    const ticketOnProfile = await request(app)
      .get('/api/profile')
      .set('Authorization', `Bearer ${ticketRes.body.ticket}`);
    expect(ticketOnProfile.status).toBe(401);

    // Long-lived login token must NOT be accepted in ?token= query param on /stream
    const queryTokenReject = await request(app).get(
      `/api/notifications/stream?token=${encodeURIComponent(token)}`
    );
    expect(queryTokenReject.status).toBe(401);

    // Logout revokes the token jti
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);
    expect(await RevokedToken.countDocuments()).toBe(1);

    // Revoked JWT is rejected on protected routes
    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meAfter.status).toBe(401);
  });

  it('blocks non-demo users from destructive/seed demo endpoints with 403 while keeping Demo user working', async () => {
    const { token: realToken } = await registerRealUser('non.demo@example.com');

    for (const endpoint of [
      '/api/demo/reset',
      '/api/demo/load-sample',
      '/api/demo/simulate-job',
      '/api/demo/run-full-workflow',
    ]) {
      const res = await request(app)
        .post(endpoint)
        .set('Authorization', `Bearer ${realToken}`);
      expect(res.status).toBe(403);
    }

    const demoLogin = await request(app).post('/api/auth/demo-login');
    expect(demoLogin.status).toBe(200);
    const demoReset = await request(app)
      .post('/api/demo/reset')
      .set('Authorization', `Bearer ${demoLogin.body.token}`);
    expect(demoReset.status).toBe(200);
  });

  it('rejects private/metadata SSRF URLs on job import and unlinks magic-byte-invalid uploads & deleted user files', async () => {
    const { token } = await registerRealUser('files.ssrf@example.com');

    const ssrfJob = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'SSRF Test Role',
        company: 'MetaCorp',
        description: 'Testing SSRF rejection for private metadata endpoints.',
        originalUrl: 'http://169.254.169.254/latest/meta-data/',
      });
    expect(ssrfJob.status).toBe(400);

    // Upload disguised EXE as .pdf -> rejected 400 and unlinked
    const beforeFiles = new Set(await fs.readdir(env.UPLOAD_DIR).catch(() => []));
    const fakePdfRes = await request(app)
      .post('/api/resumes/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('resume', Buffer.from('MZ\x90\x00fake-executable'), {
        filename: 'malware.pdf',
        contentType: 'application/pdf',
      });
    expect(fakePdfRes.status).toBe(400);
    const afterFakeFiles = new Set(await fs.readdir(env.UPLOAD_DIR).catch(() => []));
    expect(afterFakeFiles.size).toBe(beforeFiles.size);

    // Upload valid .txt resume -> exists on disk -> delete account -> physical file unlinked
    const validUpload = await request(app)
      .post('/api/resumes/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach(
        'resume',
        Buffer.from('Real User\nB.Tech Computer Science\nSkills: Java, Spring Boot, SQL, React'),
        { filename: 'resume.txt', contentType: 'text/plain' }
      );
    expect(validUpload.status).toBe(201);
    const uploadedPath = validUpload.body.resume.filePath;
    await expect(fs.stat(uploadedPath)).resolves.toBeTruthy();

    const delRes = await request(app)
      .delete('/api/auth/account')
      .set('Authorization', `Bearer ${token}`);
    expect(delRes.status).toBe(200);
    await expect(fs.stat(uploadedPath)).rejects.toThrow();
  });

  it('validates Profile & AgentSettings with Zod and syncs overlapping preferences', async () => {
    const { token, user } = await registerRealUser('zod.sync@example.com');

    const badProfile = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        education: { scoreValue: 500 },
      });
    expect(badProfile.status).toBe(400);

    const badSettings = await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        minMatchPercentage: 150,
      });
    expect(badSettings.status).toBe(400);

    const goodProfile = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: { preferredLocations: ['Bengaluru', 'Remote'] },
        additionalInfo: {
          preferredJobRoles: ['Java Developer'],
          keywords: ['Java', 'Spring Boot'],
          preferredSalaryMin: 600000,
          workMode: ['Remote'],
        },
      });
    expect(goodProfile.status).toBe(200);

    const syncedSettings = await AgentSettings.findOne({ userId: user._id });
    expect(syncedSettings.preferredLocations).toEqual(['Bengaluru', 'Remote']);
    expect(syncedSettings.preferredJobRoles).toEqual(['Java Developer']);
    expect(syncedSettings.keywords).toEqual(['Java', 'Spring Boot']);
    expect(syncedSettings.minSalary).toBe(600000);

    const updateSettings = await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        keywords: ['Kotlin', 'Java'],
        minSalary: 750000,
      });
    expect(updateSettings.status).toBe(200);
    const syncedProfile = await CandidateProfile.findOne({ userId: user._id });
    expect(syncedProfile.additionalInfo.keywords).toEqual(['Kotlin', 'Java']);
    expect(syncedProfile.additionalInfo.preferredSalaryMin).toBe(750000);
  });

  it('enforces Emergency Stop and daily counter on manual /api/applications/submit', async () => {
    const { token } = await registerRealUser('manual.stop@example.com');

    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: { fullName: 'Manual User', email: 'manual.stop@example.com', phone: '9999999999' },
        education: { degree: 'B.Tech', branch: 'CS', graduationYear: 2025 },
        technicalSkills: { languages: ['Java', 'SQL', 'Spring Boot'] },
      });

    const jobRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer',
        company: 'Demoish ATS Co',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://jobs.example.com/1',
        submissionSupport: {
          supported: true,
          method: 'demo_simulation',
        },
        enqueueForAgent: false,
      });

    const prepRes = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: jobRes.body.job._id });
    expect(prepRes.status).toBe(201);

    await request(app)
      .post('/api/agent/emergency-stop')
      .set('Authorization', `Bearer ${token}`);

    const blockedSubmit = await request(app)
      .post('/api/applications/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ applicationId: prepRes.body.application._id });
    expect(blockedSubmit.status).toBe(400);
    expect(blockedSubmit.body.error).toMatch(/Emergency Stop/i);

    await request(app)
      .post('/api/agent/resume')
      .set('Authorization', `Bearer ${token}`);
    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ maxApplicationsPerDay: 1 });

    const okSubmit = await request(app)
      .post('/api/applications/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ applicationId: prepRes.body.application._id });
    expect(okSubmit.status).toBe(200);
    expect(okSubmit.body.submitted).toBe(true);

    // Second job should hit daily limit 1 on manual submit
    const job2 = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Developer 2',
        company: 'Second Co',
        description: 'Java, SQL, Spring Boot 0-2 years.',
        originalUrl: 'https://jobs.example.com/2',
        submissionSupport: { supported: true, method: 'demo_simulation' },
        enqueueForAgent: false,
      });
    const prep2 = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: job2.body.job._id });
    const limitSubmit = await request(app)
      .post('/api/applications/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ applicationId: prep2.body.application._id });
    expect(limitSubmit.status).toBe(429);
  });

  it('bridges worker-inserted Notification and AgentSettings updates to live SSE stream via ?ticket=', async () => {
    const { token, user } = await registerRealUser('sse.bridge@example.com');

    const ticketRes = await request(app)
      .post('/api/notifications/stream-token')
      .set('Authorization', `Bearer ${token}`);
    expect(ticketRes.status).toBe(200);
    const ticket = ticketRes.body.ticket;

    // Even if a stale/revoked cookie is sent, ?ticket= takes precedence on /stream
    const badTicketWithCookie = await request(app)
      .get('/api/notifications/stream?ticket=invalid-ticket')
      .set('Cookie', [`jobpilot_token=${token}`]);
    expect(badTicketWithCookie.status).toBe(401);

    const server = app.listen(0);
    const port = server.address().port;
    const ac = new AbortController();

    try {
      const sseRes = await fetch(
        `http://127.0.0.1:${port}/api/notifications/stream?ticket=${encodeURIComponent(ticket)}`,
        { signal: ac.signal }
      );
      expect(sseRes.status).toBe(200);

      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      // Wait briefly for initial connected event and bridge timer startup
      await new Promise((r) => setTimeout(r, 200));

      // Simulate separate worker OS process inserting directly into MongoDB
      await Notification.create({
        userId: user._id,
        type: 'SYSTEM',
        title: 'WORKER_BRIDGE_PING',
        message: 'Cross-process notification test',
      });
      await AgentSettings.findOneAndUpdate(
        { userId: user._id },
        { $set: { currentStatus: 'Monitoring Jobs', autonomousModeEnabled: true } },
        { upsert: true }
      );

      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const { value, done } = await Promise.race([
          reader.read(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('SSE read timeout')), 5000)),
        ]);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (buffer.includes('WORKER_BRIDGE_PING') && buffer.includes('Monitoring Jobs')) {
          break;
        }
      }

      expect(buffer).toContain('event: connected');
      expect(buffer).toContain('event: notification');
      expect(buffer).toContain('WORKER_BRIDGE_PING');
      expect(buffer).toContain('event: agent_status');
      expect(buffer).toContain('Monitoring Jobs');
    } finally {
      ac.abort();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('rejects NoSQL jobId operators, invalid numeric filters/ports, unknown test suites, non-array answers, malformed JSON, and honors DEMO_MODE', async () => {
    const { token } = await registerRealUser('hardening.check@example.com');

    // NoSQL operator injection rejected on /jobs/analyze and /agent/run-cycle
    const analyzeInject = await request(app)
      .post('/api/jobs/analyze')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: { $ne: null } });
    expect(analyzeInject.status).toBe(400);

    const cycleInject = await request(app)
      .post('/api/agent/run-cycle')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: { $ne: null } });
    expect(cycleInject.status).toBe(400);

    // Invalid numeric query params rejected cleanly instead of CastError
    const badMinSalary = await request(app)
      .get('/api/jobs?minSalary=abc')
      .set('Authorization', `Bearer ${token}`);
    expect(badMinSalary.status).toBe(400);
    expect(badMinSalary.body.error).toMatch(/minSalary/i);

    const badExp = await request(app)
      .get('/api/jobs?experienceMax=-2')
      .set('Authorization', `Bearer ${token}`);
    expect(badExp.status).toBe(400);

    // Import two jobs and verify sort + totalInDb + truncated metadata
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Zeta Role',
        company: 'Zeta Corp',
        description: 'Java backend engineer.',
        originalUrl: 'https://jobs.example.com/zeta',
        enqueueForAgent: false,
      });
    const alphaJobRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Alpha Role',
        company: 'Alpha Corp',
        description: 'React frontend engineer.',
        originalUrl: 'https://jobs.example.com/alpha',
        enqueueForAgent: false,
      });

    const sortedCompany = await request(app)
      .get('/api/jobs?sort=company&limit=1')
      .set('Authorization', `Bearer ${token}`);
    expect(sortedCompany.status).toBe(200);
    expect(sortedCompany.body.jobs).toHaveLength(1);
    expect(sortedCompany.body.jobs[0].company).toBe('Alpha Corp');
    expect(sortedCompany.body.totalInDb).toBe(2);
    expect(sortedCompany.body.truncated).toBe(true);

    // Invalid SMTP port (0 and 999999) rejected with 400
    for (const badPort of [0, 999999]) {
      const smtpRes = await request(app)
        .put('/api/auth/settings')
        .set('Authorization', `Bearer ${token}`)
        .send({
          smtpConfig: {
            host: 'smtp.gmail.com',
            port: badPort,
            secure: false,
            user: 'test@example.com',
            pass: 'abcdefghijklmnop',
          },
        });
      expect(smtpRes.status).toBe(400);
      expect(smtpRes.body.error).toMatch(/port/i);
    }

    // Non-array answers on PUT /api/applications/:id/answers does not throw 500
    const prep = await request(app)
      .post('/api/applications/prepare')
      .set('Authorization', `Bearer ${token}`)
      .send({ jobId: alphaJobRes.body.job._id });
    expect(prep.status).toBe(201);
    const badAnswers = await request(app)
      .put(`/api/applications/${prep.body.application._id}/answers`)
      .set('Authorization', `Bearer ${token}`)
      .send({ answers: 'not-an-array' });
    expect(badAnswers.status).toBe(200);

    // Unknown test suite rejected with 400
    const badSuite = await request(app)
      .post('/api/tests/run')
      .set('Authorization', `Bearer ${token}`)
      .send({ suite: '__nonexistent__' });
    expect(badSuite.status).toBe(400);
    expect(badSuite.body.error).toMatch(/Unknown test suite/i);

    // Malformed JSON payload returns 400 Invalid JSON request payload
    const badJson = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": broken}');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error).toMatch(/Invalid JSON/i);

    // DEMO_MODE=false blocks POST /api/auth/demo-login with 403
    const origDemoMode = env.DEMO_MODE;
    try {
      env.DEMO_MODE = false;
      const blockedDemo = await request(app).post('/api/auth/demo-login');
      expect(blockedDemo.status).toBe(403);
    } finally {
      env.DEMO_MODE = origDemoMode;
    }
  });
});
