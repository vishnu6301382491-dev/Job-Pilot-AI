import { useState } from 'react';
import { CheckCircle2, Loader2, Server, X } from 'lucide-react';
import {
  clearCustomApiOrigin,
  getApiOrigin,
  getEnvApiOrigin,
  getSavedCustomApiOrigin,
  saveCustomApiOrigin,
  validateCustomApiOrigin,
} from '../utils/envUtils.js';

export function BackendConfigControl({ forceOpen = false, onClose }) {
  const envOrigin = getEnvApiOrigin();
  const savedOrigin = getSavedCustomApiOrigin();
  const activeOrigin = getApiOrigin();
  const [open, setOpen] = useState(forceOpen);
  const [urlInput, setUrlInput] = useState(savedOrigin || '');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (envOrigin) return null;

  const isVisible = forceOpen || open;

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    const check = validateCustomApiOrigin(urlInput);
    if (!check.valid) {
      setError(check.error);
      return;
    }

    setChecking(true);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(`${check.origin}/api/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        setError(`Backend responded with HTTP ${res.status}. Verify the server URL and CORS settings.`);
        return;
      }
      const data = await res.json().catch(() => null);
      if (data?.status !== 'ok') {
        setError('Endpoint did not return a valid JobPilot AI health response.');
        return;
      }
      saveCustomApiOrigin(check.origin);
      setSuccess(`Connected to ${check.origin}. Reloading...`);
      setTimeout(() => window.location.reload(), 450);
    } catch {
      setError('Could not reach /api/health at that URL. Ensure the backend is running with CORS enabled for this site.');
    } finally {
      setChecking(false);
    }
  };

  const handleClear = () => {
    clearCustomApiOrigin();
    setUrlInput('');
    setError('');
    setSuccess('');
    window.location.reload();
  };

  if (!isVisible) {
    return (
      <div className="mt-3 text-center">
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="backend-config-toggle"
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#CBD5D1] hover:text-[#8ef0d6] transition"
        >
          <Server className="h-3.5 w-3.5" />
          {activeOrigin ? `API: ${activeOrigin}` : 'Connect Backend API URL'}
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="backend-config-panel"
      className="mt-3 rounded-xl border border-white/20 bg-black/35 p-3 text-xs text-white space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold flex items-center gap-1.5 text-[#8ef0d6]">
          <Server className="h-3.5 w-3.5" /> Backend API Server
        </span>
        <button
          type="button"
          aria-label="Close backend settings"
          onClick={() => {
            setOpen(false);
            onClose?.();
          }}
          className="text-[#CBD5D1] hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="text-[11px] text-[#E2E8E5]">
        Enter your deployed JobPilot AI API origin (e.g.{' '}
        <code className="font-mono">https://jobpilot-ai-api.onrender.com</code>) or set{' '}
        <code className="font-mono">VITE_API_URL</code> in GitHub Actions.
      </p>

      <form onSubmit={handleSave} className="space-y-2">
        <label htmlFor="backend-api-url-input" className="sr-only">
          Backend API URL
        </label>
        <input
          id="backend-api-url-input"
          type="url"
          autoComplete="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://jobpilot-ai-api.onrender.com"
          className="w-full rounded-lg border border-white/25 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
        />
        {error && (
          <p role="alert" className="text-[11px] text-rose-200">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="text-[11px] text-[#e3fbb0] flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {success}
          </p>
        )}
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={checking}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold text-[#0B1F1A] disabled:opacity-60"
            style={{ background: 'var(--grad)' }}
          >
            {checking && <Loader2 className="h-3 w-3 animate-spin" />}
            {checking ? 'Checking /api/health...' : 'Test & Connect'}
          </button>
          {savedOrigin && (
            <button
              type="button"
              onClick={handleClear}
              className="rounded-full border border-white/25 bg-black/35 px-3 py-1.5 text-[11px] text-white hover:bg-black/50"
            >
              Reset
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
