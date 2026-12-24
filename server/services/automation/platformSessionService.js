import { z } from 'zod';
import { PlatformSession } from '../../models/PlatformSession.js';
import { AgentSettings } from '../../models/AgentSettings.js';
import { AppError } from '../../middleware/errorHandler.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { validateExternalUrlSync } from '../../utils/urlValidator.js';
import { createNotification } from '../notifications/notificationService.js';

export const SUPPORTED_PLATFORMS = ['linkedin', 'naukri'];

export const PLATFORM_CONFIGS = {
  linkedin: {
    displayName: 'LinkedIn',
    loginUrl: 'https://www.linkedin.com/login',
    searchBaseUrl: 'https://www.linkedin.com/jobs/search/',
    sessionCookieNames: ['li_at', 'jobpilot_session'],
  },
  naukri: {
    displayName: 'Naukri',
    loginUrl: 'https://www.naukri.com/nlogin/login',
    searchBaseUrl: 'https://www.naukri.com/jobs-in-india',
    sessionCookieNames: [
      'nauk_at',
      'nauk_ot',
      'nauk_rt',
      'nauk_sid',
      'NKWAP',
      'MYNAUKRI',
      'HOWARD',
      'jobpilot_session',
    ],
  },
};

const cookieSchema = z.object({
  name: z.string().min(1),
  value: z.string(),
  domain: z.string().min(1).optional(),
  url: z.string().min(1).optional(),
  path: z.string().optional(),
  expires: z.number().optional(),
  httpOnly: z.boolean().optional(),
  secure: z.boolean().optional(),
  sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
});

const storageStateSchema = z.object({
  cookies: z.array(cookieSchema).min(1, 'Session must contain at least one cookie'),
  origins: z
    .array(
      z.object({
        origin: z.string(),
        localStorage: z
          .array(z.object({ name: z.string(), value: z.string() }))
          .optional()
          .default([]),
      })
    )
    .optional()
    .default([]),
});

export function assertValidPlatform(platform) {
  const p = String(platform || '').toLowerCase().trim();
  if (!SUPPORTED_PLATFORMS.includes(p)) {
    throw new AppError(`Unsupported platform "${platform}". Must be linkedin or naukri.`, 400);
  }
  return p;
}

export function validateStorageStatePayload(rawInput, platform = 'linkedin') {
  const defaultDomain = platform === 'naukri' ? '.naukri.com' : '.linkedin.com';
  const defaultCookieName = PLATFORM_CONFIGS[platform]?.sessionCookieNames?.[0] || 'li_at';
  let parsedObj = rawInput;

  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      throw new AppError('Session data cannot be empty', 400);
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsedObj = JSON.parse(trimmed);
      } catch {
        throw new AppError(
          'Session data must be valid JSON (Playwright storageState/cookies) or a cookie string (e.g. li_at=...)',
          400
        );
      }
    } else if (trimmed.includes('=')) {
      const cookies = trimmed
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const eqIdx = part.indexOf('=');
          if (eqIdx <= 0) return null;
          const name = part.slice(0, eqIdx).trim();
          const value = part.slice(eqIdx + 1).trim();
          if (!name || !value) return null;
          return { name, value, domain: defaultDomain, path: '/' };
        })
        .filter(Boolean);
      if (cookies.length === 0) {
        throw new AppError('Could not parse any valid cookies from pasted cookie string.', 400);
      }
      parsedObj = { cookies, origins: [] };
    } else if (/^[A-Za-z0-9._~+/=-]{8,}$/.test(trimmed)) {
      // Allow pasting just the raw auth token value (e.g. li_at or nauk_at value)
      parsedObj = {
        cookies: [{ name: defaultCookieName, value: trimmed, domain: defaultDomain, path: '/' }],
        origins: [],
      };
    } else {
      throw new AppError(
        'Session data must be valid JSON (Playwright storageState/cookies) or a cookie string (e.g. li_at=...)',
        400
      );
    }
  }

  if (Array.isArray(parsedObj)) {
    parsedObj = { cookies: parsedObj, origins: [] };
  }

  if (!parsedObj || typeof parsedObj !== 'object') {
    throw new AppError('Session data must be a Playwright storageState JSON object or cookie array', 400);
  }

  const normalizedCookies = (parsedObj.cookies || []).map((c) => {
    const cookie = { ...c };
    if (!cookie.domain && !cookie.url) {
      cookie.domain = defaultDomain;
    }
    if (!cookie.path && !cookie.url) {
      cookie.path = '/';
    }
    return cookie;
  });

  const validated = storageStateSchema.safeParse({
    cookies: normalizedCookies,
    origins: parsedObj.origins || [],
  });

  if (!validated.success) {
    const details = validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new AppError('Invalid session JSON format', 400, details);
  }

  return validated.data;
}

export function sessionHasValidAuthCookie(platform, encryptedSessionData) {
  const cfg = PLATFORM_CONFIGS[platform];
  if (!cfg || !encryptedSessionData) return false;
  try {
    const raw = decryptSecret(encryptedSessionData);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const cookies = Array.isArray(parsed?.cookies) ? parsed.cookies : [];
    return cookies.some(
      (c) => cfg.sessionCookieNames.includes(c.name) && Boolean(String(c.value || '').trim())
    );
  } catch {
    return false;
  }
}

export async function detectCaptchaOnPage(page) {
  try {
    const url = page.url();
    if (/\/checkpoint\/challenge|\/captcha|challenge-platform|arkoselabs/i.test(url)) {
      return {
        detected: true,
        url,
        reason: `Security challenge / CAPTCHA gate detected at URL: ${url}`,
      };
    }

    const title = await page.title().catch(() => '');
    if (
      /verify you are human|just a moment|security verification|captcha|security check|^access denied$/i.test(
        title.trim()
      )
    ) {
      return {
        detected: true,
        url,
        reason: `CAPTCHA / security gate detected in page title: "${title}"`,
      };
    }

    const domResult = await page
      .evaluate(() => {
        const selectors = [
          'iframe[src*="recaptcha"]',
          'iframe[src*="hcaptcha"]',
          'iframe[src*="turnstile"]',
          'iframe[src*="arkoselabs"]',
          '.g-recaptcha',
          '.h-captcha',
          '[data-sitekey]',
          '#captcha-form',
          '[data-captcha="true"]',
        ];
        for (const sel of selectors) {
          if (document.querySelector(sel)) {
            return `Detected CAPTCHA element (${sel})`;
          }
        }
        const bodyText = (document.body?.innerText || '').slice(0, 4000);
        if (
          /verify you are human|complete the security check|solve the captcha|enter the characters you see|let's do a quick security check/i.test(
            bodyText
          )
        ) {
          return 'Detected human-verification / CAPTCHA prompt in page text';
        }
        if (/access denied/i.test(bodyText) && /permission to access|reference #/i.test(bodyText)) {
          return 'Platform WAF / anti-bot Access Denied challenge detected';
        }
        return '';
      })
      .catch(() => '');

    if (domResult) {
      return { detected: true, url, reason: domResult };
    }

    return { detected: false, url, reason: '' };
  } catch {
    return { detected: false, url: '', reason: '' };
  }
}

export async function handleCaptchaDetected({
  userId,
  platform,
  url,
  reason,
  isDemo = false,
  pauseAgent = true,
}) {
  const displayName = PLATFORM_CONFIGS[platform]?.displayName || platform;
  const now = new Date();
  const message = pauseAgent
    ? `${displayName} presented a CAPTCHA or security verification gate (${reason}). JobPilot AI NEVER bypasses or solves CAPTCHAs — the agent has been paused so you can resolve it manually.`
    : `${displayName} blocked automated access with a WAF / security gate (${reason}). JobPilot AI NEVER bypasses bot checks — only ${displayName} was paused; other connected platforms and public sources remain active.`;

  await PlatformSession.findOneAndUpdate(
    { userId, platform },
    {
      $set: {
        status: 'CAPTCHA Paused',
        lastError: reason,
      },
    },
    { upsert: true }
  );

  if (pauseAgent) {
    await AgentSettings.findOneAndUpdate(
      { userId },
      {
        $set: {
          isPaused: true,
          captchaPaused: true,
          captchaDetectedAt: now,
          captchaDetails: {
            platform,
            url: url || '',
            message,
          },
          currentStatus: 'CAPTCHA Paused',
        },
      },
      { upsert: true }
    );
  } else {
    const cur = await AgentSettings.findOne({ userId }).select('autonomousModeEnabled isPaused');
    if (cur && !cur.isPaused) {
      await AgentSettings.updateOne(
        { userId },
        {
          $set: {
            currentStatus: cur.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle',
          },
        }
      );
    }
  }

  await createNotification({
    userId,
    type: 'CAPTCHA_DETECTED',
    title: pauseAgent
      ? `CAPTCHA DETECTED ON ${displayName.toUpperCase()} — AGENT PAUSED`
      : `${displayName.toUpperCase()} BLOCKED BY WAF — PLATFORM PAUSED`,
    message,
    metadata: {
      agentStatus: pauseAgent ? 'CAPTCHA Paused' : 'Monitoring Jobs',
      originalUrl: url || PLATFORM_CONFIGS[platform]?.loginUrl || '',
    },
    isDemo: Boolean(isDemo),
  });

  return {
    captchaDetected: true,
    platform,
    url,
    pauseAgent,
    message,
  };
}

export async function getPlatformStatuses(userId) {
  const [sessions, settings] = await Promise.all([
    PlatformSession.find({ userId }).select('+encryptedSessionData'),
    AgentSettings.findOne({ userId }).select('tosAutomationAccepted tosAutomationAcceptedAt'),
  ]);

  const byPlatform = new Map();
  for (const s of sessions) {
    const cfg = PLATFORM_CONFIGS[s.platform];
    if (
      s.status === 'Connected' &&
      !s.portalBaseUrl &&
      !sessionHasValidAuthCookie(s.platform, s.encryptedSessionData)
    ) {
      const msg = `${cfg?.displayName || s.platform} authenticated session cookie (${cfg?.sessionCookieNames?.[0] || 'auth cookie'}) is missing or expired. Click "Browser Login" to sign in again.`;
      s.status = 'Session Expired';
      s.lastError = msg;
      await PlatformSession.updateOne(
        { _id: s._id },
        { $set: { status: 'Session Expired', lastError: msg } }
      ).catch(() => {});
    }
    byPlatform.set(s.platform, s.toSafeJSON());
  }
  const platforms = SUPPORTED_PLATFORMS.map((platform) => {
    const existing = byPlatform.get(platform);
    const cfg = PLATFORM_CONFIGS[platform];
    if (existing) {
      return {
        ...existing,
        displayName: cfg.displayName,
      };
    }
    return {
      platform,
      displayName: cfg.displayName,
      status: 'Disconnected',
      accountLabel: '',
      portalBaseUrl: '',
      tosAccepted: Boolean(settings?.tosAutomationAccepted),
      tosAcceptedAt: settings?.tosAutomationAcceptedAt || null,
      lastVerifiedAt: null,
      lastSyncAt: null,
      lastError: '',
    };
  });

  return {
    platforms,
    tosAutomationAccepted: Boolean(settings?.tosAutomationAccepted),
  };
}

async function ensureTosAccepted(userId, tosAcceptedFlag) {
  const settings = await AgentSettings.findOne({ userId });
  const accepted = Boolean(tosAcceptedFlag) || Boolean(settings?.tosAutomationAccepted);
  if (!accepted) {
    throw new AppError(
      'You must acknowledge the LinkedIn/Naukri Terms-of-Service risk notice before connecting a session.',
      400
    );
  }
  if (tosAcceptedFlag && (!settings || !settings.tosAutomationAccepted)) {
    await AgentSettings.findOneAndUpdate(
      { userId },
      {
        $set: {
          tosAutomationAccepted: true,
          tosAutomationAcceptedAt: new Date(),
        },
      },
      { upsert: true }
    );
  }
}

export async function importPlatformSession({
  userId,
  platform,
  sessionData,
  accountLabel = '',
  portalBaseUrl = '',
  tosAccepted = false,
  isDemo = false,
}) {
  const p = assertValidPlatform(platform);
  await ensureTosAccepted(userId, tosAccepted);

  let safePortalBaseUrl = '';
  if (portalBaseUrl && String(portalBaseUrl).trim()) {
    safePortalBaseUrl = validateExternalUrlSync(portalBaseUrl);
  }

  const normalized = validateStorageStatePayload(sessionData, p);
  const encryptedSessionData = encryptSecret(JSON.stringify(normalized));
  const now = new Date();

  const doc = await PlatformSession.findOneAndUpdate(
    { userId, platform: p },
    {
      $set: {
        status: 'Connected',
        encryptedSessionData,
        accountLabel: String(accountLabel || `${PLATFORM_CONFIGS[p].displayName} User Session`).trim(),
        portalBaseUrl: safePortalBaseUrl,
        tosAccepted: true,
        tosAcceptedAt: now,
        lastVerifiedAt: now,
        lastError: '',
        isDemo: Boolean(isDemo),
      },
    },
    { upsert: true, new: true }
  );

  return doc.toSafeJSON();
}

async function recordPlatformBrowserError(userId, platform, message) {
  try {
    await PlatformSession.findOneAndUpdate(
      { userId, platform },
      { $set: { lastError: String(message || '').slice(0, 500) } },
      { upsert: false }
    );
  } catch (dbErr) {
    logger.warn('Failed to persist PlatformSession lastError', {
      platform,
      message: dbErr?.message,
    });
  }
}

const activeBrowserLogins = new Map();

function buildLoginTarget(platform, portalBaseUrl = '') {
  const cfg = PLATFORM_CONFIGS[platform];
  let loginUrl = cfg.loginUrl;
  let safePortalBaseUrl = '';
  if (portalBaseUrl && String(portalBaseUrl).trim()) {
    safePortalBaseUrl = validateExternalUrlSync(portalBaseUrl);
    loginUrl = `${safePortalBaseUrl.replace(/\/$/, '')}/login`;
  }
  return { cfg, loginUrl, safePortalBaseUrl };
}

async function launchInteractiveLoginBrowser({ userId, platform, cfg, loginUrl, headless }) {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (importErr) {
    logger.error('Failed to load Playwright module', {
      platform,
      message: importErr?.message,
      stack: importErr?.stack,
    });
    const msg =
      'Playwright automation package is unavailable. Run "npm install" and "npx playwright install chromium", then restart the server.';
    await recordPlatformBrowserError(userId, platform, msg);
    throw new AppError(msg, 503, [importErr?.message || 'Playwright import failed']);
  }

  const launchArgs = [
    '--start-maximized',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
  ];

  let browser;
  try {
    browser = await chromium.launch({ headless, channel: 'chrome', args: launchArgs });
  } catch (chromeErr) {
    logger.warn('System Chrome channel launch failed; falling back to Playwright Chromium', {
      platform,
      message: chromeErr?.message,
    });
    try {
      browser = await chromium.launch({ headless, args: launchArgs });
    } catch (chromiumErr) {
      logger.error('Playwright Chromium launch failed for browser login', {
        platform,
        headless,
        message: chromiumErr?.message,
        stack: chromiumErr?.stack,
      });
      const raw = String(chromiumErr?.message || '');
      const needsInstall = /Executable doesn't exist|playwright install|browserType\.launch/i.test(raw);
      const noDisplay = /Missing X server|DISPLAY|Ozone|headful/i.test(raw);
      let msg = `Could not launch browser for ${cfg.displayName} login.`;
      if (needsInstall) {
        msg =
          'Playwright Chromium browser executable is missing or corrupted. Run "npx playwright install chromium" and restart the server, or use "Import Session JSON".';
      } else if (noDisplay) {
        msg =
          'Cannot open an interactive browser window without a desktop display. Run locally on a desktop session or use "Import Session JSON".';
      }
      await recordPlatformBrowserError(userId, platform, msg);
      throw new AppError(msg, 503, raw ? [raw.split('\n')[0]] : null);
    }
  }

  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();
  await page.bringToFront().catch(() => {});

  try {
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.bringToFront().catch(() => {});
  } catch (navErr) {
    logger.error('Platform browser login navigation failed', {
      platform,
      loginUrl,
      message: navErr?.message,
      stack: navErr?.stack,
    });
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    const firstLine = String(navErr?.message || 'Navigation error').split('\n')[0];
    const msg = `Could not reach ${cfg.displayName} login page (${loginUrl}). Check your internet/DNS or firewall, or connect using "Import Session JSON".`;
    await recordPlatformBrowserError(userId, platform, `${msg} (${firstLine})`);
    throw new AppError(msg, 502, [firstLine]);
  }

  return { browser, context, page };
}

async function inspectInteractiveLoginState(page, context, platform) {
  const cfg = PLATFORM_CONFIGS[platform];
  const currentUrl = page.url();
  const cookies = await context.cookies();
  const hasAuthCookie = cookies.some(
    (c) => cfg.sessionCookieNames.includes(c.name) && Boolean(String(c.value || '').trim())
  );
  const onLoginPage =
    platform === 'linkedin'
      ? /\/login|\/uas\/login|\/checkpoint|\/signup/i.test(currentUrl)
      : /\/nlogin|\/login|\/registration|\/register/i.test(currentUrl);

  const domState = await page
    .evaluate((plat) => {
      const hasMockLoggedIn = Boolean(document.querySelector('[data-logged-in="true"]'));
      const pwdInput = document.querySelector('input[type="password"]');
      const hasVisiblePwd = Boolean(
        pwdInput &&
          (pwdInput.offsetWidth > 0 || pwdInput.offsetHeight > 0 || pwdInput.getClientRects().length > 0)
      );
      const hasLoginRequiredMarker = Boolean(document.querySelector('[data-login-required="true"]'));
      const pageTitle = String(document.title || '').trim();
      const accessDenied = /^access denied$/i.test(pageTitle);

      if (plat === 'linkedin') {
        const hasLiProfile = Boolean(
          document.querySelector(
            '.global-nav__me-photo, [data-control-name="identity_welcome_message"], .feed-identity-module'
          )
        );
        return {
          hasMockLoggedIn,
          hasLoginForm: hasVisiblePwd || hasLoginRequiredMarker,
          hasLoggedInDom: hasLiProfile,
          accessDenied,
        };
      }

      // Naukri renders .nI-gNb-drawer / .nI-gNb-menuItems on logged-out pages too,
      // so require profile-specific markers and absence of login controls.
      const hasGuestLoginBtn = Boolean(
        document.querySelector('#login_Layer, a[title="Jobseeker Login"]')
      );
      const hasNaukriProfile = Boolean(
        document.querySelector(
          'a[href*="/mnjuser/profile"], .view-profile-wrapper, .user-name, .nI-gNb-drawer__icon, .nI-gNb-info'
        )
      );
      return {
        hasMockLoggedIn,
        hasLoginForm: hasVisiblePwd || hasLoginRequiredMarker || hasGuestLoginBtn,
        hasLoggedInDom: hasNaukriProfile,
        accessDenied,
      };
    }, platform)
    .catch(() => ({
      hasMockLoggedIn: false,
      hasLoginForm: false,
      hasLoggedInDom: false,
      accessDenied: false,
    }));

  const isLoggedInUrl =
    (platform === 'linkedin' &&
      /linkedin\.com\/(feed|in\/|mynetwork|messaging|jobs)/i.test(currentUrl) &&
      !onLoginPage) ||
    (platform === 'naukri' &&
      /naukri\.com\/(mnjuser|homepage|myapply)/i.test(currentUrl) &&
      !onLoginPage);

  const isAuthenticated = Boolean(
    !domState.accessDenied &&
      (domState.hasMockLoggedIn ||
        hasAuthCookie ||
        (!onLoginPage && !domState.hasLoginForm && isLoggedInUrl && domState.hasLoggedInDom && cookies.length > 0))
  );

  return {
    currentUrl,
    cookies,
    hasAuthCookie,
    onLoginPage,
    hasLoginForm: domState.hasLoginForm,
    accessDenied: domState.accessDenied,
    isAuthenticated,
  };
}

async function persistVerifiedBrowserSession({ userId, platform, context, safePortalBaseUrl, isDemo }) {
  const cfg = PLATFORM_CONFIGS[platform];
  const state = await context.storageState();
  if (state && typeof state === 'object') {
    state.verifiedPlatformLogin = platform;
  }
  const encryptedSessionData = encryptSecret(JSON.stringify(state));
  const now = new Date();
  const doc = await PlatformSession.findOneAndUpdate(
    { userId, platform },
    {
      $set: {
        status: 'Connected',
        encryptedSessionData,
        accountLabel: `${cfg.displayName} Browser Session`,
        portalBaseUrl: safePortalBaseUrl,
        tosAccepted: true,
        tosAcceptedAt: now,
        lastVerifiedAt: now,
        lastError: '',
        isDemo: Boolean(isDemo),
      },
    },
    { upsert: true, new: true }
  );
  const curSettings = await AgentSettings.findOne({ userId });
  if (curSettings?.captchaPaused && curSettings.captchaDetails?.platform === platform) {
    await AgentSettings.updateOne(
      { userId },
      {
        $set: {
          captchaPaused: false,
          isPaused: false,
          captchaDetails: { platform: '', url: '', message: '' },
          currentStatus: curSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle',
        },
      }
    );
  }
  return doc.toSafeJSON();
}

async function closeBrowserInstanceSafely(context, browser) {
  if (context) {
    await context.close().catch(() => {});
  }
  if (browser) {
    await Promise.race([
      browser.close().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
  }
}

export async function startInteractiveBrowserLogin({
  userId,
  platform,
  tosAccepted = false,
  portalBaseUrl = '',
  timeoutMs = 300000,
  headless = false,
  isDemo = false,
}) {
  const p = assertValidPlatform(platform);
  await ensureTosAccepted(userId, tosAccepted);

  if (!env.TOKEN_ENCRYPTION_KEY || !String(env.TOKEN_ENCRYPTION_KEY).trim()) {
    const msg =
      'Session encryption key (TOKEN_ENCRYPTION_KEY) is not configured in .env. Set a 64-character hex key and restart the server.';
    await recordPlatformBrowserError(userId, p, msg);
    throw new AppError(msg, 500);
  }

  const key = `${userId}:${p}`;
  const prior = activeBrowserLogins.get(key);
  if (prior) {
    prior.cancelled = true;
    prior.active = false;
    await closeBrowserInstanceSafely(prior.context, prior.browser);
    activeBrowserLogins.delete(key);
  }

  const { cfg, loginUrl, safePortalBaseUrl } = buildLoginTarget(p, portalBaseUrl);
  const { browser, context, page } = await launchInteractiveLoginBrowser({
    userId,
    platform: p,
    cfg,
    loginUrl,
    headless,
  });

  const entry = {
    key,
    userId,
    platform: p,
    cfg,
    safePortalBaseUrl,
    isDemo,
    browser,
    context,
    page,
    active: true,
    cancelled: false,
    stage: 'waiting_for_login',
    currentUrl: page.url(),
    connected: false,
    error: '',
    session: null,
    deadline: Date.now() + timeoutMs,
  };
  activeBrowserLogins.set(key, entry);

  // Watch login state asynchronously so the UI never hangs or drops on proxy timeouts
  (async () => {
    try {
      while (entry.active && !entry.cancelled && Date.now() < entry.deadline) {
        if (entry.page.isClosed()) {
          if (!entry.connected && !entry.cancelled) {
            const msg = `${cfg.displayName} browser window was closed before login completed. Try again or use "Import Session JSON".`;
            entry.stage = 'error';
            entry.error = msg;
            await recordPlatformBrowserError(userId, p, msg);
          }
          break;
        }

        const state = await inspectInteractiveLoginState(entry.page, entry.context, p);
        entry.currentUrl = state.currentUrl;
        if (state.accessDenied) {
          const deniedMsg = `${cfg.displayName} blocked the login browser window ("Access Denied" / WAF security gate). JobPilot AI never bypasses bot checks. Use "Import Session JSON" with your own cookies from a regular browser instead.`;
          entry.stage = 'error';
          entry.error = deniedMsg;
          await recordPlatformBrowserError(userId, p, deniedMsg);
          break;
        }
        if (state.isAuthenticated) {
          entry.session = await persistVerifiedBrowserSession({
            userId,
            platform: p,
            context: entry.context,
            safePortalBaseUrl,
            isDemo,
          });
          entry.connected = true;
          entry.stage = 'connected';
          break;
        }
        await entry.page.waitForTimeout(800);
      }

      if (entry.active && !entry.connected && !entry.cancelled && Date.now() >= entry.deadline) {
        const timeoutMsg = `Timed out waiting for manual ${cfg.displayName} login. Complete sign-in in the browser window and try again.`;
        entry.stage = 'timeout';
        entry.error = timeoutMsg;
        await recordPlatformBrowserError(userId, p, timeoutMsg);
      }
    } catch (err) {
      if (!entry.cancelled && !entry.connected) {
        const raw = String(err?.message || 'Interactive login stopped unexpectedly.');
        const msg = /closed/i.test(raw)
          ? `${cfg.displayName} browser window was closed before login completed. Try again or use "Import Session JSON".`
          : `${cfg.displayName} browser login failed: ${raw.split('\n')[0]}`;
        entry.stage = 'error';
        entry.error = msg;
        await recordPlatformBrowserError(userId, p, msg);
      }
    } finally {
      entry.active = false;
      await closeBrowserInstanceSafely(entry.context, entry.browser);
    }
  })();

  return {
    started: true,
    platform: p,
    loginUrl,
    timeoutMs,
  };
}

export async function getInteractiveBrowserLoginStatus({ userId, platform }) {
  const p = assertValidPlatform(platform);
  const entry = activeBrowserLogins.get(`${userId}:${p}`);
  if (!entry) {
    return {
      active: false,
      stage: 'idle',
      currentUrl: '',
      connected: false,
      error: '',
      session: null,
    };
  }
  if (entry.active && entry.page && !entry.page.isClosed()) {
    entry.currentUrl = entry.page.url();
  }
  return {
    active: Boolean(entry.active),
    stage: entry.stage,
    currentUrl: entry.currentUrl || '',
    connected: Boolean(entry.connected),
    error: entry.error || '',
    session: entry.session || null,
  };
}

export async function captureInteractiveBrowserLoginNow({ userId, platform }) {
  const p = assertValidPlatform(platform);
  const key = `${userId}:${p}`;
  const entry = activeBrowserLogins.get(key);

  if (entry?.connected && entry?.session) {
    return { connected: true, session: entry.session };
  }
  if (!entry || !entry.active || !entry.page || entry.page.isClosed()) {
    const existing = await PlatformSession.findOne({ userId, platform: p });
    if (existing?.status === 'Connected') {
      return { connected: true, session: existing.toSafeJSON() };
    }
    throw new AppError(
      `No active ${PLATFORM_CONFIGS[p].displayName} browser login window is open. Click Browser Login first.`,
      400
    );
  }

  const state = await inspectInteractiveLoginState(entry.page, entry.context, p);
  entry.currentUrl = state.currentUrl;
  if (state.accessDenied) {
    throw new AppError(
      `${entry.cfg.displayName} returned "Access Denied" (WAF security gate). JobPilot AI never bypasses bot checks — use "Import Session JSON" with your own cookies instead.`,
      409
    );
  }
  if (!state.isAuthenticated || state.cookies.length === 0) {
    throw new AppError(
      `No valid ${entry.cfg.displayName} authenticated session detected yet (${entry.cfg.sessionCookieNames[0]} cookie missing or still on login page). Finish signing in inside the open browser window, then click Save Session Now.`,
      400
    );
  }

  entry.session = await persistVerifiedBrowserSession({
    userId,
    platform: p,
    context: entry.context,
    safePortalBaseUrl: entry.safePortalBaseUrl,
    isDemo: entry.isDemo,
  });
  entry.connected = true;
  entry.stage = 'connected';
  entry.active = false;
  await closeBrowserInstanceSafely(entry.context, entry.browser);
  return { connected: true, session: entry.session };
}

export async function cancelInteractiveBrowserLogin({ userId, platform }) {
  const p = assertValidPlatform(platform);
  const key = `${userId}:${p}`;
  const entry = activeBrowserLogins.get(key);
  if (!entry) {
    return { cancelled: true, wasActive: false };
  }
  entry.cancelled = true;
  entry.active = false;
  entry.stage = 'cancelled';
  await closeBrowserInstanceSafely(entry.context, entry.browser);
  activeBrowserLogins.delete(key);
  return { cancelled: true, wasActive: true };
}

export async function connectPlatformViaBrowser({
  userId,
  platform,
  tosAccepted = false,
  portalBaseUrl = '',
  timeoutMs = 120000,
  headless = false,
  isDemo = false,
}) {
  const p = assertValidPlatform(platform);
  await ensureTosAccepted(userId, tosAccepted);

  if (!env.TOKEN_ENCRYPTION_KEY || !String(env.TOKEN_ENCRYPTION_KEY).trim()) {
    const msg =
      'Session encryption key (TOKEN_ENCRYPTION_KEY) is not configured in .env. Set a 64-character hex key and restart the server.';
    await recordPlatformBrowserError(userId, p, msg);
    throw new AppError(msg, 500);
  }

  const { cfg, loginUrl, safePortalBaseUrl } = buildLoginTarget(p, portalBaseUrl);
  let browser;
  let context;
  try {
    const launched = await launchInteractiveLoginBrowser({
      userId,
      platform: p,
      cfg,
      loginUrl,
      headless,
    });
    browser = launched.browser;
    context = launched.context;
    const page = launched.page;

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (page.isClosed()) {
        const msg = `${cfg.displayName} browser window was closed before login completed. Try again or use "Import Session JSON".`;
        await recordPlatformBrowserError(userId, p, msg);
        throw new AppError(msg, 400);
      }

      const state = await inspectInteractiveLoginState(page, context, p);
      if (state.isAuthenticated) {
        const session = await persistVerifiedBrowserSession({
          userId,
          platform: p,
          context,
          safePortalBaseUrl,
          isDemo,
        });
        return { connected: true, session };
      }

      await page.waitForTimeout(800);
    }

    const timeoutMsg = `Timed out waiting for manual ${cfg.displayName} login. Complete sign-in in the browser window and try again.`;
    await recordPlatformBrowserError(userId, p, timeoutMsg);
    throw new AppError(timeoutMsg, 408);
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    const raw = String(err?.message || 'Unknown error');
    logger.error('Unexpected error during platform browser login', {
      platform: p,
      loginUrl,
      message: raw,
      stack: err?.stack,
    });
    if (/Target page, context or browser has been closed|Target closed/i.test(raw)) {
      const closedMsg = `${cfg.displayName} browser window was closed before login completed. Try again or use "Import Session JSON".`;
      await recordPlatformBrowserError(userId, p, closedMsg);
      throw new AppError(closedMsg, 400);
    }
    const fallbackMsg = `${cfg.displayName} browser login failed: ${raw.split('\n')[0]}`;
    await recordPlatformBrowserError(userId, p, fallbackMsg);
    throw new AppError(fallbackMsg, 500, [raw.split('\n')[0]]);
  } finally {
    await closeBrowserInstanceSafely(context, browser);
  }
}

export async function disconnectPlatformSession({ userId, platform }) {
  const p = assertValidPlatform(platform);
  const doc = await PlatformSession.findOneAndUpdate(
    { userId, platform: p },
    {
      $set: {
        status: 'Disconnected',
        encryptedSessionData: '',
        accountLabel: '',
        portalBaseUrl: '',
        lastError: '',
      },
    },
    { upsert: true, new: true }
  );
  return doc.toSafeJSON();
}

export async function getDecryptedPlatformSession(userId, platform) {
  const p = assertValidPlatform(platform);
  const session = await PlatformSession.findOne({ userId, platform: p }).select(
    '+encryptedSessionData'
  );
  if (!session || !session.encryptedSessionData || session.status === 'Disconnected') {
    throw new AppError(
      `${PLATFORM_CONFIGS[p].displayName} session is not connected. Connect your session in Integrations first.`,
      400
    );
  }
  if (session.status === 'CAPTCHA Paused') {
    throw new AppError(
      `${PLATFORM_CONFIGS[p].displayName} is paused due to a CAPTCHA challenge. Resolve it manually and click Resume After Solving CAPTCHA.`,
      409
    );
  }
  const raw = decryptSecret(session.encryptedSessionData);
  if (!raw) {
    throw new AppError('Failed to decrypt platform session. Please reconnect your session.', 400);
  }
  const storageState = JSON.parse(raw);
  return { session, storageState };
}
