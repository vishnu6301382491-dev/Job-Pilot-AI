import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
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

  useEffect(() => {
    if (urlToken) {
      setToken(urlToken);
      setStep('reset');
    }
  }, [urlToken]);

  const handleRequest = async (e) => {
    e.preventDefault();
    setError('');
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
    try {
      const { data } = await api.post('/auth/reset-password', { token, newPassword });
      setMessage(data.message);
      setStep('done');
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="haven-shell haven-stage relative z-10 min-h-screen flex items-center justify-center px-4 py-12">
      <div className="haven-stage-tilt haven-window w-full max-w-md rounded-3xl sm:rounded-[2.4rem] p-7 sm:p-8">
        <Link to="/" className="flex items-center gap-2.5 mb-6">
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
          <div className="mt-4 rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-100">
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
              <label className="block text-sm font-medium mb-1 text-white">Account Email</label>
              <input
                type="email"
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
              <label className="block text-sm font-medium mb-1 text-white">Reset Token</label>
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1 text-white">New Password</label>
              <input
                type="password"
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
      </div>
    </div>
  );
}
