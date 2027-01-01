import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Bot, PlayCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../services/api.js';
import { getSavedCustomApiOrigin, isStaticPreviewHost } from '../utils/envUtils.js';
import { BackendConfigControl } from '../components/BackendConfigControl.jsx';

export function LoginPage() {
  const { login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [demoLoading, setDemoLoading] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm();

  const staticPreview = isStaticPreviewHost();
  const hasSavedCustomApi = Boolean(getSavedCustomApiOrigin());

  const onSubmit = async (values) => {
    setError('');
    if (staticPreview) {
      setError('No backend API URL is connected to this site yet. Add your deployed backend URL below to sign in.');
      setShowServerConfig(true);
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
      setError('No backend API URL is connected to this site yet. Add your deployed backend URL below to start a live demo session.');
      setShowServerConfig(true);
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
        <h1 className="text-2xl font-bold tracking-tight text-white">Welcome Back</h1>
        <p className="mt-1 text-sm text-[#E2E8E5]">
          Sign in to monitor your autonomous AI job agent.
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
            <label htmlFor="login-email" className="block text-sm font-medium mb-1 text-white">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              {...register('email', { required: true })}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="login-password" className="block text-sm font-medium text-white">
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
              {...register('password', { required: true })}
              placeholder="••••••••"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-full py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md transition disabled:opacity-50 hover:scale-[1.01]"
            style={{ background: 'var(--grad)' }}
          >
            {isSubmitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-xs text-[#E2E8E5]">
          <div className="h-px flex-1 bg-white/20" />
          OR
          <div className="h-px flex-1 bg-white/20" />
        </div>

        <button
          type="button"
          onClick={handleDemoLogin}
          disabled={demoLoading}
          data-testid="guest-demo-login-btn"
          className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#8ef0d6]/35 bg-[#8ef0d6]/12 hover:bg-[#8ef0d6]/20 py-2.5 text-sm font-semibold text-[#e3fbb0] transition disabled:opacity-50"
        >
          <PlayCircle className="h-4 w-4" />
          {demoLoading ? 'Starting Demo Session...' : 'Guest Demo Login (No API Key Needed)'}
        </button>

        <p className="mt-5 text-center text-sm text-[#E2E8E5]">
          New to JobPilot AI?{' '}
          <Link to="/register" className="font-semibold text-[#8ef0d6] hover:underline">
            Create Account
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
