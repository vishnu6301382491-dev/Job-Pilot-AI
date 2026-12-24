import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Bot } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../services/api.js';

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm();

  const onSubmit = async (values) => {
    setError('');
    try {
      await registerUser(values.name, values.email, values.password);
      navigate('/onboarding');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Registration failed'));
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
        <h1 className="text-2xl font-bold tracking-tight text-white">Create Candidate Account</h1>
        <p className="mt-1 text-sm text-[#E2E8E5]">
          Configure your profile once and let your autonomous agent work for you.
        </p>

        {error && (
          <div className="mt-4 rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-100">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1 text-white">Full Name</label>
            <input
              type="text"
              required
              {...register('name', { required: true, minLength: 2 })}
              placeholder="Aarav Sharma"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1 text-white">Email</label>
            <input
              type="email"
              required
              {...register('email', { required: true })}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#7ee8d0]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1 text-white">Password</label>
            <input
              type="password"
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
            className="w-full rounded-full py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md transition disabled:opacity-60 hover:scale-[1.01]"
            style={{ background: 'var(--grad)' }}
          >
            {isSubmitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[#E2E8E5]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#8ef0d6] hover:underline">
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
