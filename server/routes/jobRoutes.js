import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Job } from '../models/Job.js';
import { JobMatch } from '../models/JobMatch.js';
import { CandidateProfile } from '../models/CandidateProfile.js';
import { Resume } from '../models/Resume.js';
import { Application } from '../models/Application.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { importJobForUser } from '../services/jobs/jobImportService.js';
import { aiProvider } from '../services/ai/aiProvider.js';
import { enqueueTask } from '../services/agent/taskQueue.js';
import { validateExternalUrlSync } from '../utils/urlValidator.js';

const router = express.Router();

function isValidExternalHttpUrl(val) {
  try {
    validateExternalUrlSync(val);
    return true;
  } catch {
    return false;
  }
}

const importJobSchema = z.object({
  title: z.string().min(2),
  company: z.string().min(2),
  description: z.string().min(10),
  location: z.string().optional(),
  originalUrl: z
    .string()
    .min(4)
    .refine(isValidExternalHttpUrl, {
      message: 'originalUrl must be a valid public http:// or https:// URL',
    }),
  externalJobId: z.string().optional(),
  sourceType: z
    .enum([
      'linkedin_email_alert',
      'manual_linkedin_import',
      'linkedin_browser',
      'naukri_browser',
      'authorized_api',
      'company_career',
      'rss_feed',
      'employer_ats',
      'manual_import',
      'demo_seed',
    ])
    .optional(),
  sourceName: z.string().optional(),
  requiredSkills: z.array(z.string()).optional(),
  preferredSkills: z.array(z.string()).optional(),
  salaryText: z.string().optional(),
  salaryMin: z.number().optional(),
  salaryMax: z.number().optional(),
  experienceMin: z.number().optional(),
  experienceMax: z.number().optional(),
  experienceText: z.string().optional(),
  educationRequirement: z.string().optional(),
  employmentType: z.enum(['Full-time', 'Internship', 'Contract', 'Part-time']).optional(),
  workMode: z.enum(['Remote', 'Hybrid', 'Work From Office']).optional(),
  submissionSupport: z
    .object({
      supported: z.boolean().optional(),
      method: z
        .enum([
          'none',
          'employer_ats_api',
          'authorized_partner_api',
          'linkedin_browser',
          'naukri_browser',
          'demo_simulation',
        ])
        .optional(),
      endpointUrl: z
        .string()
        .trim()
        .refine(
          (val) => {
            if (!val) return true;
            return isValidExternalHttpUrl(val);
          },
          { message: 'Authorized ATS endpointUrl must be a valid public http:// or https:// URL' }
        )
        .optional(),
      adapterName: z.string().optional(),
      requiredQuestions: z
        .array(
          z.object({
            key: z.string(),
            question: z.string(),
            required: z.boolean().optional(),
          })
        )
        .optional(),
    })
    .optional(),
  enqueueForAgent: z.boolean().optional(),
});

router.get('/matches', requireAuth, async (req, res, next) => {
  try {
    const matches = await JobMatch.find({ userId: req.userId })
      .populate('jobId')
      .sort({ overallScore: -1, analyzedAt: -1 });
    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const {
      search,
      role,
      location,
      workMode,
      employmentType,
      skill,
      eligibility,
      experienceMax,
      minSalary,
      postedDays,
    } = req.query;

    const filter = { userId: req.userId };
    const andClauses = [];

    if (search) {
      const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
      andClauses.push({
        $or: [{ title: rx }, { company: rx }, { description: rx }, { requiredSkills: rx }],
      });
    }
    if (role) {
      filter.title = new RegExp(escapeRegex(String(role).trim()), 'i');
    }
    if (location) {
      filter.location = new RegExp(escapeRegex(String(location).trim()), 'i');
    }
    if (workMode) {
      filter.workMode = String(workMode);
    }
    if (employmentType) {
      filter.employmentType = String(employmentType);
    }
    if (skill) {
      filter.requiredSkills = new RegExp(escapeRegex(String(skill).trim()), 'i');
    }
    if (experienceMax !== undefined && experienceMax !== '') {
      const expNum = Number(experienceMax);
      if (!Number.isFinite(expNum) || expNum < 0) {
        throw new AppError('experienceMax must be a non-negative number', 400);
      }
      filter.experienceMin = { $lte: expNum };
    }
    if (minSalary !== undefined && minSalary !== '') {
      const salNum = Number(minSalary);
      if (!Number.isFinite(salNum) || salNum < 0) {
        throw new AppError('minSalary must be a non-negative number', 400);
      }
      andClauses.push({
        $or: [
          { salaryMax: { $gte: salNum } },
          { salaryMin: { $gte: salNum } },
        ],
      });
    }
    if (postedDays !== undefined && postedDays !== '') {
      const daysNum = Number(postedDays);
      if (!Number.isFinite(daysNum) || daysNum < 0) {
        throw new AppError('postedDays must be a non-negative number', 400);
      }
      if (daysNum > 0) {
        filter.postedAt = { $gte: new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000) };
      }
    }
    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }

    const limitNum = req.query.limit
      ? Math.max(1, Math.min(500, Number(req.query.limit) || 200))
      : String(req.query.sort || 'newest') === 'match'
        ? 500
        : 200;
    const sortKey = String(req.query.sort || 'newest');
    const dbSort =
      sortKey === 'salary'
        ? { salaryMax: -1, detectedAt: -1 }
        : sortKey === 'company'
          ? { company: 1, title: 1 }
          : { detectedAt: -1, postedAt: -1 };

    const [totalInDb, jobs] = await Promise.all([
      Job.countDocuments(filter),
      Job.find(filter).sort(dbSort).limit(limitNum),
    ]);
    const jobIds = jobs.map((j) => j._id);

    const [matches, applications] = await Promise.all([
      JobMatch.find({ userId: req.userId, jobId: { $in: jobIds } }),
      Application.find({ userId: req.userId, jobId: { $in: jobIds } }),
    ]);

    const matchMap = new Map(matches.map((m) => [String(m.jobId), m]));
    const appMap = new Map(applications.map((a) => [String(a.jobId), a]));

    let enriched = jobs.map((j) => ({
      ...j.toObject(),
      match: matchMap.get(String(j._id)) || null,
      application: appMap.get(String(j._id)) || null,
    }));

    if (sortKey === 'match') {
      enriched.sort((a, b) => (b.match?.overallScore ?? -1) - (a.match?.overallScore ?? -1));
    }

    if (eligibility) {
      enriched = enriched.filter((item) => item.match?.eligibilityStatus === eligibility);
    }

    res.json({
      jobs: enriched,
      total: enriched.length,
      totalInDb,
      truncated: totalInDb > jobs.length,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const job = await Job.findOne({ _id: req.params.id, userId: req.userId });
    if (!job) throw new AppError('Job not found', 404);

    const [match, application] = await Promise.all([
      JobMatch.findOne({ userId: req.userId, jobId: job._id }),
      Application.findOne({ userId: req.userId, jobId: job._id }).populate('resumeId', 'title isTailored'),
    ]);

    res.json({ job, match, application });
  } catch (err) {
    next(err);
  }
});

router.post('/import', requireAuth, validateBody(importJobSchema), async (req, res, next) => {
  try {
    const payload = req.validatedBody;
    const result = await importJobForUser(req.userId, payload, { isDemo: req.user.isDemo });

    if (result.duplicate) {
      return res.status(200).json({
        duplicate: true,
        message: 'Duplicate job detected — skipped creating a duplicate record.',
        job: result.job,
      });
    }

    // Immediately compute initial AI match if profile exists
    const [profile, defaultResume] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Resume.findOne({ userId: req.userId, isTailored: false }).sort({ isDefault: -1 }),
    ]);

    let match = null;
    if (profile) {
      const matchData = aiProvider.matchCandidateToJob({
        profile,
        resume: defaultResume,
        job: result.job,
      });
      match = await JobMatch.findOneAndUpdate(
        { userId: req.userId, jobId: result.job._id },
        { $set: matchData },
        { upsert: true, new: true }
      );
    }

    let queuedTask = null;
    if (payload.enqueueForAgent !== false) {
      const q = await enqueueTask({
        userId: req.userId,
        type: 'PROCESS_JOB',
        payload: { jobId: String(result.job._id) },
        idempotencyKey: `PROCESS_JOB:${req.userId}:${result.job._id}`,
        isDemo: Boolean(req.user.isDemo),
      });
      queuedTask = q.task;
    }

    res.status(201).json({
      duplicate: false,
      job: result.job,
      match,
      queuedTask,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/analyze', requireAuth, async (req, res, next) => {
  try {
    const [profile, defaultResume] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Resume.findOne({ userId: req.userId, isTailored: false }).sort({ isDefault: -1 }),
    ]);
    if (!profile) {
      throw new AppError('Complete your Candidate Profile before running AI analysis', 400);
    }

    const query = { userId: req.userId };
    if (req.body?.jobId !== undefined && req.body?.jobId !== '') {
      if (typeof req.body.jobId !== 'string' || !mongoose.Types.ObjectId.isValid(req.body.jobId)) {
        throw new AppError('Invalid jobId', 400);
      }
      query._id = req.body.jobId;
    }
    const jobs = await Job.find(query);

    const results = [];
    for (const job of jobs) {
      const matchData = aiProvider.matchCandidateToJob({ profile, resume: defaultResume, job });
      const match = await JobMatch.findOneAndUpdate(
        { userId: req.userId, jobId: job._id },
        { $set: { ...matchData, analyzedAt: new Date() } },
        { upsert: true, new: true }
      );
      results.push({ jobId: job._id, title: job.title, company: job.company, match });
    }

    res.json({ analyzedCount: results.length, results });
  } catch (err) {
    next(err);
  }
});

export default router;
