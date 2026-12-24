import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { useAgent } from '../context/AgentContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { Bot, Globe, Pause, Play, Power, ShieldAlert, ShieldCheck, Sliders, Sparkles } from 'lucide-react';

const STATUS_STAGES = [
  'Idle',
  'Monitoring Jobs',
  'New Job Detected',
  'Analyzing',
  'Eligible',
  'Not Eligible',
  'Preparing Resume',
  'Preparing Application',
  'Authorized Submission',
  'Browser Automation',
  'Submitted',
  'Submission Failed',
  'Needs Manual Submission',
  'CAPTCHA Paused',
  'Paused',
];

export function AgentPage() {
  const {
    agentSettings,
    setAgentSettings,
    queueStats,
    enableAgent,
    disableAgent,
    pauseAgent,
    resumeAgent,
    refreshAgentStatus,
  } = useAgent();
  const [activities, setActivities] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [consentChecked, setConsentChecked] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState('linkedin');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadDetails = async () => {
    try {
      const [actRes, taskRes] = await Promise.all([
        api.get('/agent/activity?limit=30'),
        api.get('/agent/tasks'),
      ]);
      setActivities(actRes.data.activities || []);
      setTasks(taskRes.data.tasks || []);
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  useEffect(() => {
    refreshAgentStatus();
    loadDetails();
  }, [refreshAgentStatus]);

  useEffect(() => {
    if (agentSettings?.consentGranted) setConsentChecked(true);
  }, [agentSettings?.consentGranted]);

  const handleEnable = async () => {
    setError('');
    setMsg('');
    try {
      await enableAgent(consentChecked);
      setMsg('Autonomous AI Apply Agent is now ENABLED and monitoring jobs.');
      await loadDetails();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleRunCycle = async () => {
    setError('');
    setMsg('');
    setBusy(true);
    try {
      const { data } = await api.post('/agent/run-cycle', {});
      setMsg(`Executed autonomous cycle across ${data.processedCount} job(s).`);
      await Promise.all([refreshAgentStatus(), loadDetails()]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunPlatform = async () => {
    setError('');
    setMsg('');
    setBusy(true);
    try {
      const { data } = await api.post('/agent/run-platform', { platform: selectedPlatform });
      if (data.captchaDetected) {
        setError(`CAPTCHA detected on ${selectedPlatform}. Agent paused for manual resolution.`);
      } else {
        setMsg(
          `Completed ${selectedPlatform} Search & Auto-Apply (${data.outcome}): ${data.processed?.length || 0} job(s) processed.`
        );
      }
      await Promise.all([refreshAgentStatus(), loadDetails()]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunCombinedAutoApply = async () => {
    setError('');
    setMsg('');
    setBusy(true);
    try {
      const { data } = await api.post('/agent/run-auto-apply', { enqueueOnly: true });
      setMsg(data.message || `Queued ${data.queuedCount || 0} Auto-Apply Agent task(s).`);
      await Promise.all([refreshAgentStatus(), loadDetails()]);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleReview = async () => {
    setError('');
    setMsg('');
    try {
      const { data } = await api.put('/agent/settings', {
        reviewBeforeSubmit: !agentSettings?.reviewBeforeSubmit,
      });
      setAgentSettings(data.settings);
      setMsg(
        data.settings.reviewBeforeSubmit
          ? 'Review Before Submit enabled.'
          : 'Review Before Submit disabled.'
      );
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const isCaptchaPaused = Boolean(
    agentSettings?.captchaPaused || agentSettings?.currentStatus === 'CAPTCHA Paused'
  );

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#8ef0d6]/18 text-[#8ef0d6]">
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Autonomous AI Apply Agent</h1>
            <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-[#E2E8E5]">
              <span>Current Status:</span>
              <StatusBadge status={agentSettings?.currentStatus || 'Idle'} size="xs" />
              <span>
                • Today: {agentSettings?.dailyApplicationsCount || 0} /{' '}
                {agentSettings?.maxApplicationsPerDay || 10} applications
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {agentSettings?.autonomousModeEnabled ? (
            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  await disableAgent();
                  await loadDetails();
                } catch (err) {
                  setError(getApiErrorMessage(err));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 px-4 py-2 text-sm font-semibold text-white"
            >
              <Power className="h-4 w-4" /> Disable Autonomous Mode
            </button>
          ) : (
            <button
              type="button"
              onClick={handleEnable}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-semibold text-white"
            >
              <Power className="h-4 w-4" /> Enable Autonomous Mode
            </button>
          )}

          {agentSettings?.isPaused || isCaptchaPaused ? (
            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  await resumeAgent();
                  await loadDetails();
                } catch (err) {
                  setError(getApiErrorMessage(err));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 px-4 py-2 text-sm font-medium text-white hover:bg-black/45"
            >
              <Play className="h-4 w-4 text-emerald-300" />
              {isCaptchaPaused ? 'Resume After Solving CAPTCHA' : 'Resume Agent'}
            </button>
          ) : (
            <button
              type="button"
              onClick={async () => {
                setError('');
                try {
                  await pauseAgent();
                  await loadDetails();
                } catch (err) {
                  setError(getApiErrorMessage(err));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 px-4 py-2 text-sm font-medium text-white hover:bg-black/45"
            >
              <Pause className="h-4 w-4 text-amber-300" /> Pause Agent
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleRunCycle}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-semibold text-white"
          >
            <Sparkles className="h-4 w-4" /> Run Processing Cycle
          </button>

          <Link
            to="/agent/settings"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 px-4 py-2 text-sm font-medium text-white hover:bg-black/45"
          >
            <Sliders className="h-4 w-4" /> Configure Rules
          </Link>
        </div>
      </div>

      {/* LinkedIn / Naukri Browser Automation Controls + ToS Notice */}
      <div className="glass-card rounded-3xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Platform"
              value={selectedPlatform}
              onChange={(e) => setSelectedPlatform(e.target.value)}
              className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs font-medium text-white"
            >
              <option value="linkedin" className="text-slate-900">LinkedIn</option>
              <option value="naukri" className="text-slate-900">Naukri</option>
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={handleRunPlatform}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white"
            >
              <Globe className="h-4 w-4" /> Search &amp; Auto-Apply ({selectedPlatform === 'linkedin' ? 'LinkedIn' : 'Naukri'})
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleRunCombinedAutoApply}
              data-testid="run-combined-auto-apply-btn"
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-[#0B1F1A]"
              style={{ background: 'var(--grad)' }}
            >
              <Sparkles className="h-4 w-4" /> Run Combined Auto-Apply Queue
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(agentSettings?.reviewBeforeSubmit)}
              onChange={handleToggleReview}
            />
            <span>Review Before Submit</span>
          </label>
        </div>
        <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 p-3 text-xs flex items-start gap-2 text-amber-100">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-200" />
          <span>
            <strong>Terms-of-Service Notice:</strong> Automating LinkedIn/Naukri may violate their
            Terms of Service and risk account restriction. Connect your session in{' '}
            <Link to="/integrations" className="underline font-semibold text-[#e3fbb0]">
              Integrations
            </Link>{' '}
            after acknowledging ToS risks. JobPilot AI never bypasses CAPTCHAs.
          </span>
        </div>
      </div>

      {msg && <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100">{msg}</div>}
      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      {/* Consent Screen */}
      {!agentSettings?.consentGranted && (
        <div className="glass-card rounded-3xl p-6 border-l-4 border-l-[#8ef0d6] space-y-3">
          <h2 className="font-semibold flex items-center gap-2 text-white">
            <ShieldCheck className="h-5 w-5 text-[#8ef0d6]" />
            One-Time Autonomous Application Authorization &amp; Consent
          </h2>
          <p className="text-sm text-[#E2E8E5]">
            Grant permission once so JobPilot AI can independently evaluate incoming jobs, select or
            generate tailored resumes, prepare verified answers, and automatically submit eligible
            applications wherever an authorized employer/ATS integration or connected session exists.
          </p>
          <label className="flex items-center gap-2 text-sm font-medium text-white cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
            />
            <span>
              I authorize autonomous processing and submission under my configured daily limits and
              eligibility rules.
            </span>
          </label>
        </div>
      )}

      {/* Agent Lifecycle States */}
      <div className="glass-card rounded-3xl p-6">
        <h2 className="font-semibold mb-3 text-white">Autonomous Agent State Machine</h2>
        <div className="flex flex-wrap gap-2">
          {STATUS_STAGES.map((st) => {
            const active = agentSettings?.currentStatus === st;
            return (
              <span
                key={st}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium border ${
                  active
                    ? 'bg-blue-600 text-white border-[#8ef0d6] shadow-sm'
                    : 'border-white/20 bg-black/30 text-[#E2E8E5]'
                }`}
              >
                {st}
              </span>
            );
          })}
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-white">
          <div className="rounded-xl border border-white/20 bg-black/25 p-3">
            Queued Tasks: <strong>{queueStats.pending}</strong>
          </div>
          <div className="rounded-xl border border-white/20 bg-black/25 p-3">
            Processing: <strong>{queueStats.processing}</strong>
          </div>
          <div className="rounded-xl border border-white/20 bg-black/25 p-3">
            Completed: <strong>{queueStats.completed}</strong>
          </div>
          <div className="rounded-xl border border-white/20 bg-black/25 p-3">
            Failed: <strong>{queueStats.failed}</strong>
          </div>
        </div>
      </div>

      {/* Live Agent Activity Log + Queue Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card rounded-3xl p-6 space-y-3">
          <h2 className="font-semibold text-white">Live Agent Activity Log</h2>
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {activities.length === 0 ? (
              <p className="text-sm text-[#E2E8E5]">No activity recorded yet.</p>
            ) : (
              activities.map((a) => (
                <div key={a._id} className="rounded-xl border border-white/20 bg-black/25 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={a.stage} size="xs" />
                    <span className="text-[#E2E8E5]">{new Date(a.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="mt-1.5 text-white">{a.message}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="glass-card rounded-3xl p-6 space-y-3">
          <h2 className="font-semibold text-white">Persistent Background Queue Tasks</h2>
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {tasks.length === 0 ? (
              <p className="text-sm text-[#E2E8E5]">No background worker tasks queued yet.</p>
            ) : (
              tasks.map((t) => (
                <div key={t._id} className="rounded-xl border border-white/20 bg-black/25 p-3 text-xs flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{t.type}</div>
                    <div className="text-[#E2E8E5]">
                      Attempts: {t.attempts}/{t.maxAttempts} {t.lastError ? `• ${t.lastError}` : ''}
                    </div>
                  </div>
                  <StatusBadge status={t.status} size="xs" />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
