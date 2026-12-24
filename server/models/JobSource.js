import mongoose from 'mongoose';

const jobSourceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: [
        'linkedin_email_alert',
        'gmail_oauth',
        'authorized_api',
        'company_career',
        'rss_feed',
        'employer_ats',
        'manual_import',
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ['Connected', 'Disconnected', 'Authorization Required', 'Integration Unavailable'],
      default: 'Disconnected',
    },
    enabled: { type: Boolean, default: true },
    config: {
      feedUrl: { type: String, default: '' },
      apiEndpoint: { type: String, default: '' },
      companyDomain: { type: String, default: '' },
      pollingIntervalMinutes: { type: Number, default: 15 },
      senderFilter: { type: String, default: 'jobalerts-noreply@linkedin.com' },
      maxItems: { type: Number, default: 0 },
      filterKeywords: [{ type: String, trim: true }],
    },
    permissions: [{ type: String }],
    lastSyncAt: { type: Date, default: null },
    lastSyncError: { type: String, default: '' },
    importedCount: { type: Number, default: 0 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

jobSourceSchema.index({ userId: 1, type: 1 });

export const JobSource = mongoose.model('JobSource', jobSourceSchema);
