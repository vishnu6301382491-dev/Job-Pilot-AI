import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { safeExternalHref } from '../utils/urlUtils.js';
import { useAgent } from '../context/AgentContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Bell, CheckCheck, ExternalLink, Eye, EyeOff, Mail } from 'lucide-react';

export function NotificationsPage() {
  const { setUnreadCount } = useAgent();
  const { user, refreshUser } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [emailStatus, setEmailStatus] = useState(null);
  const [showEmailSetup, setShowEmailSetup] = useState(false);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState(user?.email || '');
  const [smtpPass, setSmtpPass] = useState('');
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(user?.email || '');
  const [emailBusy, setEmailBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.email) {
      setSmtpUser((prev) => prev || user.email);
      setRecipientEmail((prev) => prev || user.emailNotificationPrefs?.recipientEmail || user.email);
    }
  }, [user]);

  const load = async () => {
    try {
      const [notifRes, emailRes] = await Promise.all([
        api.get('/notifications'),
        api.get('/notifications/email-status').catch(() => ({ data: null })),
      ]);
      setNotifications(notifRes.data.notifications || []);
      setUnreadCount(notifRes.data.unreadCount || 0);
      if (emailRes?.data) {
        setEmailStatus(emailRes.data);
        if (emailRes.data.recipientEmail) setRecipientEmail(emailRes.data.recipientEmail);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSendSummary = async () => {
    setError('');
    setMsg('');
    if (emailStatus && !emailStatus.configured) {
      setShowEmailSetup(true);
      setError('Enter your Gmail App Password or SMTP credentials below first so JobPilot AI can email your Applied Jobs Summary.');
      return;
    }
    setEmailBusy(true);
    try {
      const { data } = await api.post('/notifications/send-summary-email');
      setMsg(data.message || 'Summary email sent.');
    } catch (err) {
      const m = getApiErrorMessage(err);
      setError(m);
      if (/not configured/i.test(m)) setShowEmailSetup(true);
    } finally {
      setEmailBusy(false);
    }
  };

  const isGmailHost = /smtp\.gmail\.com/i.test(smtpHost.trim());
  const strippedPass = smtpPass.replace(/\s+/g, '');
  const looksLikeBadGmailPass =
    isGmailHost && strippedPass.length > 0 && !/^[a-z]{16}$/i.test(strippedPass);

  const handleClearSmtp = async () => {
    setError('');
    setMsg('');
    setEmailBusy(true);
    try {
      await api.put('/auth/settings', {
        smtpConfig: { clear: true },
        notificationPrefs: {
          ...(user?.notificationPrefs || { inApp: true, browser: false }),
          email: false,
        },
      });
      setSmtpPass('');
      await Promise.all([refreshUser?.(), load()]);
      setMsg('Saved SMTP credentials cleared.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSaveAndTestEmail = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!smtpPass.trim() && !emailStatus?.configured) {
      setError('Enter your 16-character Gmail App Password before testing.');
      return;
    }
    setEmailBusy(true);
    try {
      const testRes = await api.post('/notifications/save-and-test-email', {
        recipientEmail: recipientEmail.trim(),
        digestMode: 'immediate',
        host: smtpHost.trim(),
        port: Number(smtpPort || 587),
        secure: Number(smtpPort) === 465,
        user: smtpUser.trim(),
        ...(smtpPass.trim() ? { pass: smtpPass.trim() } : {}),
        mode: 'test',
      });
      setSmtpPass('');
      await Promise.all([refreshUser?.(), load()]);
      setShowEmailSetup(false);
      setMsg(testRes.data?.message || 'Email updates verified, saved, and test email delivered.');
    } catch (err) {
      setError(
        getApiErrorMessage(
          err,
          'SMTP verification failed. Your password was NOT saved — check credentials and try again.'
        )
      );
    } finally {
      setEmailBusy(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleRead = async (n) => {
    setError('');
    try {
      await api.put(`/notifications/${n._id}/read`, { isRead: !n.isRead });
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const markAllRead = async () => {
    setError('');
    try {
      await api.put('/notifications/read-all');
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Notification Center</h1>
          <p className="text-sm text-[#E2E8E5]">
            Real-time job detection alerts, confirmed submissions, and manual submission fallbacks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={emailBusy}
            onClick={handleSendSummary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3.5 py-2 text-xs font-medium text-white"
          >
            <Mail className="h-3.5 w-3.5 text-[#8ef0d6]" /> Email Applied Summary
          </button>
          <button
            type="button"
            onClick={() => setShowEmailSetup((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3.5 py-2 text-xs font-medium text-white"
          >
            {emailStatus?.configured && emailStatus?.emailEnabled
              ? 'Email Alerts: ON'
              : 'Configure Email Alerts'}
          </button>
          <Link
            to="/settings#email-settings"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-2 text-xs font-medium text-[#8ef0d6]"
          >
            Advanced SMTP →
          </Link>
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
          >
            <CheckCheck className="h-4 w-4 text-[#8ef0d6]" /> Mark All Read
          </button>
        </div>
      </div>

      {showEmailSetup && (
        <form
          onSubmit={handleSaveAndTestEmail}
          data-testid="inline-email-setup-form"
          className="glass-card rounded-3xl p-5 space-y-3 border border-[#8ef0d6]/30"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1">
              <h2 className="text-sm font-bold text-white">
                Quick Setup: Receive All Updates &amp; Applied Jobs by Email
              </h2>
              <p className="text-xs text-[#E2E8E5]">
                For Gmail, turn on 2-Step Verification and create a 16-letter App Password in{' '}
                <a
                  href="https://myaccount.google.com/apppasswords"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#8ef0d6] hover:underline"
                >
                  Google Account Security
                </a>{' '}
                (not your regular Gmail password). Credentials are tested first and saved only if verification succeeds.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailSetup(false)}
              className="shrink-0 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <label htmlFor="notif-recipient-email" className="block text-[11px] font-medium text-[#E2E8E5]">
                Recipient Email
              </label>
              <input
                id="notif-recipient-email"
                required
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="notif-smtp-host" className="block text-[11px] font-medium text-[#E2E8E5]">
                SMTP Host
              </label>
              <input
                id="notif-smtp-host"
                required
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.gmail.com"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="notif-smtp-port" className="block text-[11px] font-medium text-[#E2E8E5]">
                Port
              </label>
              <input
                id="notif-smtp-port"
                required
                type="number"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                placeholder="587"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="notif-smtp-user" className="block text-[11px] font-medium text-[#E2E8E5]">
                SMTP Username (Gmail)
              </label>
              <input
                id="notif-smtp-user"
                required
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="notif-smtp-pass" className="block text-[11px] font-medium text-[#E2E8E5]">
                16-Char Gmail App Password
              </label>
              <div className="relative">
                <input
                  id="notif-smtp-pass"
                  required={!emailStatus?.configured}
                  type={showSmtpPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder="abcd efgh ijkl mnop"
                  className="w-full rounded-xl border border-white/25 bg-black/35 pl-3 pr-9 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
                />
                <button
                  type="button"
                  aria-label={showSmtpPass ? 'Hide password' : 'Show password'}
                  onClick={() => setShowSmtpPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#E2E8E5] hover:text-white"
                >
                  {showSmtpPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
          {looksLikeBadGmailPass && (
            <div
              role="status"
              data-testid="gmail-pass-format-warning"
              className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3 py-2 text-xs text-amber-100"
            >
              That looks like {strippedPass.length} character(s) instead of a 16-letter Google App Password.
              Google rejects regular Gmail passwords — generate a 16-letter App Password from Google Account Security first.
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={emailBusy}
              className="rounded-xl bg-[#8ef0d6] hover:opacity-90 px-4 py-2 text-xs font-semibold text-[#0B1F1A]"
            >
              {emailBusy ? 'Verifying & Sending...' : 'Verify & Send Test Email'}
            </button>
            {emailStatus?.source === 'user_smtp' && (
              <button
                type="button"
                disabled={emailBusy}
                onClick={handleClearSmtp}
                className="rounded-xl border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 px-3.5 py-2 text-xs font-medium text-rose-100"
              >
                Clear Saved SMTP
              </button>
            )}
          </div>
        </form>
      )}

      {msg && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100">
          {msg}
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {loading ? (
          <div className="glass-card rounded-2xl p-6 text-sm text-white">Loading notifications...</div>
        ) : notifications.length === 0 ? (
          <div className="glass-card rounded-2xl p-6 text-sm text-[#E2E8E5]">
            No notifications yet.
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n._id}
              className={`glass-card rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                !n.isRead ? 'border-l-4 border-l-[#8ef0d6]' : ''
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Bell className="h-4 w-4 text-[#8ef0d6]" />
                  <span className="text-sm font-bold text-white">{n.title}</span>
                  {!n.isRead && (
                    <span className="rounded-full bg-[#8ef0d6] px-2 py-0.5 text-[10px] font-bold text-[#0B1F1A]">
                      NEW
                    </span>
                  )}
                  {n.channelStatus?.emailSent && (
                    <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                      Emailed
                    </span>
                  )}
                  {n.channelStatus?.emailError && (
                    <span className="rounded-full bg-rose-500/20 border border-rose-400/35 px-2 py-0.5 text-[10px] font-medium text-rose-200">
                      Email error: {n.channelStatus.emailError}
                    </span>
                  )}
                  <span className="text-xs text-[#E2E8E5]">
                    {new Date(n.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-white">{n.message}</p>
                {n.metadata?.originalUrl && (
                  <a
                    href={safeExternalHref(n.metadata.originalUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8ef0d6] pt-1"
                  >
                    Open Original Application URL <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              <button
                type="button"
                onClick={() => toggleRead(n)}
                className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white shrink-0"
              >
                {n.isRead ? 'Mark Unread' : 'Mark Read'}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
