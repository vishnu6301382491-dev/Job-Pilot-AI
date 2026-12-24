import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Bell,
  Bot,
  Briefcase,
  CheckCircle2,
  Clock,
  Compass,
  Globe,
  Mail,
  Pause,
  Play,
  PlayCircle,
  Power,
  Send,
  ShieldAlert,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api.js';
import { safeExternalHref } from '../utils/urlUtils.js';
import { useAgent } from '../context/AgentContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { HavenSpatialDeck } from '../components/HavenSpatialDeck.jsx';

const PIE_COLORS = ['#7ee8d0', '#e3fbb0', '#3cc4b4', '#fbbf24', '#94a3b8', '#f472b6', '#60a5fa'];

const TOOLTIP_STYLE = {
  backgroundColor: 'rgba(28, 32, 28, 0.92)',
  border: '1px solid rgba(255, 255, 255, 0.2)',
  borderRadius: '14px',
  color: '#ffffff',
  fontSize: '12px',
};

const OUTCOME_LABELS = {
  SUBMITTED: 'Auto Submitted',
  NEEDS_MANUAL_SUBMISSION: 'Needs Manual Submission',
  MISSING_REQUIRED_ANSWERS: 'Needs User Input',
  SUBMISSION_FAILED: 'Submission Failed',
  DUPLICATE_PREVENTED: 'Already Submitted',
  AUTONOMOUS_DISABLED: 'Autonomous Mode Disabled',
  DAILY_LIMIT_REACHED: 'Daily Limit Reached',
  HOURLY_LIMIT_REACHED: 'Hourly Limit Reached',
  COMPANY_LIMIT_REACHED: 'Company Limit Reached',
  NOT_ELIGIBLE: 'Not Eligible',
  BELOW_THRESHOLD: 'Below Match Threshold',
  PREFERENCE_REJECTED: 'Filtered by Preferences',
  PAUSED: 'Agent Paused',
  CAPTCHA_PAUSED: 'CAPTCHA Paused',
  EMERGENCY_STOPPED: 'Emergency Stopped',
};

function formatOutcomeLabel(outcome) {
  return OUTCOME_LABELS[outcome] || outcome;
}

export function DashboardPage() {
  const {
    agentSettings,
    setAgentSettings,
    enableAgent,
    disableAgent,
    pauseAgent,
    resumeAgent,
    refreshAgentStatus,
  } = useAgent();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [lastCycleResults, setLastCycleResults] = useState(null);
  const [selectedPlatform, setSelectedPlatform] = useState('linkedin');

  const loadSummary = async (signal) => {
    try {
      const { data } = await api.get('/dashboard/summary', signal ? { signal } : undefined);
      if (signal?.aborted) return;
      setSummary(data);
    } catch (err) {
      if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
      setError(getApiErrorMessage(err, 'Failed to load dashboard summary'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const ac = new AbortController();
    loadSummary(ac.signal);
    return () => ac.abort();
  }, []);

  useEffect(() => {
    if (
      !agentSettings?.autonomousModeEnabled ||
      agentSettings?.isPaused ||
      agentSettings?.captchaPaused ||
      agentSettings?.emergencyStopped
    ) {
      return undefined;
    }
    const timer = setInterval(() => {
      loadSummary();
    }, 6000);
    return () => clearInterval(timer);
  }, [
    agentSettings?.autonomousModeEnabled,
    agentSettings?.isPaused,
    agentSettings?.captchaPaused,
    agentSettings?.emergencyStopped,
  ]);

  const handleToggleAutonomous = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      if (agentSettings?.autonomousModeEnabled) {
        await disableAgent();
      } else {
        await enableAgent(true);
      }
      await loadSummary();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handlePauseResume = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      if (agentSettings?.isPaused || agentSettings?.captchaPaused) {
        await resumeAgent();
        setMessage('Agent resumed.');
      } else {
        await pauseAgent();
      }
      await loadSummary();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleReviewBeforeSubmit = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const nextVal = !agentSettings?.reviewBeforeSubmit;
      const { data } = await api.put('/agent/settings', { reviewBeforeSubmit: nextVal });
      setAgentSettings(data.settings);
      setMessage(
        nextVal
          ? 'Review Before Submit enabled: applications will wait for your approval before clicking submit.'
          : 'Review Before Submit disabled: matched platform applications will submit automatically.'
      );
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunCycle = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post('/agent/run-cycle', {});
      const results = data.results || [];
      setLastCycleResults(results);

      if (!data.processedCount) {
        setMessage(
          'No jobs found to process. Import a job, connect LinkedIn/Naukri, or run the Demo workflow first.'
        );
      } else {
        const autoSubmitted = results.filter((r) => r.outcome === 'SUBMITTED').length;
        const browserQueued = results.filter((r) => r.outcome === 'BROWSER_AUTO_APPLY_QUEUED').length;
        const manualNeeded = results.filter((r) => r.outcome === 'NEEDS_MANUAL_SUBMISSION').length;
        const missingInput = results.filter((r) => r.outcome === 'MISSING_REQUIRED_ANSWERS').length;
        const failed = results.filter((r) => r.outcome === 'SUBMISSION_FAILED').length;
        const other =
          results.length - autoSubmitted - browserQueued - manualNeeded - missingInput - failed;

        const breakdownParts = [
          `${autoSubmitted} Auto Submitted`,
          `${manualNeeded} Needs Manual Submission`,
        ];
        if (browserQueued > 0) breakdownParts.push(`${browserQueued} Browser Auto-Apply Queued`);
        if (missingInput > 0) breakdownParts.push(`${missingInput} Needs User Input`);
        if (failed > 0) breakdownParts.push(`${failed} Failed`);
        if (other > 0) breakdownParts.push(`${other} Skipped/Deferred`);

        setMessage(`Processed ${data.processedCount} job(s): ${breakdownParts.join(' • ')}.`);
      }
      await Promise.all([loadSummary(), refreshAgentStatus()]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunPlatformSearchAndApply = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post('/agent/run-platform', { platform: selectedPlatform });
      if (data.captchaDetected) {
        setError(`CAPTCHA detected on ${selectedPlatform}. Agent paused for manual verification.`);
      } else {
        const count = data.processed?.length || 0;
        setMessage(
          `Completed ${selectedPlatform} browser run (${data.outcome}): ${count} job(s) evaluated.`
        );
      }
      await Promise.all([loadSummary(), refreshAgentStatus()]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleApproveSubmit = async (applicationId) => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post(`/applications/${applicationId}/approve-submit`);
      setMessage(data.message || 'Application approved and submitted/queued.');
      await Promise.all([loadSummary(), refreshAgentStatus()]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleApplyAllEligible = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post('/agent/run-auto-apply', { enqueueOnly: true });
      setMessage(
        data.message || `Queued ${data.queuedCount || 0} eligible job(s) for Auto-Apply.`
      );
      await Promise.all([loadSummary(), refreshAgentStatus()]);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not queue eligible jobs for Auto-Apply'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleFindJobsNow = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const autoQueue = Boolean(
        agentSettings?.autonomousModeEnabled &&
          agentSettings?.tosAutomationAccepted &&
          !agentSettings?.reviewBeforeSubmit
      );
      const { data } = await api.post('/agent/find-jobs', {
        enqueueForApply: autoQueue,
      });
      setMessage(
        autoQueue
          ? `Job Finder discovered ${data.discoveredCount || 0} job(s) (${data.eligibleCount || 0} eligible) and auto-queued ${data.queuedForApplyCount || 0} for zero-click submission.`
          : `Job Finder discovered ${data.discoveredCount || 0} job(s): ${data.newlyImportedCount || 0} new, ${data.eligibleCount || 0} eligible match(es). View them in Job Discovery.`
      );
      await Promise.all([loadSummary(), refreshAgentStatus()]);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Job Finder failed'));
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendSummaryEmail = async () => {
    setBusyAction(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post('/notifications/send-summary-email');
      setMessage(data.message || 'Applied jobs summary emailed.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not send summary email'));
    } finally {
      setBusyAction(false);
    }
  };

  if (loading) {
    return <div className="glass-card rounded-3xl p-8 text-sm">Loading dashboard metrics...</div>;
  }

  const stats = summary?.stats || {};
  const isAutonomousOn = Boolean(agentSettings?.autonomousModeEnabled);
  const isPaused = Boolean(agentSettings?.isPaused);
  const isCaptchaPaused = Boolean(
    agentSettings?.captchaPaused || agentSettings?.currentStatus === 'CAPTCHA Paused'
  );
  const manualNeededCount = stats.manualRequired ?? 0;
  const cycleHasManual = (lastCycleResults || []).some(
    (r) => r.outcome === 'NEEDS_MANUAL_SUBMISSION'
  );
  const showManualBanner = manualNeededCount > 0 || cycleHasManual;
  const nonZeroStatusData = (summary?.statusDistribution || []).filter((d) => d.value > 0);
  const recentApps = summary?.recentApplications || [];
  const appliedApps =
    summary?.appliedApplications || recentApps.filter((a) => a.status === 'Submitted');
  const emailAlertStatus = summary?.emailAlertStatus || {};
  const expiredPlatforms = (summary?.platformSessions || []).filter(
    (p) => p.status === 'Session Expired' || p.status === 'CAPTCHA Paused'
  );
  const connectedPlatforms = (summary?.platformSessions || []).filter(
    (p) => p.status === 'Connected'
  );

  return (
    <div className="space-y-6">
      {/* Prominent CAPTCHA Paused Banner */}
      {isCaptchaPaused && (
        <div
          data-testid="captcha-paused-banner"
          className="glass-card rounded-3xl p-5 border-l-4 border-l-rose-400 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-6 w-6 text-rose-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-rose-100">
                CAPTCHA / Security Check Detected — Agent Paused
              </h2>
              <p className="text-xs text-[#E2E8E5]">
                {agentSettings?.captchaDetails?.message ||
                  'JobPilot AI never solves or bypasses CAPTCHAs. Complete the verification manually on the platform, then click Resume.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={handlePauseResume}
            data-testid="resume-after-captcha-btn"
            className="shrink-0 inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white"
          >
            <Play className="h-4 w-4" /> Resume After Solving CAPTCHA
          </button>
        </div>
      )}

      {/* Top Autonomous Control Hero */}
      <div className="haven-card rounded-3xl p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#0B1F1A] shadow-md"
                style={{ background: 'var(--grad)' }}
              >
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  Autonomous Command Dashboard
                </h1>
                <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-[#E2E8E5]">
                  <span>Live Agent Status:</span>
                  <StatusBadge status={agentSettings?.currentStatus || 'Idle'} size="xs" />
                  <span>
                    • Daily Counter: {agentSettings?.dailyApplicationsCount || 0} /{' '}
                    {agentSettings?.maxApplicationsPerDay || 10}
                  </span>
                  <span>
                    • Hourly Limit: {agentSettings?.maxApplicationsPerHour || 10}/hr
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction}
              onClick={handleToggleAutonomous}
              data-testid="toggle-autonomous-btn"
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs sm:text-sm font-bold transition ${
                isAutonomousOn
                  ? 'haven-mint-card text-[#0B1F1A]'
                  : 'bg-black/35 hover:bg-black/45 text-white border border-white/25'
              }`}
            >
              <Power className="h-4 w-4" />
              {isAutonomousOn ? 'Autonomous Mode: ON' : 'Autonomous Mode: OFF'}
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={handlePauseResume}
              className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/35 px-4 py-2.5 text-xs sm:text-sm font-medium text-white hover:bg-black/45 transition"
            >
              {isPaused ? (
                <Play className="h-4 w-4 text-[#7ee8d0]" />
              ) : (
                <Pause className="h-4 w-4 text-amber-300" />
              )}
              {isPaused ? 'Resume Agent' : 'Pause Agent'}
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={handleRunCycle}
              className="inline-flex items-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition"
            >
              <Sparkles className="h-4 w-4" />
              Run Agent Cycle
            </button>
          </div>
        </div>

        {/* LinkedIn / Naukri Auto-Apply Quick Bar & Review Before Submit Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/15">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select platform"
              value={selectedPlatform}
              onChange={(e) => setSelectedPlatform(e.target.value)}
              className="rounded-xl border border-white/25 bg-black/35 px-3 py-1.5 text-xs font-medium text-white"
            >
              <option value="linkedin" className="text-slate-900">
                LinkedIn
              </option>
              <option value="naukri" className="text-slate-900">
                Naukri
              </option>
            </select>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRunPlatformSearchAndApply}
              data-testid="dashboard-platform-autoapply-btn"
              className="inline-flex items-center gap-1.5 rounded-full bg-teal-700 hover:bg-teal-800 px-3.5 py-1.5 text-xs font-semibold text-white transition"
            >
              <Globe className="h-3.5 w-3.5" />
              Search &amp; Auto-Apply ({selectedPlatform === 'linkedin' ? 'LinkedIn' : 'Naukri'})
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleApplyAllEligible}
              data-testid="dashboard-apply-all-btn"
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white transition disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              Apply All Eligible
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleFindJobsNow}
              data-testid="dashboard-find-jobs-btn"
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold text-[#0B1F1A] transition hover:scale-[1.02] disabled:opacity-60"
              style={{ background: 'var(--grad)' }}
            >
              <Compass className="h-3.5 w-3.5" />
              Find Live Jobs
            </button>
            <Link
              to="/integrations"
              className="text-xs font-medium text-[#8ef0d6] hover:underline px-1"
            >
              {connectedPlatforms.length > 0
                ? `${connectedPlatforms.map((p) => p.platform).join(', ')} connected`
                : 'Connect LinkedIn / Naukri'}
            </Link>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
            <input
              type="checkbox"
              data-testid="review-before-submit-toggle"
              checked={Boolean(agentSettings?.reviewBeforeSubmit)}
              onChange={handleToggleReviewBeforeSubmit}
              disabled={busyAction}
            />
            <span>Review Before Submit</span>
          </label>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3.5 py-2 text-xs text-rose-100">
            {error}
          </div>
        )}

        {message && (
          <div
            data-testid="agent-cycle-message"
            className="rounded-xl bg-[#8ef0d6]/12 border border-[#8ef0d6]/30 px-3.5 py-2 text-xs text-[#e3fbb0] space-y-1.5"
          >
            <div>{message}</div>
            {lastCycleResults && lastCycleResults.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {lastCycleResults.map((r) => (
                  <span
                    key={r.jobId}
                    className="inline-flex items-center gap-1 rounded-lg bg-black/25 border border-white/15 px-2 py-0.5 text-[11px] text-white"
                  >
                    <span className="font-medium truncate max-w-[180px]">
                      {r.title} ({r.company})
                    </span>
                    <span className="text-[#E2E8E5]">→</span>
                    <span className="font-semibold text-[#8ef0d6]">
                      {formatOutcomeLabel(r.outcome)}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KpiCard
          title="Jobs Discovered"
          value={stats.totalJobs ?? 0}
          icon={Compass}
          accent="text-[#8ef0d6] bg-[#8ef0d6]/15"
        />
        <KpiCard
          title="Applied / Submitted"
          value={stats.submitted ?? 0}
          icon={Send}
          accent="text-[#e3fbb0] bg-[#e3fbb0]/15"
        />
        <KpiCard
          title="Pending Review"
          value={stats.pendingReview ?? 0}
          icon={Clock}
          accent="text-cyan-200 bg-cyan-400/15"
        />
        <KpiCard
          title="Skipped"
          value={stats.skipped ?? 0}
          icon={SkipForward}
          accent="text-white bg-white/15"
        />
        <KpiCard
          title="Manual Needed"
          value={stats.manualRequired ?? 0}
          icon={Briefcase}
          accent="text-amber-200 bg-amber-400/15"
        />
        <KpiCard
          title="Failed"
          value={stats.failed ?? 0}
          icon={AlertTriangle}
          accent="text-rose-200 bg-rose-400/15"
        />
      </div>

      {/* Platform Session Expiry Alert (Honest blocker notice) */}
      {expiredPlatforms.length > 0 && (
        <div
          data-testid="expired-sessions-banner"
          className="haven-card rounded-3xl p-5 border-l-4 border-l-amber-400 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-amber-100">
              Platform Reconnection Needed for Unattended Auto-Apply
            </h2>
            <p className="text-xs text-[#E2E8E5]">
              {expiredPlatforms.map((p) => `${p.platform.toUpperCase()} (${p.status})`).join(', ')} —{' '}
              Reconnect in Integrations via Browser Login so JobPilot AI can auto-apply without
              stopping at login prompts.
            </p>
          </div>
          <Link
            to="/integrations"
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white transition"
          >
            Reconnect LinkedIn / Naukri
          </Link>
        </div>
      )}

      {/* Applied Jobs List (Live Submitted Tracking + Email Digest Action) */}
      <div
        data-testid="dashboard-applied-jobs-list"
        className="haven-card rounded-3xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold flex items-center gap-2 text-white">
              <Send className="h-4 w-4 text-[#e3fbb0]" />
              Applied Jobs List ({stats.submitted ?? appliedApps.length})
            </h2>
            <p className="text-xs text-[#E2E8E5]">
              Automatically and manually submitted applications with confirmation receipts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {emailAlertStatus.configured && emailAlertStatus.emailEnabled ? (
              <span className="rounded-full bg-[#8ef0d6]/15 border border-[#8ef0d6]/30 px-2.5 py-1 text-[11px] font-medium text-[#8ef0d6]">
                Email Updates ON → {emailAlertStatus.recipientEmail}
              </span>
            ) : (
              <Link
                to="/settings"
                className="rounded-full bg-white/10 border border-white/25 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20"
              >
                Enable Email Alerts →
              </Link>
            )}
            <button
              type="button"
              disabled={busyAction}
              onClick={handleSendSummaryEmail}
              data-testid="dashboard-email-summary-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
            >
              <Mail className="h-3.5 w-3.5 text-[#8ef0d6]" />
              Email Applied List
            </button>
            <Link to="/applications" className="text-xs font-medium text-[#8ef0d6] hover:underline">
              Full Tracker →
            </Link>
          </div>
        </div>

        {appliedApps.length === 0 ? (
          <div className="rounded-2xl border border-white/15 bg-black/25 px-4 py-3 text-xs text-[#E2E8E5]">
            No submitted applications yet. Ensure <strong>Autonomous Mode</strong> is ON,{' '}
            <strong>Review Before Submit</strong> is unchecked, and reconnect{' '}
            <strong>LinkedIn / Naukri</strong> in{' '}
            <Link to="/integrations" className="text-[#8ef0d6] underline">
              Integrations
            </Link>{' '}
            or run <strong>Find Live Jobs</strong> for open external career sites.
          </div>
        ) : (
          <div className="space-y-2.5">
            {appliedApps.map((app) => (
              <div
                key={app._id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#8ef0d6]/25 bg-black/30 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">
                      {app.jobId?.title || 'Role'} — {app.jobId?.company || 'Company'}
                    </span>
                    <StatusBadge status="Submitted" size="xs" />
                    <span className="text-[11px] text-[#e3fbb0]">{app.submissionMethod}</span>
                  </div>
                  <div className="text-xs text-[#E2E8E5]">
                    {app.appliedAt
                      ? `Applied: ${new Date(app.appliedAt).toLocaleString()}`
                      : `Updated: ${new Date(app.updatedAt).toLocaleString()}`}
                    {app.submissionConfirmation?.confirmationId
                      ? ` • Confirmation: ${app.submissionConfirmation.confirmationId}`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {app.jobId?.originalUrl && (
                    <a
                      href={safeExternalHref(app.jobId.originalUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-white/25 bg-black/35 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/45"
                    >
                      Job Link
                    </a>
                  )}
                  <Link
                    to={`/applications/prepare/${app.jobId?._id}`}
                    className="rounded-xl border border-white/25 bg-black/35 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/45"
                  >
                    Packet
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Explanation Banner when LinkedIn / external jobs go to Manual Needed */}
      {showManualBanner && (
        <div
          data-testid="manual-submission-banner"
          className="haven-card rounded-3xl p-5 border-l-4 border-l-amber-400 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-200 mt-0.5">
              <Briefcase className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-amber-100">
                Why {manualNeededCount > 0 ? `${manualNeededCount} job(s)` : 'this job'} went to
                Manual Needed
              </h2>
              <p className="text-xs text-[#E2E8E5] leading-relaxed">
                External job links without a connected session or authorized ATS API cannot be
                submitted automatically. JobPilot AI safely generated your tailored ATS resume,
                cover letter, and verified answers in <strong>Needs Manual Submission</strong>.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/applications"
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white transition"
            >
              <Briefcase className="h-3.5 w-3.5" />
              Review Packet &amp; Apply Link
            </Link>
            <Link
              to="/demo"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3.5 py-2 text-xs font-semibold text-white transition"
            >
              <PlayCircle className="h-3.5 w-3.5 text-[#e3fbb0]" />
              Try Demo Auto-Apply (DEMO_SUBMISSION)
            </Link>
          </div>
        </div>
      )}

      {/* JobPilot AI Spatial Job Application Tracker Deck */}
      <HavenSpatialDeck
        mode="dashboard"
        agentStatus={agentSettings?.currentStatus || 'Idle'}
        dailyCount={agentSettings?.dailyApplicationsCount || 0}
        dailyLimit={agentSettings?.maxApplicationsPerDay || 10}
        matchThreshold={agentSettings?.minMatchPercentage ?? 75}
        isAutonomousOn={isAutonomousOn}
        onToggleAutonomous={handleToggleAutonomous}
        dialBusy={busyAction}
        interviewsCount={stats.interviews ?? 0}
        onRefreshSummary={loadSummary}
      />

      {/* Recent Applications Overview */}
      <div className="haven-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold flex items-center gap-2 text-white">
            <CheckCircle2 className="h-4 w-4 text-[#7ee8d0]" />
            Recent Applications &amp; Decisions
          </h2>
          <Link to="/applications" className="text-xs font-medium text-[#8ef0d6] hover:underline">
            Open Full Tracker →
          </Link>
        </div>
        {recentApps.length === 0 ? (
          <p className="text-sm text-[#E2E8E5]">
            No applications recorded yet. Connect LinkedIn/Naukri, run an Agent Cycle, or try Demo
            Center.
          </p>
        ) : (
          <div className="space-y-2.5" data-testid="dashboard-recent-applications">
            {recentApps.map((app) => (
              <div
                key={app._id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/20 bg-black/25 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">
                      {app.jobId?.title || 'Role'} — {app.jobId?.company || 'Company'}
                    </span>
                    <StatusBadge status={app.status} size="xs" />
                    {app.submissionMode && app.submissionMode !== 'NONE' && (
                      <StatusBadge status={app.submissionMode} size="xs" />
                    )}
                  </div>
                  <div className="text-xs text-[#E2E8E5]">
                    Method: {app.submissionMethod}
                    {app.submissionConfirmation?.confirmationId
                      ? ` • Confirmation: ${app.submissionConfirmation.confirmationId}`
                      : ''}
                    {app.skipReason ? ` • Skipped: ${app.skipReason}` : ''}
                    {app.failureReason ? ` • Reason: ${app.failureReason}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {app.status === 'Ready for Submission' && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleApproveSubmit(app._id)}
                      className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Approve &amp; Submit
                    </button>
                  )}
                  <Link
                    to={`/applications/prepare/${app.jobId?._id}`}
                    className="rounded-xl border border-white/25 bg-black/35 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/45"
                  >
                    Packet
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="haven-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-white">Match Score Distribution</h2>
            <Link to="/jobs" className="text-xs font-medium text-[#8ef0d6] hover:underline">
              View All Jobs →
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary?.matchDistribution || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" />
                <XAxis dataKey="range" fontSize={12} stroke="#E2E8E5" />
                <YAxis allowDecimals={false} fontSize={12} stroke="#E2E8E5" />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#7ee8d0" radius={[8, 8, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="haven-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-white">Application Activity Breakdown</h2>
            <Link to="/applications" className="text-xs font-medium text-[#8ef0d6] hover:underline">
              Open Tracker →
            </Link>
          </div>
          <div className="h-64 flex items-center justify-center">
            {nonZeroStatusData.length === 0 ? (
              <div
                data-testid="dashboard-pie-empty"
                className="text-center text-sm text-[#E2E8E5] max-w-xs"
              >
                No application activity yet. Run the agent or apply to jobs to see status
                distribution.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={nonZeroStatusData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={88}
                    paddingAngle={4}
                    isAnimationActive={false}
                  >
                    {nonZeroStatusData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Recent Notifications & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="haven-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold flex items-center gap-2 text-white">
              <Bell className="h-4 w-4 text-[#8ef0d6]" />
              Recent Job Notifications
            </h2>
            <Link to="/notifications" className="text-xs font-medium text-[#8ef0d6] hover:underline">
              All Alerts →
            </Link>
          </div>
          <div className="space-y-3">
            {(summary?.recentNotifications || []).length === 0 ? (
              <p className="text-sm text-[#E2E8E5]">
                No notifications yet. Try running a Demo workflow or importing jobs.
              </p>
            ) : (
              summary.recentNotifications.slice(0, 5).map((n) => (
                <div
                  key={n._id}
                  className="rounded-2xl border border-white/20 bg-black/25 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#8ef0d6]">{n.title}</span>
                    <span className="text-[11px] text-[#E2E8E5]">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-white">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="haven-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-white">Live Agent Activity</h2>
            <Link to="/activity-logs" className="text-xs font-medium text-[#8ef0d6] hover:underline">
              Full Logs →
            </Link>
          </div>
          <div className="space-y-2.5">
            {(summary?.recentActivities || []).length === 0 ? (
              <p className="text-sm text-[#E2E8E5]">No agent activity logged yet.</p>
            ) : (
              summary.recentActivities.slice(0, 6).map((act) => (
                <div
                  key={act._id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-white/20 bg-black/25 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={act.stage} size="xs" />
                      <span className="text-xs text-[#E2E8E5] truncate">
                        {act.jobId?.company || ''}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-white">{act.message}</p>
                  </div>
                  <span className="text-[10px] text-[#E2E8E5] shrink-0">
                    {new Date(act.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ title, value, icon: Icon, accent }) {
  return (
    <div className="haven-card rounded-2xl p-4 flex items-center justify-between">
      <div>
        <div className="text-xs font-medium text-[#E2E8E5]">{title}</div>
        <div className="mt-1 text-2xl font-bold tracking-tight text-white">{value}</div>
      </div>
      <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${accent}`}>
        <Icon className="h-5 w-5" />
      </div>
    </div>
  );
}
