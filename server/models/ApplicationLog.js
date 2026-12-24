import mongoose from 'mongoose';

const applicationLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
      index: true,
    },
    action: { type: String, required: true },
    actor: { type: String, enum: ['agent', 'user', 'worker', 'system'], default: 'system' },
    previousStatus: { type: String, default: '' },
    newStatus: { type: String, default: '' },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

applicationLogSchema.index({ userId: 1, createdAt: -1 });

export const ApplicationLog = mongoose.model('ApplicationLog', applicationLogSchema);
