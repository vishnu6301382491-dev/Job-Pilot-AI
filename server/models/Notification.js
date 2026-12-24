import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'NEW_JOB_DETECTED',
        'APPLICATION_PREPARING',
        'APPLICATION_SUCCESS',
        'MANUAL_SUBMISSION_REQUIRED',
        'REVIEW_BEFORE_SUBMIT',
        'CAPTCHA_DETECTED',
        'SUBMISSION_FAILED',
        'AGENT_STATUS',
        'SYSTEM',
      ],
      required: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    metadata: {
      jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null },
      applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Application', default: null },
      company: { type: String, default: '' },
      jobTitle: { type: String, default: '' },
      matchScore: { type: Number, default: null },
      eligibility: { type: String, default: '' },
      agentStatus: { type: String, default: '' },
      submissionMethod: { type: String, default: '' },
      submissionMode: { type: String, default: '' },
      applicationStatus: { type: String, default: '' },
      originalUrl: { type: String, default: '' },
      submissionTime: { type: Date, default: null },
    },
    isRead: { type: Boolean, default: false, index: true },
    channelStatus: {
      inApp: { type: Boolean, default: true },
      emailSent: { type: Boolean, default: false },
      emailError: { type: String, default: '' },
    },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
