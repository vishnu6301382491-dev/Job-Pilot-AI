import mongoose from 'mongoose';

const resumeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true },
    originalFileName: { type: String, default: '' },
    filePath: { type: String, default: '' },
    mimeType: { type: String, default: 'text/plain' },
    fileSize: { type: Number, default: 0 },
    version: { type: Number, default: 1 },
    isDefault: { type: Boolean, default: false },
    isTailored: { type: Boolean, default: false },
    tailoredForJobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null },
    rawText: { type: String, default: '' },
    parsedData: {
      personal: {
        fullName: { type: String, default: '' },
        email: { type: String, default: '' },
        phone: { type: String, default: '' },
        location: { type: String, default: '' },
        linkedinUrl: { type: String, default: '' },
        githubUrl: { type: String, default: '' },
      },
      education: [{ type: mongoose.Schema.Types.Mixed }],
      technicalSkills: [{ type: String }],
      experience: [{ type: mongoose.Schema.Types.Mixed }],
      projects: [{ type: mongoose.Schema.Types.Mixed }],
      internships: [{ type: mongoose.Schema.Types.Mixed }],
      certifications: [{ type: String }],
    },
    tailoredContent: {
      summary: { type: String, default: '' },
      highlightedSkills: [{ type: String }],
      prioritizedProjects: [{ type: mongoose.Schema.Types.Mixed }],
      prioritizedExperience: [{ type: mongoose.Schema.Types.Mixed }],
      educationSection: [{ type: mongoose.Schema.Types.Mixed }],
      certificationsSection: [{ type: String }],
      verificationWarnings: [{ type: String }],
      renderedText: { type: String, default: '' },
    },
    analysis: {
      completenessScore: { type: Number, default: 0, min: 0, max: 100 },
      atsScore: { type: Number, default: 0, min: 0, max: 100 },
      missingRelevantSkills: [{ type: String }],
      suggestions: [{ type: String }],
      verificationFlags: [{ type: String }],
    },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

resumeSchema.index({ userId: 1, createdAt: -1 });

export const Resume = mongoose.model('Resume', resumeSchema);
