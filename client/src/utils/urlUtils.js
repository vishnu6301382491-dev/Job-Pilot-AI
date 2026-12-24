export function safeExternalHref(url) {
  if (!url || typeof url !== 'string') return '#';
  const trimmed = url.trim();
  if (!trimmed) return '#';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return '#';
  } catch {
    return '#';
  }
}

const GENERIC_SUBDOMAINS = new Set([
  'www',
  'careers',
  'jobs',
  'job',
  'boards',
  'apply',
  'app',
  'hire',
  'talent',
  'recruiting',
  'join',
  'work',
]);

const ATS_HOSTS = new Set([
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'smartrecruiters.com',
  'breezy.hr',
  'icims.com',
  'myworkdayjobs.com',
]);

const GENERIC_PATH_SEGMENTS = new Set([
  'jobs',
  'job',
  'view',
  'apply',
  'careers',
  'career',
  'positions',
  'position',
  'openings',
  'details',
  'posting',
  'role',
  'roles',
  'listings',
]);

function isOpaqueIdSegment(seg) {
  if (!seg) return true;
  if (/^\d+$/.test(seg)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return true;
  if (/^[0-9a-f]{12,}$/i.test(seg)) return true;
  return false;
}

function toTitleCase(text) {
  return text
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function deriveJobFromUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    const hostname = parsed.hostname.toLowerCase();
    const hostParts = hostname.split('.').filter(Boolean);
    const segments = parsed.pathname.split('/').filter(Boolean);

    const isAtsHost = Array.from(ATS_HOSTS).some(
      (ats) => hostname === ats || hostname.endsWith(`.${ats}`)
    );

    let rawCompany = '';
    if (isAtsHost) {
      rawCompany =
        segments.find((s) => !GENERIC_PATH_SEGMENTS.has(s.toLowerCase()) && !isOpaqueIdSegment(s)) ||
        '';
    }
    if (!rawCompany) {
      rawCompany =
        hostParts.find((part, idx) => idx < hostParts.length - 1 && !GENERIC_SUBDOMAINS.has(part)) ||
        hostParts[0] ||
        'Target Employer';
    }

    const company = toTitleCase(rawCompany);

    const meaningfulSegments = segments
      .map((s) => s.replace(/\.(html?|php|aspx)$/i, ''))
      .filter((s) => !GENERIC_PATH_SEGMENTS.has(s.toLowerCase()) && !isOpaqueIdSegment(s));

    let rawSlug = meaningfulSegments.pop() || '';
    rawSlug = rawSlug.replace(/[-_](?:\d{5,}|[0-9a-f]{8,})$/i, '').trim();

    if (isAtsHost && rawSlug.toLowerCase() === rawCompany.toLowerCase()) {
      rawSlug = '';
    }

    const title = rawSlug ? toTitleCase(rawSlug) : 'Software Engineer';
    return {
      title: title.length >= 3 ? title : 'Software Engineer',
      company: company.length >= 2 ? company : 'Target Employer',
    };
  } catch {
    return { title: 'Software Engineer', company: 'Target Employer' };
  }
}
