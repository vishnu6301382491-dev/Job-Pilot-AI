import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import nodemailer from 'nodemailer';
import app from '../../server/app.js';
import { Application } from '../../server/models/Application.js';
import { Job } from '../../server/models/Job.js';
import { User } from '../../server/models/User.js';
import { createNotification } from '../../server/services/notifications/notificationService.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Email Notification Delivery & Dashboard Applied Jobs List', () => {
  beforeAll(async () => {
    await connectTestDb('email_notifications');
  });

  beforeEach(async () => {
    await clearTestDb();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await teardownTestDb();
  });

  it('encrypts user SMTP config without leaking credentials, sends immediate update emails, emails Applied Jobs Summary, and returns appliedApplications on Dashboard', async () => {
    const sentEmails = [];
    const transportSpy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: vi.fn(async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { messageId: `mock-${sentEmails.length}` };
      }),
    });

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Email Alert Candidate',
      email: 'candidate.alerts@example.com',
      password: 'Password123!',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.token;
    const userId = reg.body.user._id;

    // 1. Save encrypted per-user SMTP config via PUT /api/auth/settings
    const saveRes = await request(app)
      .put('/api/auth/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        notificationPrefs: { inApp: true, browser: false, email: true },
        emailNotificationPrefs: {
          recipientEmail: 'updates.target@example.com',
          digestMode: 'immediate',
        },
        smtpConfig: {
          host: 'smtp.gmail.com',
          port: 587,
          secure: false,
          user: 'sender@gmail.com',
          pass: 'super-secret-app-password',
          from: 'JobPilot Alerts <sender@gmail.com>',
        },
      });

    expect(saveRes.status).toBe(200);
    expect(saveRes.body.user.notificationPrefs.email).toBe(true);
    expect(saveRes.body.user.smtpSummary.configured).toBe(true);
    expect(saveRes.body.user.smtpSummary.host).toBe('smtp.gmail.com');
    expect(saveRes.body.user.encryptedSmtpConfig).toBeUndefined();
    expect(JSON.stringify(saveRes.body)).not.toContain('super-secret-app-password');

    const storedUser = await User.findById(userId).select('+encryptedSmtpConfig');
    expect(storedUser.encryptedSmtpConfig).toBeTruthy();
    expect(storedUser.encryptedSmtpConfig).not.toContain('super-secret-app-password');

    // 2. Notification status endpoint reports configured user_smtp
    const statusRes = await request(app)
      .get('/api/notifications/email-status')
      .set('Authorization', `Bearer ${token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.configured).toBe(true);
    expect(statusRes.body.source).toBe('user_smtp');
    expect(statusRes.body.recipientEmail).toBe('updates.target@example.com');

    // 3. Test email endpoint dispatches using decrypted config
    const testRes = await request(app)
      .post('/api/notifications/test-email')
      .set('Authorization', `Bearer ${token}`);
    expect(testRes.status).toBe(200);
    expect(testRes.body.sent).toBe(true);
    expect(testRes.body.to).toBe('updates.target@example.com');
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].subject).toContain('Email Updates Active');

    // 4. Live createNotification automatically sends email & marks channelStatus.emailSent = true
    const notif = await createNotification({
      userId,
      type: 'APPLICATION_SUCCESS',
      title: 'AUTOMATIC APPLICATION SUCCESSFUL',
      message: 'Applied automatically to Backend Engineer at Acme Cloud.',
      metadata: {
        jobTitle: 'Backend Engineer',
        company: 'Acme Cloud',
        matchScore: 92,
        applicationStatus: 'Submitted',
        submissionMethod: 'Browser Auto-Apply',
        originalUrl: 'https://careers.acme.test/backend',
      },
    });
    expect(notif.channelStatus.emailSent).toBe(true);
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1].to).toBe('updates.target@example.com');
    expect(sentEmails[1].html).toContain('Acme Cloud');

    // 5. Create submitted application & check Dashboard appliedApplications + summary email
    const job = await Job.create({
      userId,
      title: 'Junior Java Developer',
      company: 'Acme Cloud',
      location: 'Remote',
      description: 'Java, Spring Boot',
      originalUrl: 'https://careers.acme.test/java-1',
      sourceType: 'authorized_api',
      sourceName: 'Test Board',
      fingerprint: 'email-test-job-fp-1',
    });
    await Application.create({
      userId,
      jobId: job._id,
      status: 'Submitted',
      submissionMethod: 'Browser Auto-Apply',
      submissionMode: 'BROWSER_AUTOMATION_CONFIRMED',
      submissionConfirmation: { confirmationId: 'CONF-9988' },
      idempotencyKey: `APP:${userId}:${job._id}`,
      appliedAt: new Date(),
    });

    const dashRes = await request(app)
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.appliedApplications).toHaveLength(1);
    expect(dashRes.body.appliedApplications[0].submissionConfirmation.confirmationId).toBe('CONF-9988');
    expect(dashRes.body.emailAlertStatus.configured).toBe(true);
    expect(dashRes.body.emailAlertStatus.emailEnabled).toBe(true);

    const sumRes = await request(app)
      .post('/api/notifications/send-summary-email')
      .set('Authorization', `Bearer ${token}`);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.appliedCount).toBe(1);
    expect(sentEmails).toHaveLength(3);
    expect(sentEmails[2].subject).toContain('1 Submitted');
    expect(sentEmails[2].html).toContain('CONF-9988');
    expect(transportSpy).toHaveBeenCalled();
  });

  it('returns an actionable 400 message without .env jargon when SMTP is unconfigured', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'No SMTP User',
      email: 'nosmtp@example.com',
      password: 'Password123!',
    });
    const res = await request(app)
      .post('/api/notifications/test-email')
      .set('Authorization', `Bearer ${reg.body.token}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Email SMTP is not configured/i);
    expect(res.body.error).toMatch(/16-character Gmail App Password/i);
    expect(res.body.error).not.toMatch(/EMAIL_NOTIFICATION_CONFIG/i);
  });

  it('save-and-test-email rejects EAUTH without persisting broken credentials and saves atomically on success', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Atomic SMTP User',
      email: 'atomic.smtp@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;
    const userId = reg.body.user._id;

    // 1. Failing SMTP auth (like regular Gmail password) must NOT persist encryptedSmtpConfig
    vi.spyOn(nodemailer, 'createTransport').mockReturnValueOnce({
      sendMail: vi.fn(async () => {
        const err = new Error('Invalid login: 535-5.7.8 Username and Password not accepted');
        err.code = 'EAUTH';
        err.responseCode = 535;
        throw err;
      }),
    });

    const failRes = await request(app)
      .post('/api/notifications/save-and-test-email')
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientEmail: 'atomic.smtp@example.com',
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        user: 'atomic.smtp@example.com',
        pass: 'NotAnApp1',
        mode: 'test',
      });
    expect(failRes.status).toBe(400);
    expect(failRes.body.error).toMatch(/16-character App Password/i);

    const afterFail = await User.findById(userId).select('+encryptedSmtpConfig smtpSummary notificationPrefs');
    expect(afterFail.encryptedSmtpConfig || '').toBe('');
    expect(afterFail.smtpSummary?.configured).toBe(false);
    expect(afterFail.notificationPrefs?.email).toBe(false);

    // 2. Valid SMTP delivery persists encrypted credentials atomically
    vi.spyOn(nodemailer, 'createTransport').mockReturnValueOnce({
      sendMail: vi.fn(async () => ({ messageId: 'ok-1' })),
    });

    const okRes = await request(app)
      .post('/api/notifications/save-and-test-email')
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientEmail: 'atomic.smtp@example.com',
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        user: 'atomic.smtp@example.com',
        pass: 'abcd efgh ijkl mnop',
        mode: 'test',
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.sent).toBe(true);
    expect(okRes.body.smtpSummary?.configured).toBe(true);

    const afterOk = await User.findById(userId).select('+encryptedSmtpConfig smtpSummary notificationPrefs');
    expect(afterOk.encryptedSmtpConfig).toBeTruthy();
    expect(afterOk.encryptedSmtpConfig).not.toContain('abcdefghijklmnop');
    expect(afterOk.smtpSummary?.configured).toBe(true);
    expect(afterOk.notificationPrefs?.email).toBe(true);
  });
});
