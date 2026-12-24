import crypto from 'crypto';
import { Job } from '../../models/Job.js';

export function normalizeJobUrl(url = '') {
  try {
    const u = new URL(String(url).trim());
    // strip tracking params like utm_*, refId, trackingId
    for (const key of [...u.searchParams.keys()]) {
      if (key.startsWith('utm_') || key === 'trackingId' || key === 'refId') {
        u.searchParams.delete(key);
      }
    }
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '').toLowerCase() + (u.search ? u.search : '');
  } catch {
    return String(url || '').trim().toLowerCase();
  }
}

export function buildJobFingerprint({ company, title, location }) {
  const norm = [company, title, location]
    .map((v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' '))
    .join('|');
  return crypto.createHash('sha256').update(norm).digest('hex');
}

export async function findDuplicateJob(userId, candidateJob) {
  const fingerprint = buildJobFingerprint(candidateJob);
  const normalizedUrl = normalizeJobUrl(candidateJob.originalUrl);

  const orClauses = [{ fingerprint }];
  if (candidateJob.externalJobId && candidateJob.sourceType) {
    orClauses.push({
      externalJobId: String(candidateJob.externalJobId).trim(),
      sourceType: candidateJob.sourceType,
    });
  }
  if (normalizedUrl) {
    orClauses.push({ originalUrl: candidateJob.originalUrl });
    orClauses.push({ originalUrl: normalizedUrl });
  }

  const existing = await Job.findOne({
    userId,
    $or: orClauses,
  });

  return { existing, fingerprint, normalizedUrl };
}
