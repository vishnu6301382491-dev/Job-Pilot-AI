import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Bot } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../services/api.js';
import { getSavedCustomApiOrigin, isStaticPreviewHost } from '../utils/envUtils.js';
import { BackendConfigControl } from '../components/BackendConfigControl.jsx';

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [showServerConfig, setShowServerConfig] = useState(false);
  const staticPreview = isStaticPreviewHost();
  const hasSavedCustomApi = Boolean(getSavedCustomApiOrigin());
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm();

  const onSubmit = async (values) => {
    setError('');
    if (staticPreview) {
      setError('No backend API URL is connected to this site yet. Add your deployed backend URL below to create an account.');
      setShowServerConfig(true);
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
    <div className="haven-shell haven-stage relative z-10 min-h-screen flex items-center justify-center px-4 py-6">
      <div className="haven-stage-tilt haven-window w-full max-w-md rounded-3xl sm:rounded-[2.4rem] p-6 sm:p-8">
        <Link to="/" className="flex items-center gap-2.5 mb-5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[#0B1F1A] shadow-md"
            style={{ background: 'var(--grad)' }}
          >
            <Bot className="h-5 w-5" />
          </div>
          <span className="font-bold text-lg text-white">JobPilot AI</span>
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-white">Create Candidate Account</h1>
        <p className="mt-1 text-sm text-[#E2E8E5]">
          Configure your profile once and let your autonomous agent work for you.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs sm:text-sm text-rose-100"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-3.5">
          <div>
            <label htmlFor="register-name" className="block text-sm font-medium mb-1 text-white">
              Full Name
            </label>
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              required
              {...register('name', { required: true, minLength: 2 })}
              placeholder="Aarav Sharma"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <div>
            <label htmlFor="register-email" className="block text-sm font-medium mb-1 text-white">
              Email
            </label>
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              required
              {...register('email', { required: true })}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <div>
            <label htmlFor="register-password" className="block text-sm font-medium mb-1 text-white">
              Password
            </label>
            <input
              id="register-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              {...register('password', { required: true, minLength: 6 })}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-full py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md transition disabled:opacity-50 hover:scale-[1.01]"
            style={{ background: 'var(--grad)' }}
          >
            {isSubmitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-[#E2E8E5]">
          Already have an account?{' '}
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
