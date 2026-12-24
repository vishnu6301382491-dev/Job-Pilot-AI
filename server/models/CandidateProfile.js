import mongoose from 'mongoose';

const projectSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    technologies: [{ type: String, trim: true }],
    url: { type: String, default: '' },
    verified: { type: Boolean, default: true },
  },
  { _id: false }
);

const employmentEntrySchema = new mongoose.Schema(
  {
    company: { type: String, required: true, trim: true },
    role: { type: String, required: true, trim: true },
    duration: { type: String, default: '' },
    description: { type: String, default: '' },
    isInternship: { type: Boolean, default: false },
    isFictionalDemo: { type: Boolean, default: false },
  },
  { _id: false }
);

const candidateProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    personalInfo: {
      fullName: { type: String, default: '', trim: true },
      email: { type: String, default: '', trim: true },
      phone: { type: String, default: '', trim: true },
      currentLocation: { type: String, default: '', trim: true },
      preferredLocations: [{ type: String, trim: true }],
      linkedinUrl: { type: String, default: '', trim: true },
      githubUrl: { type: String, default: '', trim: true },
      portfolioUrl: { type: String, default: '', trim: true },
    },
    education: {
      highestQualification: { type: String, default: '', trim: true },
      degree: { type: String, default: '', trim: true },
      branch: { type: String, default: '', trim: true },
      college: { type: String, default: '', trim: true },
      university: { type: String, default: '', trim: true },
      graduationYear: { type: Number, min: 1970, max: 2035 },
      scoreType: { type: String, enum: ['CGPA', 'Percentage', 'GPA'], default: 'CGPA' },
      scoreValue: { type: Number, min: 0, max: 100 },
    },
    employment: {
      status: { type: String, enum: ['Fresher', 'Experienced'], default: 'Fresher' },
      totalExperienceYears: { type: Number, default: 0, min: 0, max: 60 },
      internshipExperience: { type: String, default: '' },
      currentCompany: { type: String, default: '' },
      previousEmployment: [employmentEntrySchema],
      noticePeriodDays: { type: Number, default: 0, min: 0, max: 365 },
    },
    technicalSkills: {
      languages: [{ type: String, trim: true }],
      frontend: [{ type: String, trim: true }],
      backend: [{ type: String, trim: true }],
      databases: [{ type: String, trim: true }],
      frameworks: [{ type: String, trim: true }],
      tools: [{ type: String, trim: true }],
      operatingSystems: [{ type: String, trim: true }],
    },
    additionalInfo: {
      projects: [projectSchema],
      certifications: [{ type: String, trim: true }],
      achievements: [{ type: String, trim: true }],
      preferredJobRoles: [{ type: String, trim: true }],
      keywords: [{ type: String, trim: true }],
      preferredSalaryMin: { type: Number, default: 0, min: 0 },
      preferredSalaryCurrency: { type: String, default: 'INR' },
      workMode: [{ type: String, enum: ['Remote', 'Hybrid', 'Work From Office'] }],
      employmentType: [{ type: String, enum: ['Full-time', 'Internship', 'Contract', 'Part-time'] }],
      preferredIndustries: [{ type: String, trim: true }],
      expectedSalaryLpa: { type: String, default: '', trim: true },
      willingToRelocate: { type: String, default: '', trim: true },
      workAuthorized: { type: String, default: '', trim: true },
      screeningAnswers: [
        {
          fieldKey: { type: String, required: true, trim: true },
          question: { type: String, default: '', trim: true },
          answer: { type: String, required: true, trim: true },
        },
      ],
    },
    verifiedByCandidate: { type: Boolean, default: true },
    completenessScore: { type: Number, default: 0, min: 0, max: 100 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const CandidateProfile = mongoose.model('CandidateProfile', candidateProfileSchema);
