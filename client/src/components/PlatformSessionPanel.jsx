import { useEffect, useRef, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { StatusBadge } from './StatusBadge.jsx';
import { Globe, KeyRound, ShieldAlert, Unplug, Upload } from 'lucide-react';

export function PlatformSessionPanel({ onConnectedChange }) {
  const [platforms, setPlatforms] = useState([]);
  const [tosAccepted, setTosAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyPlatform, setBusyPlatform] = useState('');
  const [activeLogin, setActiveLogin] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [importTarget, setImportTarget] = useState(null);
  const [sessionJson, setSessionJson] = useState('');
  const [accountLabel, setAccountLabel] = useState('');
  const [portalBaseUrl, setPortalBaseUrl] = useState('');
  const dialogRef = useRef(null);
  const tosDirtyRef = useRef(false);
  const pollTimerRef = useRef(null);

  const loadPlatforms = async () => {
    try {
      const { data } = await api.get('/integrations/platforms');
      setPlatforms(data.platforms || []);
      if (!tosDirtyRef.current) {
        setTosAccepted(Boolean(data.tosAutomationAccepted));
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPlatforms();
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const stopLoginPolling = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (importTarget && !dialog.open) dialog.showModal();
    else if (!importTarget && dialog.open) dialog.close();
  }, [importTarget]);

  const handleToggleTos = async (checked) => {
    tosDirtyRef.current = true;
    setTosAccepted(checked);
    setError('');
    try {
      await api.put('/agent/settings', { tosAutomationAccepted: checked });
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleConnectBrowser = async (platform) => {
    if (!tosAccepted) {
      setError('Please acknowledge the Terms-of-Service risk notice before connecting.');
      return;
    }
    stopLoginPolling();
    setBusyPlatform(platform);
    setMsg('');
    setError('');
    try {
      const { data } = await api.post(`/integrations/platforms/${platform}/browser-login/start`, {
        tosAccepted: true,
        timeoutMs: 300000,
      });
      setActiveLogin({
        platform,
        currentUrl: data.loginUrl || '',
        stage: 'waiting_for_login',
      });

      pollTimerRef.current = setInterval(async () => {
        try {
          const res = await api.get(`/integrations/platforms/${platform}/browser-login/status`);
          const st = res.data;
          if (st.connected) {
            stopLoginPolling();
            setActiveLogin(null);
            setBusyPlatform('');
            setMsg(`Connected ${platform} browser session (encrypted at rest with AES-256-GCM).`);
            await loadPlatforms();
            onConnectedChange?.();
            return;
          }
          if (!st.active) {
            stopLoginPolling();
            setActiveLogin(null);
            setBusyPlatform('');
            if (st.error) {
              setError(st.error);
            }
            await loadPlatforms();
            return;
          }
          setActiveLogin({
            platform,
            currentUrl: st.currentUrl || '',
            stage: st.stage || 'waiting_for_login',
          });
        } catch {
          // transient status poll failure — retry next tick
        }
      }, 1500);
    } catch (err) {
      setBusyPlatform('');
      setActiveLogin(null);
      setError(
        getApiErrorMessage(
          err,
          `Failed to start ${platform} Browser Login. Check backend logs, Playwright install, and internet connectivity.`
        )
      );
    }
  };

  const handleCaptureBrowserLoginNow = async () => {
    if (!activeLogin?.platform) return;
    const platform = activeLogin.platform;
    setError('');
    try {
      const { data } = await api.post(`/integrations/platforms/${platform}/browser-login/capture`);
      if (data.connected) {
        stopLoginPolling();
        setActiveLogin(null);
        setBusyPlatform('');
        setMsg(`Connected ${platform} browser session (encrypted at rest with AES-256-GCM).`);
        await loadPlatforms();
        onConnectedChange?.();
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleCancelBrowserLogin = async () => {
    if (!activeLogin?.platform) return;
    const platform = activeLogin.platform;
    stopLoginPolling();
    try {
      await api.post(`/integrations/platforms/${platform}/browser-login/cancel`);
    } catch {
      // ignore cancel errors
    }
    setActiveLogin(null);
    setBusyPlatform('');
    await loadPlatforms();
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importTarget) return;
    if (!tosAccepted) {
      setError('Please acknowledge the Terms-of-Service risk notice before importing a session.');
      return;
    }
    setBusyPlatform(importTarget);
    setMsg('');
    setError('');
    try {
      await api.post(`/integrations/platforms/${importTarget}/import-session`, {
        sessionData: sessionJson,
        accountLabel: accountLabel || undefined,
        portalBaseUrl: portalBaseUrl || undefined,
        tosAccepted: true,
      });
      setImportTarget(null);
      setSessionJson('');
      setAccountLabel('');
      setPortalBaseUrl('');
      setMsg(`Encrypted ${importTarget} session imported and marked Connected.`);
      await loadPlatforms();
      onConnectedChange?.();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyPlatform('');
    }
  };

  const handleDisconnect = async (platform) => {
    setBusyPlatform(platform);
    setMsg('');
    setError('');
    try {
      const { data } = await api.delete(`/integrations/platforms/${platform}`);
      setMsg(data.message || `Disconnected ${platform}.`);
      await loadPlatforms();
      onConnectedChange?.();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyPlatform('');
    }
  };

  return (
    <div className="glass-card rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold tracking-tight flex items-center gap-2 text-white">
            <KeyRound className="h-5 w-5 text-[#8ef0d6]" />
            LinkedIn & Naukri Browser Sessions (AES-256-GCM Encrypted)
          </h2>
          <p className="text-xs text-[#E2E8E5]">
            JobPilot AI never asks for or stores raw passwords. Connect via your own interactive
            login or export Playwright storageState/cookies JSON.
          </p>
        </div>
      </div>

      {/* Explicit Terms-of-Service Breach Notice */}
      <div
        data-testid="tos-automation-notice"
        className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-4 text-xs space-y-2.5 text-amber-100"
      >
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-200" />
          <div>
            <strong>Terms-of-Service Risk Notice:</strong> Automating job search or application
            submissions on <strong>LinkedIn</strong> and <strong>Naukri</strong> may violate their
            Terms of Service and risk account warnings, CAPTCHA challenges, or restriction. Use at
            your own discretion. JobPilot AI never bypasses CAPTCHAs and immediately pauses on
            security checks.
          </div>
        </div>
        <label className="flex items-start gap-2 cursor-pointer font-semibold text-white">
          <input
            type="checkbox"
            data-testid="tos-automation-checkbox"
            checked={tosAccepted}
            onChange={(e) => handleToggleTos(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            I acknowledge the LinkedIn & Naukri Terms-of-Service risk and want to enable
            user-session browser automation.
          </span>
        </label>
      </div>

      {busyPlatform && !importTarget && (
        <div
          role="status"
          data-testid="active-browser-login-banner"
          className="rounded-xl bg-[#8ef0d6]/12 border border-[#8ef0d6]/30 p-3.5 text-xs text-[#e3fbb0] space-y-2.5"
        >
          <div>
            Interactive {busyPlatform === 'linkedin' ? 'LinkedIn' : 'Naukri'} browser window is
            open on this machine. Sign in there (up to 5 minutes) — JobPilot AI detects login
            automatically, or click <strong>Save Session Now</strong> right after signing in.
            {activeLogin?.currentUrl && (
              <div className="mt-1 text-[11px] text-[#E2E8E5] truncate">
                Current window URL: <code>{activeLogin.currentUrl}</code>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="capture-browser-login-btn"
              onClick={handleCaptureBrowserLoginNow}
              className="rounded-xl bg-[#8ef0d6] hover:opacity-90 px-3 py-1.5 text-xs font-semibold text-[#0B1F1A]"
            >
              I&apos;ve Signed In — Save Session Now
            </button>
            <button
              type="button"
              data-testid="cancel-browser-login-btn"
              onClick={handleCancelBrowserLogin}
              className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
            >
              Cancel Window
            </button>
          </div>
        </div>
      )}
      {msg && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-xs text-emerald-100">
          {msg}
        </div>
      )}
      {error && (
        <div
          role="alert"
          data-testid="platform-session-error"
          className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-100 space-y-1"
        >
          <div className="font-semibold">{error}</div>
          {/Playwright|executable|launch|TOKEN_ENCRYPTION_KEY|Could not reach|internal server error/i.test(
            error
          ) && (
            <div className="text-[#E2E8E5]">
              Tip: Verify your internet connection and DNS, ensure Playwright Chromium is installed (
              <code>npx playwright install chromium</code>), and check <code>.env</code>{' '}
              (<code>TOKEN_ENCRYPTION_KEY</code>), or use <strong>Import Session JSON</strong>.
            </div>
          )}
          {/Access Denied|WAF|bot check|auth cookie/i.test(error) && (
            <div className="text-[#E2E8E5]">
              Tip: Naukri&apos;s security/WAF layer may return <code>Access Denied</code> to automated
              Playwright browsers (JobPilot AI never bypasses bot checks). Use{' '}
              <strong>Import Session JSON</strong> to paste cookies (e.g.{' '}
              <code>nauk_at=...</code>) from your own logged-in browser, or open the original job
              link manually.
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-[#E2E8E5]">Loading platform sessions...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {platforms.map((p) => (
            <div
              key={p.platform}
              data-testid={`platform-card-${p.platform}`}
              className="rounded-2xl border border-white/20 bg-black/25 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-sm flex items-center gap-2 text-white">
                    <Globe className="h-4 w-4 text-[#8ef0d6]" />
                    Connect {p.displayName}
                  </div>
                  <StatusBadge status={p.status} size="xs" />
                </div>
                <div className="text-xs text-[#E2E8E5] space-y-0.5">
                  <div>Account: {p.accountLabel || 'Not connected'}</div>
                  <div>
                    Last Verified:{' '}
                    {p.lastVerifiedAt ? new Date(p.lastVerifiedAt).toLocaleString() : 'Never'}
                  </div>
                  <div>
                    Last Sync: {p.lastSyncAt ? new Date(p.lastSyncAt).toLocaleString() : 'Never'}
                  </div>
                  {p.lastError && <div className="text-rose-200">Note: {p.lastError}</div>}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-white/15">
                <button
                  type="button"
                  disabled={busyPlatform === p.platform || !tosAccepted}
                  onClick={() => handleConnectBrowser(p.platform)}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {busyPlatform === p.platform ? 'Connecting...' : `Browser Login`}
                </button>
                <button
                  type="button"
                  disabled={busyPlatform === p.platform || !tosAccepted}
                  onClick={() => {
                    setError('');
                    setImportTarget(p.platform);
                  }}
                  data-testid={`import-session-btn-${p.platform}`}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-black/35 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/45"
                >
                  <Upload className="h-3.5 w-3.5" /> Import Session JSON
                </button>
                {p.status !== 'Disconnected' && (
                  <button
                    type="button"
                    disabled={busyPlatform === p.platform}
                    onClick={() => handleDisconnect(p.platform)}
                    className="ml-auto inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-100"
                  >
                    <Unplug className="h-3.5 w-3.5" /> Disconnect
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="import-session-title"
        onCancel={(e) => {
          e.preventDefault();
          setImportTarget(null);
        }}
        className="w-full max-w-lg rounded-3xl p-6 shadow-2xl"
      >
        <h3 id="import-session-title" className="text-lg font-bold capitalize text-white">
          Import {importTarget} Session (Cookies JSON or Cookie String)
        </h3>
        <p className="mt-1 text-xs text-[#E2E8E5]">
          Paste Playwright <code>storageState</code> JSON, a cookies array, OR a quick cookie
          string (e.g. <code>li_at=AQE...</code> or <code>nauk_at=...</code>). Encrypted immediately
          with AES-256-GCM and never returned by APIs.
        </p>
        <form onSubmit={handleImportSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="session-json-file" className="block text-[11px] font-medium mb-1 text-white">
              Upload Session JSON File (Optional)
            </label>
            <input
              id="session-json-file"
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setSessionJson(await file.text());
              }}
              className="w-full text-xs text-white file:mr-3 file:rounded-xl file:border-0 file:bg-[#8ef0d6] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#0B1F1A]"
            />
          </div>
          <input
            aria-label="Account label"
            placeholder="Account Label (e.g. Personal LinkedIn)"
            value={accountLabel}
            onChange={(e) => setAccountLabel(e.target.value)}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
          />
          <input
            aria-label="Custom portal base URL"
            placeholder="Custom Portal Base URL (Optional — leave blank for real LinkedIn/Naukri)"
            value={portalBaseUrl}
            onChange={(e) => setPortalBaseUrl(e.target.value)}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
          />
          <textarea
            required
            aria-label="Session JSON or cookie string"
            rows={6}
            placeholder='{"cookies":[{"name":"li_at","value":"...","domain":".linkedin.com","path":"/"}],"origins":[]}  OR  li_at=AQED...'
            value={sessionJson}
            onChange={(e) => setSessionJson(e.target.value)}
            className="w-full rounded-xl border border-white/25 bg-black/35 p-3 text-xs font-mono text-white placeholder:text-[#CBD5D1]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportTarget(null)}
              className="rounded-xl border border-white/25 bg-black/35 px-4 py-2 text-xs text-white hover:bg-black/45"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(busyPlatform)}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              {busyPlatform ? 'Saving...' : 'Encrypt & Connect Session'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
