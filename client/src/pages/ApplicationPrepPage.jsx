import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { useAgent } from '../context/AgentContext.jsx';
import { safeExternalHref } from '../utils/urlUtils.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { Bot, CheckCircle2, ExternalLink, Loader2, Save, Send, Sparkles } from 'lucide-react';

function isPlaceholderUrl(url) {
  try {
    const u = new URL(String(url || ''));
    const h = u.hostname.toLowerCase();
    return (
      h.endsWith('.example') ||
      h === 'example.com' ||
      h === 'example.org' ||
      h === 'example.net' ||
      u.protocol === 'demo:'
    );
  } catch {
    return false;
  }
}

export function ApplicationPrepPage() {
  const { jobId: paramJobId } = useParams();
  const { agentSettings } = useAgent();
  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState(paramJobId || '');
  const [application, setApplication] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [coverLetter, setCoverLetter] = useState('');
  const [pauseBeforeSubmit, setPauseBeforeSubmit] = useState(false);
  const [showBrowserWindow, setShowBrowserWindow] = useState(false);
  const [saveAnswersToProfile, setSaveAnswersToProfile] = useState(true);
  const [pollingTaskId, setPollingTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const currentJob = jobs.find((j) => j._id === selectedJobId);
  const currentUrl = currentJob?.submissionSupport?.endpointUrl || currentJob?.originalUrl || '';
  const currentUrlLower = String(currentUrl).toLowerCase();
  const placeholderJob = isPlaceholderUrl(currentUrl) && !currentJob?.isDemo;
  const isLinkedInUrl = currentUrlLower.includes('linkedin.com');
  const isNaukriUrl = currentUrlLower.includes('naukri.com');
  const hasMissingAnswers = (application?.missingRequiredFields || []).length > 0;
  const activeAppNote = application?.failureReason || application?.skipReason || '';
  const noteNeedsSession = /session.*(not connected|expired|missing)/i.test(activeAppNote);
  const errorNeedsSession = /session.*(not connected|expired|missing)/i.test(error);

  useEffect(() => {
    if (agentSettings && typeof agentSettings.reviewBeforeSubmit === 'boolean') {
      setPauseBeforeSubmit(agentSettings.reviewBeforeSubmit);
    }
  }, [agentSettings?.reviewBeforeSubmit]);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/jobs');
        const list = data.jobs || [];
        setJobs(list);
        if (!paramJobId && list.length > 0) {
          setSelectedJobId(list[0]._id);
        }
      } catch (err) {
        setError(getApiErrorMessage(err));
      }
    })();
  }, [paramJobId]);

  useEffect(() => {
    if (!selectedJobId) return;
    (async () => {
      try {
        const { data } = await api.get(`/jobs/${selectedJobId}`);
        if (data.application) {
          setApplication(data.application);
          setAnswers(data.application.preparedAnswers || []);
          setCoverLetter(data.application.coverLetter || '');
        } else {
          setApplication(null);
          setAnswers([]);
          setCoverLetter('');
        }
      } catch (err) {
        setError(getApiErrorMessage(err));
      }
    })();
  }, [selectedJobId]);

  const handlePrepare = async () => {
    if (!selectedJobId) return;
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const { data } = await api.post('/applications/prepare', { jobId: selectedJobId });
      setApplication(data.application);
      setAnswers(data.application.preparedAnswers || []);
      setCoverLetter(data.application.coverLetter || '');
      setMsg('Application packet prepared using verified candidate profile fields.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAnswers = async () => {
    if (!application) return;
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const { data } = await api.put(`/applications/${application._id}/answers`, {
        answers,
        coverLetter,
        saveToProfile: saveAnswersToProfile,
      });
      setApplication(data.application);
      setMsg('Updated application answers and cover letter.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!application) return;
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const { data } = await api.post('/applications/submit', { applicationId: application._id });
      setApplication(data.application);
      if (data.submitted) {
        setMsg(
          data.isDemoSubmission
            ? `DEMO SUBMISSION confirmed (${data.application.submissionConfirmation?.confirmationId}).`
            : `Application submitted via Authorized API (${data.application.submissionConfirmation?.confirmationId}).`
        );
      } else if (data.queued) {
        setPollingTaskId(data.task?._id || 'active');
        setMsg(data.message || 'Queued application for Playwright browser auto-apply.');
      } else if (data.manualRequired) {
        setMsg('No authorized submission API for this employer. Marked as Needs Manual Submission.');
      } else if (data.requiresUserInput) {
        setError('Cannot submit until missing required questions are filled.');
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!pollingTaskId || !selectedJobId) return undefined;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const [{ data: jobData }, { data: tasksData }] = await Promise.all([
          api.get(`/jobs/${selectedJobId}`),
          api.get('/agent/tasks'),
        ]);
        if (cancelled) return;
        const app = jobData.application;
        if (app) {
          setApplication(app);
          setAnswers(app.preparedAnswers || []);
          setCoverLetter(app.coverLetter || '');
        }
        const tracked = (tasksData.tasks || []).find((t) => String(t._id) === String(pollingTaskId));
        if (!tracked || ['Completed', 'Failed', 'Cancelled'].includes(tracked.status)) {
          setPollingTaskId('');
          if (app?.status === 'Submitted') {
            setMsg(
              `Auto-Apply Agent submitted ${currentJob?.title || 'application'} (${app.submissionConfirmation?.confirmationId || 'Confirmed'}).`
            );
          } else if (app?.status === 'Preparing' && app?.missingRequiredFields?.length > 0) {
            setError(
              `Form paused for required screening questions: ${app.missingRequiredFields.join(', ')}. Fill them below and click Save Answers & Retry Auto-Apply.`
            );
          } else if (app?.status === 'Needs Manual Submission') {
            setMsg(app.skipReason || 'Saved to Needs Manual Submission. Open Original Link to complete.');
          } else if (app?.status === 'Failed') {
            setError(app.failureReason || 'Auto-Apply failed.');
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pollingTaskId, selectedJobId, currentJob?.title]);

  const handleAutoApply = async () => {
    if (!application) return;
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const saveRes = await api.put(`/applications/${application._id}/answers`, {
        answers,
        coverLetter,
        saveToProfile: saveAnswersToProfile,
      });
      const updatedApp = saveRes.data.application;
      setApplication(updatedApp);

      const { data } = await api.post(`/applications/${updatedApp._id}/auto-apply`, {
        pauseBeforeSubmit,
        headless: !showBrowserWindow,
      });
      if (data.application) setApplication(data.application);
      if (data.queued) {
        setPollingTaskId(data.task?._id || 'active');
        setMsg(data.message || 'Auto-Apply Agent queued this application.');
      } else if (data.submitted) {
        setMsg(
          data.isDemoSubmission
            ? `DEMO SUBMISSION confirmed (${data.application?.submissionConfirmation?.confirmationId}).`
            : `Application submitted (${data.application?.submissionConfirmation?.confirmationId}).`
        );
      } else if (data.manualRequired) {
        setMsg(
          data.application?.skipReason ||
            'No live career endpoint configured for automated fill. Marked as Needs Manual Submission.'
        );
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Application Preparation Engine</h1>
            <p className="text-sm text-[#E2E8E5]">
              Maps verified profile fields, generates tailored cover letters, flags unknown questions, and submits only via authorized integrations.
            </p>
          </div>
          {application && <StatusBadge status={application.status} />}
        </div>

        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Select job to prepare"
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="flex-1 min-w-64 rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white"
          >
            {jobs.map((j) => (
              <option key={j._id} value={j._id} className="text-slate-900">
                {j.title} — {j.company} ({j.submissionSupport?.supported ? 'Auto API' : 'Manual Link'})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !selectedJobId}
            onClick={handlePrepare}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
          >
            <Sparkles className="h-4 w-4" /> Prepare Application Packet
          </button>
        </div>

        {msg && (
          <div
            data-testid="prep-status-msg"
            className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-xs text-emerald-100 flex items-center gap-2"
          >
            {pollingTaskId ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            <span>{msg}</span>
          </div>
        )}
        {error && (
          <div
            data-testid="prep-error-msg"
            className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-100 flex flex-wrap items-center justify-between gap-2"
          >
            <span>{error}</span>
            {errorNeedsSession && (
              <Link
                to="/integrations"
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1 font-semibold text-white whitespace-nowrap"
              >
                Connect LinkedIn / Naukri →
              </Link>
            )}
          </div>
        )}
        {!error && !msg && application && activeAppNote && application.status !== 'Submitted' && (
          <div
            data-testid="prep-note-msg"
            className="rounded-xl bg-amber-500/15 border border-amber-400/35 p-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2"
          >
            <span>{activeAppNote}</span>
            {noteNeedsSession && (
              <Link
                to="/integrations"
                className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1 font-semibold text-white whitespace-nowrap"
              >
                Connect LinkedIn / Naukri →
              </Link>
            )}
          </div>
        )}
        {currentJob && (
          <div className="rounded-xl border border-white/15 bg-black/25 px-3.5 py-2.5 text-xs text-[#E2E8E5] flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="text-white">Submission Route:</strong>{' '}
              {currentJob.submissionSupport?.method === 'demo_simulation'
                ? 'Demo Sandbox ATS Simulator'
                : ['employer_ats_api', 'authorized_partner_api'].includes(currentJob.submissionSupport?.method)
                  ? 'Authorized Employer ATS API'
                  : currentJob.submissionSupport?.method === 'linkedin_browser' || isLinkedInUrl
                    ? 'LinkedIn Browser Automation (Requires Connected Session)'
                    : currentJob.submissionSupport?.method === 'naukri_browser' || isNaukriUrl
                      ? 'Naukri Browser Automation (Requires Connected Session)'
                      : placeholderJob
                        ? 'Sample Placeholder URL (.example — Manual Link Only)'
                        : 'External Career Form Auto-Fill Agent (Playwright)'}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-white">
                <input
                  type="checkbox"
                  checked={pauseBeforeSubmit}
                  onChange={(e) => setPauseBeforeSubmit(e.target.checked)}
                />
                <span>Pause Before Final Submit</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-white">
                <input
                  type="checkbox"
                  checked={showBrowserWindow}
                  onChange={(e) => setShowBrowserWindow(e.target.checked)}
                />
                <span>Show Browser Window</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {application && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="glass-card rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-white">Prepared Application Answers</h2>
              {application?.mappedProfileFields?.resumeTitle && (
                <span className="rounded-full bg-[#8ef0d6]/15 border border-[#8ef0d6]/30 px-2.5 py-0.5 text-[11px] font-medium text-[#e3fbb0] truncate max-w-[260px]">
                  ATS Resume: {application.mappedProfileFields.resumeTitle}
                </span>
              )}
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#E2E8E5] cursor-pointer">
              <input
                type="checkbox"
                checked={saveAnswersToProfile}
                onChange={(e) => setSaveAnswersToProfile(e.target.checked)}
              />
              <span>Save filled answers to my profile for future auto-apply runs</span>
            </label>
            {answers.map((ans, idx) => (
              <div key={ans.fieldKey} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={`prep-answer-${ans.fieldKey}`} className="font-medium text-white">
                    {ans.question}
                  </label>
                  <span
                    className={
                      ans.requiresUserInput ? 'text-amber-200 font-semibold' : 'text-[#8ef0d6]'
                    }
                  >
                    {ans.requiresUserInput ? 'Requires User Input' : 'Verified from Profile'}
                  </span>
                </div>
                <input
                  id={`prep-answer-${ans.fieldKey}`}
                  value={ans.answer}
                  onChange={(e) => {
                    const next = [...answers];
                    next[idx] = { ...next[idx], answer: e.target.value };
                    setAnswers(next);
                  }}
                  placeholder="Enter verified answer..."
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
            ))}

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveAnswers}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
              >
                <Save className="h-4 w-4" /> Save Answers & Cover Letter
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSubmit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-semibold text-white"
              >
                <Send className="h-4 w-4" /> Submit Application
              </button>
              <button
                type="button"
                disabled={busy || Boolean(pollingTaskId)}
                onClick={handleAutoApply}
                data-testid="auto-apply-job-btn"
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold text-[#0B1F1A] shadow-sm transition hover:scale-[1.01]"
                style={{ background: 'var(--grad)' }}
              >
                <Bot className="h-4 w-4" />{' '}
                {hasMissingAnswers ? 'Save Answers & Retry Auto-Apply' : 'Auto-Apply via Agent'}
              </button>
              {currentJob?.originalUrl && (
                <a
                  href={safeExternalHref(currentJob.originalUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
                >
                  Open Original Link <ExternalLink className="h-4 w-4" />
                </a>
              )}
            </div>
          </div>

          <div className="glass-card rounded-3xl p-6 space-y-3">
            <h2 className="font-semibold text-white">Tailored Cover Letter</h2>
            <textarea
              aria-label="Tailored cover letter"
              rows={14}
              value={coverLetter}
              onChange={(e) => setCoverLetter(e.target.value)}
              className="w-full rounded-2xl border border-white/25 bg-black/35 p-3.5 text-sm text-white placeholder:text-[#CBD5D1] leading-relaxed"
            />
          </div>
        </div>
      )}
    </div>
  );
}
