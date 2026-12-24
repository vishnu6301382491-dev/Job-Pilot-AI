import express from 'express';
import { DemoSession } from '../models/DemoSession.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { seedDemoDataForUser, runRequiredDemoScenario } from '../services/demo/demoService.js';
import { getDemoRecruiterScenarioJob } from '../services/demo/demoData.js';
import { importJobForUser } from '../services/jobs/jobImportService.js';
import { enqueueTask } from '../services/agent/taskQueue.js';

const router = express.Router();

function requireDemoUser(req, _res, next) {
  if (!req.user?.isDemo) {
    return next(
      new AppError(
        'Demo Center seed and reset actions are restricted to Guest Demo accounts so your real profile, resumes, and applications cannot be overwritten. Please switch to Guest Demo Login.',
        403
      )
    );
  }
  next();
}

router.get('/status', requireAuth, async (req, res, next) => {
  try {
    const session = req.user?.isDemo ? await DemoSession.findOne({ userId: req.userId }) : null;
    res.json({ session, isDemo: Boolean(req.user?.isDemo) });
  } catch (err) {
    next(err);
  }
});

router.post('/load-sample', requireAuth, requireDemoUser, async (req, res, next) => {
  try {
    const result = await seedDemoDataForUser(req.userId, { resetExisting: false });
    res.json({
      message: 'Sample candidate profile, resumes, and 20 demo jobs loaded.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/simulate-job', requireAuth, requireDemoUser, async (req, res, next) => {
  try {
    const jobPayload = getDemoRecruiterScenarioJob();
    const { job } = await importJobForUser(req.userId, jobPayload, { isDemo: true });
    const q = await enqueueTask({
      userId: req.userId,
      type: 'PROCESS_JOB',
      payload: { jobId: String(job._id) },
      idempotencyKey: `PROCESS_JOB:${req.userId}:${job._id}`,
      isDemo: true,
    });
    res.status(201).json({
      message: 'Simulated recruiter job notification arrived and queued for analysis.',
      job,
      task: q.task,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/run-full-workflow', requireAuth, requireDemoUser, async (req, res, next) => {
  try {
    const result = await runRequiredDemoScenario(req.userId);
    res.json({
      message: 'Full demo autonomous workflow executed successfully.',
      scenario: result,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset', requireAuth, requireDemoUser, async (req, res, next) => {
  try {
    const result = await seedDemoDataForUser(req.userId, { resetExisting: true });
    res.json({
      message: 'Demo data reset to clean baseline.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
