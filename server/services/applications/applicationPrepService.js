import { Application } from '../../models/Application.js';
import { ApplicationLog } from '../../models/ApplicationLog.js';
import { Resume } from '../../models/Resume.js';
import { aiProvider } from '../ai/aiProvider.js';
import { analyzeResume } from '../resume/resumeAnalyzer.js';

function mapProfileFields(profile, resume, coverLetter) {
  const p = profile?.personalInfo || {};
  const edu = profile?.education || {};
  const emp = profile?.employment || {};
  const add = profile?.additionalInfo || {};
  const skills = [
    ...(profile?.technicalSkills?.languages || []),
    ...(profile?.technicalSkills?.frontend || []),
    ...(profile?.technicalSkills?.backend || []),
    ...(profile?.technicalSkills?.databases || []),
    ...(profile?.technicalSkills?.frameworks || []),
    ...(profile?.technicalSkills?.tools || []),
  ];

  return {
    fullName: p.fullName || '',
    email: p.email || '',
    phone: p.phone || '',
    location: p.currentLocation || '',
    linkedinUrl: p.linkedinUrl || '',
    githubUrl: p.githubUrl || '',
    portfolioUrl: p.portfolioUrl || '',
    education: `${edu.degree || edu.highestQualification || ''}${edu.branch ? ` in ${edu.branch}` : ''}`.trim(),
    college: edu.college || '',
    university: edu.university || '',
    graduationYear: edu.graduationYear || null,
    score: edu.scoreValue ? `${edu.scoreValue} ${edu.scoreType || ''}`.trim() : '',
    experience:
      emp.status === 'Experienced'
        ? `${emp.totalExperienceYears || 0} years`
        : `Fresher (${emp.internshipExperience || 'Academic projects'})`,
    noticePeriodDays: emp.noticePeriodDays ?? 0,
    skills: [...new Set(skills)],
    projects: add.projects || [],
    internships: emp.previousEmployment?.filter((e) => e.isInternship) || [],
    certifications: add.certifications || [],
    resumeId: resume?._id ? String(resume._id) : '',
    resumeTitle: resume?.title || '',
    coverLetter,
  };
}

function answerSupportedQuestion(q, profile) {
  const key = String(q.key || '').toLowerCase();
  const text = String(q.question || '').toLowerCase();
  const p = profile?.personalInfo || {};
  const edu = profile?.education || {};
  const emp = profile?.employment || {};
  const add = profile?.additionalInfo || {};

  if (key.includes('name') || text.includes('full name')) {
    return { answer: p.fullName || '', verified: Boolean(p.fullName) };
  }
  if (key.includes('email') || text.includes('email')) {
    return { answer: p.email || '', verified: Boolean(p.email) };
  }
  if (key.includes('phone') || text.includes('phone') || text.includes('mobile')) {
    return { answer: p.phone || '', verified: Boolean(p.phone) };
  }
  if (key.includes('location') || text.includes('current location') || text.includes('city')) {
    return { answer: p.currentLocation || '', verified: Boolean(p.currentLocation) };
  }
  if (key.includes('linkedin') || text.includes('linkedin')) {
    return { answer: p.linkedinUrl || '', verified: Boolean(p.linkedinUrl) };
  }
  if (key.includes('github') || text.includes('github')) {
    return { answer: p.githubUrl || '', verified: Boolean(p.githubUrl) };
  }
  if (key.includes('graduation') || text.includes('graduation year')) {
    return {
      answer: edu.graduationYear ? String(edu.graduationYear) : '',
      verified: Boolean(edu.graduationYear),
    };
  }
  if (key.includes('college') || text.includes('college') || text.includes('university')) {
    const val = edu.college || edu.university || '';
    return { answer: val, verified: Boolean(val) };
  }
  if (key.includes('cgpa') || key.includes('gpa') || text.includes('cgpa') || text.includes('percentage')) {
    return {
      answer: edu.scoreValue != null ? `${edu.scoreValue} ${edu.scoreType || 'CGPA'}` : '',
      verified: edu.scoreValue != null,
    };
  }
  if (key.includes('experience') || text.includes('years of experience')) {
    return {
      answer: String(emp.totalExperienceYears ?? 0),
      verified: emp.totalExperienceYears !== undefined,
    };
  }
  if (key.includes('notice') || text.includes('notice period')) {
    return {
      answer: `${emp.noticePeriodDays ?? 0} days`,
      verified: emp.noticePeriodDays !== undefined,
    };
  }
  if (key.includes('work_mode') || text.includes('work mode')) {
    const modes = add.workMode || [];
    return {
      answer: modes.length ? modes.join(', ') : '',
      verified: modes.length > 0,
    };
  }
  if (key.includes('relocat') || text.includes('relocat')) {
    const val = add.willingToRelocate || '';
    return { answer: val, verified: Boolean(val) };
  }
  if (
    key.includes('expected_ctc') ||
    key.includes('expected_salary') ||
    text.includes('expected annual ctc') ||
    text.includes('expected ctc') ||
    text.includes('expected salary')
  ) {
    const val = add.expectedSalaryLpa || '';
    return { answer: val, verified: Boolean(val) };
  }
  if (
    key.includes('work_auth') ||
    key.includes('authorized') ||
    text.includes('authorized to work') ||
    text.includes('work authorization') ||
    text.includes('legally authorized')
  ) {
    const val = add.workAuthorized || '';
    return { answer: val, verified: Boolean(val) };
  }
  if (key.includes('degree') || text.includes('highest degree') || text.includes('qualification')) {
    const val = edu.degree || edu.highestQualification || '';
    return { answer: val, verified: Boolean(val) };
  }
  if (key.includes('branch') || text.includes('specialization') || text.includes('major')) {
    const val = edu.branch || '';
    return { answer: val, verified: Boolean(val) };
  }
  if (key.includes('portfolio') || key.includes('website')) {
    const val = p.portfolioUrl || p.githubUrl || '';
    return { answer: val, verified: Boolean(val) };
  }

  // Check user's saved reusable screening answers bank
  const savedAnswers = Array.isArray(add.screeningAnswers) ? add.screeningAnswers : [];
  const matchedSaved = savedAnswers.find((sa) => {
    const sKey = String(sa.fieldKey || '').toLowerCase().trim();
    const sQ = String(sa.question || '').toLowerCase().trim();
    if (!sa.answer) return false;
    return (
      (sKey &&
        (key === sKey ||
          (sKey.length >= 3 && key.includes(sKey)) ||
          (sKey.length >= 3 && text && text.includes(sKey.replace(/_/g, ' '))))) ||
      (sQ &&
        text &&
        (text === sQ ||
          (sQ.length >= 3 && text.includes(sQ)) ||
          (text.length >= 3 && sQ.includes(text))))
    );
  });
  if (matchedSaved) {
    return { answer: String(matchedSaved.answer).trim(), verified: true };
  }

  // Unknown question: NEVER fabricate!
  return { answer: '', verified: false };
}

export async function selectOrGenerateResume({ userId, profile, job, preference = 'tailored_per_job' }) {
  const userResumes = await Resume.find({ userId, isTailored: false }).sort({
    isDefault: -1,
    'analysis.atsScore': -1,
    createdAt: -1,
  });
  const baseResume = userResumes[0] || null;

  if (preference === 'default_resume' && baseResume) {
    return baseResume;
  }

  if (preference === 'highest_ats' && userResumes.length > 0) {
    return [...userResumes].sort(
      (a, b) => (b.analysis?.atsScore || 0) - (a.analysis?.atsScore || 0)
    )[0];
  }

  // Generate tailored resume specifically for this job (never inventing unverified data!)
  const existingTailored = await Resume.findOne({
    userId,
    isTailored: true,
    tailoredForJobId: job._id,
  });
  if (existingTailored) return existingTailored;

  const tailoredContent = aiProvider.generateTailoredResume({ profile, baseResume, job });
  const parsedFromTailored = {
    personal: {
      fullName: profile?.personalInfo?.fullName || '',
      email: profile?.personalInfo?.email || '',
      phone: profile?.personalInfo?.phone || '',
      location: profile?.personalInfo?.currentLocation || '',
      linkedinUrl: profile?.personalInfo?.linkedinUrl || '',
      githubUrl: profile?.personalInfo?.githubUrl || '',
    },
    education: [profile?.education || {}],
    technicalSkills: tailoredContent.highlightedSkills,
    experience: tailoredContent.prioritizedExperience,
    projects: tailoredContent.prioritizedProjects,
    internships: (tailoredContent.prioritizedExperience || []).filter((e) => e.isInternship),
    certifications: tailoredContent.certificationsSection,
  };
  const analysis = analyzeResume({
    parsedData: parsedFromTailored,
    rawText: tailoredContent.renderedText,
    targetRoleSkills: job.requiredSkills || [],
  });

  return Resume.create({
    userId,
    title: `${job.title} — ${job.company} (Tailored ATS Resume)`,
    version: (baseResume?.version || 1) + 1,
    isDefault: false,
    isTailored: true,
    tailoredForJobId: job._id,
    rawText: tailoredContent.renderedText,
    parsedData: parsedFromTailored,
    tailoredContent,
    analysis,
    isDemo: Boolean(job.isDemo),
  });
}

export async function prepareApplicationForJob({
  userId,
  profile,
  job,
  match,
  resumePreference = 'tailored_per_job',
  actor = 'agent',
}) {
  const idempotencyKey = `${userId}:${job._id}`;
  let existing = await Application.findOne({ userId, jobId: job._id });
  if (existing && existing.status === 'Submitted') {
    return existing;
  }

  const resume = await selectOrGenerateResume({
    userId,
    profile,
    job,
    preference: resumePreference,
  });

  const coverLetter = await aiProvider.generateCoverLetter({ profile, job, match });
  const mappedProfileFields = mapProfileFields(profile, resume, coverLetter);

  const rawQuestions = [
    { key: 'full_name', question: 'Full Name', required: true },
    { key: 'email', question: 'Email Address', required: true },
    { key: 'phone', question: 'Phone Number', required: true },
    ...(job.submissionSupport?.requiredQuestions || []),
  ];

  const questionMap = new Map();
  for (const q of rawQuestions) {
    const plainQ = typeof q?.toObject === 'function' ? q.toObject() : q;
    const k = String(plainQ?.key || '').trim();
    if (!k) continue;
    if (!questionMap.has(k)) {
      questionMap.set(k, { ...plainQ, key: k });
    } else {
      const existingQ = questionMap.get(k);
      questionMap.set(k, {
        ...existingQ,
        question: plainQ.question || existingQ.question,
        required: Boolean(existingQ.required || plainQ.required !== false),
      });
    }
  }
  const baseQuestions = Array.from(questionMap.values());

  const preparedAnswers = [];
  const missingRequiredFields = [];

  for (const q of baseQuestions) {
    // Preserve user-supplied answers if already provided on existing application
    const prevAnswer = existing?.preparedAnswers?.find((a) => a.fieldKey === q.key);
    if (prevAnswer && prevAnswer.answer && !prevAnswer.requiresUserInput) {
      preparedAnswers.push(prevAnswer);
      continue;
    }

    const res = answerSupportedQuestion(q, profile);
    const requiresUserInput = Boolean(q.required !== false && (!res.verified || !res.answer));
    if (requiresUserInput) {
      missingRequiredFields.push(q.question || q.key);
    }
    preparedAnswers.push({
      fieldKey: q.key,
      question: q.question || q.key,
      answer: res.answer,
      verifiedFromProfile: res.verified,
      requiresUserInput,
    });
  }

  const nextStatus =
    missingRequiredFields.length > 0 ? 'Preparing' : 'Ready for Submission';

  const prevStatus = existing?.status || 'New';

  if (existing) {
    existing.jobMatchId = match?._id || existing.jobMatchId;
    existing.resumeId = resume._id;
    existing.coverLetter = coverLetter;
    existing.mappedProfileFields = mappedProfileFields;
    existing.preparedAnswers = preparedAnswers;
    existing.missingRequiredFields = missingRequiredFields;
    existing.status = nextStatus;
    if (nextStatus === 'Ready for Submission') {
      existing.failureReason = '';
      existing.skipReason = '';
    }
    await existing.save();
  } else {
    existing = await Application.create({
      userId,
      jobId: job._id,
      jobMatchId: match?._id || null,
      resumeId: resume._id,
      coverLetter,
      mappedProfileFields,
      preparedAnswers,
      missingRequiredFields,
      status: nextStatus,
      idempotencyKey,
      isDemo: Boolean(job.isDemo),
    });
  }

  await ApplicationLog.create({
    userId,
    applicationId: existing._id,
    action: 'APPLICATION_PREPARED',
    actor,
    previousStatus: prevStatus,
    newStatus: nextStatus,
    details: {
      resumeId: String(resume._id),
      missingRequiredFields,
    },
  });

  return existing;
}
