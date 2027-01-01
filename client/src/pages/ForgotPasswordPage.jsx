import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { getSavedCustomApiOrigin, isStaticPreviewHost } from '../utils/envUtils.js';
import { BackendConfigControl } from '../components/BackendConfigControl.jsx';
import { Bot } from 'lucide-react';

export function ForgotPasswordPage() {
  const [searchParams] = useSearchParams();
  const urlToken = searchParams.get('token') || '';
  const [email, setEmail] = useState('');
  const [token, setToken] = useState(urlToken);
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState(urlToken ? 'reset' : 'request'); // request | reset | done
  const [message, setMessage] = useState('');
  const [devToken, setDevToken] = useState('');
  const [error, setError] = useState('');
  const [showServerConfig, setShowServerConfig] = useState(false);
  const staticPreview = isStaticPreviewHost();
  const hasSavedCustomApi = Boolean(getSavedCustomApiOrigin());

  useEffect(() => {
    if (urlToken) {
      setToken(urlToken);
      setStep('reset');
    }
  }, [urlToken]);

  const handleRequest = async (e) => {
    e.preventDefault();
    setError('');
    if (staticPreview) {
      setError('No backend API URL is connected to this site yet. Add your deployed backend URL below to reset your password.');
      setShowServerConfig(true);
      return;
    }
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      setMessage(data.message);
      if (data.devResetToken) {
        setDevToken(data.devResetToken);
        setToken(data.devResetToken);
      }
      setStep('reset');
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError('');
    if (staticPreview) {
      setError('No backend API URL is connected to this site yet. Add your deployed backend URL below to reset your password.');
      setShowServerConfig(true);
      return;
    }
    try {
      const { data } = await api.post('/auth/reset-password', { token, newPassword });
      setMessage(data.message);
      setStep('done');
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="haven-shell haven-stage relative z-10 min-h-screen flex items-center justify-center px-4 py-5">
      <div className="haven-stage-tilt haven-window w-full max-w-md rounded-3xl sm:rounded-[2.4rem] p-5 sm:p-6">
        <Link to="/" className="flex items-center gap-2.5 mb-4">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[#0B1F1A] shadow-md"
            style={{ background: 'var(--grad)' }}
          >
            <Bot className="h-5 w-5" />
          </div>
          <span className="font-bold text-lg text-white">JobPilot AI</span>
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-white">Reset Password</h1>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs sm:text-sm text-rose-100"
          >
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 rounded-xl bg-[#8ef0d6]/15 border border-[#8ef0d6]/35 px-4 py-3 text-sm text-[#e3fbb0]">
            {message}
          </div>
        )}

        {step === 'request' && (
          <form onSubmit={handleRequest} className="mt-6 space-y-4">
            <div>
              <label htmlFor="forgot-email" className="block text-sm font-medium mb-1 text-white">
                Account Email
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1]"
                placeholder="you@example.com"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-full py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md"
              style={{ background: 'var(--grad)' }}
            >
              Send Reset Instructions
            </button>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleReset} className="mt-6 space-y-4">
            {devToken && (
              <div className="rounded-xl bg-[#8ef0d6]/12 border border-[#8ef0d6]/30 p-3 text-xs text-white">
                Local dev reset token prefilled: <code className="break-all">{devToken}</code>
              </div>
            )}
            <div>
              <label htmlFor="reset-token" className="block text-sm font-medium mb-1 text-white">
                Reset Token
              </label>
              <input
                id="reset-token"
                type="text"
                autoComplete="one-time-code"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="reset-new-password" className="block text-sm font-medium mb-1 text-white">
                New Password
              </label>
              <input
                id="reset-new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-full py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md"
              style={{ background: 'var(--grad)' }}
            >
              Reset Password
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="mt-6">
            <Link
              to="/login"
              className="block w-full text-center rounded-full py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md"
              style={{ background: 'var(--grad)' }}
            >
              Return to Login
            </Link>
          </div>
        )}

        <p className="mt-5 text-center text-sm text-[#E2E8E5]">
          Remember your password?{' '}
          <Link to="/login" className="font-semibold text-[#8ef0d6] hover:underline">
            Sign In
          </Link>
        </p>

        {(staticPreview || hasSavedCustomApi) && (
          <BackendConfigControl
            forceOpen={showServerConfig}
            onClose={() => setShowServerConfig(false)}
          />
        )}
      </div>
    </div>
  );
}
