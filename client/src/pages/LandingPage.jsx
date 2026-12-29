import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Compass,
  FileCheck2,
  Moon,
  PlayCircle,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { HavenSpatialDeck } from '../components/HavenSpatialDeck.jsx';
import { LOCAL_LOGIN_URL, isStaticPreviewHost } from '../utils/envUtils.js';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Job Discovery',
    desc: 'Monitors authorized job APIs, RSS feeds, career feeds, and read-only LinkedIn job alert emails.',
    icon: Compass,
  },
  {
    step: '02',
    title: 'AI Analysis',
    desc: 'Extracts mandatory skills, experience, education, and compensation requirements automatically.',
    icon: Sparkles,
  },
  {
    step: '03',
    title: 'Eligibility Check',
    desc: 'Scores 7 weighted dimensions and enforces strict mandatory qualification gates.',
    icon: ShieldCheck,
  },
  {
    step: '04',
    title: 'Resume Generation',
    desc: 'Selects your best resume and crafts an ATS-optimized tailored version using only verified facts.',
    icon: FileCheck2,
  },
  {
    step: '05',
    title: 'Automatic Application',
    desc: 'Submits via genuinely authorized employer/ATS APIs—or prepares for manual submission safely.',
    icon: Send,
  },
  {
    step: '06',
    title: 'Tracking & Alerts',
    desc: 'Captures API confirmations, prevents duplicates, and streams real-time notifications.',
    icon: TrendingUp,
  },
];

export function LandingPage() {
  const { demoLogin, isAuthenticated } = useAuth();
  const { resolvedTheme, toggleQuick } = useTheme();
  const navigate = useNavigate();
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState('');
  const staticPreview = isStaticPreviewHost();

  const handleTryDemo = async () => {
    setDemoError('');
    if (staticPreview) {
      setDemoError(
        `Live Demo backend is not connected on this static preview. Start locally (npm run dev) and sign in at ${LOCAL_LOGIN_URL} — or use the interactive Spatial Job Tracker below.`
      );
      return;
    }
    setDemoLoading(true);
    try {
      await demoLogin();
      navigate('/demo');
    } catch {
      setDemoError(
        'Live Demo backend is not connected on this static preview. Run the full stack locally (npm run dev) or configure VITE_API_URL — you can still use the interactive Spatial Job Tracker below.'
      );
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="haven-shell haven-stage relative z-10 min-h-screen w-full overflow-x-clip px-3 sm:px-6 py-4 sm:py-6">
      <div className="haven-stage-tilt max-w-6xl mx-auto space-y-6">
        {/* Top Floating Glass Header */}
        <header className="sticky top-3 z-40 glass rounded-full px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-2xl text-[#0B1F1A] shadow-md"
              style={{ background: 'var(--grad)' }}
            >
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base sm:text-lg font-bold tracking-tight text-white">
                JobPilot AI
              </span>
              <span className="hidden sm:inline-block ml-2 rounded-full bg-black/30 border border-white/20 px-2 py-0.5 text-[10px] font-semibold text-[#8ef0d6]">
                Spatial Autonomous Job Search
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleQuick}
              aria-label="Toggle theme"
              className="rounded-full border border-white/20 bg-white/10 p-2 text-white hover:bg-white/20 transition"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#e3fbb0]" />
              ) : (
                <Moon className="h-4 w-4 text-[#8ef0d6]" />
              )}
            </button>
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="rounded-full px-4 py-2 text-xs sm:text-sm font-bold text-[#0B1F1A] shadow-md transition hover:scale-[1.02]"
                style={{ background: 'var(--grad)' }}
              >
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-full px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="rounded-full px-4 py-2 text-xs sm:text-sm font-bold text-[#0B1F1A] shadow-md transition hover:scale-[1.02]"
                  style={{ background: 'var(--grad)' }}
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </header>

        {/* Hero Floating Glass Window */}
        <main className="space-y-8 pb-14">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="haven-window rounded-3xl sm:rounded-[2.6rem] p-6 sm:p-10 text-center"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[#8ef0d6]/35 bg-[#8ef0d6]/12 px-4 py-1.5 text-xs font-semibold text-[#e3fbb0] mb-5">
              <Sparkles className="h-3.5 w-3.5" />
              Your Personal Autonomous Job Application Agent
            </div>

            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08] text-white max-w-4xl mx-auto">
              Apply smarter with AI
            </h1>

            <p className="mt-5 text-base sm:text-lg text-[#E2E8E5] max-w-2xl mx-auto leading-relaxed">
              Let your personal AI job agent discover opportunities, understand your skills and
              automatically apply to eligible positions.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-sm sm:text-base font-bold text-[#0B1F1A] shadow-lg transition hover:scale-[1.02]"
                style={{ background: 'var(--grad)' }}
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={handleTryDemo}
                disabled={demoLoading}
                className="inline-flex items-center gap-2 rounded-full glass px-7 py-3.5 text-sm sm:text-base font-semibold text-white hover:bg-[#0f1916]/85 transition"
              >
                <PlayCircle className="h-5 w-5 text-[#8ef0d6]" />
                {demoLoading ? 'Launching Live Demo...' : 'Try Live Demo'}
              </button>
            </div>
            {demoError && (
              <div
                role="alert"
                data-testid="landing-demo-error"
                className="mt-5 mx-auto max-w-2xl rounded-2xl border border-amber-400/35 bg-amber-500/15 px-4 py-3 text-xs sm:text-sm text-amber-100 space-y-2"
              >
                <p>{demoError}</p>
                {staticPreview && (
                  <a
                    href={LOCAL_LOGIN_URL}
                    className="inline-flex items-center font-semibold underline text-[#e3fbb0] hover:text-white"
                  >
                    Open Local Login ({LOCAL_LOGIN_URL})
                  </a>
                )}
              </div>
            )}
          </motion.div>

          {/* Interactive JobPilot AI Spatial Job Tracker Deck */}
          <HavenSpatialDeck mode="landing" />

          {/* Autonomous Pipeline Visualization */}
          <section className="haven-window rounded-3xl sm:rounded-[2.4rem] p-6 sm:p-8 space-y-6">
            <div className="text-center">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Complete Autonomous Application Pipeline
              </h2>
              <p className="mt-2 text-sm sm:text-base text-[#E2E8E5]">
                Job Discovery → AI Analysis → Eligibility Check → Resume Generation → Automatic
                Application → Tracking
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {WORKFLOW_STEPS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.step}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: idx * 0.05 }}
                    className="haven-card rounded-3xl p-5"
                  >
                    <div className="flex items-center justify-between mb-3.5">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#8ef0d6]/18 text-[#e3fbb0]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="text-xs font-bold tracking-widest text-[#E2E8E5]">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-white">{item.title}</h3>
                    <p className="mt-2 text-sm text-[#E2E8E5] leading-relaxed">{item.desc}</p>
                  </motion.div>
                );
              })}
            </div>
          </section>

          {/* Trust & Compliance Section */}
          <section className="haven-window rounded-3xl sm:rounded-[2.2rem] p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="flex gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#7ee8d0] shrink-0 mt-0.5" />
              <div>
                <h4 className="font-semibold text-sm text-white">Authorized Submissions Only</h4>
                <p className="mt-1 text-xs text-[#E2E8E5]">
                  Uses only your opted-in session or authorized APIs, never bypasses CAPTCHAs, and
                  marks unsupported sites as Needs Manual Submission.
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#7ee8d0] shrink-0 mt-0.5" />
              <div>
                <h4 className="font-semibold text-sm text-white">Zero Fact Fabrication</h4>
                <p className="mt-1 text-xs text-[#E2E8E5]">
                  Tailored resumes and answers strictly use verified candidate facts. Unknown
                  questions pause for your input.
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#7ee8d0] shrink-0 mt-0.5" />
              <div>
                <h4 className="font-semibold text-sm text-white">
                  Global Emergency Stop & Persistent Worker
                </h4>
                <p className="mt-1 text-xs text-[#E2E8E5]">
                  MongoDB-backed worker operates independently of your browser with instant
                  one-click STOP AGENT protection.
                </p>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
