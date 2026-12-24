import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['candidate', 'demo', 'admin'], default: 'candidate' },
    isDemo: { type: Boolean, default: false },
    onboardingCompleted: { type: Boolean, default: false },
    resetPasswordTokenHash: { type: String, select: false },
    resetPasswordExpiresAt: { type: Date, select: false },
    notificationPrefs: {
      inApp: { type: Boolean, default: true },
      browser: { type: Boolean, default: false },
      email: { type: Boolean, default: false },
    },
    emailNotificationPrefs: {
      recipientEmail: { type: String, trim: true, lowercase: true, default: '' },
      digestMode: { type: String, enum: ['immediate', 'summary_only'], default: 'immediate' },
    },
    smtpSummary: {
      configured: { type: Boolean, default: false },
      host: { type: String, trim: true, default: '' },
      port: { type: Number, default: 587 },
      secure: { type: Boolean, default: false },
      user: { type: String, trim: true, default: '' },
      from: { type: String, trim: true, default: '' },
    },
    encryptedSmtpConfig: { type: String, default: '', select: false },
    accountSettings: {
      theme: { type: String, enum: ['system', 'light', 'dark'], default: 'system' },
      timezone: { type: String, default: 'Asia/Kolkata' },
    },
  },
  { timestamps: true }
);

userSchema.methods.toSafeJSON = function () {
  const obj = this.toObject();
  delete obj.passwordHash;
  delete obj.resetPasswordTokenHash;
  delete obj.resetPasswordExpiresAt;
  delete obj.encryptedSmtpConfig;
  return obj;
};

export const User = mongoose.model('User', userSchema);
