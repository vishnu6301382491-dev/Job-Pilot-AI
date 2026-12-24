import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../server/app.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Complete Demo Mode End-to-End Workflow', () => {
  beforeAll(async () => {
    await connectTestDb('demo_e2e');
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('logs in as Demo Guest, seeds 20 jobs, and executes the Demo Technologies Junior Java Developer autonomous workflow', async () => {
    const loginRes = await request(app).post('/api/auth/demo-login');
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.demoMode).toBe(true);
    const token = loginRes.body.token;

    // Verify 20 sample jobs were seeded with both Eligible and Not Eligible examples
    const jobsRes = await request(app)
      .get('/api/jobs')
      .set('Authorization', `Bearer ${token}`);
    expect(jobsRes.status).toBe(200);
    expect(jobsRes.body.jobs.length).toBeGreaterThanOrEqual(20);
    const hasEligible = jobsRes.body.jobs.some((j) => j.match?.eligibilityStatus === 'Eligible');
    const hasNotEligible = jobsRes.body.jobs.some(
      (j) => j.match?.eligibilityStatus === 'Not Eligible'
    );
    expect(hasEligible).toBe(true);
    expect(hasNotEligible).toBe(true);

    // Run full required demo scenario
    const demoRun = await request(app)
      .post('/api/demo/run-full-workflow')
      .set('Authorization', `Bearer ${token}`);
    expect(demoRun.status).toBe(200);

    const sc = demoRun.body.scenario;
    expect(sc.job.title).toBe('Junior Java Developer');
    expect(sc.job.company).toBe('Demo Technologies');
    expect(sc.match.overallScore).toBeGreaterThanOrEqual(85);
    expect(sc.match.eligibilityStatus).toBe('Eligible');
    expect(sc.outcome).toBe('SUBMITTED');
    expect(sc.application.status).toBe('Submitted');
    expect(sc.application.submissionMode).toBe('DEMO_SUBMISSION');
    expect(sc.application.submissionConfirmation.confirmationId).toMatch(/^DEMO-CONF-/);
    const answerKeys = (sc.application.preparedAnswers || []).map((a) => a.fieldKey);
    expect(new Set(answerKeys).size).toBe(answerKeys.length);

    // Verify notification generated and tracker updated
    const [notifRes, appsRes] = await Promise.all([
      request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/applications').set('Authorization', `Bearer ${token}`),
    ]);
    expect(notifRes.body.notifications.length).toBeGreaterThanOrEqual(2);
    expect(
      notifRes.body.notifications.some((n) => n.type === 'APPLICATION_SUCCESS')
    ).toBe(true);
    expect(appsRes.body.applications.some((a) => a.status === 'Submitted')).toBe(true);
  });
});
