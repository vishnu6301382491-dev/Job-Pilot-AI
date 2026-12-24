import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  isLoopbackRequest,
  shouldSkipRateLimit,
  apiLimiter,
  authLimiter,
} from '../../server/middleware/rateLimiter.js';

describe('Rate Limiter Middleware', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    for (const key of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      authLimiter.resetKey(key);
      apiLimiter.resetKey(key);
    }
  });

  it('detects IPv4 and IPv6 loopback addresses accurately', () => {
    expect(isLoopbackRequest({ ip: '127.0.0.1' })).toBe(true);
    expect(isLoopbackRequest({ ip: '127.0.1.1' })).toBe(true);
    expect(isLoopbackRequest({ ip: '::1' })).toBe(true);
    expect(isLoopbackRequest({ ip: '0:0:0:0:0:0:0:1' })).toBe(true);
    expect(isLoopbackRequest({ ip: '::ffff:127.0.0.1' })).toBe(true);
    expect(isLoopbackRequest({ socket: { remoteAddress: '127.0.0.1' } })).toBe(true);

    expect(isLoopbackRequest({ ip: '192.168.1.10' })).toBe(false);
    expect(isLoopbackRequest({ ip: '203.0.113.5' })).toBe(false);
    expect(isLoopbackRequest({ ip: '127.0.0.1.evil' })).toBe(false);
    expect(isLoopbackRequest({ ip: '127.999.0.1' })).toBe(false);
    expect(isLoopbackRequest({ ip: '::ffff:127.999.0.1' })).toBe(false);
    expect(isLoopbackRequest({})).toBe(false);
    expect(isLoopbackRequest(null)).toBe(false);
  });

  it('enforces strict rate limiting in production and skips only loopback in non-production', () => {
    process.env.NODE_ENV = 'production';
    expect(shouldSkipRateLimit({ ip: '127.0.0.1' })).toBe(false);
    expect(shouldSkipRateLimit({ ip: '::1' })).toBe(false);
    expect(shouldSkipRateLimit({ ip: '203.0.113.5' })).toBe(false);

    process.env.NODE_ENV = 'development';
    expect(shouldSkipRateLimit({ ip: '127.0.0.1' })).toBe(true);
    expect(shouldSkipRateLimit({ ip: '::1' })).toBe(true);
    expect(shouldSkipRateLimit({ ip: '::ffff:127.0.0.1' })).toBe(true);
    expect(shouldSkipRateLimit({ ip: '203.0.113.5' })).toBe(false);

    delete process.env.NODE_ENV;
    expect(shouldSkipRateLimit({ ip: '127.0.0.1' })).toBe(true);
    expect(shouldSkipRateLimit({ ip: '203.0.113.5' })).toBe(false);

    process.env.NODE_ENV = 'test';
    expect(shouldSkipRateLimit({ ip: '203.0.113.5' })).toBe(true);
  });

  it('allows >40 loopback requests on authLimiter in development while enforcing 429 in production', async () => {
    const app = express();
    app.post('/limited', authLimiter, (_req, res) => res.json({ ok: true }));

    process.env.NODE_ENV = 'development';
    for (let i = 0; i < 45; i++) {
      const res = await request(app).post('/limited');
      expect(res.status).toBe(200);
    }

    process.env.NODE_ENV = 'production';
    let hit429At = -1;
    for (let i = 1; i <= 45; i++) {
      const res = await request(app).post('/limited');
      if (res.status === 429) {
        hit429At = i;
        expect(res.body.error).toMatch(/Too many authentication attempts/i);
        break;
      }
    }
    expect(hit429At).toBe(41);
  });

  it('allows >600 loopback requests on apiLimiter in development while enforcing 600 limit in production', async () => {
    const app = express();
    app.get('/api/ping', apiLimiter, (_req, res) => res.json({ ok: true }));

    process.env.NODE_ENV = 'development';
    for (let i = 0; i < 605; i++) {
      const res = await request(app).get('/api/ping');
      expect(res.status).toBe(200);
    }

    process.env.NODE_ENV = 'production';
    let hit429At = -1;
    for (let i = 1; i <= 605; i++) {
      const res = await request(app).get('/api/ping');
      if (res.status === 429) {
        hit429At = i;
        expect(res.body.error).toMatch(/Too many requests, please try again later\./i);
        break;
      }
    }
    expect(hit429At).toBe(601);
  });
});
