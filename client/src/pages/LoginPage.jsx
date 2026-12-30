import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Bot, PlayCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../services/api.js';
import { LOCAL_LOGIN_URL, isStaticPreviewHost } from '../utils/envUtils.js';

export function LoginPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [demoLoading, setDemoLoading] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm();

  const staticPreview = isStaticPreviewHost();

  const onSubmit = async (values) => {
    setError('');
    if (staticPreview) {
      return;
    }
    try {
      const user = await login(values.email, values.password);
      navigate(user.onboardingCompleted ? '/dashboard' : '/onboarding');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid credentials'));
    }
  };

  const handleDemoLogin = async () => {
    setError('');
    if (staticPreview) {
      return;
    }
    setDemoLoading(true);
    try {
      await demoLogin();
      navigate('/demo');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Demo login failed'));
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="haven-shell haven-stage relative z-10 min-h-screen flex items-center justify-center px-4 py-4">
      <div className="haven-stage-tilt haven-window w-full max-w-md rounded-3xl sm:rounded-[2.4rem] p-5 sm:px-6 sm:py-5">
        <Link to="/" className="flex items-center gap-2.5 mb-3">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-xl text-[#0B1F1A] shadow-md"
            style={{ background: 'var(--grad)' }}
          >
            <Bot className="h-4 w-4" />
          </div>
          <span className="font-bold text-base text-white">JobPilot AI</span>
        </Link>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">Welcome Back</h1>
        <p className="mt-0.5 text-xs sm:text-sm text-[#E2E8E5]">
          Sign in to monitor your autonomous AI job agent.
        </p>

        {staticPreview && (
          <div
            role="note"
            data-testid="login-static-notice"
            className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100 space-y-2"
          >
            <p className="font-semibold text-amber-200">Static GitHub Pages Preview</p>
            <p>
              This hosted copy has no live backend server attached. For real login and auto-apply,
              start <code className="font-mono">npm run dev</code> locally (or set{' '}
              <code className="font-mono">VITE_API_URL</code> to a deployed backend).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={LOCAL_LOGIN_URL}
                data-testid="login-open-local-cta"
                className="inline-flex w-full items-center justify-center rounded-full px-3.5 py-2 text-center text-xs font-bold text-[#0B1F1A] shadow-md transition hover:scale-[1.01]"
                style={{ background: 'var(--grad)' }}
              >
                Open Local Login
              </a>
              <Link
                to="/"
                data-testid="login-explore-preview-cta"
                className="inline-flex w-full items-center justify-center rounded-full border border-white/25 bg-black/35 hover:bg-black/45 px-3.5 py-2 text-center text-xs font-semibold text-white transition"
              >
                Explore Preview
              </Link>
            </div>
          </div>
        )}

        {error && !staticPreview && (
          <div className="mt-4 rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-100">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-3 space-y-2.5">
          <div>
            <label htmlFor="login-email" className="block text-xs sm:text-sm font-medium mb-1 text-white">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              disabled={staticPreview}
              {...register('email', { required: true })}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0] disabled:opacity-60"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="login-password" className="block text-xs sm:text-sm font-medium text-white">
                Password
              </label>
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-[#8ef0d6] hover:underline"
              >
                Forgot Password?
              </Link>
            </div>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              disabled={staticPreview}
              {...register('password', { required: true })}
              placeholder="••••••••"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0] disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting || staticPreview}
            className="w-full rounded-full py-2 text-sm font-bold text-[#0B1F1A] shadow-md transition disabled:opacity-50 hover:scale-[1.01]"
            style={{ background: 'var(--grad)' }}
          >
            {staticPreview ? 'Sign In Available Locally' : isSubmitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="my-2.5 flex items-center gap-3 text-xs text-[#E2E8E5]">
          <div className="h-px flex-1 bg-white/20" />
          OR
          <div className="h-px flex-1 bg-white/20" />
        </div>

        <button
          type="button"
          onClick={handleDemoLogin}
          disabled={demoLoading || staticPreview}
          data-testid="guest-demo-login-btn"
          className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#8ef0d6]/35 bg-[#8ef0d6]/12 hover:bg-[#8ef0d6]/20 py-2 text-xs sm:text-sm font-semibold text-[#e3fbb0] transition disabled:opacity-50"
        >
          <PlayCircle className="h-4 w-4" />
          {staticPreview
            ? 'Guest Demo Login Available Locally'
            : demoLoading
              ? 'Starting Demo Session...'
              : 'Guest Demo Login (No API Key Needed)'}
        </button>

        <p className="mt-3 text-center text-xs sm:text-sm text-[#E2E8E5]">
          New to JobPilot AI?{' '}
          <Link to="/register" className="font-semibold text-[#8ef0d6] hover:underline">
            Create Account
          </Link>
        </p>
      </div>
    </div>
  );
}
