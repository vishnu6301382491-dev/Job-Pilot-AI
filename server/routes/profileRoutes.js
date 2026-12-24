import express from 'express';
import { z } from 'zod';
import { CandidateProfile } from '../models/CandidateProfile.js';
import { AgentSettings } from '../models/AgentSettings.js';
import { User } from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = express.Router();

const stringList = z.array(z.string().trim()).optional();

const profileUpdateSchema = z
  .object({
    personalInfo: z
      .object({
        fullName: z.string().trim().max(160).optional(),
        email: z.string().trim().max(160).optional(),
        phone: z.string().trim().max(40).optional(),
        currentLocation: z.string().trim().max(160).optional(),
        preferredLocations: stringList,
        linkedinUrl: z.string().trim().max(300).optional(),
        githubUrl: z.string().trim().max(300).optional(),
        portfolioUrl: z.string().trim().max(300).optional(),
      })
      .optional(),
    education: z
      .object({
        highestQualification: z.string().trim().max(120).optional(),
        degree: z.string().trim().max(120).optional(),
        branch: z.string().trim().max(120).optional(),
        college: z.string().trim().max(200).optional(),
        university: z.string().trim().max(200).optional(),
        graduationYear: z.number().int().min(1970).max(2035).optional(),
        scoreType: z.enum(['CGPA', 'Percentage', 'GPA']).optional(),
        scoreValue: z.number().min(0).max(100).optional(),
      })
      .optional(),
    employment: z
      .object({
        status: z.enum(['Fresher', 'Experienced']).optional(),
        totalExperienceYears: z.number().min(0).max(60).optional(),
        internshipExperience: z.string().max(2000).optional(),
        currentCompany: z.string().trim().max(160).optional(),
        noticePeriodDays: z.number().int().min(0).max(365).optional(),
        previousEmployment: z
          .array(
            z.object({
              company: z.string().trim().min(1),
              role: z.string().trim().min(1),
              duration: z.string().optional(),
              description: z.string().optional(),
              isInternship: z.boolean().optional(),
              isFictionalDemo: z.boolean().optional(),
            })
          )
          .optional(),
      })
      .optional(),
    technicalSkills: z
      .object({
        languages: stringList,
        frontend: stringList,
        backend: stringList,
        databases: stringList,
        frameworks: stringList,
        tools: stringList,
        operatingSystems: stringList,
      })
      .optional(),
    additionalInfo: z
      .object({
        projects: z
          .array(
            z.object({
              title: z.string().trim().min(1),
              description: z.string().optional(),
              technologies: stringList,
              url: z.string().optional(),
              verified: z.boolean().optional(),
            })
          )
          .optional(),
        certifications: stringList,
        achievements: stringList,
        preferredJobRoles: stringList,
        keywords: stringList,
        preferredSalaryMin: z.number().min(0).optional(),
        preferredSalaryCurrency: z.string().trim().max(10).optional(),
        workMode: z.array(z.enum(['Remote', 'Hybrid', 'Work From Office'])).optional(),
        employmentType: z.array(z.enum(['Full-time', 'Internship', 'Contract', 'Part-time'])).optional(),
        preferredIndustries: stringList,
        expectedSalaryLpa: z.string().trim().max(80).optional(),
        willingToRelocate: z.string().trim().max(80).optional(),
        workAuthorized: z.string().trim().max(80).optional(),
        screeningAnswers: z
          .array(
            z.object({
              fieldKey: z.string().trim().min(1).max(100),
              question: z.string().trim().max(300).optional(),
              answer: z.string().trim().min(1).max(1000),
            })
          )
          .max(100)
          .optional(),
      })
      .optional(),
    verifiedByCandidate: z.boolean().optional(),
  })
  .strict();

function computeProfileCompleteness(profile) {
  let score = 0;
  const p = profile.personalInfo || {};
  const edu = profile.education || {};
  const emp = profile.employment || {};
  const ts = profile.technicalSkills || {};
  const add = profile.additionalInfo || {};

  if (p.fullName) score += 10;
  if (p.email) score += 10;
  if (p.phone) score += 10;
  if (p.currentLocation) score += 5;
  if (edu.degree || edu.highestQualification) score += 15;
  if (edu.college) score += 5;
  if (edu.graduationYear) score += 5;
  const totalSkills = [
    ...(ts.languages || []),
    ...(ts.frontend || []),
    ...(ts.backend || []),
    ...(ts.databases || []),
    ...(ts.frameworks || []),
  ].length;
  if (totalSkills >= 4) score += 15;
  else if (totalSkills > 0) score += 8;

  if (emp.status) score += 10;
  if ((add.projects || []).length > 0) score += 10;
  if ((add.preferredJobRoles || []).length > 0) score += 5;

  return Math.min(100, score);
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    let profile = await CandidateProfile.findOne({ userId: req.userId });
    if (!profile) {
      profile = await CandidateProfile.create({
        userId: req.userId,
        personalInfo: { fullName: req.user.name, email: req.user.email },
      });
    }
    res.json({ profile });
  } catch (err) {
    next(err);
  }
});

router.put('/', requireAuth, validateBody(profileUpdateSchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    const existing =
      (await CandidateProfile.findOne({ userId: req.userId })) ||
      new CandidateProfile({ userId: req.userId });

    if (body.personalInfo) {
      existing.personalInfo = { ...existing.personalInfo?.toObject?.(), ...body.personalInfo };
    }
    if (body.education) {
      existing.education = { ...existing.education?.toObject?.(), ...body.education };
    }
    if (body.employment) {
      existing.employment = { ...existing.employment?.toObject?.(), ...body.employment };
    }
    if (body.technicalSkills) {
      existing.technicalSkills = {
        ...existing.technicalSkills?.toObject?.(),
        ...body.technicalSkills,
      };
    }
    if (body.additionalInfo) {
      existing.additionalInfo = {
        ...existing.additionalInfo?.toObject?.(),
        ...body.additionalInfo,
      };
    }
    if (typeof body.verifiedByCandidate === 'boolean') {
      existing.verifiedByCandidate = body.verifiedByCandidate;
    }

    existing.completenessScore = computeProfileCompleteness(existing);
    await existing.save();

    // Sync overlapping preferences to AgentSettings
    const settingsSync = {};
    if (body.personalInfo?.preferredLocations !== undefined) {
      settingsSync.preferredLocations = body.personalInfo.preferredLocations;
    }
    if (body.additionalInfo?.preferredJobRoles !== undefined) {
      settingsSync.preferredJobRoles = body.additionalInfo.preferredJobRoles;
    }
    if (body.additionalInfo?.preferredSalaryMin !== undefined) {
      settingsSync.minSalary = body.additionalInfo.preferredSalaryMin;
    }
    if (body.additionalInfo?.workMode !== undefined) {
      settingsSync.preferredWorkMode = body.additionalInfo.workMode;
    }
    if (body.additionalInfo?.keywords !== undefined) {
      settingsSync.keywords = body.additionalInfo.keywords;
    }
    if (Object.keys(settingsSync).length > 0) {
      await AgentSettings.findOneAndUpdate(
        { userId: req.userId },
        { $set: settingsSync },
        { upsert: true }
      );
    }

    if (existing.completenessScore >= 50 && !req.user.onboardingCompleted) {
      await User.updateOne({ _id: req.userId }, { $set: { onboardingCompleted: true } });
    }

    res.json({ profile: existing });
  } catch (err) {
    next(err);
  }
});

export default router;
