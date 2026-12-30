import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'fs/promises';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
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
  RevokedToken,
  PlatformSession,
} from '../models/index.js';
import { extractRequestAuthToken, requireAuth, signJwt } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { decryptSecret, encryptSecret, hashToken } from '../utils/crypto.js';
import { ensureDemoUser, seedDemoDataForUser } from '../services/demo/demoService.js';

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(6).max(128),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(6).max(128),
});

function getOriginOrEmpty(urlStr) {
  try {
    return new URL(String(urlStr || '').trim()).origin;
  } catch {
    return '';
  }
}

export function getAuthCookieOptions(envSource = env) {
  const isProd = envSource.NODE_ENV === 'production';
  const apiOrigin = getOriginOrEmpty(envSource.API_BASE_URL);
  const clientOrigins = String(envSource.CLIENT_URL || '')
    .split(',')
    .map((o) => getOriginOrEmpty(o))
    .filter(Boolean);
  const isCrossOriginProd =
    isProd && apiOrigin && clientOrigins.some((origin) => origin !== apiOrigin);

  const explicitSameSite = String(envSource.COOKIE_SAME_SITE || '').trim().toLowerCase();
  const sameSite = ['lax', 'none', 'strict'].includes(explicitSameSite)
    ? explicitSameSite
    : isCrossOriginProd
      ? 'none'
      : 'lax';
  const secure = isProd || sameSite === 'none';

  return {
    httpOnly: true,
    sameSite,
    secure,
  };
}

function setAuthCookie(res, token) {
  res.cookie('jobpilot_token', token, {
    ...getAuthCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

async function initializeBlankUserResources(user) {
  await CandidateProfile.findOneAndUpdate(
    { userId: user._id },
    {
      $setOnInsert: {
        userId: user._id,
        personalInfo: { fullName: user.name, email: user.email },
      },
    },
    { upsert: true }
  );

  await AgentSettings.findOneAndUpdate(
    { userId: user._id },
    {
      $setOnInsert: {
        userId: user._id,
        autonomousModeEnabled: false,
        consentGranted: false,
        currentStatus: 'Idle',
      },
    },
    { upsert: true }
  );

  const count = await Integration.countDocuments({ userId: user._id });
  if (count === 0) {
    await Integration.insertMany([
      {
        userId: user._id,
        provider: 'linkedin_alert_import',
        displayName: 'LinkedIn Job Alert Email Import',
        status: 'Authorization Required',
        scopes: ['Read-only job alert email import'],
      },
      {
        userId: user._id,
        provider: 'gmail_oauth',
        displayName: 'Gmail OAuth (Read-Only)',
        status: process.env.GOOGLE_CLIENT_ID ? 'Authorization Required' : 'Integration Unavailable',
        scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
        lastSyncError: process.env.GOOGLE_CLIENT_ID
          ? ''
          : 'Google OAuth credentials are not configured on this server.',
      },
      {
        userId: user._id,
        provider: 'authorized_job_api',
        displayName: 'Authorized Job APIs',
        status: 'Disconnected',
        scopes: ['jobs:read'],
      },
      {
        userId: user._id,
        provider: 'company_career',
        displayName: 'Company Career Integrations',
        status: 'Disconnected',
        scopes: ['careers:feed'],
      },
      {
        userId: user._id,
        provider: 'rss_feed',
        displayName: 'RSS Job Feeds',
        status: 'Disconnected',
        scopes: ['rss:read'],
      },
      {
        userId: user._id,
        provider: 'manual_import',
        displayName: 'Manual Job Import',
        status: 'Connected',
        scopes: ['manual:import'],
      },
      {
        userId: user._id,
        provider: 'employer_ats',
        displayName: 'Employer ATS Integrations',
        status: 'Disconnected',
        scopes: ['applications:submit'],
      },
    ]);
  }
}

router.post('/register', authLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password } = req.validatedBody;
    const normalizedEmail = email.toLowerCase().trim();
    const exists = await User.findOne({ email: normalizedEmail });
    if (exists) {
      throw new AppError('An account with this email already exists', 409);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'candidate',
      isDemo: false,
    });

    await initializeBlankUserResources(user);
    const token = signJwt(user);
    setAuthCookie(res, token);

    res.status(201).json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.validatedBody;
    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
    if (!user) {
      throw new AppError('Invalid email or password', 401);
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new AppError('Invalid email or password', 401);
    }

    const token = signJwt(user);
    setAuthCookie(res, token);

    res.json({
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/demo-login', authLimiter, async (_req, res, next) => {
  try {
    if (!env.DEMO_MODE) {
      throw new AppError('Demo mode is disabled on this server.', 403);
    }
    const demoUser = await ensureDemoUser();
    await seedDemoDataForUser(demoUser._id, { resetExisting: false });
    const token = signJwt(demoUser);
    setAuthCookie(res, token);

    res.json({
      token,
      user: demoUser.toSafeJSON(),
      demoMode: true,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res) => {
  const candidates = new Set();
  const headerToken = extractRequestAuthToken(req);
  if (headerToken) candidates.add(headerToken);
  if (req.cookies?.jobpilot_token) candidates.add(req.cookies.jobpilot_token);

  for (const token of candidates) {
    try {
      const decoded = jwt.verify(token, env.JWT_SECRET, { ignoreExpiration: true });
      if (decoded?.jti && decoded?.sub) {
        const expiresAt = decoded.exp
          ? new Date(decoded.exp * 1000)
          : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await RevokedToken.updateOne(
          { jti: decoded.jti },
          { $setOnInsert: { jti: decoded.jti, userId: decoded.sub, expiresAt } },
          { upsert: true }
        );
      }
    } catch {
      // Clear cookie even if token was malformed or expired
    }
  }
  res.clearCookie('jobpilot_token', getAuthCookieOptions());
  res.json({ message: 'Logged out successfully' });
});

router.post('/forgot-password', authLimiter, validateBody(forgotSchema), async (req, res, next) => {
  try {
    const { email } = req.validatedBody;
    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.json({
        message: 'If an account exists for that email, a password reset link has been generated.',
      });
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    user.resetPasswordTokenHash = hashToken(rawToken);
    user.resetPasswordExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();

    res.json({
      message: 'If an account exists for that email, a password reset link has been generated.',
      // Expose token only in local dev/test for verification without external SMTP
      ...(process.env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', authLimiter, validateBody(resetSchema), async (req, res, next) => {
  try {
    const { token, newPassword } = req.validatedBody;
    const tokenHash = hashToken(token);
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    }).select('+resetPasswordTokenHash +resetPasswordExpiresAt');

    if (!user) {
      throw new AppError('Reset token is invalid or expired', 400);
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.resetPasswordTokenHash = undefined;
    user.resetPasswordExpiresAt = undefined;
    await user.save();

    res.json({ message: 'Password reset successful. You may now log in.' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

router.put('/settings', requireAuth, async (req, res, next) => {
  try {
    const allowed = {};
    if (req.body?.name) allowed.name = String(req.body.name).trim().slice(0, 120);
    if (typeof req.body?.onboardingCompleted === 'boolean') {
      allowed.onboardingCompleted = req.body.onboardingCompleted;
    }
    if (req.body.notificationPrefs) {
      allowed.notificationPrefs = {
        inApp: Boolean(req.body.notificationPrefs.inApp ?? req.user.notificationPrefs?.inApp),
        browser: Boolean(req.body.notificationPrefs.browser ?? req.user.notificationPrefs?.browser),
        email: Boolean(req.body.notificationPrefs.email ?? req.user.notificationPrefs?.email),
      };
    }
    if (req.body.emailNotificationPrefs) {
      const nextRecipient = String(
        req.body.emailNotificationPrefs.recipientEmail ??
          req.user.emailNotificationPrefs?.recipientEmail ??
          req.user.email ??
          ''
      )
        .trim()
        .toLowerCase();
      if (nextRecipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextRecipient)) {
        throw new AppError('Please enter a valid recipient email address.', 400);
      }
      allowed.emailNotificationPrefs = {
        recipientEmail: nextRecipient,
        digestMode:
          req.body.emailNotificationPrefs.digestMode === 'summary_only'
            ? 'summary_only'
            : 'immediate',
      };
    }
    if (req.body.smtpConfig) {
      if (req.body.smtpConfig.clear) {
        allowed.encryptedSmtpConfig = '';
        allowed.smtpSummary = {
          configured: false,
          host: '',
          port: 587,
          secure: false,
          user: '',
          from: '',
        };
      } else if (req.body.smtpConfig.host && req.body.smtpConfig.user) {
        const existingDoc = await User.findById(req.userId).select('+encryptedSmtpConfig');
        let prevPass = '';
        if (existingDoc?.encryptedSmtpConfig) {
          try {
            prevPass = JSON.parse(decryptSecret(existingDoc.encryptedSmtpConfig) || '{}').pass || '';
          } catch {
            prevPass = '';
          }
        }
        const hostTrimmed = String(req.body.smtpConfig.host).trim();
        let pass = req.body.smtpConfig.pass ? String(req.body.smtpConfig.pass) : prevPass;
        if (/smtp\.gmail\.com/i.test(hostTrimmed)) {
          pass = pass.replace(/\s+/g, '');
        }
        if (!pass) {
          throw new AppError('SMTP password or app password is required to save SMTP settings.', 400);
        }
        const rawPort = req.body.smtpConfig.port;
        const portNum = rawPort === undefined || rawPort === null || rawPort === '' ? 587 : Number(rawPort);
        if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
          throw new AppError('SMTP port must be an integer between 1 and 65535.', 400);
        }
        const cfgPayload = {
          host: hostTrimmed,
          port: portNum,
          secure: Boolean(req.body.smtpConfig.secure),
          user: String(req.body.smtpConfig.user).trim(),
          pass,
          from: String(req.body.smtpConfig.from || '').trim(),
        };
        allowed.encryptedSmtpConfig = encryptSecret(JSON.stringify(cfgPayload));
        allowed.smtpSummary = {
          configured: true,
          host: cfgPayload.host,
          port: cfgPayload.port,
          secure: cfgPayload.secure,
          user: cfgPayload.user,
          from: cfgPayload.from,
        };
        allowed.notificationPrefs = {
          ...(allowed.notificationPrefs || req.user.notificationPrefs || { inApp: true, browser: false }),
          email: true,
        };
      }
    }
    if (req.body.accountSettings) {
      allowed.accountSettings = {
        theme: ['system', 'light', 'dark'].includes(req.body.accountSettings.theme)
          ? req.body.accountSettings.theme
          : req.user.accountSettings?.theme || 'system',
        timezone: String(req.body.accountSettings.timezone || 'Asia/Kolkata').slice(0, 80),
      };
    }

    const updated = await User.findByIdAndUpdate(
      req.userId,
      { $set: allowed },
      { new: true }
    );
    res.json({ user: updated.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const userId = req.userId;
    const resumes = await Resume.find({ userId }).select('filePath').lean();
    for (const r of resumes) {
      if (r.filePath) {
        await fs.unlink(r.filePath).catch(() => {});
      }
    }

    await Promise.all([
      CandidateProfile.deleteMany({ userId }),
      Resume.deleteMany({ userId }),
      Job.deleteMany({ userId }),
      JobSource.deleteMany({ userId }),
      JobMatch.deleteMany({ userId }),
      Application.deleteMany({ userId }),
      Notification.deleteMany({ userId }),
      Integration.deleteMany({ userId }),
      PlatformSession.deleteMany({ userId }),
      RevokedToken.deleteMany({ userId }),
      AgentSettings.deleteMany({ userId }),
      AgentTask.deleteMany({ userId }),
      AgentActivity.deleteMany({ userId }),
      ApplicationLog.deleteMany({ userId }),
      DemoSession.deleteMany({ userId }),
      User.deleteOne({ _id: userId }),
    ]);
    res.clearCookie('jobpilot_token', getAuthCookieOptions());
    res.json({ message: 'Account and all associated candidate data permanently deleted.' });
  } catch (err) {
    next(err);
  }
});

export default router;
