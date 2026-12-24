import mongoose from 'mongoose';

const integrationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: [
        'linkedin_alert_import',
        'gmail_oauth',
        'authorized_job_api',
        'company_career',
        'rss_feed',
        'manual_import',
        'employer_ats',
      ],
      required: true,
    },
    displayName: { type: String, required: true },
    status: {
      type: String,
      enum: ['Connected', 'Disconnected', 'Authorization Required', 'Integration Unavailable'],
      default: 'Disconnected',
    },
    encryptedTokens: { type: String, default: '', select: false },
    tokenExpiresAt: { type: Date, default: null },
    scopes: [{ type: String }],
    accountEmail: { type: String, default: '' },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    lastSyncAt: { type: Date, default: null },
    lastSyncError: { type: String, default: '' },
    importedJobCount: { type: Number, default: 0 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

integrationSchema.index({ userId: 1, provider: 1 }, { unique: true });

integrationSchema.methods.toSafeJSON = function () {
  const obj = this.toObject();
  delete obj.encryptedTokens;
  return obj;
};

export const Integration = mongoose.model('Integration', integrationSchema);
