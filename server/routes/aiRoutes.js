import express from 'express';
import { CandidateProfile } from '../models/CandidateProfile.js';
import { Job } from '../models/Job.js';
import { JobMatch } from '../models/JobMatch.js';
import { Resume } from '../models/Resume.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { aiProvider } from '../services/ai/aiProvider.js';
import {
  prepareApplicationForJob,
  selectOrGenerateResume,
} from '../services/applications/applicationPrepService.js';

const router = express.Router();

router.post('/match', requireAuth, async (req, res, next) => {
  try {
    const { jobId } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);

    const [profile, job, defaultResume] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Job.findOne({ _id: jobId, userId: req.userId }),
      Resume.findOne({ userId: req.userId, isTailored: false }).sort({ isDefault: -1 }),
    ]);

    if (!profile) throw new AppError('Candidate profile not found', 404);
    if (!job) throw new AppError('Job not found', 404);

    const matchData = aiProvider.matchCandidateToJob({ profile, resume: defaultResume, job });
    const match = await JobMatch.findOneAndUpdate(
      { userId: req.userId, jobId: job._id },
      { $set: { ...matchData, analyzedAt: new Date() } },
      { upsert: true, new: true }
    );

    res.json({ match, aiMode: aiProvider.getMode() });
  } catch (err) {
    next(err);
  }
});

router.post('/generate-resume', requireAuth, async (req, res, next) => {
  try {
    const { jobId } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);

    const [profile, job] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Job.findOne({ _id: jobId, userId: req.userId }),
    ]);
    if (!profile) throw new AppError('Candidate profile not found', 404);
    if (!job) throw new AppError('Job not found', 404);

    // Force fresh tailored resume generation when explicitly requested
    await Resume.deleteMany({ userId: req.userId, isTailored: true, tailoredForJobId: job._id });
    const resume = await selectOrGenerateResume({
      userId: req.userId,
      profile,
      job,
      preference: 'tailored_per_job',
    });

    res.status(201).json({ resume });
  } catch (err) {
    next(err);
  }
});

router.post('/generate-cover-letter', requireAuth, async (req, res, next) => {
  try {
    const { jobId } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);

    const [profile, job, match] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Job.findOne({ _id: jobId, userId: req.userId }),
      JobMatch.findOne({ userId: req.userId, jobId }),
    ]);
    if (!profile) throw new AppError('Candidate profile not found', 404);
    if (!job) throw new AppError('Job not found', 404);

    const coverLetter = await aiProvider.generateCoverLetter({ profile, job, match });
    res.json({ coverLetter, aiMode: aiProvider.getMode() });
  } catch (err) {
    next(err);
  }
});

router.post('/prepare-answers', requireAuth, async (req, res, next) => {
  try {
    const { jobId } = req.body;
    if (!jobId) throw new AppError('jobId is required', 400);

    const [profile, job, match] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Job.findOne({ _id: jobId, userId: req.userId }),
      JobMatch.findOne({ userId: req.userId, jobId }),
    ]);
    if (!profile) throw new AppError('Candidate profile not found', 404);
    if (!job) throw new AppError('Job not found', 404);

    const application = await prepareApplicationForJob({
      userId: req.userId,
      profile,
      job,
      match,
      actor: 'user',
    });

    res.json({
      application,
      preparedAnswers: application.preparedAnswers,
      missingRequiredFields: application.missingRequiredFields,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
