import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../server/app.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Authentication & User Isolation API', () => {
  beforeAll(async () => {
    await connectTestDb('auth');
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('registers, logs in, rejects invalid password, protects routes, and logs out', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Test Candidate',
      email: 'candidate1@example.com',
      password: 'Password123!',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeTruthy();
    expect(reg.body.user.email).toBe('candidate1@example.com');
    expect(reg.body.user.passwordHash).toBeUndefined();

    // Duplicate registration rejected
    const dup = await request(app).post('/api/auth/register').send({
      name: 'Test Candidate',
      email: 'candidate1@example.com',
      password: 'Password123!',
    });
    expect(dup.status).toBe(409);

    // Invalid password rejected
    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'candidate1@example.com',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);

    // Valid login
    const goodLogin = await request(app).post('/api/auth/login').send({
      email: 'candidate1@example.com',
      password: 'Password123!',
    });
    expect(goodLogin.status).toBe(200);
    const token = goodLogin.body.token;

    // Protected route without token -> 401
    const unauth = await request(app).get('/api/profile');
    expect(unauth.status).toBe(401);

    // Protected route with token -> 200
    const authed = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(authed.status).toBe(200);
    expect(authed.body.user.email).toBe('candidate1@example.com');

    // Logout
    const logout = await request(app).post('/api/auth/logout');
    expect(logout.status).toBe(200);
  });

  it('enforces strict user-specific data isolation across accounts', async () => {
    const userA = await request(app).post('/api/auth/register').send({
      name: 'User A',
      email: 'usera@example.com',
      password: 'Password123!',
    });
    const userB = await request(app).post('/api/auth/register').send({
      name: 'User B',
      email: 'userb@example.com',
      password: 'Password123!',
    });

    const jobRes = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${userA.body.token}`)
      .send({
        title: 'Private Java Role',
        company: 'SecretCorp',
        description: 'Java, SQL, Spring Boot required for 0-2 years experience.',
        originalUrl: 'https://example.com/private-java',
      });
    expect(jobRes.status).toBe(201);

    const userBJobs = await request(app)
      .get('/api/jobs')
      .set('Authorization', `Bearer ${userB.body.token}`);
    expect(userBJobs.status).toBe(200);
    expect(userBJobs.body.jobs).toHaveLength(0);

    const userBGetAJob = await request(app)
      .get(`/api/jobs/${jobRes.body.job._id}`)
      .set('Authorization', `Bearer ${userB.body.token}`);
    expect(userBGetAJob.status).toBe(404);
  });

  it('supports forgot-password, reset-password, and permanent account deletion', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Reset User',
      email: 'reset.user@example.com',
      password: 'OldPassword123!',
    });
    expect(reg.status).toBe(201);

    const forgot = await request(app).post('/api/auth/forgot-password').send({
      email: 'reset.user@example.com',
    });
    expect(forgot.status).toBe(200);
    expect(forgot.body.devResetToken).toBeTruthy();

    const reset = await request(app).post('/api/auth/reset-password').send({
      token: forgot.body.devResetToken,
      newPassword: 'NewPassword456!',
    });
    expect(reset.status).toBe(200);

    const loginNew = await request(app).post('/api/auth/login').send({
      email: 'reset.user@example.com',
      password: 'NewPassword456!',
    });
    expect(loginNew.status).toBe(200);

    const del = await request(app)
      .delete('/api/auth/account')
      .set('Authorization', `Bearer ${loginNew.body.token}`);
    expect(del.status).toBe(200);

    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginNew.body.token}`);
    expect(meAfter.status).toBe(401);
  });
});
