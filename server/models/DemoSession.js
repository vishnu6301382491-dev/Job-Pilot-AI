import mongoose from 'mongoose';

const demoSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    active: { type: Boolean, default: true },
    seededAt: { type: Date, default: Date.now },
    lastResetAt: { type: Date, default: null },
    scenarioRuns: { type: Number, default: 0 },
    lastScenarioResult: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

export const DemoSession = mongoose.model('DemoSession', demoSessionSchema);
