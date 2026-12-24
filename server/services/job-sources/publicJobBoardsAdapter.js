import { safeFetch, validateExternalUrlSync } from '../../utils/urlValidator.js';

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeValidUrl(candidate, fallback) {
  if (!candidate) return fallback;
  try {
    return validateExternalUrlSync(String(candidate));
  } catch {
    return fallback;
  }
}

const GENERIC_QUERY_WORDS = new Set([
  'junior',
  'senior',
  'mid',
  'entry',
  'level',
  'fresher',
  'intern',
  'associate',
  'lead',
  'staff',
  'principal',
  'developer',
  'engineer',
  'programmer',
  'role',
  'position',
]);

function matchesQueries(item, queries = [], { titleAndSkillsOnly = false } = {}) {
  if (!queries || queries.length === 0) return true;
  const hay = (
    titleAndSkillsOnly
      ? [item.title, ...(item.requiredSkills || [])]
      : [item.title, item.company, item.location, item.description, ...(item.requiredSkills || [])]
  )
    .join(' ')
    .toLowerCase();
  return queries.some((q) => {
    const clean = String(q || '').toLowerCase().trim();
    if (!clean) return false;
    if (hay.includes(clean)) return true;
    const words = clean.split(/\s+/).filter((w) => w.length > 2);
    if (words.length === 0) return false;
    const specificWords = words.filter((w) => !GENERIC_QUERY_WORDS.has(w));
    if (specificWords.length > 0) {
      return specificWords.every((w) => hay.includes(w));
    }
    return words.some((w) => hay.includes(w));
  });
}

function inferWorkMode(locationText = '', isRemote = false) {
  const lower = String(locationText || '').toLowerCase();
  if (isRemote || lower.includes('remote') || lower.includes('worldwide') || lower.includes('anywhere')) {
    return 'Remote';
  }
  if (lower.includes('hybrid')) return 'Hybrid';
  return 'Work From Office';
}

function normalizeRemotiveQuery(q) {
  const words = String(q || '')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !GENERIC_QUERY_WORDS.has(w.toLowerCase()));
  return words.length > 0 ? words.join(' ') : String(q || '').trim();
}

export async function fetchRemotiveJobs({
  queries = ['Software Engineer'],
  limitPerQuery = 10,
  baseUrl = 'https://remotive.com/api/remote-jobs',
} = {}) {
  const rawList = queries.length > 0 ? queries.slice(0, 3) : ['Software Engineer'];
  const list = Array.from(new Set(rawList.map(normalizeRemotiveQuery).filter(Boolean)));
  const seen = new Set();
  const results = [];

  for (const q of list) {
    const targetUrl = new URL(baseUrl);
    if (/remotive\.com/i.test(targetUrl.hostname) && !targetUrl.searchParams.has('category')) {
      targetUrl.searchParams.set('category', 'software-dev');
    }
    if (q) targetUrl.searchParams.set('search', q);
    targetUrl.searchParams.set('limit', String(limitPerQuery));

    const res = await safeFetch(targetUrl.href, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Remotive API responded with HTTP ${res.status}`);
    }
    const data = await res.json();
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];

    for (const j of jobs.slice(0, limitPerQuery)) {
      const extId = String(j.id || j.url || '');
      if (extId && seen.has(extId)) continue;
      if (extId) seen.add(extId);

      const url = safeValidUrl(j.url, baseUrl);
      const loc = j.candidate_required_location || 'Remote';
      results.push({
        externalJobId: extId || `remotive-${results.length + 1}`,
        title: String(j.title || 'Software Engineer').trim(),
        company: String(j.company_name || 'Remotive Employer').trim(),
        location: loc,
        description: stripHtml(j.description || j.title).slice(0, 4000),
        requiredSkills: Array.isArray(j.tags) ? j.tags.slice(0, 12).map(String) : [],
        salaryText: j.salary ? String(j.salary) : 'Not Disclosed',
        workMode: 'Remote',
        employmentType: /intern/i.test(String(j.job_type || j.title))
          ? 'Internship'
          : /contract/i.test(String(j.job_type || ''))
            ? 'Contract'
            : /part/i.test(String(j.job_type || ''))
              ? 'Part-time'
              : 'Full-time',
        originalUrl: url,
        postedAt: j.publication_date ? new Date(j.publication_date) : new Date(),
        sourceType: 'authorized_api',
        sourceName: 'Remotive Public Jobs',
        submissionSupport: {
          supported: false,
          method: 'none',
          endpointUrl: '',
          adapterName: '',
          requiredQuestions: [],
        },
      });
    }
  }

  return results.filter((item) => matchesQueries(item, queries, { titleAndSkillsOnly: true }));
}

export async function fetchArbeitnowJobs({
  queries = [],
  location = '',
  limit = 15,
  baseUrl = 'https://www.arbeitnow.com/api/job-board-api',
} = {}) {
  const res = await safeFetch(baseUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    throw new Error(`Arbeitnow API responded with HTTP ${res.status}`);
  }
  const json = await res.json();
  const rows = Array.isArray(json?.data) ? json.data : [];

  const normalized = rows.map((j, idx) => {
    const loc = j.location || (j.remote ? 'Remote' : 'Europe');
    const url = safeValidUrl(j.url, baseUrl);
    return {
      externalJobId: String(j.slug || j.url || `arbeitnow-${idx + 1}`),
      title: String(j.title || 'Software Engineer').trim(),
      company: String(j.company_name || 'Employer').trim(),
      location: loc,
      description: stripHtml(j.description || j.title).slice(0, 4000),
      requiredSkills: Array.isArray(j.tags) ? j.tags.slice(0, 12).map(String) : [],
      salaryText: 'Not Disclosed',
      workMode: inferWorkMode(loc, Boolean(j.remote)),
      employmentType: /intern/i.test(String(j.title || '')) ? 'Internship' : 'Full-time',
      originalUrl: url,
      postedAt: j.created_at ? new Date(Number(j.created_at) * 1000) : new Date(),
      sourceType: 'authorized_api',
      sourceName: 'Arbeitnow Public Jobs',
      submissionSupport: {
        supported: false,
        method: 'none',
        endpointUrl: '',
        adapterName: '',
        requiredQuestions: [],
      },
    };
  });

  const locLower = String(location || '').trim().toLowerCase();
  const filtered = normalized.filter((item) => {
    const queryOk = matchesQueries(item, queries, { titleAndSkillsOnly: true });
    if (!queryOk) return false;
    if (!locLower) return true;
    if (locLower === 'remote') return item.workMode === 'Remote';
    return (
      item.workMode === 'Remote' ||
      item.location.toLowerCase().includes(locLower) ||
      locLower.includes(item.location.toLowerCase())
    );
  });

  return filtered.slice(0, limit);
}

export async function fetchGreenhouseBoardJobs(
  slugOrUrl,
  { queries = [], limit = 15 } = {}
) {
  const raw = String(slugOrUrl || '').trim();
  const apiUrl = raw.startsWith('http')
    ? validateExternalUrlSync(raw)
    : `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(raw)}/jobs?content=true`;

  const res = await safeFetch(apiUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Greenhouse board (${raw}) responded with HTTP ${res.status}`);
  }
  const data = await res.json();
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  const boardLabel = raw.startsWith('http') ? 'Greenhouse Career Board' : `Greenhouse (${raw})`;

  return jobs
    .map((j, idx) => ({
      externalJobId: String(j.id || `gh-${idx + 1}`),
      title: String(j.title || 'Software Engineer').trim(),
      company: String(j.company?.name || raw).trim(),
      location: String(j.location?.name || 'Remote').trim(),
      description: stripHtml(j.content || j.title).slice(0, 4000),
      requiredSkills: [],
      workMode: inferWorkMode(j.location?.name),
      originalUrl: safeValidUrl(j.absolute_url, apiUrl),
      postedAt: j.updated_at ? new Date(j.updated_at) : new Date(),
      sourceType: 'company_career',
      sourceName: boardLabel,
      submissionSupport: {
        supported: false,
        method: 'none',
        endpointUrl: '',
        adapterName: '',
        requiredQuestions: [],
      },
    }))
    .filter((item) => matchesQueries(item, queries))
    .slice(0, limit);
}

export async function fetchLeverBoardJobs(slugOrUrl, { queries = [], limit = 15 } = {}) {
  const raw = String(slugOrUrl || '').trim();
  const apiUrl = raw.startsWith('http')
    ? validateExternalUrlSync(raw)
    : `https://api.lever.co/v0/postings/${encodeURIComponent(raw)}?mode=json`;

  const res = await safeFetch(apiUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Lever board (${raw}) responded with HTTP ${res.status}`);
  }
  const data = await res.json();
  const postings = Array.isArray(data) ? data : [];
  const boardLabel = raw.startsWith('http') ? 'Lever Career Board' : `Lever (${raw})`;

  return postings
    .map((j, idx) => {
      const loc = j.categories?.location || 'Remote';
      return {
        externalJobId: String(j.id || `lever-${idx + 1}`),
        title: String(j.text || 'Software Engineer').trim(),
        company: String(j.categories?.team || raw).trim(),
        location: loc,
        description: stripHtml(j.descriptionPlain || j.description || j.text).slice(0, 4000),
        requiredSkills: [],
        workMode: inferWorkMode(loc, j.workplaceType === 'remote'),
        employmentType: /intern/i.test(String(j.categories?.commitment || j.text))
          ? 'Internship'
          : 'Full-time',
        originalUrl: safeValidUrl(j.applyUrl || j.hostedUrl, apiUrl),
        postedAt: j.createdAt ? new Date(Number(j.createdAt)) : new Date(),
        sourceType: 'company_career',
        sourceName: boardLabel,
        submissionSupport: {
          supported: false,
          method: 'none',
          endpointUrl: '',
          adapterName: '',
          requiredQuestions: [],
        },
      };
    })
    .filter((item) => matchesQueries(item, queries))
    .slice(0, limit);
}

export async function fetchCompanyBoardJobs(boardEntries = [], { queries = [], limit = 15 } = {}) {
  const results = [];
  for (const entry of boardEntries) {
    const trimmed = String(entry || '').trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('lever:') || /api\.lever\.co/i.test(trimmed)) {
      const slugOrUrl = trimmed.replace(/^lever:/i, '').trim();
      const rows = await fetchLeverBoardJobs(slugOrUrl, { queries, limit });
      results.push(...rows);
    } else {
      const slugOrUrl = trimmed.replace(/^greenhouse:/i, '').trim();
      const rows = await fetchGreenhouseBoardJobs(slugOrUrl, { queries, limit });
      results.push(...rows);
    }
  }
  return results;
}
