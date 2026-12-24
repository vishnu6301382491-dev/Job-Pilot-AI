import mongoose from 'mongoose';

const agentActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null },
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Application', default: null },
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'AgentTask', default: null },
    stage: {
      type: String,
      enum: [
        'Monitoring Jobs',
        'New Job Detected',
        'Analyzing',
        'Eligible',
        'Not Eligible',
        'Preparing Resume',
        'Preparing Application',
        'Authorized Submission',
        'Browser Automation',
        'Submitted',
        'Submission Failed',
        'Needs Manual Submission',
        'CAPTCHA Paused',
        'Paused',
        'Resumed',
        'Emergency Stopped',
        'Enabled',
        'Disabled',
        'Source Sync',
        'System',
      ],
      required: true,
    },
    level: { type: String, enum: ['info', 'success', 'warning', 'error'], default: 'info' },
    message: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

agentActivitySchema.index({ userId: 1, createdAt: -1 });

export const AgentActivity = mongoose.model('AgentActivity', agentActivitySchema);
