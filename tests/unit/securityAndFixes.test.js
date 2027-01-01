import { describe, it, expect, vi } from 'vitest';
import fs from 'fs/promises';
import http from 'http';
import os from 'os';
import path from 'path';
import { validateProductionSecrets, env } from '../../server/config/env.js';
import {
  validateExternalUrlSync,
  assertSafeExternalUrl,
  safeFetch,
} from '../../server/utils/urlValidator.js';
import { verifyResumeMagicBytes } from '../../server/middleware/upload.js';
import { safeExternalHref, deriveJobFromUrl } from '../../client/src/utils/urlUtils.js';
import { normalizeApiOrigin, validateCustomApiOrigin } from '../../client/src/utils/envUtils.js';
import { parseAllowedOrigins } from '../../server/app.js';
import { getAuthCookieOptions } from '../../server/routes/authRoutes.js';
import { Integration } from '../../server/models/Integration.js';
import { fetchLinkedInAlertsFromGmail } from '../../server/services/job-sources/gmailOAuthService.js';
import { encryptSecret, decryptSecret } from '../../server/utils/crypto.js';
import { AppError, errorHandler } from '../../server/middleware/errorHandler.js';
import {
  connectPlatformViaBrowser,
  PLATFORM_CONFIGS,
  sessionHasValidAuthCookie,
} from '../../server/services/automation/platformSessionService.js';
import {
  buildPlatformSearchTargets,
  buildPlatformSearchUrl,
} from '../../worker/services/playwrightJobAutomator.js';
import { fetchJobsFromAuthorizedApi } from '../../server/services/job-sources/authorizedApiAdapter.js';
import { checkUserPreferences } from '../../server/services/agent/agentWorkflow.js';
import { sendTestEmailForUser } from '../../server/services/notifications/notificationService.js';
import { User } from '../../server/models/User.js';
import nodemailer from 'nodemailer';
import { AgentSettings } from '../../server/models/AgentSettings.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Step 2 Security & Validation Unit Tests', () => {
  it('enforces strong non-placeholder JWT_SECRET and TOKEN_ENCRYPTION_KEY in production', () => {
    expect(() =>
      validateProductionSecrets({
        NODE_ENV: 'production',
        JWT_SECRET: '',
        TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      })
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateProductionSecrets({
        NODE_ENV: 'production',
        JWT_SECRET: 'change-this-to-a-long-random-secret-at-least-32-chars',
        TOKEN_ENCRYPTION_KEY: 'b'.repeat(64),
      })
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateProductionSecrets({
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-unique-production-jwt-secret-key-2026',
        TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      })
    ).toThrow(/TOKEN_ENCRYPTION_KEY/);

    expect(
      validateProductionSecrets({
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-unique-production-jwt-secret-key-2026',
        TOKEN_ENCRYPTION_KEY: 'f1e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabbccddeeff01',
      })
    ).toBe(true);

    // Dev/test fallbacks permitted when NODE_ENV !== 'production'
    expect(validateProductionSecrets({ NODE_ENV: 'development' })).toBe(true);
  });

  it('blocks SSRF private/metadata/loopback IPs appropriately', async () => {
    expect(() => validateExternalUrlSync('javascript:alert(1)')).toThrow();
    expect(() => validateExternalUrlSync('file:///etc/passwd')).toThrow();
    expect(() => validateExternalUrlSync('http://169.254.169.254/latest/meta-data/')).toThrow();
    expect(() => validateExternalUrlSync('http://10.0.0.5/internal')).toThrow();
    expect(() => validateExternalUrlSync('http://172.16.0.1/admin')).toThrow();
    expect(() => validateExternalUrlSync('http://192.168.1.1/router')).toThrow();
    expect(() => validateExternalUrlSync('http://0.0.0.0:5000')).toThrow();

    // Loopback blocked in production, allowed in dev/test
    expect(() =>
      validateExternalUrlSync('http://127.0.0.1:5001/apply', { nodeEnv: 'production' })
    ).toThrow();
    expect(() =>
      validateExternalUrlSync('http://localhost:5001/apply', { nodeEnv: 'production' })
    ).toThrow();
    expect(
      validateExternalUrlSync('http://127.0.0.1:5001/apply', { nodeEnv: 'test' })
    ).toBe('http://127.0.0.1:5001/apply');

    await expect(
      assertSafeExternalUrl('https://jobs.example.com/123', { resolveDns: false })
    ).resolves.toBe('https://jobs.example.com/123');
  });

  it('sanitizes frontend external hrefs and derives clean job/company metadata from URLs', () => {
    expect(safeExternalHref('https://www.linkedin.com/jobs/view/123')).toBe(
      'https://www.linkedin.com/jobs/view/123'
    );
    expect(safeExternalHref('http://127.0.0.1:5001/test')).toBe('http://127.0.0.1:5001/test');
    expect(safeExternalHref('javascript:alert(1)')).toBe('#');
    expect(safeExternalHref('data:text/html,<script>alert(1)</script>')).toBe('#');
    expect(safeExternalHref('')).toBe('#');

    expect(deriveJobFromUrl('https://careers.linearflow.example/jobs/fullstack-1796447939071')).toEqual({
      title: 'Fullstack',
      company: 'Linearflow',
    });
    expect(deriveJobFromUrl('https://www.linkedin.com/jobs/view/3988123456')).toEqual({
      title: 'Software Engineer',
      company: 'Linkedin',
    });
    expect(deriveJobFromUrl('https://boards.greenhouse.io/acme/jobs/654321')).toEqual({
      title: 'Software Engineer',
      company: 'Acme',
    });
    expect(
      deriveJobFromUrl('https://jobs.lever.co/stripe/a1b2c3d4-e5f6-7890-1234-567890abcdef')
    ).toEqual({
      title: 'Software Engineer',
      company: 'Stripe',
    });
  });

  it('rejects disguised executable/binary files via magic bytes', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jp-magic-'));
    try {
      const fakePdf = path.join(tmpDir, 'fake.pdf');
      await fs.writeFile(fakePdf, Buffer.from('MZ\x90\x00fake-exe-payload'));
      await expect(verifyResumeMagicBytes(fakePdf, 'fake.pdf')).rejects.toThrow(/%PDF-/);

      const fakeDocx = path.join(tmpDir, 'fake.docx');
      await fs.writeFile(fakeDocx, Buffer.from('MZ\x90\x00fake-docx-payload'));
      await expect(verifyResumeMagicBytes(fakeDocx, 'fake.docx')).rejects.toThrow(/PK/);

      const fakeTxt = path.join(tmpDir, 'fake.txt');
      await fs.writeFile(fakeTxt, Buffer.from('MZ\x90\x00\x00\x00'));
      await expect(verifyResumeMagicBytes(fakeTxt, 'fake.txt')).rejects.toThrow();

      const validTxt = path.join(tmpDir, 'valid.txt');
      await fs.writeFile(validTxt, Buffer.from('Aarav Sharma\nJava Developer\nB.Tech CS', 'utf8'));
      await expect(verifyResumeMagicBytes(validTxt, 'valid.txt')).resolves.toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('blocks SSRF HTTP redirects targeting private/metadata IPs via safeFetch', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      await expect(safeFetch(`http://127.0.0.1:${port}/redirect`)).rejects.toThrow(
        /Private, link-local, or metadata/i
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('refreshes expired Gmail OAuth access tokens via refresh_token and retries on 401', async () => {
    await connectTestDb('gmail_refresh_unit');
    await clearTestDb();

    const origClientId = env.GOOGLE_CLIENT_ID;
    const origClientSecret = env.GOOGLE_CLIENT_SECRET;
    const origFetch = global.fetch;

    try {
      env.GOOGLE_CLIENT_ID = 'test-client-id';
      env.GOOGLE_CLIENT_SECRET = 'test-client-secret';

      const userId = '64f000000000000000000001';
      await Integration.create({
        userId,
        provider: 'gmail_oauth',
        displayName: 'Gmail OAuth (Read-Only)',
        status: 'Connected',
        encryptedTokens: encryptSecret({
          access_token: 'expired-access-token',
          refresh_token: 'valid-refresh-token',
        }),
        tokenExpiresAt: new Date(Date.now() - 60000),
      });

      const fetchMock = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('oauth2.googleapis.com/token')) {
          return new Response(
            JSON.stringify({
              access_token: 'fresh-access-token',
              expires_in: 3600,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('gmail.googleapis.com/gmail/v1/users/me/messages?')) {
          return new Response(JSON.stringify({ messages: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('Not found', { status: 404 });
      });
      global.fetch = fetchMock;

      const jobs = await fetchLinkedInAlertsFromGmail(userId);
      expect(jobs).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      const updated = await Integration.findOne({ userId, provider: 'gmail_oauth' }).select(
        '+encryptedTokens'
      );
      const decrypted = JSON.parse(decryptSecret(updated.encryptedTokens));
      expect(decrypted.access_token).toBe('fresh-access-token');
      expect(decrypted.refresh_token).toBe('valid-refresh-token');

      // Also verify 401 triggers forced refresh and retry even when tokenExpiresAt is in the future
      let msgCalls = 0;
      global.fetch = vi.fn(async (url, init) => {
        const u = String(url);
        if (u.includes('gmail.googleapis.com/gmail/v1/users/me/messages?')) {
          msgCalls++;
          if (msgCalls === 1) {
            return new Response('Unauthorized', { status: 401 });
          }
          expect(init?.headers?.Authorization).toBe('Bearer rotated-after-401');
          return new Response(JSON.stringify({ messages: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (u.includes('oauth2.googleapis.com/token')) {
          return new Response(
            JSON.stringify({
              access_token: 'rotated-after-401',
              expires_in: 3600,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Not found', { status: 404 });
      });

      const jobsAfter401 = await fetchLinkedInAlertsFromGmail(userId);
      expect(jobsAfter401).toEqual([]);
      expect(msgCalls).toBe(2);
    } finally {
      env.GOOGLE_CLIENT_ID = origClientId;
      env.GOOGLE_CLIENT_SECRET = origClientSecret;
      global.fetch = origFetch;
      await teardownTestDb();
    }
  });

  it('exposes actionable AppError messages while masking raw 500s, and handles browser-login errors cleanly', async () => {
    const resMock = () => {
      const r = { statusCode: 200, body: null };
      r.status = (code) => {
        r.statusCode = code;
        return r;
      };
      r.json = (payload) => {
        r.body = payload;
        return r;
      };
      return r;
    };

    const reqMock = { originalUrl: '/api/integrations/platforms/linkedin/connect-browser', method: 'POST' };

    const appRes = resMock();
    errorHandler(
      new AppError('Could not reach LinkedIn login page.', 502, ['ERR_CONNECTION_TIMED_OUT']),
      reqMock,
      appRes,
      () => {}
    );
    expect(appRes.statusCode).toBe(502);
    expect(appRes.body).toEqual({
      error: 'Could not reach LinkedIn login page.',
      details: ['ERR_CONNECTION_TIMED_OUT'],
    });

    const rawRes = resMock();
    errorHandler(new Error('Sensitive internal stack detail'), reqMock, rawRes, () => {});
    expect(rawRes.statusCode).toBe(500);
    expect(rawRes.body).toEqual({ error: 'Internal server error' });

    await connectTestDb('browser_login_errors');
    await clearTestDb();
    const origEncKey = env.TOKEN_ENCRYPTION_KEY;
    try {
      const userId = '64f000000000000000000099';
      await AgentSettings.create({ userId, tosAutomationAccepted: true });

      env.TOKEN_ENCRYPTION_KEY = '';
      await expect(
        connectPlatformViaBrowser({ userId, platform: 'linkedin', tosAccepted: true })
      ).rejects.toThrow(/TOKEN_ENCRYPTION_KEY/i);
    } finally {
      env.TOKEN_ENCRYPTION_KEY = origEncKey;
      await teardownTestDb();
    }
  });

  it('builds LinkedIn/Naukri 24h freshness search URLs, multi-role targets, and valid Naukri login URL', () => {
    expect(PLATFORM_CONFIGS.naukri.loginUrl).toBe('https://www.naukri.com/nlogin/login');

    const settings = {
      postedWithinHours: 24,
      preferredJobRoles: ['Junior Java Developer', 'Full Stack Developer', 'Software Engineer'],
      preferredLocations: ['Hyderabad', 'Bengaluru', 'Remote'],
      keywords: [],
    };
    const profile = { personalInfo: { preferredLocations: ['Hyderabad'] }, additionalInfo: {} };

    const li24 = new URL(buildPlatformSearchUrl('linkedin', settings, profile, '', 'Junior Java Developer', 'Hyderabad'));
    expect(li24.searchParams.get('f_TPR')).toBe('r86400');
    expect(li24.searchParams.get('f_AL')).toBe('true');
    expect(li24.searchParams.get('keywords')).toBe('Junior Java Developer');
    expect(li24.searchParams.get('location')).toBe('Hyderabad');

    const liFresher = new URL(
      buildPlatformSearchUrl('linkedin', { ...settings, experienceLevel: 'Fresher' }, profile, '', 'Java Developer', 'Hyderabad')
    );
    expect(liFresher.searchParams.get('f_E')).toBe('1,2');

    const nkFresher = new URL(
      buildPlatformSearchUrl('naukri', { ...settings, experienceLevel: 'Fresher' }, profile, '', 'Java Developer', 'Hyderabad')
    );
    expect(nkFresher.searchParams.get('experience')).toBe('0');

    const nk24 = new URL(buildPlatformSearchUrl('naukri', settings, profile, '', 'Junior Java Developer', 'Bengaluru'));
    expect(nk24.searchParams.get('jobAge')).toBe('1');
    expect(nk24.searchParams.get('k')).toBe('Junior Java Developer');
    expect(nk24.searchParams.get('l')).toBe('Bengaluru');

    const liAny = new URL(buildPlatformSearchUrl('linkedin', { ...settings, postedWithinHours: 0 }, profile));
    expect(liAny.searchParams.get('f_TPR')).toBeNull();

    const targets = buildPlatformSearchTargets('linkedin', settings, profile);
    expect(targets.length).toBeGreaterThanOrEqual(3);
    expect(targets[0]).toContain('keywords=Junior+Java+Developer');
    expect(targets[1]).toContain('keywords=Full+Stack+Developer');
    expect(targets[2]).toContain('keywords=Software+Engineer');
  });

  it('rejects guest-only Naukri cookies even when verifiedPlatformLogin is stamped', () => {
    const guestState = encryptSecret(
      JSON.stringify({
        verifiedPlatformLogin: 'naukri',
        cookies: [
          { name: 'ak_bmsc', value: 'bot-cookie', domain: '.naukri.com', path: '/' },
          { name: 'bm_sv', value: 'bot-sv', domain: '.naukri.com', path: '/' },
          { name: '_t_ds', value: 'tracking', domain: '.naukri.com', path: '/' },
          { name: 'J', value: 'guest', domain: '.naukri.com', path: '/' },
        ],
        origins: [],
      })
    );
    expect(sessionHasValidAuthCookie('naukri', guestState)).toBe(false);

    const authState = encryptSecret(
      JSON.stringify({
        cookies: [{ name: 'nauk_at', value: 'real-session-token', domain: '.naukri.com', path: '/' }],
        origins: [],
      })
    );
    expect(sessionHasValidAuthCookie('naukri', authState)).toBe(true);
  });

  it('normalizes Remotive, Lever, and Greenhouse payloads in authorizedApiAdapter with fallback descriptions', async () => {
    const origFetch = global.fetch;
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({
        jobs: [
          {
            id: 'gh-1',
            title: 'Software Engineer',
            absolute_url: 'https://boards.greenhouse.io/acme/jobs/1',
            location: { name: 'Remote' },
          },
          {
            id: 'lv-1',
            text: 'Backend Developer',
            company_name: 'CRED',
            applyUrl: 'https://jobs.lever.co/cred/1/apply',
            categories: { location: 'Bengaluru' },
            descriptionPlain: 'Java & Spring Boot backend engineering.',
          },
        ],
      }),
    }));
    try {
      const list = await fetchJobsFromAuthorizedApi('https://boards-api.greenhouse.io/v1/boards/acme/jobs', 'Acme ATS');
      expect(list).toHaveLength(2);
      expect(list[0].originalUrl).toBe('https://boards.greenhouse.io/acme/jobs/1');
      expect(list[0].location).toBe('Remote');
      expect(list[0].description).toMatch(/Software Engineer at Acme ATS/i);
      expect(list[1].title).toBe('Backend Developer');
      expect(list[1].company).toBe('CRED');
      expect(list[1].location).toBe('Bengaluru');
    } finally {
      global.fetch = origFetch;
    }
  });

  it('matches city aliases like Bangalore and Bengaluru in checkUserPreferences', () => {
    const res = checkUserPreferences(
      { preferredLocations: ['Hyderabad', 'Bengaluru'], preferredJobRoles: ['Software Engineer'] },
      {
        title: 'Software Engineer',
        location: 'Bangalore, India',
        workMode: 'Hybrid',
        employmentType: 'Full-time',
        experienceMin: 0,
        experienceMax: 2,
      }
    );
    expect(res.ok).toBe(true);
  });

  it('translates SMTP EAUTH/535 and ETIMEDOUT errors into actionable AppErrors', async () => {
    await connectTestDb('smtp_friendly_errors');
    await clearTestDb();
    const createSpy = vi.spyOn(nodemailer, 'createTransport');
    try {
      const user = await User.create({
        name: 'SMTP Error User',
        email: 'smtp.err@example.com',
        passwordHash: 'hash',
        encryptedSmtpConfig: encryptSecret(
          JSON.stringify({
            host: 'smtp.gmail.com',
            port: 587,
            secure: false,
            user: 'smtp.err@example.com',
            pass: 'abcdefghijklmnop',
          })
        ),
        notificationPrefs: { inApp: true, browser: false, email: true },
      });

      createSpy.mockReturnValueOnce({
        sendMail: vi.fn().mockRejectedValue(Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 })),
      });
      await expect(sendTestEmailForUser(user._id)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringMatching(/16-character App Password/i),
      });

      createSpy.mockReturnValueOnce({
        sendMail: vi.fn().mockRejectedValue(Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' })),
      });
      await expect(sendTestEmailForUser(user._id)).rejects.toMatchObject({
        statusCode: 502,
        message: expect.stringMatching(/Could not connect to SMTP server/i),
      });
    } finally {
      createSpy.mockRestore();
      await teardownTestDb();
    }
  });

  it('normalizes VITE_API_URL origins, strips trailing slashes in CORS origins, and sets cross-origin auth cookie options', () => {
    expect(normalizeApiOrigin('')).toBe('');
    expect(normalizeApiOrigin('  https://api.example.com/  ')).toBe('https://api.example.com');
    expect(normalizeApiOrigin('https://api.example.com/api')).toBe('https://api.example.com');
    expect(normalizeApiOrigin('https://api.example.com/api///')).toBe('https://api.example.com');

    expect(validateCustomApiOrigin('https://jobpilot-ai-api.onrender.com/api/')).toEqual({
      valid: true,
      origin: 'https://jobpilot-ai-api.onrender.com',
      error: '',
    });
    expect(validateCustomApiOrigin('http://localhost:5001/').valid).toBe(true);
    expect(validateCustomApiOrigin('http://insecure.example.com').valid).toBe(false);
    expect(validateCustomApiOrigin('javascript:alert(1)').valid).toBe(false);
    expect(validateCustomApiOrigin('https://user:pass@api.example.com').valid).toBe(false);

    const origins = parseAllowedOrigins(
      'https://vishnu6301382491-dev.github.io/Job-Pilot-AI/, https://app.example.com/'
    );
    expect(origins).toContain('https://vishnu6301382491-dev.github.io');
    expect(origins).toContain('https://app.example.com');
    expect(origins).toContain('http://localhost:5173');

    // Cross-origin production HTTPS uses SameSite=None; Secure
    expect(
      getAuthCookieOptions({
        NODE_ENV: 'production',
        API_BASE_URL: 'https://jobpilot-api.onrender.com',
        CLIENT_URL: 'https://vishnu6301382491-dev.github.io',
        COOKIE_SAME_SITE: '',
      })
    ).toEqual({ httpOnly: true, sameSite: 'none', secure: true });

    // Local development uses SameSite=Lax; secure=false
    expect(
      getAuthCookieOptions({
        NODE_ENV: 'development',
        API_BASE_URL: 'http://localhost:5001',
        CLIENT_URL: 'http://localhost:5173',
        COOKIE_SAME_SITE: '',
      })
    ).toEqual({ httpOnly: true, sameSite: 'lax', secure: false });

    // Explicit override respected
    expect(
      getAuthCookieOptions({
        NODE_ENV: 'production',
        API_BASE_URL: 'https://jobpilot-api.onrender.com',
        CLIENT_URL: 'https://vishnu6301382491-dev.github.io',
        COOKIE_SAME_SITE: 'strict',
      })
    ).toEqual({ httpOnly: true, sameSite: 'strict', secure: true });
  });
});
