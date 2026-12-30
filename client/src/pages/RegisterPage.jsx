import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Bot } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../services/api.js';
import { LOCAL_REGISTER_URL, isStaticPreviewHost } from '../utils/envUtils.js';

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const staticPreview = isStaticPreviewHost();
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm();

  const onSubmit = async (values) => {
    setError('');
    if (staticPreview) {
      return;
    }
    try {
      await registerUser(values.name, values.email, values.password);
      navigate('/onboarding');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Registration failed'));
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
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">Create Candidate Account</h1>
        <p className="mt-0.5 text-xs sm:text-sm text-[#E2E8E5]">
          Configure your profile once and let your autonomous agent work for you.
        </p>

        {staticPreview && (
          <div
            role="note"
            data-testid="register-static-notice"
            className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100 space-y-2"
          >
            <p className="font-semibold text-amber-200">Static GitHub Pages Preview</p>
            <p>
              This hosted copy has no live backend server attached. Run{' '}
              <code className="font-mono">npm run dev</code> locally (or configure{' '}
              <code className="font-mono">VITE_API_URL</code>) to create accounts.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={LOCAL_REGISTER_URL}
                className="inline-flex w-full items-center justify-center rounded-full px-3.5 py-2 text-center text-xs font-bold text-[#0B1F1A] shadow-md transition hover:scale-[1.01]"
                style={{ background: 'var(--grad)' }}
              >
                Open Local Sign Up
              </a>
              <Link
                to="/"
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
            <label htmlFor="register-name" className="block text-xs sm:text-sm font-medium mb-1 text-white">
              Full Name
            </label>
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              required
              disabled={staticPreview}
              {...register('name', { required: true, minLength: 2 })}
              placeholder="Aarav Sharma"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0] disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="register-email" className="block text-xs sm:text-sm font-medium mb-1 text-white">
              Email
            </label>
            <input
              id="register-email"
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
            <label htmlFor="register-password" className="block text-xs sm:text-sm font-medium mb-1 text-white">
              Password
            </label>
            <input
              id="register-password"
              type="password"
              autoComplete="new-password"
              required
              disabled={staticPreview}
              minLength={6}
              {...register('password', { required: true, minLength: 6 })}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0] disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting || staticPreview}
            className="w-full rounded-full py-2 text-sm font-bold text-[#0B1F1A] shadow-md transition disabled:opacity-50 hover:scale-[1.01]"
            style={{ background: 'var(--grad)' }}
          >
            {staticPreview
              ? 'Registration Available Locally'
              : isSubmitting
                ? 'Creating Account...'
                : 'Create Account'}
          </button>
        </form>

        <p className="mt-3 text-center text-xs sm:text-sm text-[#E2E8E5]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#8ef0d6] hover:underline">
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
