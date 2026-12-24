import { Job } from '../../models/Job.js';
import { aiProvider } from '../ai/aiProvider.js';
import { findDuplicateJob } from './duplicateDetector.js';

export async function importJobForUser(userId, rawJob, options = {}) {
  const extracted = aiProvider.extractJobRequirements(rawJob.description || '', rawJob.title || '');

  const normalized = {
    userId,
    externalJobId: rawJob.externalJobId || '',
    sourceId: rawJob.sourceId || null,
    sourceType: rawJob.sourceType || 'manual_import',
    sourceName: rawJob.sourceName || 'Manual Import',
    title: String(rawJob.title || '').trim(),
    company: String(rawJob.company || '').trim(),
    description: String(rawJob.description || '').trim(),
    requiredSkills:
      Array.isArray(rawJob.requiredSkills) && rawJob.requiredSkills.length > 0
        ? rawJob.requiredSkills
        : extracted.requiredSkills,
    preferredSkills:
      Array.isArray(rawJob.preferredSkills) && rawJob.preferredSkills.length > 0
        ? rawJob.preferredSkills
        : extracted.preferredSkills,
    location: String(rawJob.location || 'Remote').trim(),
    salaryText: rawJob.salaryText || 'Not Disclosed',
    salaryMin: Number(rawJob.salaryMin || 0),
    salaryMax: Number(rawJob.salaryMax || 0),
    experienceMin:
      rawJob.experienceMin !== undefined ? Number(rawJob.experienceMin) : extracted.experienceMin,
    experienceMax:
      rawJob.experienceMax !== undefined ? Number(rawJob.experienceMax) : extracted.experienceMax,
    experienceText: rawJob.experienceText || extracted.experienceText,
    educationRequirement: rawJob.educationRequirement || 'Bachelor in Computer Science or equivalent',
    unknownMandatoryConditions: rawJob.unknownMandatoryConditions || [],
    industry: rawJob.industry || 'Information Technology',
    employmentType: rawJob.employmentType || extracted.employmentType,
    workMode: rawJob.workMode || extracted.workMode,
    originalUrl: String(rawJob.originalUrl || '').trim(),
    postedAt: rawJob.postedAt ? new Date(rawJob.postedAt) : new Date(),
    detectedAt: new Date(),
    deadlineAt: rawJob.deadlineAt ? new Date(rawJob.deadlineAt) : null,
    submissionSupport: rawJob.submissionSupport || {
      supported: false,
      method: 'none',
      endpointUrl: '',
      adapterName: '',
      requiredQuestions: [],
    },
    isDemo: Boolean(rawJob.isDemo || options.isDemo),
  };

  const { existing, fingerprint } = await findDuplicateJob(userId, normalized);
  if (existing) {
    return { created: false, duplicate: true, job: existing };
  }

  normalized.fingerprint = fingerprint;
  const job = await Job.create(normalized);
  return { created: true, duplicate: false, job };
}
