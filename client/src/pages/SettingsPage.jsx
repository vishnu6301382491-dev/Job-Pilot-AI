import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { CheckCircle2, ExternalLink, Eye, EyeOff, Mail, Send, Trash2 } from 'lucide-react';

export function SettingsPage() {
  const { user, refreshUser, logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name || '');
  const [prefs, setPrefs] = useState(
    user?.notificationPrefs || { inApp: true, browser: false, email: false }
  );
  const [recipientEmail, setRecipientEmail] = useState(
    user?.emailNotificationPrefs?.recipientEmail || user?.email || ''
  );
  const [digestMode, setDigestMode] = useState(
    user?.emailNotificationPrefs?.digestMode || 'immediate'
  );
  const [smtpHost, setSmtpHost] = useState(user?.smtpSummary?.host || 'smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState(String(user?.smtpSummary?.port || 587));
  const [smtpSecure, setSmtpSecure] = useState(Boolean(user?.smtpSummary?.secure));
  const [smtpUser, setSmtpUser] = useState(user?.smtpSummary?.user || user?.email || '');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFrom, setSmtpFrom] = useState(user?.smtpSummary?.from || '');
  const [emailStatus, setEmailStatus] = useState(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [inlineEmailError, setInlineEmailError] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const smtpPassRef = useRef(null);

  const loadEmailStatus = async () => {
    try {
      const { data } = await api.get('/notifications/email-status');
      setEmailStatus(data);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    loadEmailStatus();
    if (window.location.hash === '#email-settings') {
      setTimeout(() => {
        document.getElementById('email-settings')?.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    }
  }, []);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      if (user.notificationPrefs) setPrefs(user.notificationPrefs);
      setRecipientEmail(user.emailNotificationPrefs?.recipientEmail || user.email || '');
      setDigestMode(user.emailNotificationPrefs?.digestMode || 'immediate');
      if (user.smtpSummary?.configured) {
        setSmtpHost(user.smtpSummary.host || 'smtp.gmail.com');
        setSmtpPort(String(user.smtpSummary.port || 587));
        setSmtpSecure(Boolean(user.smtpSummary.secure));
        setSmtpUser(user.smtpSummary.user || user.email || '');
        setSmtpFrom(user.smtpSummary.from || '');
      }
    }
  }, [user]);

  const handleSave = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    setInlineEmailError('');
    try {
      const payload = {
        name,
        notificationPrefs: prefs,
        emailNotificationPrefs: {
          recipientEmail,
          digestMode,
        },
        accountSettings: { theme: preference },
      };

      const hasSmtpToSave =
        smtpHost.trim() && smtpUser.trim() && (smtpPass.trim() || user?.smtpSummary?.configured);
      if (hasSmtpToSave) {
        payload.smtpConfig = {
          host: smtpHost.trim(),
          port: Number(smtpPort || 587),
          secure: Boolean(smtpSecure),
          user: smtpUser.trim(),
          ...(smtpPass.trim() ? { pass: smtpPass.trim() } : {}),
          from: smtpFrom.trim(),
        };
      }

      await api.put('/auth/settings', payload);
      setSmtpPass('');
      await Promise.all([refreshUser(), loadEmailStatus()]);
      if (prefs.email && !hasSmtpToSave && !emailStatus?.configured) {
        setMsg('Preferences saved. Enter your 16-character Gmail App Password below to activate email delivery.');
      } else {
        setMsg('Account & notification preferences saved.');
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleClearSmtp = async () => {
    setEmailBusy(true);
    setMsg('');
    setError('');
    try {
      await api.put('/auth/settings', {
        smtpConfig: { clear: true },
      });
      setSmtpPass('');
      await Promise.all([refreshUser(), loadEmailStatus()]);
      setMsg('Saved SMTP credentials cleared.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setEmailBusy(false);
    }
  };

  const isGmailHost = /smtp\.gmail\.com/i.test(smtpHost.trim());
  const strippedPass = smtpPass.replace(/\s+/g, '');
  const looksLikeBadGmailPass =
    isGmailHost && strippedPass.length > 0 && !/^[a-z]{16}$/i.test(strippedPass);

  const ensureSmtpBeforeSend = () => {
    if (!emailStatus?.configured && !smtpPass.trim()) {
      setInlineEmailError(
        'Enter your 16-character Gmail App Password (or SMTP password) in the highlighted box below first.'
      );
      smtpPassRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      smtpPassRef.current?.focus();
      return false;
    }
    return true;
  };

  const handleSendTestEmail = async () => {
    setMsg('');
    setError('');
    setInlineEmailError('');
    if (!ensureSmtpBeforeSend()) return;
    setEmailBusy(true);
    try {
      const { data } =
        smtpHost.trim() && smtpUser.trim() && smtpPass.trim()
          ? await api.post('/notifications/save-and-test-email', {
              recipientEmail: recipientEmail.trim(),
              digestMode,
              host: smtpHost.trim(),
              port: Number(smtpPort || 587),
              secure: Boolean(smtpSecure),
              user: smtpUser.trim(),
              pass: smtpPass.trim(),
              from: smtpFrom.trim(),
              mode: 'test',
            })
          : await api.post('/notifications/test-email');
      if (smtpPass.trim()) {
        setSmtpPass('');
        await Promise.all([refreshUser(), loadEmailStatus()]);
      }
      setMsg(data.message || 'Test email sent successfully.');
    } catch (err) {
      setInlineEmailError(getApiErrorMessage(err, 'Failed to send test email'));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSendSummaryEmail = async () => {
    setMsg('');
    setError('');
    setInlineEmailError('');
    if (!ensureSmtpBeforeSend()) return;
    setEmailBusy(true);
    try {
      const { data } =
        smtpHost.trim() && smtpUser.trim() && smtpPass.trim()
          ? await api.post('/notifications/save-and-test-email', {
              recipientEmail: recipientEmail.trim(),
              digestMode,
              host: smtpHost.trim(),
              port: Number(smtpPort || 587),
              secure: Boolean(smtpSecure),
              user: smtpUser.trim(),
              pass: smtpPass.trim(),
              from: smtpFrom.trim(),
              mode: 'summary',
            })
          : await api.post('/notifications/send-summary-email');
      if (smtpPass.trim()) {
        setSmtpPass('');
        await Promise.all([refreshUser(), loadEmailStatus()]);
      }
      setMsg(data.message || 'Applied jobs summary email sent.');
    } catch (err) {
      setInlineEmailError(getApiErrorMessage(err, 'Failed to send summary email'));
    } finally {
      setEmailBusy(false);
    }
  };

  const applyPreset = (preset) => {
    if (preset === 'gmail') {
      setSmtpHost('smtp.gmail.com');
      setSmtpPort('587');
      setSmtpSecure(false);
    } else if (preset === 'outlook') {
      setSmtpHost('smtp.office365.com');
      setSmtpPort('587');
      setSmtpSecure(false);
    }
  };

  const handleBrowserToggle = async (checked) => {
    if (checked && 'Notification' in window && window.Notification.permission === 'default') {
      await window.Notification.requestPermission();
    }
    setPrefs({ ...prefs, browser: checked });
  };

  const handleDeleteAccount = async () => {
    setError('');
    const token = localStorage.getItem('jobpilot_token');
    localStorage.removeItem('jobpilot_token');
    try {
      await api.delete(
        '/auth/account',
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
      );
      await logout({ skipApi: true });
      navigate('/', { replace: true });
    } catch (err) {
      if (token) localStorage.setItem('jobpilot_token', token);
      setError(getApiErrorMessage(err));
      setDeleteOpen(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="glass-card rounded-3xl p-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">Account & Appearance Settings</h1>
        <p className="text-sm text-[#E2E8E5]">
          Manage color theme, real-time notification channels, and privacy controls.
        </p>
      </div>

      {msg && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> {msg}
        </div>
      )}
      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      <form onSubmit={handleSave} className="glass-card rounded-3xl p-6 space-y-5">
        <div>
          <label htmlFor="settings-display-name" className="block text-xs font-medium mb-1 text-white">
            Display Name
          </label>
          <input
            id="settings-display-name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-2 text-white">Color Theme Preference</label>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'system', label: 'System Default' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreference(opt.id)}
                className={`rounded-xl px-4 py-2 text-xs font-semibold border ${
                  preference === opt.id
                    ? 'bg-blue-600 text-white border-[#8ef0d6]'
                    : 'border-white/25 bg-black/35 text-white hover:bg-black/45'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 text-white">
          <label className="block text-xs font-medium text-white">Notification Channels</label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.inApp}
              onChange={(e) => setPrefs({ ...prefs, inApp: e.target.checked })}
            />
            <span>In-App Real-Time Notifications (SSE)</span>
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.browser}
              onChange={(e) => handleBrowserToggle(e.target.checked)}
            />
            <span>Browser Push Notifications</span>
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.email}
              onChange={(e) => setPrefs({ ...prefs, email: e.target.checked })}
            />
            <span>Email Notifications (All job matches, applied confirmations &amp; alerts)</span>
          </label>
        </div>

        {/* Per-User Encrypted Email & SMTP Configuration */}
        <div
          id="email-settings"
          data-testid="email-settings-section"
          className="rounded-2xl border border-white/20 bg-black/25 p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#8ef0d6]" />
                Email Updates &amp; SMTP Delivery (AES-256-GCM Encrypted)
              </h2>
              <p className="text-xs text-[#E2E8E5]">
                Receive real-time email alerts for every job submitted, skipped, or paused.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                emailStatus?.configured
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                  : 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
              }`}
            >
              {emailStatus?.configured
                ? `Configured (${emailStatus.source === 'user_smtp' ? 'Your SMTP' : '.env SMTP'})`
                : 'SMTP Not Configured'}
            </span>
          </div>

          {prefs.email && !emailStatus?.configured && !smtpPass.trim() && (
            <div
              data-testid="smtp-missing-warning"
              className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3 py-2 text-xs text-amber-100"
            >
              Email Notifications is checked, but SMTP is not configured yet. Enter your
              16-character Gmail App Password (or SMTP credentials) below before saving or sending
              a test email.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-recipient-email" className="block text-xs font-medium mb-1 text-white">
                Updates Recipient Email
              </label>
              <input
                id="settings-recipient-email"
                type="email"
                autoComplete="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="settings-digest-mode" className="block text-xs font-medium mb-1 text-white">
                Delivery Mode
              </label>
              <select
                id="settings-digest-mode"
                value={digestMode}
                onChange={(e) => setDigestMode(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white"
              >
                <option value="immediate">Immediate Email on Every Update</option>
                <option value="summary_only">On-Demand Summary Emails Only</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[#E2E8E5]">Presets:</span>
            <button
              type="button"
              onClick={() => applyPreset('gmail')}
              className="rounded-lg border border-white/25 bg-black/35 hover:bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white"
            >
              Gmail (smtp.gmail.com)
            </button>
            <button
              type="button"
              onClick={() => applyPreset('outlook')}
              className="rounded-lg border border-white/25 bg-black/35 hover:bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white"
            >
              Outlook / Microsoft 365
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="settings-smtp-host" className="block text-xs font-medium mb-1 text-white">
                SMTP Host
              </label>
              <input
                id="settings-smtp-host"
                autoComplete="off"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.gmail.com"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="settings-smtp-port" className="block text-xs font-medium mb-1 text-white">
                Port
              </label>
              <input
                id="settings-smtp-port"
                type="number"
                autoComplete="off"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                placeholder="587"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-white sm:pt-6 cursor-pointer">
              <input
                type="checkbox"
                checked={smtpSecure}
                onChange={(e) => setSmtpSecure(e.target.checked)}
              />
              <span>SSL/TLS (port 465)</span>
            </label>
          </div>

          {inlineEmailError && (
            <div
              role="alert"
              data-testid="smtp-inline-error"
              className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs text-rose-100"
            >
              {inlineEmailError}
            </div>
          )}

          <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-2.5 text-[11px] text-[#E2E8E5] space-y-1">
            <div className="font-semibold text-white">Quick 3-Step Gmail App Password Setup:</div>
            <div>1. Turn on 2-Step Verification in your Google Account.</div>
            <div>
              2. Open{' '}
              <a
                href="https://myaccount.google.com/apppasswords"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#8ef0d6] hover:underline inline-flex items-center gap-0.5"
              >
                Google App Passwords <ExternalLink className="h-3 w-3" />
              </a>{' '}
              and create an app named <code>JobPilot AI</code>.
            </div>
            <div>3. Paste the 16-letter password below (spaces trimmed automatically) and click Send Test Email.</div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-smtp-user" className="block text-xs font-medium mb-1 text-white">
                SMTP Username
              </label>
              <input
                id="settings-smtp-user"
                autoComplete="username"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="settings-smtp-pass" className="block text-xs font-medium mb-1 text-white">
                App Password / SMTP Password
              </label>
              <div className="relative">
                <input
                  id="settings-smtp-pass"
                  ref={smtpPassRef}
                  type={showSmtpPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={smtpPass}
                  onChange={(e) => {
                    setSmtpPass(e.target.value);
                    if (inlineEmailError) setInlineEmailError('');
                  }}
                  placeholder={
                    user?.smtpSummary?.configured
                      ? '•••••••• (saved — leave blank to keep)'
                      : '16-char Gmail App Password'
                  }
                  className={`w-full rounded-xl border bg-black/35 pl-3 pr-9 py-2 text-xs text-white placeholder:text-[#CBD5D1] ${
                    inlineEmailError && !smtpPass.trim()
                      ? 'border-rose-400 ring-1 ring-rose-400'
                      : 'border-white/25'
                  }`}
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
              {looksLikeBadGmailPass ? (
                <p className="mt-1 text-[11px] text-amber-200">
                  That looks like {strippedPass.length} character(s) instead of a 16-letter Google
                  App Password — Google rejects regular Gmail passwords.
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-[#E2E8E5]">
                  Gmail: enable 2-Step Verification and generate an App Password (spaces are trimmed
                  automatically).
                </p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="settings-smtp-from" className="block text-xs font-medium mb-1 text-white">
              From Address (optional)
            </label>
            <input
              id="settings-smtp-from"
              autoComplete="off"
              value={smtpFrom}
              onChange={(e) => setSmtpFrom(e.target.value)}
              placeholder="JobPilot AI <you@gmail.com>"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={emailBusy}
              onClick={handleSendTestEmail}
              data-testid="send-test-email-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#8ef0d6] hover:opacity-90 px-3.5 py-2 text-xs font-semibold text-[#0B1F1A]"
            >
              <Send className="h-3.5 w-3.5" /> Send Test Email
            </button>
            <button
              type="button"
              disabled={emailBusy}
              onClick={handleSendSummaryEmail}
              data-testid="send-summary-email-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3.5 py-2 text-xs font-medium text-white"
            >
              <Mail className="h-3.5 w-3.5 text-[#8ef0d6]" /> Email Applied Jobs Summary
            </button>
            {user?.smtpSummary?.configured && (
              <button
                type="button"
                disabled={emailBusy}
                onClick={handleClearSmtp}
                className="rounded-xl border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 px-3 py-2 text-xs font-medium text-rose-100"
              >
                Clear SMTP
              </button>
            )}
          </div>
        </div>

        <button
          type="submit"
          className="rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Save Settings
        </button>
      </form>

      <div className="glass-card rounded-3xl p-6 border border-rose-400/35 space-y-3">
        <h2 className="font-semibold text-rose-200">Danger Zone & Privacy</h2>
        <p className="text-xs text-[#E2E8E5]">
          Permanently delete your account, resumes, job history, OAuth tokens, and application records.
        </p>
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-sm font-semibold text-white"
        >
          <Trash2 className="h-4 w-4" /> Delete Account & All Data
        </button>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Permanently Delete Account?"
        description="This permanently erases your candidate profile, uploaded resumes, job matches, application logs, and integration tokens. This action cannot be undone."
        confirmLabel="Delete Everything"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleDeleteAccount}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}
