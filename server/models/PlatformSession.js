import mongoose from 'mongoose';

const platformSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    platform: {
      type: String,
      enum: ['linkedin', 'naukri'],
      required: true,
    },
    status: {
      type: String,
      enum: [
        'Connected',
        'Disconnected',
        'Authorization Required',
        'CAPTCHA Paused',
        'Session Expired',
      ],
      default: 'Disconnected',
    },
    encryptedSessionData: {
      type: String,
      default: '',
      select: false,
    },
    accountLabel: {
      type: String,
      default: '',
      trim: true,
    },
    portalBaseUrl: {
      type: String,
      default: '',
      trim: true,
    },
    tosAccepted: {
      type: Boolean,
      default: false,
    },
    tosAcceptedAt: {
      type: Date,
      default: null,
    },
    lastVerifiedAt: {
      type: Date,
      default: null,
    },
    lastSyncAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: '',
    },
    isDemo: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

platformSessionSchema.index({ userId: 1, platform: 1 }, { unique: true });

platformSessionSchema.methods.toSafeJSON = function () {
  const obj = this.toObject();
  delete obj.encryptedSessionData;
  return obj;
};

export const PlatformSession = mongoose.model('PlatformSession', platformSessionSchema);
