import express from 'express';
import fs from 'fs/promises';
import { Resume } from '../models/Resume.js';
import { CandidateProfile } from '../models/CandidateProfile.js';
import { requireAuth } from '../middleware/auth.js';
import { resumeUpload, verifyResumeMagicBytes } from '../middleware/upload.js';
import { AppError } from '../middleware/errorHandler.js';
import { extractTextFromResumeFile, parseResumeText } from '../services/resume/resumeParser.js';
import { analyzeResume } from '../services/resume/resumeAnalyzer.js';
import { buildResumePdfBuffer } from '../services/resume/resumePdfBuilder.js';

const router = express.Router();

router.post('/upload', requireAuth, resumeUpload.single('resume'), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new AppError('Please upload a PDF, DOCX, or TXT resume file', 400);
    }

    await verifyResumeMagicBytes(req.file.path, req.file.originalname);

    const rawText = await extractTextFromResumeFile(req.file.path, req.file.mimetype);
    if (!rawText || rawText.length < 15) {
      await fs.unlink(req.file.path).catch(() => {});
      throw new AppError('Could not extract readable text from uploaded resume', 400);
    }

    const parsedData = parseResumeText(rawText);
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const targetSkills = profile?.technicalSkills?.languages || [];
    const analysis = analyzeResume({ parsedData, rawText, targetRoleSkills: targetSkills });

    const count = await Resume.countDocuments({ userId: req.userId, isTailored: false });
    const isDefault = req.body.isDefault === 'true' || count === 0;
    if (isDefault) {
      await Resume.updateMany({ userId: req.userId }, { $set: { isDefault: false } });
    }

    const resume = await Resume.create({
      userId: req.userId,
      title: req.body.title || req.file.originalname.replace(/\.[^.]+$/, ''),
      originalFileName: req.file.originalname,
      filePath: req.file.path,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
      version: count + 1,
      isDefault,
      isTailored: false,
      rawText,
      parsedData,
      analysis,
      isDemo: Boolean(req.user.isDemo),
    });

    res.status(201).json({ resume });
  } catch (err) {
    if (req.file?.path) {
      await fs.unlink(req.file.path).catch(() => {});
    }
    next(err);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const resumes = await Resume.find({ userId: req.userId })
      .populate('tailoredForJobId', 'title company')
      .sort({ isDefault: -1, createdAt: -1 });
    res.json({ resumes });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.id, userId: req.userId }).populate(
      'tailoredForJobId',
      'title company'
    );
    if (!resume) throw new AppError('Resume not found', 404);
    res.json({ resume });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requireAuth, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.id, userId: req.userId });
    if (!resume) throw new AppError('Resume not found', 404);

    if (req.body?.title) resume.title = String(req.body.title).trim().slice(0, 160);
    if (req.body?.rawText) resume.rawText = String(req.body.rawText).slice(0, 200000);
    if (req.body?.parsedData !== undefined) {
      if (!req.body.parsedData || typeof req.body.parsedData !== 'object' || Array.isArray(req.body.parsedData)) {
        throw new AppError('parsedData must be a JSON object', 400);
      }
      resume.parsedData = { ...resume.parsedData?.toObject?.(), ...req.body.parsedData };
    }
    if (req.body.isDefault === true) {
      await Resume.updateMany({ userId: req.userId }, { $set: { isDefault: false } });
      resume.isDefault = true;
    }

    resume.analysis = analyzeResume({
      parsedData: resume.parsedData,
      rawText: resume.rawText,
    });
    await resume.save();
    res.json({ resume });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/analyze', requireAuth, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.id, userId: req.userId });
    if (!resume) throw new AppError('Resume not found', 404);

    const targetRoleSkills = Array.isArray(req.body.targetRoleSkills)
      ? req.body.targetRoleSkills
      : [];
    resume.analysis = analyzeResume({
      parsedData: resume.parsedData,
      rawText: resume.rawText,
      targetRoleSkills,
    });
    await resume.save();
    res.json({ resume, analysis: resume.analysis });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download', requireAuth, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.id, userId: req.userId });
    if (!resume) throw new AppError('Resume not found', 404);

    const sanitizedTitle = String(resume.title || 'resume').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    const safeName = `${sanitizedTitle || 'resume'}.pdf`;
    const pdfBuffer = await buildResumePdfBuffer(resume);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.id, userId: req.userId });
    if (!resume) throw new AppError('Resume not found', 404);

    if (resume.filePath) {
      await fs.unlink(resume.filePath).catch(() => {});
    }
    await Resume.deleteOne({ _id: resume._id });
    res.json({ message: 'Resume deleted successfully' });
  } catch (err) {
    next(err);
  }
});

export default router;
