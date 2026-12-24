import mongoose from 'mongoose';

const preparedAnswerSchema = new mongoose.Schema(
  {
    fieldKey: { type: String, required: true },
    question: { type: String, required: true },
    answer: { type: String, default: '' },
    verifiedFromProfile: { type: Boolean, default: false },
    requiresUserInput: { type: Boolean, default: false },
  },
  { _id: false }
);

const applicationSchema = new mongoose.Schema(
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
    jobMatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JobMatch',
      default: null,
    },
    resumeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Resume',
      default: null,
    },
    coverLetter: { type: String, default: '' },
    mappedProfileFields: { type: mongoose.Schema.Types.Mixed, default: {} },
    preparedAnswers: [preparedAnswerSchema],
    missingRequiredFields: [{ type: String }],
    status: {
      type: String,
      enum: [
        'New',
        'Analyzing',
        'Eligible',
        'Not Eligible',
        'Preparing',
        'Ready for Submission',
        'Submitted',
        'Needs Manual Submission',
        'Skipped',
        'Failed',
        'Interview',
        'Rejected',
        'Offer Received',
      ],
      default: 'New',
      index: true,
    },
    submissionMethod: {
      type: String,
      enum: [
        'Authorized API',
        'Employer ATS Adapter',
        'LinkedIn Browser',
        'Naukri Browser',
        'Browser Auto-Apply',
        'Demo Simulation',
        'Manual',
        'None',
      ],
      default: 'None',
    },
    submissionMode: {
      type: String,
      enum: [
        'REAL_API_CONFIRMED',
        'BROWSER_AUTOMATION_CONFIRMED',
        'DEMO_SUBMISSION',
        'MANUAL_REQUIRED',
        'NONE',
      ],
      default: 'NONE',
    },
    submissionConfirmation: {
      confirmationId: { type: String, default: '' },
      statusCode: { type: Number, default: null },
      endpoint: { type: String, default: '' },
      verifiedAt: { type: Date, default: null },
      rawSummary: { type: String, default: '' },
    },
    failureReason: { type: String, default: '' },
    skipReason: { type: String, default: '' },
    awaitingReview: { type: Boolean, default: false },
    submittingAt: { type: Date, default: null },
    idempotencyKey: { type: String, required: true, unique: true },
    appliedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

applicationSchema.index({ userId: 1, jobId: 1 }, { unique: true });
applicationSchema.index({ userId: 1, createdAt: -1 });

export const Application = mongoose.model('Application', applicationSchema);
