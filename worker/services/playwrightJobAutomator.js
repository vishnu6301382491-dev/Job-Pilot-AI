import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { env } from '../../server/config/env.js';
import { AgentSettings } from '../../server/models/AgentSettings.js';
import { Application } from '../../server/models/Application.js';
import { ApplicationLog } from '../../server/models/ApplicationLog.js';
import { CandidateProfile } from '../../server/models/CandidateProfile.js';
import { Job } from '../../server/models/Job.js';
import { JobMatch } from '../../server/models/JobMatch.js';
import { PlatformSession } from '../../server/models/PlatformSession.js';
import { Resume } from '../../server/models/Resume.js';
import { User } from '../../server/models/User.js';
import { aiProvider } from '../../server/services/ai/aiProvider.js';
import { prepareApplicationForJob } from '../../server/services/applications/applicationPrepService.js';
import { importJobForUser } from '../../server/services/jobs/jobImportService.js';
import { buildResumePdfBuffer } from '../../server/services/resume/resumePdfBuilder.js';
import {
  checkUserPreferences,
  logAgentActivity,
  updateAgentStatus,
} from '../../server/services/agent/agentWorkflow.js';
import { createNotification } from '../../server/services/notifications/notificationService.js';
import {
  assertValidPlatform,
  detectCaptchaOnPage,
  getDecryptedPlatformSession,
  handleCaptchaDetected,
  PLATFORM_CONFIGS,
} from '../../server/services/automation/platformSessionService.js';
import { assertSafeExternalUrl } from '../../server/utils/urlValidator.js';

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

async function humanDelay(options = {}) {
  const min = Number(options.minDelayMs ?? env.AUTOMATION_MIN_DELAY_MS ?? 1200);
  const max = Number(options.maxDelayMs ?? env.AUTOMATION_MAX_DELAY_MS ?? 3500);
  const safeMin = Math.max(0, min);
  const safeMax = Math.max(safeMin, max);
  const waitMs = Math.floor(safeMin + Math.random() * (safeMax - safeMin + 1));
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

async function withRetry(fn, { maxRetries = 2, baseDelayMs = 400 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr;
}

const HEADLESS_LAUNCH_ARGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
];

let playwrightModulePromise = null;
let sharedHeadlessBrowser = null;
let sharedBrowserLaunchPromise = null;

async function getChromium() {
  if (!playwrightModulePromise) {
    playwrightModulePromise = import('playwright');
  }
  const mod = await playwrightModulePromise;
  return mod.chromium;
}

async function launchBrowserInstance(headless) {
  const chromium = await getChromium();
  try {
    return await chromium.launch({ headless, channel: 'chrome', args: HEADLESS_LAUNCH_ARGS });
  } catch {
    return await chromium.launch({ headless, args: HEADLESS_LAUNCH_ARGS });
  }
}

async function closeBrowserSafely(browser) {
  if (!browser) return;
  let timer;
  const timedOut = await Promise.race([
    browser
      .close()
      .then(() => false)
      .catch(() => false),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(true), 1500);
      timer.unref?.();
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (timedOut) {
    try {
      browser.process?.()?.kill('SIGKILL');
    } catch {}
  }
}

async function acquireBrowser({ headless, reuseBrowser = true }) {
  const canReuse = headless === true && !process.env.VITEST && reuseBrowser;
  if (!canReuse) {
    return { browser: await launchBrowserInstance(headless), isShared: false };
  }
  if (sharedHeadlessBrowser && sharedHeadlessBrowser.isConnected()) {
    return { browser: sharedHeadlessBrowser, isShared: true };
  }
  if (!sharedBrowserLaunchPromise) {
    sharedBrowserLaunchPromise = launchBrowserInstance(true)
      .then((b) => {
        sharedHeadlessBrowser = b;
        b.on('disconnected', () => {
          if (sharedHeadlessBrowser === b) {
            sharedHeadlessBrowser = null;
          }
        });
        return b;
      })
      .finally(() => {
        sharedBrowserLaunchPromise = null;
      });
  }
  const browser = await sharedBrowserLaunchPromise;
  return { browser, isShared: true };
}

async function createIsolatedContext({ headless, reuseBrowser = true, storageState }) {
  let acquired = await acquireBrowser({ headless, reuseBrowser });
  try {
    const context = await acquired.browser.newContext({ storageState });
    return { browser: acquired.browser, isSharedBrowser: acquired.isShared, context };
  } catch (err) {
    if (!acquired.isShared) throw err;
    sharedHeadlessBrowser = null;
    acquired = await acquireBrowser({ headless, reuseBrowser: false });
    const context = await acquired.browser.newContext({ storageState });
    return { browser: acquired.browser, isSharedBrowser: acquired.isShared, context };
  }
}

export async function warmSharedBrowser() {
  if (process.env.VITEST || !env.PLAYWRIGHT_HEADLESS) return null;
  try {
    const { browser } = await acquireBrowser({ headless: true, reuseBrowser: true });
    return browser;
  } catch {
    return null;
  }
}

export async function closeSharedBrowser() {
  const b = sharedHeadlessBrowser;
  sharedHeadlessBrowser = null;
  if (b) {
    await closeBrowserSafely(b);
  }
}

function resolveFreshnessParam(postedWithinHours) {
  const hrs = postedWithinHours === undefined || postedWithinHours === null ? 24 : Number(postedWithinHours);
  if (hrs === 24) return { linkedin: 'r86400', naukri: '1' };
  if (hrs === 72) return { linkedin: 'r259200', naukri: '3' };
  if (hrs === 168) return { linkedin: 'r604800', naukri: '7' };
  return { linkedin: '', naukri: '' };
}

export function buildPlatformSearchUrl(
  platform,
  settings,
  profile,
  portalBaseUrl = '',
  queryOverride = '',
  locationOverride = undefined
) {
  const keywordsList =
    settings?.keywords?.length > 0
      ? settings.keywords
      : settings?.preferredJobRoles?.length > 0
        ? settings.preferredJobRoles
        : profile?.additionalInfo?.preferredJobRoles || ['Software Engineer'];
  const locationsList =
    settings?.preferredLocations?.length > 0
      ? settings.preferredLocations
      : profile?.personalInfo?.preferredLocations || [];

  const q = String(queryOverride || keywordsList.join(' ')).trim() || 'Software Engineer';
  const loc =
    locationOverride !== undefined ? String(locationOverride || '').trim() : locationsList[0] || '';

  if (portalBaseUrl) {
    const u = new URL(`${portalBaseUrl.replace(/\/$/, '')}/jobs`);
    if (q) u.searchParams.set('keywords', q);
    if (loc) u.searchParams.set('location', loc);
    return u.href;
  }

  const freshness = resolveFreshnessParam(settings?.postedWithinHours);

  const isFresher =
    String(settings?.experienceLevel || profile?.employment?.status || '').toLowerCase() ===
    'fresher';

  if (platform === 'linkedin') {
    const u = new URL('https://www.linkedin.com/jobs/search/');
    u.searchParams.set('keywords', q);
    if (loc) u.searchParams.set('location', loc);
    u.searchParams.set('f_AL', 'true'); // Easy Apply filter
    if (isFresher) u.searchParams.set('f_E', '1,2'); // Internship + Entry Level
    if (freshness.linkedin) u.searchParams.set('f_TPR', freshness.linkedin);
    u.searchParams.set('sortBy', 'DD');
    return u.href;
  }

  const u = new URL('https://www.naukri.com/jobs-in-india');
  u.searchParams.set('k', q);
  if (loc) u.searchParams.set('l', loc);
  if (isFresher) u.searchParams.set('experience', '0');
  if (freshness.naukri) u.searchParams.set('jobAge', freshness.naukri);
  u.searchParams.set('sort', 'f');
  return u.href;
}

export function buildPlatformSearchTargets(
  platform,
  settings,
  profile,
  portalBaseUrl = '',
  searchUrlOverride = ''
) {
  if (searchUrlOverride) {
    return [searchUrlOverride];
  }
  if (portalBaseUrl) {
    return [buildPlatformSearchUrl(platform, settings, profile, portalBaseUrl)];
  }

  const rawRoles =
    settings?.preferredJobRoles?.length > 0
      ? settings.preferredJobRoles
      : profile?.additionalInfo?.preferredJobRoles || [];
  const rawKeywords = settings?.keywords?.length > 0 ? settings.keywords : [];

  const queries = [];
  for (const item of [...rawRoles, ...rawKeywords]) {
    const cleaned = String(item || '').trim();
    if (cleaned && !queries.some((q) => q.toLowerCase() === cleaned.toLowerCase())) {
      queries.push(cleaned);
    }
  }
  if (queries.length === 0) queries.push('Software Engineer');

  const rawLocs =
    settings?.preferredLocations?.length > 0
      ? settings.preferredLocations
      : profile?.personalInfo?.preferredLocations || [];
  const locations = [];
  for (const loc of rawLocs) {
    const cleaned = String(loc || '').trim();
    if (cleaned && !locations.some((l) => l.toLowerCase() === cleaned.toLowerCase())) {
      locations.push(cleaned);
    }
  }
  if (locations.length === 0) locations.push('');

  const urls = [];
  const maxQueries = Math.min(3, queries.length);
  const maxLocs = Math.min(3, locations.length);
  for (let qi = 0; qi < maxQueries && urls.length < 4; qi++) {
    const loc = locations[qi % maxLocs];
    urls.push(buildPlatformSearchUrl(platform, settings, profile, '', queries[qi], loc));
  }
  if (urls.length < 4 && locations.length > 1) {
    urls.push(buildPlatformSearchUrl(platform, settings, profile, '', queries[0], locations[1]));
  }
  return Array.from(new Set(urls));
}

async function checkRateLimits(userId, settings) {
  const today = getTodayDateString();
  if (settings.dailyCountDate !== today) {
    settings.dailyCountDate = today;
    settings.dailyApplicationsCount = 0;
    await settings.save();
  }

  if (settings.dailyApplicationsCount >= settings.maxApplicationsPerDay) {
    return {
      allowed: false,
      outcome: 'DAILY_LIMIT_REACHED',
      reason: `Daily application limit (${settings.maxApplicationsPerDay}) reached.`,
    };
  }

  const maxPerHour = Math.min(
    Number(settings.maxApplicationsPerHour || 10),
    Number(env.AUTOMATION_MAX_PER_HOUR || 10)
  );
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const lastHourCount = await Application.countDocuments({
    userId,
    appliedAt: { $gte: oneHourAgo },
    status: { $in: ['Submitted', 'Interview', 'Rejected', 'Offer Received'] },
  });

  if (lastHourCount >= maxPerHour) {
    return {
      allowed: false,
      outcome: 'HOURLY_LIMIT_REACHED',
      reason: `Hourly rate limit (${maxPerHour}/hour) reached.`,
    };
  }

  return { allowed: true };
}

async function scrapeJobListingsFromPage(page, platform, baseUrl) {
  const rawJobs = await page.evaluate((plat) => {
    // 1. Check LinkedIn 2026 AI job search cards first when legacy selectors return 0
    const cardSelectors = [
      '[data-job-card]',
      '[data-occludable-job-id]',
      '.scaffold-layout__list-item',
      '.job-card-container',
      '.jobs-search-results__list-item',
      '.base-search-card',
      '.job-search-card',
      '.base-card',
      '.srp-jobtuple-wrapper',
      'article.jobTuple',
      '.cust-job-tuple',
      '.job-card',
    ];
    let cards = [];
    for (const sel of cardSelectors) {
      const found = Array.from(document.querySelectorAll(sel));
      if (found.length > 0) {
        cards = found;
        break;
      }
    }

    if (cards.length === 0 && plat === 'linkedin') {
      const modernEls = Array.from(
        document.querySelectorAll('[componentkey^="job-card-component-ref-"]')
      );
      const seenModern = new Set();
      const modernResults = [];
      const noiseRx =
        /^(viewed|be an early applicant|easy apply|actively reviewing applicants|promoted.*|posted\s+.*|\d+\s+(?:minute|hour|day|week|month)s?\s+ago|.*\bconnection[s]?\s+work[s]?\s+here|company response time.*|·|save|apply|dismiss|show match details)$/i;

      for (const el of modernEls) {
        const ck = el.getAttribute('componentkey') || '';
        const jobId = ck.replace('job-card-component-ref-', '').trim();
        if (!jobId || !/^\d+$/.test(jobId) || seenModern.has(jobId)) continue;
        seenModern.add(jobId);

        const rawLines = String(el.innerText || '')
          .split('\n')
          .map((s) => s.replace(/\s+/g, ' ').trim())
          .filter(Boolean);

        const cleaned = [];
        let salaryText = 'Not Disclosed';
        let workMode;
        for (const rawLine of rawLines) {
          if (noiseRx.test(rawLine)) continue;
          if (/^\d+(?:\.\d+)?[mk]?\s*(?:inr|usd|eur|gbp|lpa|\/yr)/i.test(rawLine)) {
            salaryText = rawLine;
            continue;
          }
          const line = rawLine
            .replace(/^Selected,\s*/i, '')
            .replace(/\s*\(Verified job\)\s*/gi, '')
            .trim();
          if (!line || noiseRx.test(line)) continue;
          if (cleaned.length > 0 && cleaned[cleaned.length - 1].toLowerCase() === line.toLowerCase()) {
            continue;
          }
          cleaned.push(line);
        }

        const title = cleaned[0] || '';
        const company = cleaned[1] || '';
        let location = cleaned[2] || 'Remote';
        const modeMatch = location.match(/\((On-site|Hybrid|Remote)\)/i);
        if (modeMatch) {
          const m = modeMatch[1].toLowerCase();
          workMode = m === 'on-site' ? 'Work From Office' : m === 'hybrid' ? 'Hybrid' : 'Remote';
          location = location.replace(/\((On-site|Hybrid|Remote)\)/i, '').trim() || location;
        }
        if (title && company) {
          modernResults.push({
            externalJobId: jobId,
            title,
            company,
            location,
            description: `${title} at ${company} in ${location}`,
            salaryText,
            salaryMin: 0,
            salaryMax: 0,
            experienceMin: undefined,
            experienceMax: undefined,
            experienceText: '0-2 Years',
            workMode,
            employmentType: /\bintern(?:ship)?\b/i.test(title) ? 'Internship' : undefined,
            requiredSkills: [],
            href: `https://www.linkedin.com/jobs/view/${jobId}/`,
          });
        }
      }
      if (modernResults.length > 0) return modernResults;
    }

    return cards.map((card, idx) => {
      const ds = card.dataset || {};
      const titleEl = card.querySelector(
        '[data-job-title], .base-search-card__title, a.job-card-list__title--link, .job-card-list__title, a.title, h2 a, h3 a, h2, h3'
      );
      const companyEl = card.querySelector(
        '[data-job-company], .base-search-card__subtitle, .artdeco-entity-lockup__subtitle, .job-card-container__primary-description, .comp-name, .company'
      );
      const locationEl = card.querySelector(
        '[data-job-location], .job-search-card__location, .artdeco-entity-lockup__caption, .job-card-container__metadata-item, .locWdth, .location'
      );
      const descEl = card.querySelector(
        '[data-job-description], .job-desc, .job-description, p'
      );
      const salaryEl = card.querySelector('[data-job-salary], .sal-wrap, .salary');
      const expEl = card.querySelector('[data-job-experience], .expwdth, .experience');
      const linkEl = card.querySelector(
        'a[href*="/jobs/view/"], a.base-card__full-link[href], a.job-card-list__title--link[href], a.title[href], a[href]'
      );

      const title = (ds.jobTitle || titleEl?.textContent || '').trim().replace(/\s+/g, ' ');
      const company = (ds.jobCompany || companyEl?.textContent || '').trim().replace(/\s+/g, ' ');
      const location = (ds.jobLocation || locationEl?.textContent || 'Remote').trim().replace(/\s+/g, ' ');
      const description = (
        ds.jobDescription ||
        descEl?.textContent ||
        `${title} at ${company} in ${location}`
      ).trim().replace(/\s+/g, ' ');
      const salaryText = (ds.jobSalary || salaryEl?.textContent || 'Not Disclosed').trim();
      const experienceText = (ds.jobExperience || expEl?.textContent || '0-2 Years').trim();
      const urnId = (ds.entityUrn || '').split(':').pop();
      const rawJobId = ds.jobId || ds.occludableJobId || urnId || '';
      let href = ds.applyUrl || ds.jobUrl || linkEl?.getAttribute('href') || '';
      if (!href && plat === 'linkedin' && /^\d+$/.test(String(rawJobId))) {
        href = `https://www.linkedin.com/jobs/view/${rawJobId}/`;
      }
      const requiredSkills = ds.skills
        ? ds.skills.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

      return {
        externalJobId: rawJobId || `${plat}-${idx + 1}`,
        title,
        company,
        location,
        description,
        salaryText,
        salaryMin: ds.salaryMin ? Number(ds.salaryMin) : 0,
        salaryMax: ds.salaryMax ? Number(ds.salaryMax) : 0,
        experienceMin: ds.experienceMin !== undefined ? Number(ds.experienceMin) : undefined,
        experienceMax: ds.experienceMax !== undefined ? Number(ds.experienceMax) : undefined,
        experienceText,
        workMode: ds.workMode || undefined,
        employmentType: ds.employmentType || undefined,
        requiredSkills,
        href,
      };
    });
  }, platform);

  const origin = new URL(baseUrl).origin;
  return rawJobs
    .filter((j) => j.title && j.company)
    .map((j) => {
      let fullUrl = j.href;
      if (fullUrl && fullUrl.startsWith('/')) {
        fullUrl = `${origin}${fullUrl}`;
      }
      return {
        ...j,
        originalUrl: fullUrl,
        applyUrl: fullUrl,
      };
    })
    .filter((j) => j.originalUrl && !/\/jobs\/search\/?/i.test(j.originalUrl));
}

async function scrollJobListForLazyCards(page) {
  await page
    .waitForSelector(
      '[data-job-card], [data-occludable-job-id], [componentkey^="job-card-component-ref-"], .scaffold-layout__list-item, .job-card-container, .base-search-card, .job-search-card, a[href*="/jobs/view/"], .srp-jobtuple-wrapper, article.jobTuple, .cust-job-tuple',
      { timeout: 10000 }
    )
    .catch(() => {});

  await page
    .evaluate(async () => {
      let container = document.querySelector(
        '.jobs-search-results-list, .scaffold-layout__list, .jobs-search-results__list'
      );
      if (!container) {
        const modernCard = document.querySelector('[componentkey^="job-card-component-ref-"]');
        let node = modernCard?.parentElement;
        while (node && node !== document.body) {
          const st = window.getComputedStyle(node);
          if (/(auto|scroll)/i.test(st.overflowY) && node.scrollHeight > node.clientHeight + 40) {
            container = node;
            break;
          }
          node = node.parentElement;
        }
      }
      if (container) {
        for (let i = 1; i <= 4; i++) {
          container.scrollTop = Math.round((container.scrollHeight * i) / 4);
          await new Promise((r) => setTimeout(r, 300));
        }
      } else {
        window.scrollBy(0, 600);
        await new Promise((r) => setTimeout(r, 200));
      }
    })
    .catch(() => {});
}

async function isSessionExpiredOnPage(page, platform = '') {
  const url = page.url();
  if (/\/login|\/nlogin|\/naukri-login|\/uas\/login|authwall/i.test(url)) {
    return true;
  }
  const hasLoginMarker = await page
    .evaluate(() => Boolean(document.querySelector('[data-login-required="true"]')))
    .catch(() => false);
  if (hasLoginMarker) return true;

  if (platform === 'linkedin' && /linkedin\.com/i.test(url)) {
    const cookies = await page.context().cookies().catch(() => []);
    const hasLiAt = cookies.some((c) => c.name === 'li_at' && c.value);
    if (!hasLiAt) return true;
  }
  if (platform === 'naukri' && /naukri\.com/i.test(url)) {
    const cookies = await page.context().cookies().catch(() => []);
    const hasNaukAuth = cookies.some(
      (c) => ['nauk_at', 'NKWAP', 'MYNAUKRI'].includes(c.name) && c.value
    );
    const hasGuestLoginCta = await page
      .evaluate(() => Boolean(document.querySelector('#login_Layer, a[title="Jobseeker Login"]')))
      .catch(() => false);
    if (!hasNaukAuth && hasGuestLoginCta) return true;
  }
  return false;
}

async function recordSkippedApplication({ userId, job, match, platform, reason, isDemo }) {
  const existing = await Application.findOne({ userId, jobId: job._id });
  if (existing && existing.status === 'Submitted') {
    return existing;
  }
  const submissionMethod = platform === 'linkedin' ? 'LinkedIn Browser' : 'Naukri Browser';
  if (existing) {
    existing.status = 'Skipped';
    existing.skipReason = reason;
    existing.submissionMethod = submissionMethod;
    existing.submissionMode = 'NONE';
    existing.awaitingReview = false;
    await existing.save();
    return existing;
  }
  return Application.create({
    userId,
    jobId: job._id,
    jobMatchId: match?._id || null,
    status: 'Skipped',
    skipReason: reason,
    submissionMethod,
    submissionMode: 'NONE',
    idempotencyKey: `APP:${userId}:${job._id}`,
    isDemo: Boolean(isDemo),
  });
}

export function inferApplicationPlatform(job, application) {
  const method = job?.submissionSupport?.method || '';
  const appMethod = application?.submissionMethod || '';
  const url = String(job?.submissionSupport?.endpointUrl || job?.originalUrl || '').toLowerCase();
  if (method === 'naukri_browser' || appMethod === 'Naukri Browser' || url.includes('naukri.com')) {
    return 'naukri';
  }
  if (method === 'linkedin_browser' || appMethod === 'LinkedIn Browser' || url.includes('linkedin.com')) {
    return 'linkedin';
  }
  return 'generic';
}

export function isPlaceholderJobUrl(url) {
  try {
    const u = new URL(String(url || ''));
    const h = u.hostname.toLowerCase();
    return (
      h.endsWith('.example') ||
      h === 'example.com' ||
      h === 'example.org' ||
      h === 'example.net' ||
      u.protocol === 'demo:'
    );
  } catch {
    return false;
  }
}

async function materializeResumeFile(resume) {
  if (!resume) return { filePath: '', isTemp: false };
  if (resume.filePath && fs.existsSync(resume.filePath)) {
    return { filePath: resume.filePath, isTemp: false };
  }
  const hasContent = Boolean(resume.tailoredContent?.renderedText || resume.rawText);
  if (!hasContent) return { filePath: '', isTemp: false };
  const pdfBuf = await buildResumePdfBuffer(resume);
  const safeName = `jobpilot-resume-${crypto.randomBytes(6).toString('hex')}.pdf`;
  const tempPath = path.join(os.tmpdir(), safeName);
  await fs.promises.writeFile(tempPath, pdfBuf);
  return { filePath: tempPath, isTemp: true };
}

async function persistMissingQuestionsAndNotify({
  userId,
  job,
  application,
  missingQuestions = [],
  taskId = null,
  isDemo = false,
  reason = '',
}) {
  const existingAnswers = Array.isArray(application.preparedAnswers)
    ? [...application.preparedAnswers]
    : [];
  for (const mq of missingQuestions) {
    const key = String(mq.fieldKey || mq.question || 'question').slice(0, 100);
    const questionText = String(mq.question || key).trim();
    const matchIdx = existingAnswers.findIndex(
      (a) =>
        (key && !/^r_[a-z0-9]+$/i.test(key) && a.fieldKey === key) ||
        String(a.question || '').toLowerCase().trim() === questionText.toLowerCase()
    );
    if (matchIdx >= 0) {
      existingAnswers[matchIdx].requiresUserInput = true;
      if (!String(existingAnswers[matchIdx].answer || '').trim()) {
        existingAnswers[matchIdx].verifiedFromProfile = false;
      }
    } else {
      existingAnswers.push({
        fieldKey: key,
        question: questionText,
        answer: '',
        verifiedFromProfile: false,
        requiresUserInput: true,
      });
    }
  }

  const prevStatus = application.status;
  application.preparedAnswers = existingAnswers;
  const derivedMissing = existingAnswers
    .filter((a) => a.requiresUserInput || !String(a.answer || '').trim())
    .map((a) => a.question);
  application.missingRequiredFields =
    derivedMissing.length > 0
      ? derivedMissing
      : missingQuestions.map((mq) => String(mq.question || mq.fieldKey || 'Screening question').trim());
  application.status = 'Preparing';
  application.awaitingReview = true;
  application.failureReason =
    reason ||
    `Requires candidate answers for: ${application.missingRequiredFields.join(', ')}`;
  await application.save();

  await ApplicationLog.create({
    userId,
    applicationId: application._id,
    action: 'BROWSER_AUTOMATION_MISSING_QUESTIONS',
    actor: 'agent',
    previousStatus: prevStatus,
    newStatus: 'Preparing',
    details: { missingRequiredFields: application.missingRequiredFields },
  });

  await logAgentActivity({
    userId,
    jobId: job._id,
    applicationId: application._id,
    taskId,
    stage: 'Preparing Application',
    level: 'warning',
    message: `Auto-apply paused for ${job.title} at ${job.company}: ${application.missingRequiredFields.length} required question(s) need your input.`,
    isDemo: Boolean(isDemo),
  });

  await createNotification({
    userId,
    type: 'APPLICATION_PREPARING',
    title: 'ANSWER REQUIRED TO COMPLETE AUTO-APPLY',
    message: `${job.title} at ${job.company} needs answer(s): ${application.missingRequiredFields.slice(0, 3).join(', ')}. Fill & retry in Application Preparation Engine.`,
    metadata: {
      jobId: job._id,
      applicationId: application._id,
      company: job.company,
      jobTitle: job.title,
      applicationStatus: 'Preparing',
      originalUrl: job.originalUrl,
    },
    isDemo: Boolean(isDemo),
  });

  return application;
}

async function fillAndSubmitBrowserForm({
  page,
  platform,
  job,
  application,
  profile,
  resume,
  options = {},
}) {
  const targetUrl = job.submissionSupport?.endpointUrl || job.originalUrl;
  await assertSafeExternalUrl(targetUrl);

  const labelName = PLATFORM_CONFIGS[platform]?.displayName || 'Career Portal';
  const idPrefix = platform === 'generic' ? 'AGENT' : platform.toUpperCase();

  let tempResume = { filePath: '', isTemp: false };
  try {
    tempResume = await materializeResumeFile(resume);

    await withRetry(
      () => page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }),
      { maxRetries: 2, baseDelayMs: 300 }
    );

    const captcha = await detectCaptchaOnPage(page);
    if (captcha.detected) {
      return { captchaDetected: true, captcha };
    }

    if (await isSessionExpiredOnPage(page, platform)) {
      return { sessionExpired: true };
    }

    // Detect closed LinkedIn/portal postings before attempting to click Apply
    const isClosedPosting = await page
      .evaluate(() =>
        /(no longer accepting applications|this job is no longer available|job has expired)/i.test(
          document.body?.innerText || ''
        )
      )
      .catch(() => false);
    if (isClosedPosting) {
      return {
        skipped: true,
        reason: `Job posting is no longer accepting applications on ${labelName}.`,
      };
    }

    // On real LinkedIn job pages, verify full "About the job" description before applying so
    // Fresher profiles are never auto-submitted to Senior / 3+ YOE roles returned by AI search.
    if (platform === 'linkedin' && /linkedin\.com\/jobs\/view\//i.test(page.url())) {
      const fullDetailsText = await page
        .evaluate(() => {
          const el =
            document.querySelector('.jobs-description__content, #job-details, main') ||
            document.body;
          return String(el?.innerText || '').trim();
        })
        .catch(() => '');
      if (fullDetailsText.length > 150) {
        const aboutIdx = fullDetailsText.search(/about the job/i);
        const descSlice = (aboutIdx >= 0 ? fullDetailsText.slice(aboutIdx) : fullDetailsText).slice(
          0,
          5000
        );
        const extracted = aiProvider.extractJobRequirements(descSlice, job.title || '');
        if ((job.description || '').length < 180) {
          job.description = descSlice;
        }
        if (extracted.experienceMin > (job.experienceMin || 0)) {
          job.experienceMin = extracted.experienceMin;
          job.experienceMax = extracted.experienceMax;
          job.experienceText = extracted.experienceText;
        }
        if (extracted.requiredSkills?.length > 0 && (!job.requiredSkills || job.requiredSkills.length === 0)) {
          job.requiredSkills = extracted.requiredSkills;
          job.preferredSkills = extracted.preferredSkills || [];
        }
        await job.save().catch(() => {});

        const candYears = Number(profile?.employment?.totalExperienceYears || 0);
        if (job.experienceMin > candYears && job.experienceMin >= 2) {
          return {
            skipped: true,
            reason: `Full job description requires ${job.experienceMin}+ years experience (${job.experienceText}); candidate has ${candYears} year(s) (${profile?.employment?.status || 'Fresher'}).`,
          };
        }
      }
    }

    // External redirect detection (e.g. "Apply on company site") before clicking native Apply
    const externalOnlyBtn = page
      .locator('button:has-text("Apply on company site"), a:has-text("Apply on company site")')
      .first();
    const easyApplyBtn = page
      .locator(
        'button[aria-label*="Easy Apply" i], button[data-easy-apply], button:has-text("Easy Apply"), button:has-text("Apply Now"), button.jobs-apply-button, #apply-button, button:has-text("Apply"):not(:has-text("Apply on company site"))'
      )
      .first();

    const modalSel = 'dialog[open], .jobs-easy-apply-modal, [role="dialog"]';
    if ((await easyApplyBtn.count()) > 0 && (await easyApplyBtn.isVisible().catch(() => false))) {
      await easyApplyBtn.click().catch(() => {});
      await page.locator(modalSel).first().waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
      await humanDelay(options);
      const postClickCaptcha = await detectCaptchaOnPage(page);
      if (postClickCaptcha.detected) {
        return { captchaDetected: true, captcha: postClickCaptcha };
      }
      if (await isSessionExpiredOnPage(page, platform)) {
        return { sessionExpired: true };
      }
    } else if (
      platform !== 'generic' &&
      (await externalOnlyBtn.count()) > 0 &&
      (await externalOnlyBtn.isVisible().catch(() => false))
    ) {
      return {
        needsManual: true,
        reason: `External employer application ("Apply on company site") saved to Needs Manual Submission.`,
      };
    }

    const p = profile?.personalInfo || {};
    const emp = profile?.employment || {};
    const fullNameParts = String(p.fullName || '').trim().split(/\s+/).filter(Boolean);
    const firstName = fullNameParts[0] || '';
    const lastName = fullNameParts.slice(1).join(' ') || '';
    const answerPairs = (application.preparedAnswers || [])
      .filter((a) => String(a.answer || '').trim())
      .map((a) => ({
        fieldKey: String(a.fieldKey || '').toLowerCase().trim(),
        question: String(a.question || '').toLowerCase().trim(),
        answer: String(a.answer).trim(),
      }));

    // Enrich answerPairs from verified CandidateProfile fields & saved screeningAnswers
    // so multi-step Easy Apply / ATS forms auto-fill without asking for already-known info.
    const extraVerified = [
      { fieldKey: 'linkedin', question: 'linkedin profile url', answer: p.linkedinUrl },
      { fieldKey: 'github', question: 'github profile url', answer: p.githubUrl },
      { fieldKey: 'portfolio', question: 'portfolio website url', answer: p.portfolioUrl },
      { fieldKey: 'city', question: 'current city location', answer: p.currentLocation },
      {
        fieldKey: 'notice',
        question: 'notice period',
        answer: emp.noticePeriodDays !== undefined ? String(emp.noticePeriodDays) : '',
      },
      {
        fieldKey: 'experience',
        question: 'years of experience',
        answer: emp.totalExperienceYears !== undefined ? String(emp.totalExperienceYears) : '',
      },
      {
        fieldKey: 'salary',
        question: 'expected ctc salary',
        answer: profile?.additionalInfo?.expectedSalaryLpa || '',
      },
      {
        fieldKey: 'relocate',
        question: 'willing to relocate',
        answer: profile?.additionalInfo?.willingToRelocate || '',
      },
      {
        fieldKey: 'authorized',
        question: 'legally authorized to work',
        answer: profile?.additionalInfo?.workAuthorized || '',
      },
      {
        fieldKey: 'degree',
        question: 'degree',
        answer: profile?.education?.degree || profile?.education?.highestQualification || '',
      },
      {
        fieldKey: 'cgpa',
        question: 'cgpa gpa percentage score',
        answer:
          profile?.education?.scoreValue !== undefined && profile?.education?.scoreValue !== null
            ? String(profile.education.scoreValue)
            : '',
      },
      ...(profile?.additionalInfo?.screeningAnswers || []).map((sa) => ({
        fieldKey: String(sa.fieldKey || '').toLowerCase().trim(),
        question: String(sa.question || '').toLowerCase().trim(),
        answer: String(sa.answer || '').trim(),
      })),
    ];
    for (const item of extraVerified) {
      if (!String(item.answer || '').trim()) continue;
      if (
        !answerPairs.some(
          (ap) => ap.fieldKey === item.fieldKey || (item.question && ap.question === item.question)
        )
      ) {
        answerPairs.push({
          fieldKey: item.fieldKey,
          question: item.question,
          answer: String(item.answer).trim(),
        });
      }
    }

    const getActiveScope = async () => {
      const dlg = page.locator(modalSel).first();
      if ((await dlg.count()) > 0 && (await dlg.isVisible().catch(() => false))) {
        return dlg;
      }
      return page;
    };

    const fillIfPresent = async (scope, selectors, value) => {
      if (value === undefined || value === null || String(value) === '') return;
      for (const sel of selectors) {
        const loc = scope.locator(sel).first();
        if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) {
          const cur = await loc.inputValue().catch(() => '');
          if (!cur) {
            await loc.fill(String(value)).catch(() => {});
          }
          return;
        }
      }
    };

    const fillStepFields = async () => {
      const scope = await getActiveScope();
      await fillIfPresent(scope, ['input[name="fullName"]', 'input[name="name"]', '#fullName'], p.fullName);
      await fillIfPresent(scope, ['input[name*="firstName" i]', 'input[id*="firstName" i]'], firstName);
      await fillIfPresent(scope, ['input[name*="lastName" i]', 'input[id*="lastName" i]'], lastName);
      await fillIfPresent(scope, ['input[name="email"]', 'input[type="email"]', '#email'], p.email);
      await fillIfPresent(scope, ['input[name="phone"]', 'input[type="tel"]', '#phone'], p.phone);
      await fillIfPresent(
        scope,
        ['input[name="location"]', 'input[name*="city" i]', '#location'],
        p.currentLocation
      );
      await fillIfPresent(scope, ['input[name*="linkedin" i]', 'input[id*="linkedin" i]'], p.linkedinUrl);
      await fillIfPresent(scope, ['input[name*="github" i]', 'input[id*="github" i]'], p.githubUrl);
      await fillIfPresent(
        scope,
        ['input[name*="portfolio" i]', 'input[name*="website" i]'],
        p.portfolioUrl
      );
      if (emp.totalExperienceYears !== undefined) {
        await fillIfPresent(
          scope,
          ['input[name*="experience" i]', 'input[id*="experience" i]'],
          String(emp.totalExperienceYears)
        );
      }
      if (emp.noticePeriodDays !== undefined) {
        await fillIfPresent(
          scope,
          ['input[name*="notice" i]', 'input[id*="notice" i]'],
          String(emp.noticePeriodDays)
        );
      }
      await fillIfPresent(
        scope,
        [
          'textarea[name="coverLetter"]',
          'textarea[name*="cover" i]',
          'textarea[name="message"]',
          '#coverLetter',
        ],
        application.coverLetter
      );

      // Match saved preparedAnswers to remaining empty visible inputs/selects/textareas inside active modal/form
      if (answerPairs.length > 0) {
        await page
          .evaluate((pairs) => {
            const root =
              document.querySelector('dialog[open], .jobs-easy-apply-modal, [role="dialog"], form') ||
              document.body;
            const els = Array.from(root.querySelectorAll('input, select, textarea'));
            const findLabelText = (el) => {
              const id = el.getAttribute('id');
              const labelEl = id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
              const parentLabel = el.closest('label');
              const fieldsetLegend = el.closest('fieldset')?.querySelector('legend');
              return [
                labelEl?.textContent,
                parentLabel?.textContent,
                fieldsetLegend?.textContent,
                el.getAttribute('aria-label'),
                el.getAttribute('placeholder'),
                el.getAttribute('name'),
                id,
              ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .replace(/\s+/g, ' ')
                .trim();
            };

            for (const el of els) {
              if (el.type === 'file' || el.type === 'hidden') continue;
              if (el.type === 'checkbox' || el.type === 'radio') continue;
              if (String(el.value || '').trim()) continue;

              const hay = findLabelText(el);
              if (!hay) continue;
              const matched = pairs.find(
                (pair) =>
                  (pair.fieldKey && hay.includes(pair.fieldKey)) ||
                  (pair.question && (hay.includes(pair.question) || pair.question.includes(hay)))
              );
              if (!matched) continue;

              if (el.tagName === 'SELECT') {
                const targetLower = matched.answer.toLowerCase();
                const targetYesNo = targetLower.match(/^(yes|no)\b/)?.[1] || '';
                const opt = Array.from(el.options || []).find((o) => {
                  const val = o.value.toLowerCase().trim();
                  const txt = o.text.toLowerCase().trim();
                  if (!val && /^select/i.test(txt)) return false;
                  return (
                    val === targetLower ||
                    txt === targetLower ||
                    txt.includes(targetLower) ||
                    (targetYesNo && txt === targetYesNo)
                  );
                });
                if (opt) {
                  el.value = opt.value;
                  el.dispatchEvent(new Event('change', { bubbles: true }));
                }
              } else {
                const proto =
                  el.tagName === 'TEXTAREA'
                    ? HTMLTextAreaElement.prototype
                    : HTMLInputElement.prototype;
                const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                if (setter) setter.call(el, matched.answer);
                else el.value = matched.answer;
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
              }
            }
          }, answerPairs)
          .catch(() => {});
      }

      if (tempResume.filePath && fs.existsSync(tempResume.filePath)) {
        const fileInput = scope.locator('input[type="file"]').first();
        if ((await fileInput.count()) > 0) {
          await fileInput.setInputFiles(tempResume.filePath).catch(() => {});
        }
      }
    };

    const extractMissingRequiredQuestions = async () =>
      page
        .evaluate(() => {
          const root =
            document.querySelector('dialog[open], .jobs-easy-apply-modal, [role="dialog"], form') ||
            document.body;
          const fields = Array.from(
            root.querySelectorAll('input[required], select[required], textarea[required]')
          );
          const missing = [];
          const seenKeys = new Set();
          for (const el of fields) {
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            if (el.type === 'file' || el.type === 'hidden') continue;

            let isEmpty = false;
            if (el.type === 'checkbox' || el.type === 'radio') {
              const name = el.getAttribute('name');
              if (name) {
                isEmpty = !root.querySelector(`input[name="${CSS.escape(name)}"]:checked`);
              } else {
                isEmpty = !el.checked;
              }
            } else if (el.tagName === 'SELECT') {
              const v = String(el.value || '').trim();
              isEmpty = !v || /^select an option$/i.test(v);
            } else {
              isEmpty = !String(el.value || '').trim();
            }
            if (!isEmpty) continue;

            const id = el.getAttribute('id') || '';
            const labelEl = id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
            const parentLabel = el.closest('label');
            const rawQuestion =
              (labelEl?.textContent ||
                parentLabel?.textContent ||
                el.getAttribute('aria-label') ||
                el.getAttribute('placeholder') ||
                el.getAttribute('name') ||
                id ||
                'Additional required screening question')
                .replace(/\*/g, '')
                .replace(/\s+/g, ' ')
                .trim();

            const fieldKey = (el.getAttribute('name') || id || rawQuestion)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 64) || `field_${missing.length + 1}`;

            if (!seenKeys.has(fieldKey)) {
              seenKeys.add(fieldKey);
              missing.push({
                fieldKey,
                question: rawQuestion,
                fieldType: el.tagName.toLowerCase(),
              });
            }
          }
          return missing;
        })
        .catch(() => []);

    const confirmSel =
      '[data-application-confirmed], .artdeco-inline-feedback--success, .apply-confirmation, .apply-message';

    // Step through multi-page Easy Apply / Naukri / career application modal up to 8 steps
    for (let step = 0; step < 8; step++) {
      await fillStepFields();
      await humanDelay(options);

      const stepCaptcha = await detectCaptchaOnPage(page);
      if (stepCaptcha.detected) {
        return { captchaDetected: true, captcha: stepCaptcha };
      }

      const btnScope = await getActiveScope();
      const submitBtn = btnScope
        .locator(
          'button[data-submit-application], button[aria-label*="Submit application" i], button:has-text("Submit application"), button:has-text("Submit Application"), button[type="submit"]:not(:has-text("Next")), button:has-text("Submit"):not(:has-text("Next"))'
        )
        .first();

      const nextBtn = btnScope
        .locator(
          'button[aria-label="Continue to next step"], button[aria-label="Review your application"], button:has-text("Next"), button:has-text("Continue"), button:has-text("Review")'
        )
        .first();

      if ((await submitBtn.count()) > 0 && (await submitBtn.isVisible().catch(() => false))) {
        const missingQuestions = await extractMissingRequiredQuestions();
        if (missingQuestions.length > 0) {
          return {
            missingQuestions,
            needsManual: true,
            reason: `Form has ${missingQuestions.length} required screening question(s) not present in verified profile.`,
          };
        }
        if (options.pauseBeforeSubmit) {
          return {
            awaitingReview: true,
            summary: `Pre-filled verified profile fields on ${labelName}; awaiting your final submit approval.`,
          };
        }
        await submitBtn.click();
        break;
      }

      if ((await nextBtn.count()) > 0 && (await nextBtn.isVisible().catch(() => false))) {
        const missingQuestions = await extractMissingRequiredQuestions();
        if (missingQuestions.length > 0) {
          return {
            missingQuestions,
            needsManual: true,
            reason: `Multi-step application requires ${missingQuestions.length} unverified screening answer(s).`,
          };
        }
        await nextBtn.click().catch(() => {});
        await humanDelay(options);
        continue;
      }

      if (step === 0) {
        // Check if clicking Apply already immediately confirmed (e.g., Naukri 1-click Apply)
        const instantConfirmed = await page.evaluate(() =>
          /(you have successfully applied|applied successfully|application submitted)/i.test(
            document.body?.innerText || ''
          )
        );
        if (instantConfirmed) {
          return {
            submitted: true,
            confirmationId: `${idPrefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            summary: 'Confirmed via one-click platform apply',
          };
        }
        return {
          needsManual: true,
          reason: `Could not locate native Easy Apply or submittable application form on ${labelName} page; saved for manual review.`,
        };
      }
    }

    await Promise.race([
      page.locator(confirmSel).first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {}),
      page
        .waitForFunction(
          () =>
            /(application sent|your application was sent|application submitted|applied successfully|successfully applied|thank you for applying)/i.test(
              document.body?.innerText || ''
            ),
          { timeout: 8000 }
        )
        .catch(() => {}),
    ]);
    await page.waitForLoadState('domcontentloaded').catch(() => {});

    const afterSubmitCaptcha = await detectCaptchaOnPage(page);
    if (afterSubmitCaptcha.detected) {
      return { captchaDetected: true, captcha: afterSubmitCaptcha };
    }

    const confirmation = await page.evaluate(() => {
      const confEl = document.querySelector(
        '[data-application-confirmed], .artdeco-inline-feedback--success, .apply-confirmation'
      );
      if (confEl) {
        return {
          confirmed: true,
          confirmationId: confEl.getAttribute('data-confirmation-id') || '',
          text: (confEl.textContent || '').trim(),
          validationError: '',
        };
      }
      const bodyText = document.body?.innerText || '';
      const match = bodyText.match(
        /(application sent|your application was sent|application submitted|applied successfully|successfully applied|thank you for applying)/i
      );
      if (match) {
        return { confirmed: true, confirmationId: '', text: match[0], validationError: '' };
      }
      const openDialog = document.querySelector(
        'dialog[open], .jobs-easy-apply-modal, [role="dialog"]'
      );
      if (openDialog) {
        const errEl = openDialog.querySelector(
          '.artdeco-inline-feedback--error, [role="alert"], .fb-dash-form-element__error-field'
        );
        const errText = (errEl?.textContent || '').replace(/\s+/g, ' ').trim();
        if (errText) {
          return {
            confirmed: false,
            confirmationId: '',
            text: '',
            validationError: errText.slice(0, 240),
          };
        }
      } else {
        const appliedControl = Array.from(document.querySelectorAll('button, a, span')).find((el) =>
          /^(applied|view application)$/i.test((el.textContent || '').replace(/\s+/g, ' ').trim())
        );
        if (appliedControl) {
          return {
            confirmed: true,
            confirmationId: '',
            text: (appliedControl.textContent || '').trim(),
            validationError: '',
          };
        }
      }
      return { confirmed: false, confirmationId: '', text: '', validationError: '' };
    });

    if (!confirmation.confirmed) {
      return {
        submitted: false,
        error: confirmation.validationError
          ? `Form validation error after clicking Submit: ${confirmation.validationError}`
          : 'Submit clicked, but application confirmation was not detected on page.',
      };
    }

    return {
      submitted: true,
      confirmationId:
        confirmation.confirmationId ||
        `${idPrefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      summary: confirmation.text || 'Confirmed via browser automation',
    };
  } finally {
    if (tempResume.isTemp && tempResume.filePath) {
      await fs.promises.unlink(tempResume.filePath).catch(() => {});
    }
  }
}

export async function discoverPlatformJobsOnly({
  platform = 'linkedin',
  settings,
  profile,
  storageState = undefined,
  portalBaseUrl = '',
  searchTargetsOverride = [],
  headless = env.PLAYWRIGHT_HEADLESS,
  reuseBrowser = true,
  limit = 20,
}) {
  const p = assertValidPlatform(platform);
  const displayName = PLATFORM_CONFIGS[p].displayName;
  const searchTargets =
    searchTargetsOverride.length > 0
      ? searchTargetsOverride
      : buildPlatformSearchTargets(p, settings, profile, portalBaseUrl);

  for (const target of searchTargets) {
    await assertSafeExternalUrl(target);
  }

  let browser;
  let isSharedBrowser = false;
  let context;
  const seenKeys = new Set();
  const discovered = [];

  try {
    const acquired = await createIsolatedContext({
      headless,
      reuseBrowser,
      storageState,
    });
    browser = acquired.browser;
    isSharedBrowser = acquired.isSharedBrowser;
    context = acquired.context;
    const page = await context.newPage();

    for (const targetUrl of searchTargets) {
      await withRetry(
        () => page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        { maxRetries: 1, baseDelayMs: 300 }
      );

      const cap = await detectCaptchaOnPage(page);
      if (cap.detected) {
        return {
          outcome: 'CAPTCHA_PAUSED',
          captchaDetected: true,
          captcha: cap,
          jobs: discovered,
        };
      }

      await scrollJobListForLazyCards(page);

      const found = await scrapeJobListingsFromPage(page, p, targetUrl);
      const hasSession = Boolean(storageState);
      for (const item of found) {
        const key = `${item.externalJobId || ''}|${item.originalUrl || ''}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        discovered.push({
          ...item,
          sourceType: p === 'linkedin' ? 'linkedin_browser' : 'naukri_browser',
          sourceName: hasSession ? `${displayName} Browser Search` : `${displayName} Public Search`,
          submissionSupport: hasSession
            ? {
                supported: true,
                method: p === 'linkedin' ? 'linkedin_browser' : 'naukri_browser',
                endpointUrl: item.applyUrl || item.originalUrl,
                adapterName: `${displayName} Playwright Automator`,
                requiredQuestions: [],
              }
            : {
                supported: false,
                method: 'none',
                endpointUrl: '',
                adapterName: '',
                requiredQuestions: [],
              },
        });
        if (discovered.length >= limit) break;
      }
      if (discovered.length >= limit) break;
    }

    return {
      outcome: 'COMPLETED',
      platform: p,
      searchTargets,
      jobs: discovered,
    };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (browser && !isSharedBrowser) {
      await closeBrowserSafely(browser);
    }
  }
}

export async function runPlatformSearchAndApply({
  userId,
  platform,
  taskId = null,
  searchUrlOverride = '',
  options = {},
}) {
  const p = assertValidPlatform(platform);
  const displayName = PLATFORM_CONFIGS[p].displayName;

  const [user, profile, settings, defaultResume] = await Promise.all([
    User.findById(userId),
    CandidateProfile.findOne({ userId }),
    AgentSettings.findOne({ userId }),
    Resume.findOne({ userId, isTailored: false }).sort({ isDefault: -1, createdAt: -1 }),
  ]);

  if (!user) throw new Error('User not found');
  if (!profile) throw new Error('Candidate profile is required before running platform automation');

  const activeSettings =
    settings || (await AgentSettings.create({ userId, isDemo: Boolean(user.isDemo) }));

  if (activeSettings.emergencyStopped) {
    await updateAgentStatus(userId, 'Emergency Stopped');
    return { outcome: 'EMERGENCY_STOPPED', processed: [] };
  }
  if (activeSettings.captchaPaused || activeSettings.isPaused) {
    return {
      outcome: activeSettings.captchaPaused ? 'CAPTCHA_PAUSED' : 'PAUSED',
      processed: [],
    };
  }
  if (!activeSettings.tosAutomationAccepted) {
    throw new Error(
      'Terms-of-Service risk acknowledgement (tosAutomationAccepted) is required before platform automation.'
    );
  }

  const { session, storageState } = await getDecryptedPlatformSession(userId, p);
  const searchTargets = buildPlatformSearchTargets(
    p,
    activeSettings,
    profile,
    session.portalBaseUrl,
    searchUrlOverride
  );
  for (const target of searchTargets) {
    await assertSafeExternalUrl(target);
  }
  const primarySearchUrl = searchTargets[0];

  await updateAgentStatus(userId, 'Browser Automation');
  await logAgentActivity({
    userId,
    taskId,
    stage: 'Browser Automation',
    message: `Starting ${displayName} Playwright search (${searchTargets.length} query target(s), freshness=${activeSettings.postedWithinHours ?? 24}h) at ${primarySearchUrl}.`,
    isDemo: Boolean(user.isDemo),
  });

  const headless =
    options.headless !== undefined ? Boolean(options.headless) : env.PLAYWRIGHT_HEADLESS;

  let browser;
  let isSharedBrowser = false;
  let context;
  const processed = [];

  try {
    const acquired = await createIsolatedContext({
      headless,
      reuseBrowser: options.reuseBrowser !== false,
      storageState,
    });
    browser = acquired.browser;
    isSharedBrowser = acquired.isSharedBrowser;
    context = acquired.context;
    const page = await context.newPage();

    const seenKeys = new Set();
    const scrapedJobs = [];

    for (const targetUrl of searchTargets) {
      await withRetry(
        () => page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        { maxRetries: 2, baseDelayMs: 400 }
      );

      const searchCaptcha = await detectCaptchaOnPage(page);
      if (searchCaptcha.detected) {
        const isWafAccessDenied = /access denied/i.test(searchCaptcha.reason || '');
        const cap = await handleCaptchaDetected({
          userId,
          platform: p,
          url: searchCaptcha.url,
          reason: searchCaptcha.reason,
          isDemo: user.isDemo,
          pauseAgent: !isWafAccessDenied,
        });
        await logAgentActivity({
          userId,
          taskId,
          stage: 'CAPTCHA Paused',
          level: isWafAccessDenied ? 'warning' : 'error',
          message: cap.message,
          isDemo: Boolean(user.isDemo),
        });
        return { outcome: 'CAPTCHA_PAUSED', captchaDetected: true, pauseAgent: !isWafAccessDenied, processed };
      }

      if (await isSessionExpiredOnPage(page, p)) {
        session.status = 'Session Expired';
        session.lastError = `${displayName} session expired or missing auth cookie. Please click Browser Login and sign in.`;
        await session.save();
        await updateAgentStatus(userId, 'Idle');
        return { outcome: 'SESSION_EXPIRED', processed };
      }

      await scrollJobListForLazyCards(page);

      const found = await scrapeJobListingsFromPage(page, p, targetUrl);
      for (const item of found) {
        const key = `${item.externalJobId || ''}|${item.originalUrl || ''}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          scrapedJobs.push(item);
        }
      }
      if (searchTargets.length > 1) {
        await humanDelay(options);
      }
    }

    session.lastSyncAt = new Date();
    session.lastError = '';
    await session.save();

    const reviewBeforeSubmit =
      options.reviewBeforeSubmit !== undefined
        ? Boolean(options.reviewBeforeSubmit)
        : Boolean(activeSettings.reviewBeforeSubmit || env.AUTOMATION_REVIEW_BEFORE_SUBMIT);

    for (const rawJob of scrapedJobs) {
      const latestSettings = await AgentSettings.findOne({ userId });
      if (latestSettings?.emergencyStopped) {
        await updateAgentStatus(userId, 'Emergency Stopped');
        return { outcome: 'EMERGENCY_STOPPED', processed };
      }
      if (latestSettings?.isPaused || latestSettings?.captchaPaused) {
        return {
          outcome: latestSettings.captchaPaused ? 'CAPTCHA_PAUSED' : 'PAUSED',
          processed,
        };
      }

      const importRes = await importJobForUser(
        userId,
        {
          ...rawJob,
          sourceType: p === 'linkedin' ? 'linkedin_browser' : 'naukri_browser',
          sourceName: `${displayName} Browser Session`,
          submissionSupport: {
            supported: true,
            method: p === 'linkedin' ? 'linkedin_browser' : 'naukri_browser',
            endpointUrl: rawJob.applyUrl || rawJob.originalUrl,
            adapterName: `${displayName} Playwright Automator`,
            requiredQuestions: [],
          },
        },
        { isDemo: Boolean(user.isDemo) }
      );
      const job = importRes.job;

      const matchData = aiProvider.matchCandidateToJob({
        profile,
        resume: defaultResume,
        job,
      });
      const match = await JobMatch.findOneAndUpdate(
        { userId, jobId: job._id },
        { $set: { ...matchData, analyzedAt: new Date() } },
        { upsert: true, new: true }
      );

      // Evaluate eligibility, threshold, and user preferences (including keywords)
      const prefCheck = checkUserPreferences(latestSettings, job);
      let skipReason = '';
      if (match.eligibilityStatus !== 'Eligible') {
        skipReason = match.mandatoryFailureReason || `Eligibility: ${match.eligibilityStatus}`;
      } else if (match.overallScore < latestSettings.minMatchPercentage) {
        skipReason = `Match score ${match.overallScore}% is below minimum threshold (${latestSettings.minMatchPercentage}%).`;
      } else if (!prefCheck.ok) {
        skipReason = prefCheck.reason;
      }

      if (skipReason) {
        const skippedApp = await recordSkippedApplication({
          userId,
          job,
          match,
          platform: p,
          reason: skipReason,
          isDemo: user.isDemo,
        });
        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: skippedApp._id,
          taskId,
          stage: 'Not Eligible',
          level: 'warning',
          message: `Skipped "${job.title}" at ${job.company}: ${skipReason}`,
          isDemo: Boolean(user.isDemo),
        });
        processed.push({
          jobId: job._id,
          title: job.title,
          company: job.company,
          status: 'Skipped',
          reason: skipReason,
        });
        continue;
      }

      // Check duplicates
      const existingApp = await Application.findOne({ userId, jobId: job._id });
      if (existingApp && existingApp.status === 'Submitted') {
        processed.push({
          jobId: job._id,
          title: job.title,
          company: job.company,
          status: 'Already Submitted',
        });
        continue;
      }

      // Check Daily & Hourly limits
      const limitCheck = await checkRateLimits(userId, latestSettings);
      if (!limitCheck.allowed) {
        await logAgentActivity({
          userId,
          jobId: job._id,
          taskId,
          stage: 'System',
          level: 'warning',
          message: limitCheck.reason,
          isDemo: Boolean(user.isDemo),
        });
        processed.push({
          jobId: job._id,
          title: job.title,
          company: job.company,
          status: limitCheck.outcome,
          reason: limitCheck.reason,
        });
        break;
      }

      // Enforce per-company application cap
      const escapedCompany = String(job.company || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const companyJobs = await Job.find({
        userId,
        company: new RegExp(`^${escapedCompany}$`, 'i'),
      }).select('_id');
      const companySubmittedCount = await Application.countDocuments({
        userId,
        jobId: { $in: companyJobs.map((j) => j._id) },
        status: 'Submitted',
      });
      if (companySubmittedCount >= (latestSettings.maxApplicationsPerCompany || 2)) {
        const companyReason = `Per-company limit (${latestSettings.maxApplicationsPerCompany || 2}) reached for ${job.company}.`;
        await recordSkippedApplication({
          userId,
          job,
          match,
          platform: p,
          reason: companyReason,
          isDemo: user.isDemo,
        });
        await logAgentActivity({
          userId,
          jobId: job._id,
          taskId,
          stage: 'System',
          level: 'warning',
          message: companyReason,
          isDemo: Boolean(user.isDemo),
        });
        processed.push({
          jobId: job._id,
          title: job.title,
          company: job.company,
          status: 'Skipped',
          reason: companyReason,
        });
        continue;
      }

      // Tailor resume & generate cover letter
      const application = await prepareApplicationForJob({
        userId,
        profile,
        job,
        match,
        resumePreference: latestSettings.resumePreference,
        actor: 'agent',
      });
      const usedResume = application.resumeId
        ? await Resume.findById(application.resumeId)
        : defaultResume;

      const submissionMethod = p === 'linkedin' ? 'LinkedIn Browser' : 'Naukri Browser';

      if (reviewBeforeSubmit) {
        application.status = 'Ready for Submission';
        application.awaitingReview = true;
        application.submissionMethod = submissionMethod;
        await application.save();

        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Preparing Application',
          level: 'info',
          message: `Prepared ${job.title} at ${job.company} (${match.overallScore}% match) — awaiting Review Before Submit approval.`,
          isDemo: Boolean(user.isDemo),
        });

        await createNotification({
          userId,
          type: 'REVIEW_BEFORE_SUBMIT',
          title: 'APPLICATION READY – REVIEW BEFORE SUBMIT',
          message: `${job.title} at ${job.company} (${match.overallScore}% match) is prepared and waiting for your Approve & Submit click.`,
          metadata: {
            jobId: job._id,
            applicationId: application._id,
            company: job.company,
            jobTitle: job.title,
            matchScore: match.overallScore,
            applicationStatus: 'Ready for Submission',
            originalUrl: job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });

        processed.push({
          jobId: job._id,
          applicationId: application._id,
          title: job.title,
          company: job.company,
          status: 'Ready for Submission',
        });
        continue;
      }

      // Reserve daily slot atomically
      const reserved = await AgentSettings.findOneAndUpdate(
        {
          userId,
          emergencyStopped: false,
          $expr: { $lt: ['$dailyApplicationsCount', '$maxApplicationsPerDay'] },
        },
        { $inc: { dailyApplicationsCount: 1 } },
        { new: true }
      );
      if (!reserved) {
        processed.push({
          jobId: job._id,
          title: job.title,
          company: job.company,
          status: 'DAILY_LIMIT_REACHED',
        });
        break;
      }

      let submitRes;
      try {
        await humanDelay(options);
        submitRes = await fillAndSubmitBrowserForm({
          page,
          platform: p,
          job,
          application,
          profile,
          resume: usedResume,
          options,
        });
      } catch (err) {
        submitRes = { submitted: false, error: err.message };
      }

      if (submitRes.captchaDetected) {
        await AgentSettings.updateOne(
          { userId, dailyApplicationsCount: { $gt: 0 } },
          { $inc: { dailyApplicationsCount: -1 } }
        );
        await handleCaptchaDetected({
          userId,
          platform: p,
          url: submitRes.captcha.url,
          reason: submitRes.captcha.reason,
          isDemo: user.isDemo,
        });
        return { outcome: 'CAPTCHA_PAUSED', captchaDetected: true, processed };
      }

      if (submitRes.sessionExpired) {
        await AgentSettings.updateOne(
          { userId, dailyApplicationsCount: { $gt: 0 } },
          { $inc: { dailyApplicationsCount: -1 } }
        );
        session.status = 'Session Expired';
        session.lastError = `${displayName} session expired during application.`;
        await session.save();
        return { outcome: 'SESSION_EXPIRED', processed };
      }

      if (submitRes.submitted) {
        const now = new Date();
        application.status = 'Submitted';
        application.submissionMethod = submissionMethod;
        application.submissionMode = 'BROWSER_AUTOMATION_CONFIRMED';
        application.awaitingReview = false;
        application.appliedAt = now;
        application.failureReason = '';
        application.skipReason = '';
        application.submissionConfirmation = {
          confirmationId: submitRes.confirmationId,
          statusCode: 200,
          endpoint: job.originalUrl,
          verifiedAt: now,
          rawSummary: submitRes.summary,
        };
        await application.save();

        await ApplicationLog.create({
          userId,
          applicationId: application._id,
          action: 'BROWSER_AUTOMATION_SUBMITTED',
          actor: 'agent',
          previousStatus: 'Ready for Submission',
          newStatus: 'Submitted',
          details: {
            platform: p,
            confirmationId: submitRes.confirmationId,
            resumeId: usedResume?._id ? String(usedResume._id) : '',
            resumeTitle: usedResume?.title || '',
            tailoredResume: Boolean(usedResume?.isTailored),
          },
        });

        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Submitted',
          level: 'success',
          message: `Applied via ${displayName} Playwright automation for ${job.title} at ${job.company} (${submitRes.confirmationId}).`,
          isDemo: Boolean(user.isDemo),
        });

        await createNotification({
          userId,
          type: 'APPLICATION_SUCCESS',
          title: `${displayName.toUpperCase()} APPLICATION SUBMITTED`,
          message: `Applied to ${job.title} at ${job.company} (${match.overallScore}% match) • Confirmation: ${submitRes.confirmationId}`,
          metadata: {
            jobId: job._id,
            applicationId: application._id,
            company: job.company,
            jobTitle: job.title,
            matchScore: match.overallScore,
            submissionMethod,
            submissionMode: 'BROWSER_AUTOMATION_CONFIRMED',
            applicationStatus: 'Submitted',
            submissionTime: now,
            originalUrl: job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });

        processed.push({
          jobId: job._id,
          applicationId: application._id,
          title: job.title,
          company: job.company,
          status: 'Submitted',
          confirmationId: submitRes.confirmationId,
        });
      } else if (submitRes.skipped) {
        await AgentSettings.updateOne(
          { userId, dailyApplicationsCount: { $gt: 0 } },
          { $inc: { dailyApplicationsCount: -1 } }
        );
        application.status = 'Skipped';
        application.submissionMethod = submissionMethod;
        application.submissionMode = 'NONE';
        application.awaitingReview = false;
        application.failureReason = '';
        application.skipReason = submitRes.reason || 'Skipped by eligibility or closed posting check.';
        await application.save();

        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Not Eligible',
          level: 'warning',
          message: `Skipped ${job.title} at ${job.company}: ${application.skipReason}`,
          isDemo: Boolean(user.isDemo),
        });

        processed.push({
          jobId: job._id,
          applicationId: application._id,
          title: job.title,
          company: job.company,
          status: 'Skipped',
          reason: application.skipReason,
        });
      } else if (submitRes.missingQuestions?.length > 0) {
        await AgentSettings.updateOne(
          { userId, dailyApplicationsCount: { $gt: 0 } },
          { $inc: { dailyApplicationsCount: -1 } }
        );
        await persistMissingQuestionsAndNotify({
          userId,
          job,
          application,
          missingQuestions: submitRes.missingQuestions,
          taskId,
          isDemo: Boolean(user.isDemo),
          reason: submitRes.reason,
        });
        processed.push({
          jobId: job._id,
          applicationId: application._id,
          title: job.title,
          company: job.company,
          status: 'Preparing',
          missingRequiredFields: application.missingRequiredFields,
        });
      } else if (submitRes.needsManual) {
        await AgentSettings.updateOne(
          { userId, dailyApplicationsCount: { $gt: 0 } },
          { $inc: { dailyApplicationsCount: -1 } }
        );
        application.status = 'Needs Manual Submission';
        application.submissionMethod = submissionMethod;
        application.submissionMode = 'NONE';
        application.awaitingReview = false;
        application.failureReason = '';
        application.skipReason = submitRes.reason || 'Requires manual submission on employer portal.';
        await application.save();

        await ApplicationLog.create({
          userId,
          applicationId: application._id,
          action: 'BROWSER_AUTOMATION_NEEDS_MANUAL',
          actor: 'agent',
          previousStatus: 'Ready for Submission',
          newStatus: 'Needs Manual Submission',
          details: { platform: p, reason: application.skipReason },
        });

        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Needs Manual Submission',
          level: 'warning',
          message: `Prepared ${job.title} at ${job.company}; moved to Needs Manual Submission: ${application.skipReason}`,
          isDemo: Boolean(user.isDemo),
        });

        await createNotification({
          userId,
          type: 'MANUAL_SUBMISSION_REQUIRED',
          title: 'APPLICATION READY – MANUAL SUBMISSION REQUIRED',
          message: `${job.title} at ${job.company}: ${application.skipReason}`,
          metadata: {
            jobId: job._id,
            applicationId: application._id,
            company: job.company,
            jobTitle: job.title,
            matchScore: match.overallScore,
            applicationStatus: 'Needs Manual Submission',
            originalUrl: job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });

        processed.push({
          jobId: job._id,
          applicationId: application._id,
          title: job.title,
          company: job.company,
          status: 'Needs Manual Submission',
          reason: application.skipReason,
        });
      } else {
        await AgentSettings.updateOne(
          { userId, dailyApplicationsCount: { $gt: 0 } },
          { $inc: { dailyApplicationsCount: -1 } }
        );
        application.status = 'Failed';
        application.skipReason = '';
        application.failureReason = submitRes.error || 'Browser submission failed';
        await application.save();

        await ApplicationLog.create({
          userId,
          applicationId: application._id,
          action: 'BROWSER_AUTOMATION_FAILED',
          actor: 'agent',
          previousStatus: 'Ready for Submission',
          newStatus: 'Failed',
          details: { platform: p, error: application.failureReason },
        });

        await createNotification({
          userId,
          type: 'SUBMISSION_FAILED',
          title: 'APPLICATION SUBMISSION FAILED',
          message: `Failed applying to ${job.title} at ${job.company}: ${application.failureReason}`,
          metadata: {
            jobId: job._id,
            applicationId: application._id,
            company: job.company,
            jobTitle: job.title,
            applicationStatus: 'Failed',
            originalUrl: job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });

        processed.push({
          jobId: job._id,
          applicationId: application._id,
          title: job.title,
          company: job.company,
          status: 'Failed',
          error: application.failureReason,
        });
      }
    }

    await updateAgentStatus(
      userId,
      activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle'
    );

    return {
      outcome: 'COMPLETED',
      platform: p,
      scrapedCount: scrapedJobs.length,
      processed,
    };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (browser && !isSharedBrowser) {
      await closeBrowserSafely(browser);
    }
  }
}

export async function submitBrowserApplicationTask({
  userId,
  applicationId,
  taskId = null,
  options = {},
}) {
  const [user, profile, settings, application] = await Promise.all([
    User.findById(userId),
    CandidateProfile.findOne({ userId }),
    AgentSettings.findOne({ userId }),
    Application.findOne({ _id: applicationId, userId }),
  ]);

  if (!user || !application) {
    throw new Error('User or Application not found for browser submission');
  }
  if (application.status === 'Submitted') {
    return { outcome: 'ALREADY_SUBMITTED', application };
  }
  if (settings?.emergencyStopped) {
    throw new Error('Submission aborted: Global Emergency Stop is active.');
  }

  const job = await Job.findOne({ _id: application.jobId, userId });
  if (!job) throw new Error('Associated Job not found');

  const platform = inferApplicationPlatform(job, application);
  const labelName = PLATFORM_CONFIGS[platform]?.displayName || 'Career Portal';
  const submissionMethod =
    platform === 'linkedin'
      ? 'LinkedIn Browser'
      : platform === 'naukri'
        ? 'Naukri Browser'
        : 'Browser Auto-Apply';

  if (isPlaceholderJobUrl(job.submissionSupport?.endpointUrl || job.originalUrl)) {
    application.status = 'Needs Manual Submission';
    application.submissionMethod = 'Manual';
    application.submissionMode = 'MANUAL_REQUIRED';
    application.awaitingReview = false;
    application.skipReason =
      'Sample/placeholder URL cannot be reached by live browser automation. Paste a real career link to auto-apply.';
    application.failureReason = '';
    await application.save();

    await ApplicationLog.create({
      userId,
      applicationId: application._id,
      action: 'BROWSER_AUTOMATION_PLACEHOLDER_FALLBACK',
      actor: 'agent',
      previousStatus: 'Ready for Submission',
      newStatus: 'Needs Manual Submission',
      details: { originalUrl: job.originalUrl },
    });

    return {
      outcome: 'NEEDS_MANUAL_SUBMISSION',
      reason: application.skipReason,
      application,
    };
  }

  const activeSettings =
    settings || (await AgentSettings.create({ userId, isDemo: Boolean(user.isDemo) }));
  const limitCheck = await checkRateLimits(userId, activeSettings);
  if (!limitCheck.allowed) {
    await logAgentActivity({
      userId,
      jobId: job._id,
      applicationId: application._id,
      taskId,
      stage: 'Browser Automation',
      level: 'warning',
      message: `${limitCheck.reason} Deferred ${job.title} at ${job.company}.`,
      isDemo: Boolean(user.isDemo),
    });
    return { outcome: limitCheck.outcome, reason: limitCheck.reason, application };
  }

  let session = null;
  let storageState = undefined;
  if (platform === 'linkedin' || platform === 'naukri') {
    try {
      const dec = await getDecryptedPlatformSession(userId, platform);
      session = dec.session;
      storageState = dec.storageState;
    } catch (sessionErr) {
      const msg =
        sessionErr?.message ||
        `${labelName} session is not connected. Connect your session in Integrations first.`;
      const isCaptchaBlock = sessionErr?.statusCode === 409;
      if (!isCaptchaBlock) {
        application.status = 'Needs Manual Submission';
        application.submissionMethod = 'Manual';
        application.submissionMode = 'MANUAL_REQUIRED';
        application.awaitingReview = false;
        application.skipReason = msg;
        application.failureReason = '';
        await application.save();

        await ApplicationLog.create({
          userId,
          applicationId: application._id,
          action: 'BROWSER_SESSION_MISSING_FALLBACK',
          actor: 'agent',
          previousStatus: 'Ready for Submission',
          newStatus: 'Needs Manual Submission',
          details: { platform, reason: msg },
        });

        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Needs Manual Submission',
          level: 'warning',
          message: msg,
          isDemo: Boolean(user.isDemo),
        });

        await createNotification({
          userId,
          type: 'MANUAL_SUBMISSION_REQUIRED',
          title: `${labelName.toUpperCase()} SESSION REQUIRED`,
          message: `${msg} (${job.title} at ${job.company})`,
          metadata: {
            jobId: job._id,
            applicationId: application._id,
            company: job.company,
            jobTitle: job.title,
            applicationStatus: 'Needs Manual Submission',
            originalUrl: job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });
      }
      await updateAgentStatus(
        userId,
        isCaptchaBlock
          ? 'CAPTCHA Paused'
          : activeSettings.autonomousModeEnabled
            ? 'Needs Manual Submission'
            : 'Idle'
      );
      return {
        outcome: isCaptchaBlock ? 'CAPTCHA_PAUSED' : 'NEEDS_MANUAL_SUBMISSION',
        reason: msg,
        application,
      };
    }
  }

  const resume = application.resumeId ? await Resume.findById(application.resumeId) : null;

  const reserved = await AgentSettings.findOneAndUpdate(
    {
      userId,
      emergencyStopped: false,
      $expr: { $lt: ['$dailyApplicationsCount', '$maxApplicationsPerDay'] },
    },
    { $inc: { dailyApplicationsCount: 1 } },
    { new: true }
  );
  if (!reserved) {
    return { outcome: 'DAILY_LIMIT_REACHED', application };
  }

  const releaseDailySlot = async () => {
    await AgentSettings.updateOne(
      { userId, dailyApplicationsCount: { $gt: 0 } },
      { $inc: { dailyApplicationsCount: -1 } }
    );
  };

  await updateAgentStatus(userId, 'Browser Automation');

  const headless =
    options.headless !== undefined ? Boolean(options.headless) : env.PLAYWRIGHT_HEADLESS;
  let browser;
  let isSharedBrowser = false;
  let context;
  try {
    const acquired = await createIsolatedContext({
      headless,
      reuseBrowser: options.reuseBrowser !== false,
      storageState,
    });
    browser = acquired.browser;
    isSharedBrowser = acquired.isSharedBrowser;
    context = acquired.context;
    const page = await context.newPage();

    const submitRes = await fillAndSubmitBrowserForm({
      page,
      platform,
      job,
      application,
      profile,
      resume,
      options,
    });

    if (submitRes.captchaDetected) {
      await releaseDailySlot();
      if (platform === 'generic') {
        const msg = `External career portal (${submitRes.captcha.url || job.originalUrl}) presented a CAPTCHA or security verification gate (${submitRes.captcha.reason}). JobPilot AI NEVER bypasses CAPTCHAs — saved for manual submission.`;
        application.status = 'Needs Manual Submission';
        application.submissionMethod = 'Manual';
        application.submissionMode = 'MANUAL_REQUIRED';
        application.awaitingReview = false;
        application.skipReason = msg;
        application.failureReason = '';
        await application.save();

        await ApplicationLog.create({
          userId,
          applicationId: application._id,
          action: 'BROWSER_AUTOMATION_CAPTCHA_MANUAL',
          actor: 'agent',
          previousStatus: 'Ready for Submission',
          newStatus: 'Needs Manual Submission',
          details: { url: submitRes.captcha.url, reason: submitRes.captcha.reason },
        });

        await logAgentActivity({
          userId,
          jobId: job._id,
          applicationId: application._id,
          taskId,
          stage: 'Needs Manual Submission',
          level: 'warning',
          message: msg,
          isDemo: Boolean(user.isDemo),
        });

        await createNotification({
          userId,
          type: 'CAPTCHA_DETECTED',
          title: `CAPTCHA ON ${job.company.toUpperCase()} — MANUAL SUBMISSION REQUIRED`,
          message: msg,
          metadata: {
            jobId: job._id,
            applicationId: application._id,
            company: job.company,
            jobTitle: job.title,
            applicationStatus: 'Needs Manual Submission',
            originalUrl: submitRes.captcha.url || job.originalUrl,
          },
          isDemo: Boolean(user.isDemo),
        });

        await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
        return { outcome: 'NEEDS_MANUAL_SUBMISSION', captchaDetected: true, reason: msg, application };
      }

      await handleCaptchaDetected({
        userId,
        platform,
        url: submitRes.captcha.url,
        reason: submitRes.captcha.reason,
        isDemo: user.isDemo,
      });
      return { outcome: 'CAPTCHA_PAUSED', captchaDetected: true, application };
    }

    if (submitRes.sessionExpired) {
      await releaseDailySlot();
      if (session) {
        session.status = 'Session Expired';
        session.lastError = `${labelName} session expired during browser submission.`;
        await session.save();
        await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
        return { outcome: 'SESSION_EXPIRED', application };
      }
      application.status = 'Needs Manual Submission';
      application.submissionMethod = 'Manual';
      application.submissionMode = 'MANUAL_REQUIRED';
      application.awaitingReview = false;
      application.skipReason =
        'External employer portal requires login/account authentication. Open Original Link to submit manually.';
      await application.save();
      await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
      return { outcome: 'NEEDS_MANUAL_SUBMISSION', reason: application.skipReason, application };
    }

    if (submitRes.awaitingReview) {
      await releaseDailySlot();
      application.status = 'Ready for Submission';
      application.submissionMethod = submissionMethod;
      application.awaitingReview = true;
      application.failureReason = '';
      await application.save();
      await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
      return { outcome: 'READY_FOR_REVIEW', message: submitRes.summary, application };
    }

    if (submitRes.skipped) {
      await releaseDailySlot();
      application.status = 'Skipped';
      application.submissionMethod = submissionMethod;
      application.submissionMode = 'NONE';
      application.awaitingReview = false;
      application.failureReason = '';
      application.skipReason = submitRes.reason || 'Skipped by eligibility or closed posting check.';
      await application.save();
      await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
      return { outcome: 'SKIPPED', reason: application.skipReason, application };
    }

    if (submitRes.missingQuestions?.length > 0) {
      await releaseDailySlot();
      await persistMissingQuestionsAndNotify({
        userId,
        job,
        application,
        missingQuestions: submitRes.missingQuestions,
        taskId,
        isDemo: Boolean(user.isDemo),
        reason: submitRes.reason,
      });
      await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
      return {
        outcome: 'MISSING_REQUIRED_ANSWERS',
        missingRequiredFields: application.missingRequiredFields,
        application,
      };
    }

    if (submitRes.needsManual) {
      await releaseDailySlot();
      application.status = 'Needs Manual Submission';
      application.submissionMethod = 'Manual';
      application.submissionMode = 'MANUAL_REQUIRED';
      application.awaitingReview = false;
      application.skipReason =
        submitRes.reason || 'External form requires manual completion on employer portal.';
      await application.save();

      await ApplicationLog.create({
        userId,
        applicationId: application._id,
        action: 'BROWSER_AUTOMATION_NEEDS_MANUAL',
        actor: 'agent',
        previousStatus: 'Ready for Submission',
        newStatus: 'Needs Manual Submission',
        details: { platform, reason: application.skipReason },
      });

      await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
      return { outcome: 'NEEDS_MANUAL_SUBMISSION', reason: application.skipReason, application };
    }

    if (submitRes.submitted) {
      const now = new Date();
      application.status = 'Submitted';
      application.submissionMethod = submissionMethod;
      application.submissionMode = 'BROWSER_AUTOMATION_CONFIRMED';
      application.awaitingReview = false;
      application.appliedAt = now;
      application.failureReason = '';
      application.skipReason = '';
      application.submissionConfirmation = {
        confirmationId: submitRes.confirmationId,
        statusCode: 200,
        endpoint: job.originalUrl,
        verifiedAt: now,
        rawSummary: submitRes.summary,
      };
      await application.save();

      await ApplicationLog.create({
        userId,
        applicationId: application._id,
        action: 'APPROVED_BROWSER_SUBMISSION_CONFIRMED',
        actor: 'user',
        previousStatus: 'Ready for Submission',
        newStatus: 'Submitted',
        details: {
          platform,
          confirmationId: submitRes.confirmationId,
          resumeId: resume?._id ? String(resume._id) : '',
          resumeTitle: resume?.title || '',
          tailoredResume: Boolean(resume?.isTailored),
        },
      });

      await logAgentActivity({
        userId,
        jobId: job._id,
        applicationId: application._id,
        taskId,
        stage: 'Submitted',
        level: 'success',
        message: `Auto-applied via ${labelName} for ${job.title} at ${job.company} (${submitRes.confirmationId}).`,
        isDemo: Boolean(user.isDemo),
      });

      await createNotification({
        userId,
        type: 'APPLICATION_SUCCESS',
        title: `${labelName.toUpperCase()} APPLICATION SUBMITTED`,
        message: `Submitted application for ${job.title} at ${job.company}. Confirmation: ${submitRes.confirmationId}`,
        metadata: {
          jobId: job._id,
          applicationId: application._id,
          company: job.company,
          jobTitle: job.title,
          submissionMethod: application.submissionMethod,
          submissionMode: 'BROWSER_AUTOMATION_CONFIRMED',
          applicationStatus: 'Submitted',
          submissionTime: now,
          originalUrl: job.originalUrl,
        },
        isDemo: Boolean(user.isDemo),
      });

      await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
      return { outcome: 'SUBMITTED', application };
    }

    await releaseDailySlot();
    application.status = 'Failed';
    application.skipReason = '';
    application.failureReason = submitRes.error || 'Approved browser submission failed';
    await application.save();
    await updateAgentStatus(userId, activeSettings.autonomousModeEnabled ? 'Monitoring Jobs' : 'Idle');
    return { outcome: 'SUBMISSION_FAILED', error: application.failureReason, application };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (browser && !isSharedBrowser) {
      await closeBrowserSafely(browser);
    }
  }
}
