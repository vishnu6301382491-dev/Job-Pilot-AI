import mongoose from 'mongoose';

const jobSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    externalJobId: { type: String, default: '', trim: true },
    sourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'JobSource', default: null },
    sourceType: {
      type: String,
      enum: [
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
      ],
      default: 'manual_import',
    },
    sourceName: { type: String, default: 'Manual Import' },
    title: { type: String, required: true, trim: true, index: true },
    company: { type: String, required: true, trim: true, index: true },
    description: { type: String, required: true },
    requiredSkills: [{ type: String, trim: true }],
    preferredSkills: [{ type: String, trim: true }],
    location: { type: String, default: 'Remote', trim: true },
    salaryText: { type: String, default: 'Not Disclosed' },
    salaryMin: { type: Number, default: 0 },
    salaryMax: { type: Number, default: 0 },
    experienceMin: { type: Number, default: 0 },
    experienceMax: { type: Number, default: 2 },
    experienceText: { type: String, default: '0-2 Years' },
    educationRequirement: { type: String, default: 'Bachelor in Computer Science or equivalent' },
    unknownMandatoryConditions: [{ type: String }],
    industry: { type: String, default: 'Information Technology' },
    employmentType: {
      type: String,
      enum: ['Full-time', 'Internship', 'Contract', 'Part-time'],
      default: 'Full-time',
    },
    workMode: {
      type: String,
      enum: ['Remote', 'Hybrid', 'Work From Office'],
      default: 'Work From Office',
    },
    originalUrl: { type: String, required: true, trim: true },
    postedAt: { type: Date, default: Date.now },
    detectedAt: { type: Date, default: Date.now, index: true },
    deadlineAt: { type: Date, default: null },
    fingerprint: { type: String, required: true },
    submissionSupport: {
      supported: { type: Boolean, default: false },
      method: {
        type: String,
        enum: [
          'none',
          'employer_ats_api',
          'authorized_partner_api',
          'linkedin_browser',
          'naukri_browser',
          'demo_simulation',
        ],
        default: 'none',
      },
      endpointUrl: { type: String, default: '' },
      adapterName: { type: String, default: '' },
      requiredQuestions: [
        {
          key: { type: String },
          question: { type: String },
          required: { type: Boolean, default: true },
        },
      ],
    },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

jobSchema.index({ userId: 1, fingerprint: 1 }, { unique: true });
jobSchema.index({ userId: 1, detectedAt: -1 });

export const Job = mongoose.model('Job', jobSchema);
