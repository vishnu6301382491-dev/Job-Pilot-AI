import mongoose from 'mongoose';

const jobMatchSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
      index: true,
    },
    overallScore: { type: Number, required: true, min: 0, max: 100 },
    breakdown: {
      mandatorySkills: { type: Number, default: 0, min: 0, max: 35 },
      preferredSkills: { type: Number, default: 0, min: 0, max: 15 },
      education: { type: Number, default: 0, min: 0, max: 15 },
      experience: { type: Number, default: 0, min: 0, max: 15 },
      role: { type: Number, default: 0, min: 0, max: 10 },
      locationWorkMode: { type: Number, default: 0, min: 0, max: 5 },
      otherPreferences: { type: Number, default: 0, min: 0, max: 5 },
    },
    strongMatches: [{ type: String }],
    missingSkills: [{ type: String }],
    preferredMatches: [{ type: String }],
    educationEligible: { type: Boolean, default: true },
    educationReason: { type: String, default: '' },
    experienceEligible: { type: Boolean, default: true },
    experienceReason: { type: String, default: '' },
    preferenceEligible: { type: Boolean, default: true },
    preferenceReason: { type: String, default: '' },
    mandatoryFailureReason: { type: String, default: '' },
    unknownRequirements: [{ type: String }],
    eligibilityStatus: {
      type: String,
      enum: ['Eligible', 'Not Eligible', 'Needs Review'],
      required: true,
      index: true,
    },
    explanation: { type: String, default: '' },
    analyzedBy: { type: String, default: 'deterministic-local-ai' },
    analyzedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

jobMatchSchema.index({ userId: 1, jobId: 1 }, { unique: true });

export const JobMatch = mongoose.model('JobMatch', jobMatchSchema);
