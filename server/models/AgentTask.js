import mongoose from 'mongoose';

const agentTaskSchema = new mongoose.Schema(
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
        'PROCESS_JOB',
        'SYNC_SOURCE',
        'PREPARE_APPLICATION',
        'SUBMIT_APPLICATION',
        'SEARCH_AND_APPLY_PLATFORM',
        'SUBMIT_BROWSER_APPLICATION',
        'DISCOVER_JOBS',
      ],
      required: true,
    },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['Pending', 'Processing', 'Completed', 'Failed', 'Retry Scheduled', 'Cancelled'],
      default: 'Pending',
      index: true,
    },
    idempotencyKey: { type: String, unique: true, sparse: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    nextRunAt: { type: Date, default: Date.now, index: true },
    lockedBy: { type: String, default: null },
    lockedAt: { type: Date, default: null },
    timeoutAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    errorLogs: [
      {
        attempt: Number,
        message: String,
        at: { type: Date, default: Date.now },
      },
    ],
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

agentTaskSchema.index({ status: 1, nextRunAt: 1 });
agentTaskSchema.index({ userId: 1, createdAt: -1 });

export const AgentTask = mongoose.model('AgentTask', agentTaskSchema);
