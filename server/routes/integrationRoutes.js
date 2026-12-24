import express from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Integration } from '../models/Integration.js';
import { JobSource } from '../models/JobSource.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  buildGmailOAuthUrl,
  exchangeGmailCodeForTokens,
  fetchLinkedInAlertsFromGmail,
  isGmailOAuthConfigured,
  saveGmailIntegrationTokens,
} from '../services/job-sources/gmailOAuthService.js';
import { parseLinkedInJobAlertEmail } from '../services/job-sources/linkedinAlertParser.js';
import { fetchJobsFromRssSource } from '../services/job-sources/rssSourceAdapter.js';
import { fetchJobsFromAuthorizedApi } from '../services/job-sources/authorizedApiAdapter.js';
import { importJobForUser } from '../services/jobs/jobImportService.js';
import { enqueueTask } from '../services/agent/taskQueue.js';
import {
  cancelInteractiveBrowserLogin,
  captureInteractiveBrowserLoginNow,
  connectPlatformViaBrowser,
  disconnectPlatformSession,
  getInteractiveBrowserLoginStatus,
  getPlatformStatuses,
  importPlatformSession,
  startInteractiveBrowserLogin,
} from '../services/automation/platformSessionService.js';
import { validateExternalUrlSync } from '../utils/urlValidator.js';

const router = express.Router();

const importPlatformSessionSchema = z.object({
  sessionData: z.union([z.string().min(2), z.record(z.any()), z.array(z.any())]),
  accountLabel: z.string().trim().max(120).optional(),
  portalBaseUrl: z.string().trim().max(400).optional(),
  tosAccepted: z.boolean().optional(),
});

const connectBrowserSchema = z.object({
  tosAccepted: z.boolean().optional(),
  portalBaseUrl: z.string().trim().max(400).optional(),
  timeoutMs: z.number().int().min(5000).max(300000).optional(),
  headless: z.boolean().optional(),
});

function createSignedOAuthState(userId) {
  return jwt.sign(
    { sub: String(userId), purpose: 'gmail_oauth', nonce: crypto.randomBytes(8).toString('hex') },
    env.JWT_SECRET,
    { expiresIn: '10m' }
  );
}

function verifySignedOAuthState(stateToken) {
  const decoded = jwt.verify(String(stateToken || ''), env.JWT_SECRET);
  if (decoded?.purpose !== 'gmail_oauth' || !decoded?.sub) {
    throw new Error('Invalid OAuth state purpose');
  }
  return decoded.sub;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [integrations, sources] = await Promise.all([
      Integration.find({ userId: req.userId }).sort({ createdAt: 1 }),
      JobSource.find({ userId: req.userId }).sort({ createdAt: 1 }),
    ]);

    res.json({
      integrations: integrations.map((i) => i.toSafeJSON()),
      sources,
      gmailOAuthConfigured: isGmailOAuthConfigured(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/email/connect', requireAuth, async (req, res, next) => {
  try {
    if (!isGmailOAuthConfigured()) {
      await Integration.findOneAndUpdate(
        { userId: req.userId, provider: 'gmail_oauth' },
        {
          $set: {
            status: 'Integration Unavailable',
            lastSyncError: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured in .env',
          },
        },
        { upsert: true }
      );
      return res.status(200).json({
        configured: false,
        status: 'Integration Unavailable',
        message:
          'Gmail OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured. You can still paste or upload LinkedIn Job Alert emails directly via Manual Alert Import.',
      });
    }

    const state = createSignedOAuthState(req.userId);
    const authUrl = buildGmailOAuthUrl(state);

    res.json({
      configured: true,
      status: 'Authorization Required',
      authUrl,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/email/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state) {
      return res.status(400).send('Invalid or expired OAuth state/code.');
    }
    let userId;
    try {
      userId = verifySignedOAuthState(state);
    } catch {
      return res.status(400).send('Invalid or expired OAuth state/code.');
    }

    const tokens = await exchangeGmailCodeForTokens(String(code));
    await saveGmailIntegrationTokens(userId, tokens);

    res.redirect(`${process.env.CLIENT_URL || 'http://localhost:5173'}/integrations?gmail=connected`);
  } catch (err) {
    res.redirect(
      `${process.env.CLIENT_URL || 'http://localhost:5173'}/integrations?gmail=error&message=${encodeURIComponent(err.message)}`
    );
  }
});

router.post('/email/import', requireAuth, async (req, res, next) => {
  try {
    const { subject, body, html, useGmailApi } = req.body || {};

    let parsedJobs = [];
    if (useGmailApi) {
      parsedJobs = await fetchLinkedInAlertsFromGmail(req.userId);
    } else if (body || html) {
      parsedJobs = parseLinkedInJobAlertEmail({
        subject: subject || 'LinkedIn Job Alert',
        body: body || '',
        html: html || '',
        receivedAt: new Date(),
      });
    } else {
      throw new AppError(
        'Provide email body/html to parse a LinkedIn job alert email, or connect Gmail OAuth.',
        400
      );
    }

    const imported = [];
    let duplicates = 0;
    for (const j of parsedJobs) {
      const r = await importJobForUser(req.userId, j, { isDemo: req.user.isDemo });
      if (r.duplicate) {
        duplicates++;
      } else {
        imported.push(r.job);
        await enqueueTask({
          userId: req.userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(r.job._id) },
          idempotencyKey: `PROCESS_JOB:${req.userId}:${r.job._id}`,
          isDemo: Boolean(req.user.isDemo),
        });
      }
    }

    await Integration.findOneAndUpdate(
      { userId: req.userId, provider: 'linkedin_alert_import' },
      {
        $set: { status: 'Connected', lastSyncAt: new Date(), lastSyncError: '' },
        $inc: { importedJobCount: imported.length },
      }
    );

    res.json({
      extractedCount: parsedJobs.length,
      importedCount: imported.length,
      duplicateCount: duplicates,
      jobs: imported,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/platforms', requireAuth, async (req, res, next) => {
  try {
    const data = await getPlatformStatuses(req.userId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/platforms/:platform/browser-login/start',
  requireAuth,
  validateBody(connectBrowserSchema),
  async (req, res, next) => {
    try {
      const result = await startInteractiveBrowserLogin({
        userId: req.userId,
        platform: req.params.platform,
        tosAccepted: req.validatedBody.tosAccepted,
        portalBaseUrl: req.validatedBody.portalBaseUrl,
        timeoutMs: req.validatedBody.timeoutMs || 300000,
        headless: req.validatedBody.headless,
        isDemo: Boolean(req.user.isDemo),
      });
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/platforms/:platform/browser-login/status', requireAuth, async (req, res, next) => {
  try {
    const result = await getInteractiveBrowserLoginStatus({
      userId: req.userId,
      platform: req.params.platform,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/platforms/:platform/browser-login/capture', requireAuth, async (req, res, next) => {
  try {
    const result = await captureInteractiveBrowserLoginNow({
      userId: req.userId,
      platform: req.params.platform,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/platforms/:platform/browser-login/cancel', requireAuth, async (req, res, next) => {
  try {
    const result = await cancelInteractiveBrowserLogin({
      userId: req.userId,
      platform: req.params.platform,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/platforms/:platform/connect-browser',
  requireAuth,
  validateBody(connectBrowserSchema),
  async (req, res, next) => {
    try {
      const result = await connectPlatformViaBrowser({
        userId: req.userId,
        platform: req.params.platform,
        tosAccepted: req.validatedBody.tosAccepted,
        portalBaseUrl: req.validatedBody.portalBaseUrl,
        timeoutMs: req.validatedBody.timeoutMs,
        headless: req.validatedBody.headless,
        isDemo: Boolean(req.user.isDemo),
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/platforms/:platform/import-session',
  requireAuth,
  validateBody(importPlatformSessionSchema),
  async (req, res, next) => {
    try {
      const session = await importPlatformSession({
        userId: req.userId,
        platform: req.params.platform,
        sessionData: req.validatedBody.sessionData,
        accountLabel: req.validatedBody.accountLabel,
        portalBaseUrl: req.validatedBody.portalBaseUrl,
        tosAccepted: req.validatedBody.tosAccepted,
        isDemo: Boolean(req.user.isDemo),
      });
      res.status(201).json({ session, message: 'Encrypted platform session saved.' });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/platforms/:platform', requireAuth, async (req, res, next) => {
  try {
    const session = await disconnectPlatformSession({
      userId: req.userId,
      platform: req.params.platform,
    });
    res.json({ session, message: 'Platform session disconnected and wiped.' });
  } catch (err) {
    next(err);
  }
});

router.post('/sources', requireAuth, async (req, res, next) => {
  try {
    const { name, type, config } = req.body;
    if (!name || !type) throw new AppError('Source name and type are required', 400);

    if (config?.feedUrl) validateExternalUrlSync(config.feedUrl);
    if (config?.apiEndpoint) validateExternalUrlSync(config.apiEndpoint);

    const source = await JobSource.create({
      userId: req.userId,
      name: String(name).trim(),
      type,
      status: type === 'manual_import' ? 'Connected' : 'Disconnected',
      enabled: true,
      config: config || {},
      permissions: ['jobs:read'],
      isDemo: Boolean(req.user.isDemo),
    });

    res.status(201).json({ source });
  } catch (err) {
    next(err);
  }
});

router.post('/sources/:id/sync', requireAuth, async (req, res, next) => {
  try {
    const source = await JobSource.findOne({ _id: req.params.id, userId: req.userId });
    if (!source) throw new AppError('Job source not found', 404);

    let fetchedJobs = [];
    try {
      if (source.type === 'rss_feed') {
        fetchedJobs = await fetchJobsFromRssSource(source.config?.feedUrl, source.name);
      } else if (source.type === 'authorized_api' || source.type === 'employer_ats' || source.type === 'company_career') {
        if (!source.config?.apiEndpoint) {
          throw new AppError('API endpoint URL is required to sync this source', 400);
        }
        fetchedJobs = await fetchJobsFromAuthorizedApi(source.config.apiEndpoint, source.name);
      } else if (source.type === 'gmail_oauth' || source.type === 'linkedin_email_alert') {
        fetchedJobs = await fetchLinkedInAlertsFromGmail(req.userId);
      } else {
        throw new AppError(`Manual source "${source.name}" does not support automatic remote sync`, 400);
      }
    } catch (syncErr) {
      source.status = 'Authorization Required';
      source.lastSyncError = syncErr.message;
      await source.save();
      throw syncErr;
    }

    const maxItems = Number(source.config?.maxItems || 0);
    const filterKeywords = Array.isArray(source.config?.filterKeywords)
      ? source.config.filterKeywords.map((k) => String(k || '').toLowerCase().trim()).filter(Boolean)
      : [];
    if (filterKeywords.length > 0) {
      fetchedJobs = fetchedJobs.filter((j) => {
        const titleHay = `${j.title || ''} ${(j.requiredSkills || []).join(' ')}`.toLowerCase();
        return filterKeywords.some((kw) => titleHay.includes(kw));
      });
    }
    if (maxItems > 0 && fetchedJobs.length > maxItems) {
      fetchedJobs = fetchedJobs.slice(0, maxItems);
    }

    let importedCount = 0;
    let duplicateCount = 0;
    for (const j of fetchedJobs) {
      const r = await importJobForUser(
        req.userId,
        { ...j, sourceId: source._id, sourceType: source.type },
        { isDemo: req.user.isDemo }
      );
      if (r.duplicate) duplicateCount++;
      else {
        importedCount++;
        await enqueueTask({
          userId: req.userId,
          type: 'PROCESS_JOB',
          payload: { jobId: String(r.job._id) },
          idempotencyKey: `PROCESS_JOB:${req.userId}:${r.job._id}`,
          isDemo: Boolean(req.user.isDemo),
        });
      }
    }

    source.status = 'Connected';
    source.lastSyncAt = new Date();
    source.lastSyncError = '';
    source.importedCount += importedCount;
    await source.save();

    const SOURCE_TO_INTEGRATION_PROVIDER = {
      rss_feed: 'rss_feed',
      authorized_api: 'authorized_job_api',
      company_career: 'company_career',
      employer_ats: 'employer_ats',
      gmail_oauth: 'gmail_oauth',
      linkedin_email_alert: 'linkedin_alert_import',
      manual_import: 'manual_import',
    };
    const intgProvider = SOURCE_TO_INTEGRATION_PROVIDER[source.type];
    if (intgProvider) {
      await Integration.findOneAndUpdate(
        { userId: req.userId, provider: intgProvider },
        {
          $set: {
            status: 'Connected',
            lastSyncAt: source.lastSyncAt,
            lastSyncError: '',
          },
          $inc: { importedJobCount: importedCount },
        }
      );
    }

    res.json({ source, importedCount, duplicateCount });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const integration = await Integration.findOne({ _id: req.params.id, userId: req.userId });
    if (integration) {
      integration.status = 'Disconnected';
      integration.encryptedTokens = '';
      integration.tokenExpiresAt = null;
      integration.accountEmail = '';
      integration.lastSyncError = '';
      await integration.save();
      return res.json({ integration: integration.toSafeJSON(), message: 'Integration disconnected and tokens wiped.' });
    }

    const source = await JobSource.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (source) {
      return res.json({ message: 'Job source removed.' });
    }

    throw new AppError('Integration or JobSource not found', 404);
  } catch (err) {
    next(err);
  }
});

export default router;
