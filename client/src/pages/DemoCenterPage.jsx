import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { useAgent } from '../context/AgentContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import {
  Bot,
  Database,
  FlaskConical,
  PlayCircle,
  Power,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';

export function DemoCenterPage() {
  const navigate = useNavigate();
  const { user, demoLogin } = useAuth();
  const { enableAgent, refreshAgentStatus } = useAgent();
  const isDemoUser = Boolean(user?.isDemo);
  const [busy, setBusy] = useState('');
  const [log, setLog] = useState([]);
  const [lastScenario, setLastScenario] = useState(null);
  const [latestJobId, setLatestJobId] = useState('');
  const [error, setError] = useState('');

  const addLog = (text) => {
    setLog((prev) => [{ time: new Date().toLocaleTimeString(), text }, ...prev]);
  };

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/demo/status');
        if (data.session?.lastScenarioResult) {
          setLastScenario(data.session.lastScenarioResult);
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  const runAction = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await refreshAgentStatus();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-white">
            <PlayCircle className="h-6 w-6 text-violet-300" /> Demo Center (Zero API Keys Required)
          </h1>
          <span className="rounded-full bg-violet-500/20 border border-violet-400/35 px-3 py-1 text-xs font-semibold text-violet-100">
            DEMO SANDBOX — NO REAL EMPLOYERS CONTACTED
          </span>
        </div>
        <p className="text-sm text-[#E2E8E5]">
          Demonstrates the complete autonomous workflow using deterministic local AI, fictional
          companies, and simulated authorized ATS submissions clearly labeled{' '}
          <strong className="text-white">DEMO SUBMISSION</strong>.
        </p>
      </div>

      {!isDemoUser && (
        <div
          data-testid="non-demo-guard-banner"
          className="glass-card rounded-3xl p-5 border-l-4 border-l-amber-400 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <div className="font-bold text-amber-200">
                Real Candidate Account Protected
              </div>
              <p className="text-[#E2E8E5]">
                Demo seed and reset actions are restricted to Guest Demo accounts so your real
                profile, resumes, and applications cannot be overwritten.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy === 'switch-demo'}
            onClick={() =>
              runAction('switch-demo', async () => {
                await demoLogin();
              })
            }
            className="rounded-xl bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white"
          >
            {busy === 'switch-demo' ? 'Switching...' : 'Switch to Guest Demo Login'}
          </button>
        </div>
      )}

      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      {/* 9 Required Demo Workflow Buttons */}
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold">Interactive Demo Workflow Controls</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <DemoBtn
            icon={Database}
            label="Load Sample Data"
            loading={busy === 'load'}
            disabled={!isDemoUser}
            onClick={() =>
              runAction('load', async () => {
                const { data } = await api.post('/demo/load-sample');
                addLog(`Loaded sample profile, resumes, and ${data.jobsSeeded} sample jobs.`);
              })
            }
          />
          <DemoBtn
            icon={Zap}
            label="Simulate New Recruiter Job"
            loading={busy === 'simjob'}
            disabled={!isDemoUser}
            onClick={() =>
              runAction('simjob', async () => {
                const { data } = await api.post('/demo/simulate-job');
                setLatestJobId(data.job._id);
                addLog(
                  `New recruiter notification arrived: "${data.job.title}" at ${data.job.company} (${data.job.location}).`
                );
              })
            }
          />
          <DemoBtn
            icon={Sparkles}
            label="Run AI Analysis"
            loading={busy === 'analyze'}
            onClick={() =>
              runAction('analyze', async () => {
                const { data } = await api.post('/jobs/analyze', {});
                addLog(`AI Matching Engine analyzed ${data.analyzedCount} job(s).`);
              })
            }
          />
          <DemoBtn
            icon={Power}
            label="Enable Demo Autonomous Mode"
            loading={busy === 'enable'}
            disabled={!isDemoUser}
            onClick={() =>
              runAction('enable', async () => {
                await enableAgent(true);
                addLog('Demo Autonomous Mode enabled with one-time authorization consent.');
              })
            }
          />
          <DemoBtn
            icon={Bot}
            label="Run Autonomous Agent"
            loading={busy === 'runagent'}
            disabled={!isDemoUser}
            onClick={() =>
              runAction('runagent', async () => {
                const { data } = await api.post('/agent/run-cycle', {
                  ...(latestJobId ? { jobId: latestJobId } : {}),
                });
                addLog(
                  `Autonomous Agent processed ${data.processedCount} job(s): ${data.results
                    .map((r) => `${r.title}=${r.outcome}`)
                    .join(', ')}`
                );
              })
            }
          />
          <DemoBtn
            icon={Send}
            label="Simulate Application Submission"
            loading={busy === 'simsubmit'}
            disabled={!isDemoUser}
            onClick={() =>
              runAction('simsubmit', async () => {
                let targetJobId = latestJobId;
                if (!targetJobId) {
                  const sim = await api.post('/demo/simulate-job');
                  targetJobId = sim.data.job._id;
                  setLatestJobId(targetJobId);
                }
                await api.post('/applications/prepare', { jobId: targetJobId });
                const sub = await api.post('/applications/submit', { jobId: targetJobId });
                addLog(
                  `Simulated submission result: ${sub.data.application.status} (${sub.data.application.submissionMode} — ${sub.data.application.submissionConfirmation?.confirmationId || 'Manual'}).`
                );
              })
            }
          />
          <DemoBtn
            icon={PlayCircle}
            label="Run Full Workflow"
            variant="primary"
            loading={busy === 'full'}
            disabled={!isDemoUser}
            testId="run-full-demo-workflow-btn"
            onClick={() =>
              runAction('full', async () => {
                const { data } = await api.post('/demo/run-full-workflow');
                const sc = data.scenario;
                const summary = {
                  jobId: sc.job._id,
                  title: sc.job.title,
                  company: sc.job.company,
                  outcome: sc.outcome,
                  matchScore: sc.match?.overallScore,
                  eligibility: sc.match?.eligibilityStatus,
                  applicationStatus: sc.application?.status,
                  submissionMode: sc.application?.submissionMode,
                  confirmationId: sc.application?.submissionConfirmation?.confirmationId,
                };
                setLastScenario(summary);
                addLog(
                  `FULL DEMO SCENARIO PASSED: ${summary.title} at ${summary.company} | Score ${summary.matchScore}% | ${summary.eligibility} | ${summary.applicationStatus} (${summary.submissionMode})`
                );
              })
            }
          />
          <DemoBtn
            icon={FlaskConical}
            label="Run All Tests"
            onClick={() => navigate('/test-results')}
          />
          <DemoBtn
            icon={RotateCcw}
            label="Reset Demo Data"
            loading={busy === 'reset'}
            disabled={!isDemoUser}
            onClick={() =>
              runAction('reset', async () => {
                const { data } = await api.post('/demo/reset');
                setLastScenario(null);
                setLatestJobId('');
                addLog(`Demo data reset cleanly (${data.jobsSeeded} baseline jobs restored).`);
              })
            }
          />
        </div>
      </div>

      {/* Required Scenario Result Card */}
      {lastScenario && (
        <div className="glass-card rounded-3xl p-6 border-l-4 border-l-emerald-500 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Latest Demo Autonomous Workflow Result</h2>
            <div className="flex gap-2">
              <StatusBadge status={lastScenario.eligibility} size="xs" />
              <StatusBadge status={lastScenario.submissionMode} size="xs" />
              <StatusBadge status={lastScenario.applicationStatus} size="xs" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl border border-white/20 bg-black/25 p-3">
              <div className="text-[#E2E8E5]">Job & Company</div>
              <div className="font-semibold mt-0.5 text-white">
                {lastScenario.title} — {lastScenario.company}
              </div>
            </div>
            <div className="rounded-xl border border-white/20 bg-black/25 p-3">
              <div className="text-[#E2E8E5]">AI Match Score</div>
              <div className="font-bold text-lg text-[#8ef0d6]">{lastScenario.matchScore}%</div>
            </div>
            <div className="rounded-xl border border-white/20 bg-black/25 p-3">
              <div className="text-[#E2E8E5]">Workflow Outcome</div>
              <div className="font-semibold mt-0.5 text-white">{lastScenario.outcome}</div>
            </div>
            <div className="rounded-xl border border-white/20 bg-black/25 p-3">
              <div className="text-[#E2E8E5]">Demo Confirmation ID</div>
              <div className="font-mono mt-0.5 text-white">{lastScenario.confirmationId || 'N/A'}</div>
            </div>
          </div>
        </div>
      )}

      {/* Demo Execution Console */}
      <div className="glass-card rounded-3xl p-6 space-y-3">
        <h2 className="font-semibold text-white">Demo Execution Trace</h2>
        {log.length === 0 ? (
          <p className="text-sm text-[#E2E8E5]">
            Click &ldquo;Run Full Workflow&rdquo; above to simulate the complete end-to-end Junior Java Developer scenario.
          </p>
        ) : (
          <div className="space-y-2 text-xs font-mono">
            {log.map((entry, idx) => (
              <div key={idx} className="rounded-xl bg-black/35 border border-white/15 px-3 py-2 text-white">
                <span className="text-[#8ef0d6] mr-2">[{entry.time}]</span>
                <span>{entry.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DemoBtn({ icon: Icon, label, onClick, loading, disabled = false, variant = 'default', testId }) {
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={loading || disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${
        variant === 'primary'
          ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-teal-600/20'
          : 'border border-white/25 bg-black/35 text-white hover:bg-black/45'
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span>{loading ? 'Running...' : label}</span>
    </button>
  );
}
