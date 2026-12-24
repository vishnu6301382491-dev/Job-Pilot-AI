import nodemailer from 'nodemailer';
import { Notification } from '../../models/Notification.js';
import { AgentSettings } from '../../models/AgentSettings.js';
import { Application } from '../../models/Application.js';
import { PlatformSession } from '../../models/PlatformSession.js';
import { User } from '../../models/User.js';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { AppError } from '../../middleware/errorHandler.js';
import { logger } from '../../utils/logger.js';

// Map<userIdString, Set<Response>>
const sseClients = new Map();
const seenCrossProcessNotifs = new Set();
const lastAgentSettingsState = new Map();

let bridgeTimer = null;
let lastPollAt = new Date();
let pollInFlight = false;

async function pollWorkerEventsForSse() {
  if (pollInFlight || sseClients.size === 0) return;
  pollInFlight = true;
  try {
    const userIds = Array.from(sseClients.keys());
    const since = lastPollAt;
    const now = new Date();

    const [newNotifs, updatedSettings] = await Promise.all([
      Notification.find({
        userId: { $in: userIds },
        createdAt: { $gte: since },
      }).sort({ createdAt: 1 }),
      AgentSettings.find({
        userId: { $in: userIds },
        updatedAt: { $gte: since },
      }),
    ]);

    for (const notif of newNotifs) {
      const idStr = String(notif._id);
      if (seenCrossProcessNotifs.has(idStr)) continue;
      seenCrossProcessNotifs.add(idStr);
      if (seenCrossProcessNotifs.size > 1000) {
        const first = seenCrossProcessNotifs.values().next().value;
        seenCrossProcessNotifs.delete(first);
      }
      broadcastEventToUser(notif.userId, 'notification', notif.toObject());
    }

    for (const st of updatedSettings) {
      const uKey = String(st.userId);
      const snapshot = JSON.stringify({
        currentStatus: st.currentStatus,
        autonomousModeEnabled: st.autonomousModeEnabled,
        isPaused: st.isPaused,
        emergencyStopped: st.emergencyStopped,
        captchaPaused: st.captchaPaused,
        captchaDetails: st.captchaDetails,
        reviewBeforeSubmit: st.reviewBeforeSubmit,
        dailyApplicationsCount: st.dailyApplicationsCount,
        maxApplicationsPerDay: st.maxApplicationsPerDay,
      });
      if (lastAgentSettingsState.get(uKey) !== snapshot) {
        lastAgentSettingsState.set(uKey, snapshot);
        broadcastEventToUser(st.userId, 'agent_status', JSON.parse(snapshot));
      }
    }

    lastPollAt = new Date(now.getTime() - 250);
  } catch (err) {
    logger.warn('SSE cross-process bridge poll error', { error: err.message });
  } finally {
    pollInFlight = false;
  }
}

function ensureBridgeStarted() {
  if (bridgeTimer || sseClients.size === 0) return;
  lastPollAt = new Date();
  bridgeTimer = setInterval(pollWorkerEventsForSse, 1500);
  if (typeof bridgeTimer.unref === 'function') bridgeTimer.unref();
}

function stopBridgeIfIdle() {
  if (sseClients.size === 0 && bridgeTimer) {
    clearInterval(bridgeTimer);
    bridgeTimer = null;
  }
}

export function registerSseClient(userId, res) {
  const key = String(userId);
  if (!sseClients.has(key)) {
    sseClients.set(key, new Set());
  }
  sseClients.get(key).add(res);
  ensureBridgeStarted();

  return () => {
    const set = sseClients.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) sseClients.delete(key);
    }
    stopBridgeIfIdle();
  };
}

export function broadcastEventToUser(userId, eventName, payload) {
  const key = String(userId);
  const clients = sseClients.get(key);
  if (!clients || clients.size === 0) return;

  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(data);
    } catch {
      clients.delete(res);
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseEnvEmailConfig() {
  if (!env.EMAIL_NOTIFICATION_CONFIG) return null;
  try {
    const cfg = JSON.parse(env.EMAIL_NOTIFICATION_CONFIG);
    if (!cfg || !cfg.host) return null;
    return cfg;
  } catch (err) {
    logger.warn('Invalid EMAIL_NOTIFICATION_CONFIG JSON', { error: err.message });
    return null;
  }
}

export function resolveEmailConfigForUser(user) {
  if (user?.encryptedSmtpConfig) {
    try {
      const decrypted = decryptSecret(user.encryptedSmtpConfig);
      if (decrypted) {
        const parsed = JSON.parse(decrypted);
        if (parsed?.host && parsed?.user) {
          return { cfg: parsed, source: 'user_smtp' };
        }
      }
    } catch (err) {
      logger.warn('Failed to decrypt user SMTP config', { error: err.message });
    }
  }
  const envCfg = parseEnvEmailConfig();
  if (envCfg) {
    return { cfg: envCfg, source: 'env_smtp' };
  }
  return { cfg: null, source: 'none' };
}

function createTransporterFromConfig(cfg) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: Number(cfg.port || 587),
    secure: Boolean(cfg.secure),
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 15000,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
  });
}

async function sendMailWithFriendlyErrors(transporter, mailOptions) {
  try {
    return await transporter.sendMail(mailOptions);
  } catch (err) {
    const code = String(err?.code || '').toUpperCase();
    const responseCode = Number(err?.responseCode || 0);
    const rawMsg = String(err?.message || '');
    if (
      code === 'EAUTH' ||
      responseCode === 535 ||
      /invalid login|username and password not accepted|authentication failed/i.test(rawMsg)
    ) {
      throw new AppError(
        'SMTP authentication failed. For Gmail, enable 2-Step Verification and use a 16-character App Password (not your regular login password).',
        400
      );
    }
    if (
      ['ETIMEDOUT', 'ESOCKET', 'ECONNECTION', 'ENOTFOUND', 'ECONNREFUSED'].includes(code) ||
      /timeout|econnrefused|enotfound/i.test(rawMsg)
    ) {
      throw new AppError(
        'Could not connect to SMTP server. Check host, port (587 STARTTLS or 465 SSL), and firewall/network access.',
        502
      );
    }
    throw new AppError(`Failed to send email: ${rawMsg || 'SMTP error'}`, 502);
  }
}

function formatNotificationEmailHtml({ title, message, metadata }) {
  const details = [];
  if (metadata?.jobTitle) details.push(`<li><strong>Role:</strong> ${escapeHtml(metadata.jobTitle)}</li>`);
  if (metadata?.company) details.push(`<li><strong>Company:</strong> ${escapeHtml(metadata.company)}</li>`);
  if (metadata?.matchScore != null) {
    details.push(`<li><strong>Match Score:</strong> ${escapeHtml(metadata.matchScore)}%</li>`);
  }
  if (metadata?.applicationStatus) {
    details.push(`<li><strong>Status:</strong> ${escapeHtml(metadata.applicationStatus)}</li>`);
  }
  if (metadata?.submissionMethod) {
    details.push(`<li><strong>Method:</strong> ${escapeHtml(metadata.submissionMethod)}</li>`);
  }
  if (metadata?.originalUrl) {
    details.push(
      `<li><strong>Job Link:</strong> <a href="${escapeHtml(metadata.originalUrl)}">${escapeHtml(metadata.originalUrl)}</a></li>`
    );
  }
  return `
    <div style="font-family: Arial, sans-serif; color: #111827; max-width: 600px; line-height: 1.5;">
      <h2 style="color: #0f766e; margin-bottom: 8px;">JobPilot AI — ${escapeHtml(title)}</h2>
      <p style="margin-top: 0;">${escapeHtml(message)}</p>
      ${details.length > 0 ? `<ul style="padding-left: 18px;">${details.join('')}</ul>` : ''}
      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 16px 0;" />
      <p style="font-size: 12px; color: #6b7280;">Automated notification from JobPilot AI.</p>
    </div>
  `;
}

export async function getEmailStatusForUser(userId) {
  const user = await User.findById(userId).select(
    'email notificationPrefs emailNotificationPrefs smtpSummary +encryptedSmtpConfig'
  );
  if (!user) throw new AppError('User not found', 404);
  const { cfg, source } = resolveEmailConfigForUser(user);
  return {
    emailEnabled: Boolean(user.notificationPrefs?.email),
    configured: Boolean(cfg),
    source,
    recipientEmail: user.emailNotificationPrefs?.recipientEmail || user.email || '',
    digestMode: user.emailNotificationPrefs?.digestMode || 'immediate',
    smtpSummary: user.smtpSummary || { configured: false },
  };
}

export async function sendTestEmailForUser(userId) {
  const user = await User.findById(userId).select(
    'name email notificationPrefs emailNotificationPrefs +encryptedSmtpConfig'
  );
  if (!user) throw new AppError('User not found', 404);
  const { cfg, source } = resolveEmailConfigForUser(user);
  if (!cfg) {
    throw new AppError(
      'Email SMTP is not configured yet. Enter your 16-character Gmail App Password below and click Save Settings (or Send Test Email).',
      400
    );
  }
  const to = user.emailNotificationPrefs?.recipientEmail || user.email;
  if (!to) throw new AppError('Recipient email address is missing.', 400);

  const transporter = createTransporterFromConfig(cfg);
  await sendMailWithFriendlyErrors(transporter, {
    from: cfg.from || (cfg.user ? `JobPilot AI <${cfg.user}>` : 'JobPilot AI <noreply@jobpilot.local>'),
    to,
    subject: '[JobPilot AI] Email Updates Active',
    text: `Hi ${user.name || 'Candidate'},\n\nYour JobPilot AI email notifications are configured and active (${source}). You will receive updates for applied jobs, discovered matches, session warnings, and CAPTCHA pauses.`,
    html: `<div style="font-family: Arial, sans-serif;"><h2>JobPilot AI Email Updates Active</h2><p>Hi ${escapeHtml(user.name || 'Candidate')}, your email alerts are configured cleanly (${escapeHtml(source)}).</p></div>`,
  });

  return {
    sent: true,
    to,
    source,
    message: `Test email sent cleanly to ${to}.`,
  };
}

export async function sendAppliedJobsSummaryEmail(userId, overrideConfig = null) {
  const [user, appliedApps, totalApps, settings, sessions] = await Promise.all([
    User.findById(userId).select(
      'name email notificationPrefs emailNotificationPrefs +encryptedSmtpConfig'
    ),
    Application.find({ userId, status: 'Submitted' })
      .populate('jobId', 'title company location originalUrl')
      .sort({ appliedAt: -1, updatedAt: -1 })
      .limit(50),
    Application.find({ userId }).select('status'),
    AgentSettings.findOne({ userId }),
    PlatformSession.find({ userId }),
  ]);

  if (!user) throw new AppError('User not found', 404);
  const resolved = overrideConfig
    ? { cfg: overrideConfig.cfg, source: 'user_smtp' }
    : resolveEmailConfigForUser(user);
  const { cfg, source } = resolved;
  if (!cfg) {
    throw new AppError(
      'Email SMTP is not configured yet. Enter your 16-character Gmail App Password below and click Save Settings (or Send Test Email).',
      400
    );
  }
  const to = overrideConfig?.to || user.emailNotificationPrefs?.recipientEmail || user.email;
  if (!to) throw new AppError('Recipient email address is missing.', 400);

  const manualCount = totalApps.filter((a) => a.status === 'Needs Manual Submission').length;
  const skippedCount = totalApps.filter((a) => a.status === 'Skipped').length;
  const failedCount = totalApps.filter((a) => a.status === 'Failed').length;
  const warnings = sessions
    .filter((s) => s.status === 'Session Expired' || s.status === 'CAPTCHA Paused')
    .map((s) => `${s.platform}: ${s.status}${s.lastError ? ` (${s.lastError})` : ''}`);

  const lines = [
    `JobPilot AI Application Summary for ${user.name || user.email}`,
    `Agent Status: ${settings?.currentStatus || 'Idle'} | Autonomous: ${settings?.autonomousModeEnabled ? 'ON' : 'OFF'}`,
    `Applied / Submitted: ${appliedApps.length} | Manual Needed: ${manualCount} | Skipped: ${skippedCount} | Failed: ${failedCount}`,
    '',
  ];

  if (warnings.length > 0) {
    lines.push('Session Alerts:', ...warnings.map((w) => `- ${w}`), '');
  }

  lines.push('Applied Jobs List:');
  if (appliedApps.length === 0) {
    lines.push('- No submitted applications yet.');
  } else {
    for (const app of appliedApps) {
      lines.push(
        `- ${app.jobId?.title || 'Role'} at ${app.jobId?.company || 'Company'} | ${app.submissionMethod} | Conf: ${app.submissionConfirmation?.confirmationId || 'N/A'} | ${app.appliedAt ? new Date(app.appliedAt).toLocaleString() : ''}`
      );
    }
  }

  const rowsHtml =
    appliedApps.length === 0
      ? '<p>No submitted applications recorded yet.</p>'
      : `<table style="border-collapse: collapse; width: 100%; font-size: 13px;">
          <thead>
            <tr style="background: #f3f4f6; text-align: left;">
              <th style="padding: 8px; border: 1px solid #e5e7eb;">Role</th>
              <th style="padding: 8px; border: 1px solid #e5e7eb;">Company</th>
              <th style="padding: 8px; border: 1px solid #e5e7eb;">Method</th>
              <th style="padding: 8px; border: 1px solid #e5e7eb;">Confirmation</th>
            </tr>
          </thead>
          <tbody>
            ${appliedApps
              .map(
                (a) => `<tr>
                  <td style="padding: 8px; border: 1px solid #e5e7eb;">${escapeHtml(a.jobId?.title || 'Role')}</td>
                  <td style="padding: 8px; border: 1px solid #e5e7eb;">${escapeHtml(a.jobId?.company || 'Company')}</td>
                  <td style="padding: 8px; border: 1px solid #e5e7eb;">${escapeHtml(a.submissionMethod)}</td>
                  <td style="padding: 8px; border: 1px solid #e5e7eb;">${escapeHtml(a.submissionConfirmation?.confirmationId || 'Confirmed')}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>`;

  const transporter = createTransporterFromConfig(cfg);
  await sendMailWithFriendlyErrors(transporter, {
    from: cfg.from || (cfg.user ? `JobPilot AI <${cfg.user}>` : 'JobPilot AI <noreply@jobpilot.local>'),
    to,
    subject: `[JobPilot AI] Applied Jobs Summary (${appliedApps.length} Submitted)`,
    text: lines.join('\n'),
    html: `<div style="font-family: Arial, sans-serif; color: #111827; max-width: 700px;">
      <h2 style="color: #0f766e;">JobPilot AI — Applied Jobs Summary</h2>
      <p><strong>Submitted:</strong> ${appliedApps.length} | <strong>Manual Needed:</strong> ${manualCount} | <strong>Skipped:</strong> ${skippedCount} | <strong>Failed:</strong> ${failedCount}</p>
      ${warnings.length > 0 ? `<div style="background: #fef3c7; border-left: 4px solid #d97706; padding: 10px; margin: 12px 0;"><strong>Session Alerts:</strong><br/>${warnings.map(escapeHtml).join('<br/>')}</div>` : ''}
      ${rowsHtml}
    </div>`,
  });

  return {
    sent: true,
    to,
    source,
    appliedCount: appliedApps.length,
    message: `Applied jobs summary (${appliedApps.length} submitted) emailed to ${to}.`,
  };
}

export async function verifySaveAndTestSmtpForUser(userId, payload = {}) {
  const user = await User.findById(userId).select(
    'name email notificationPrefs emailNotificationPrefs +encryptedSmtpConfig'
  );
  if (!user) throw new AppError('User not found', 404);

  const nextRecipient = String(
    payload.recipientEmail ?? user.emailNotificationPrefs?.recipientEmail ?? user.email ?? ''
  )
    .trim()
    .toLowerCase();
  if (!nextRecipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextRecipient)) {
    throw new AppError('Please enter a valid recipient email address.', 400);
  }

  const digestMode =
    payload.digestMode === 'summary_only'
      ? 'summary_only'
      : payload.digestMode === 'immediate'
        ? 'immediate'
        : user.emailNotificationPrefs?.digestMode || 'immediate';

  const hostTrimmed = String(payload.host || '').trim();
  const smtpUserTrimmed = String(payload.user || '').trim();
  const portNum = Number(payload.port || 587);
  const secureFlag =
    payload.secure !== undefined ? Boolean(payload.secure) : portNum === 465;
  const fromTrimmed = String(payload.from || '').trim();

  if (!hostTrimmed || !smtpUserTrimmed) {
    throw new AppError('SMTP host and username are required.', 400);
  }

  let prevPass = '';
  if (user.encryptedSmtpConfig) {
    try {
      prevPass = JSON.parse(decryptSecret(user.encryptedSmtpConfig) || '{}').pass || '';
    } catch {
      prevPass = '';
    }
  }

  let pass = payload.pass ? String(payload.pass) : prevPass;
  if (/smtp\.gmail\.com/i.test(hostTrimmed)) {
    pass = pass.replace(/\s+/g, '');
  }
  if (!pass) {
    throw new AppError(
      'Enter your 16-character Gmail App Password (or SMTP password) before testing.',
      400
    );
  }

  const cfg = {
    host: hostTrimmed,
    port: portNum,
    secure: secureFlag,
    user: smtpUserTrimmed,
    pass,
    from: fromTrimmed,
  };

  // Verify delivery BEFORE persisting credentials so bad/regular passwords are never saved.
  let deliveryResult;
  if (payload.mode === 'summary') {
    deliveryResult = await sendAppliedJobsSummaryEmail(userId, { cfg, to: nextRecipient });
  } else {
    const transporter = createTransporterFromConfig(cfg);
    await sendMailWithFriendlyErrors(transporter, {
      from:
        cfg.from ||
        (cfg.user ? `JobPilot AI <${cfg.user}>` : 'JobPilot AI <noreply@jobpilot.local>'),
      to: nextRecipient,
      subject: '[JobPilot AI] Email Updates Active',
      text: `Hi ${user.name || 'Candidate'},\n\nYour JobPilot AI email notifications are verified and active (user_smtp). You will receive updates for applied jobs, discovered matches, session warnings, and CAPTCHA pauses.`,
      html: `<div style="font-family: Arial, sans-serif;"><h2>JobPilot AI Email Updates Active</h2><p>Hi ${escapeHtml(user.name || 'Candidate')}, your email alerts are verified and active (user_smtp).</p></div>`,
    });
    deliveryResult = {
      sent: true,
      to: nextRecipient,
      source: 'user_smtp',
      message: `SMTP verified and test email sent cleanly to ${nextRecipient}.`,
    };
  }

  const smtpSummary = {
    configured: true,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
    from: cfg.from,
  };

  await User.findByIdAndUpdate(userId, {
    $set: {
      encryptedSmtpConfig: encryptSecret(JSON.stringify(cfg)),
      smtpSummary,
      emailNotificationPrefs: {
        recipientEmail: nextRecipient,
        digestMode,
      },
      notificationPrefs: {
        inApp: Boolean(user.notificationPrefs?.inApp ?? true),
        browser: Boolean(user.notificationPrefs?.browser ?? false),
        email: true,
      },
    },
  });

  return {
    ...deliveryResult,
    smtpSummary,
  };
}

export async function createNotification({
  userId,
  type,
  title,
  message,
  metadata = {},
  isDemo = false,
}) {
  const doc = await Notification.create({
    userId,
    type,
    title,
    message,
    metadata,
    isDemo,
    channelStatus: { inApp: true, emailSent: false, emailError: '' },
  });

  seenCrossProcessNotifs.add(String(doc._id));
  broadcastEventToUser(userId, 'notification', doc.toObject());

  // Optional email delivery if configured and opted-in
  try {
    const user = await User.findById(userId).select(
      'email notificationPrefs emailNotificationPrefs +encryptedSmtpConfig'
    );
    const shouldSendImmediate =
      Boolean(user?.notificationPrefs?.email) &&
      user?.emailNotificationPrefs?.digestMode !== 'summary_only';

    if (shouldSendImmediate) {
      const { cfg } = resolveEmailConfigForUser(user);
      const to = user?.emailNotificationPrefs?.recipientEmail || user?.email;
      if (cfg && to) {
        const transporter = createTransporterFromConfig(cfg);
        await transporter.sendMail({
          from:
            cfg.from ||
            (cfg.user ? `JobPilot AI <${cfg.user}>` : 'JobPilot AI <noreply@jobpilot.local>'),
          to,
          subject: `[JobPilot AI] ${title}`,
          text: `${message}\n\nCompany: ${metadata.company || ''}\nRole: ${metadata.jobTitle || ''}\nMatch Score: ${metadata.matchScore ?? ''}%${metadata.originalUrl ? `\nLink: ${metadata.originalUrl}` : ''}`,
          html: formatNotificationEmailHtml({ title, message, metadata }),
        });
        doc.channelStatus.emailSent = true;
        doc.channelStatus.emailError = '';
        await doc.save();
      }
    }
  } catch (err) {
    logger.warn('Optional email notification failed', { error: err.message });
    doc.channelStatus.emailError = err.message;
    await doc.save().catch(() => {});
  }

  return doc;
}
