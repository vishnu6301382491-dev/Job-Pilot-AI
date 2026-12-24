import { safeFetch, validateExternalUrlSync } from '../../utils/urlValidator.js';

export async function fetchJobsFromAuthorizedApi(endpointUrl, sourceName = 'Authorized Job API') {
  if (!endpointUrl) throw new Error('Authorized API endpoint URL is required');
  const res = await safeFetch(endpointUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Authorized Job API responded with HTTP ${res.status}`);
  }
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.jobs || data.results || data.data || [];
  return list.map((j, idx) => {
    let safeOriginalUrl = endpointUrl;
    const candidateUrl = j.applyUrl || j.hostedUrl || j.absolute_url || j.url;
    if (candidateUrl) {
      try {
        safeOriginalUrl = validateExternalUrlSync(candidateUrl);
      } catch {
        safeOriginalUrl = endpointUrl;
      }
    }
    let safeAtsEndpoint = '';
    if (j.atsEndpoint) {
      try {
        safeAtsEndpoint = validateExternalUrlSync(j.atsEndpoint);
      } catch {
        safeAtsEndpoint = '';
      }
    }
    const rawLocation =
      typeof j.location === 'string'
        ? j.location
        : j.location?.name || j.candidate_required_location || j.categories?.location || 'Remote';
    const rawPosted = j.postedAt || j.publication_date || j.updated_at || j.createdAt;
    const postedDate = rawPosted
      ? new Date(rawPosted)
      : j.created_at
        ? new Date(Number(j.created_at) * 1000)
        : new Date();
    const rawDesc = j.description || j.descriptionPlain || j.summary || j.content || '';
    const title = String(j.title || j.text || j.role || 'Software Engineer').trim();
    const company = String(j.company || j.companyName || j.company_name || sourceName).trim();
    const location = String(rawLocation || 'Remote').trim();
    const cleanedDesc =
      String(rawDesc).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() ||
      `${title} at ${company} (${location}). See job link for full description.`;
    const rawSkills = Array.isArray(j.requiredSkills)
      ? j.requiredSkills
      : Array.isArray(j.tags)
        ? j.tags
        : [];
    return {
      externalJobId: String(j.id || j.jobId || j.slug || `api-${idx}`),
      title,
      company,
      location,
      description: cleanedDesc,
      requiredSkills: rawSkills.map((s) => String(s || '').trim()).filter(Boolean),
      preferredSkills: Array.isArray(j.preferredSkills) ? j.preferredSkills : [],
      originalUrl: safeOriginalUrl,
      postedAt: Number.isNaN(postedDate.getTime()) ? new Date() : postedDate,
      sourceType: safeAtsEndpoint ? 'employer_ats' : 'authorized_api',
      sourceName,
      submissionSupport: safeAtsEndpoint
        ? {
            supported: true,
            method: 'employer_ats_api',
            endpointUrl: safeAtsEndpoint,
            adapterName: j.atsAdapter || 'EmployerATS-REST',
            requiredQuestions: j.requiredQuestions || [],
          }
        : { supported: false, method: 'none', endpointUrl: '', adapterName: '', requiredQuestions: [] },
    };
  });
}
