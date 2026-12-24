import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';

export function JobMatchingPage() {
  const { id } = useParams();
  const [job, setJob] = useState(null);
  const [match, setMatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const { data } = await api.get(`/jobs/${id}`);
      setJob(data.job);
      setMatch(data.match);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const handleRecalculate = async () => {
    setRecalculating(true);
    setError('');
    try {
      const { data } = await api.post('/ai/match', { jobId: id });
      setMatch(data.match);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setRecalculating(false);
    }
  };

  if (loading) return <div className="glass-card rounded-3xl p-8 text-sm">Analyzing match...</div>;
  if (error && !job) return <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-6 text-sm text-rose-100">{error}</div>;
  if (!job) return <div className="glass-card rounded-3xl p-8 text-sm">Job not found.</div>;

  const b = match?.breakdown || {};
  const rows = [
    { label: 'Mandatory Technical Skills', score: b.mandatorySkills ?? 0, max: 35 },
    { label: 'Preferred Skills', score: b.preferredSkills ?? 0, max: 15 },
    { label: 'Educational Requirements', score: b.education ?? 0, max: 15 },
    { label: 'Experience Compatibility', score: b.experience ?? 0, max: 15 },
    { label: 'Job Role Compatibility', score: b.role ?? 0, max: 10 },
    { label: 'Location & Work Mode', score: b.locationWorkMode ?? 0, max: 5 },
    { label: 'Other Preferences (Salary/Type)', score: b.otherPreferences ?? 0, max: 5 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link to={`/jobs/${id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8ef0d6]">
          <ArrowLeft className="h-4 w-4" /> Back to Job Details
        </Link>
        <button
          type="button"
          onClick={handleRecalculate}
          disabled={recalculating}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
        >
          <RefreshCw className={`h-4 w-4 ${recalculating ? 'animate-spin' : ''}`} />
          Re-run AI Match
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            AI Match Analysis — {job.title}
          </h1>
          <p className="text-sm text-[#E2E8E5]">{job.company} • {job.location}</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-xs text-[#E2E8E5]">Overall Match Score</div>
            <div className="text-3xl font-extrabold text-[#8ef0d6]">
              {match?.overallScore ?? 0}%
            </div>
          </div>
          {match && <StatusBadge status={match.eligibilityStatus} />}
        </div>
      </div>

      {match?.mandatoryFailureReason && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-4 text-sm text-rose-100 flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Mandatory Eligibility Blocker</div>
            <p className="text-xs mt-0.5">{match.mandatoryFailureReason}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card rounded-3xl p-6 space-y-4">
          <h2 className="font-semibold text-white">Transparent Scoring Breakdown</h2>
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.label}>
                <div className="flex justify-between text-xs font-medium mb-1 text-white">
                  <span>{r.label}</span>
                  <span>
                    {r.score} / {r.max}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#7ee8d0]"
                    style={{ width: `${Math.round((r.score / r.max) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-[#E2E8E5] pt-2">{match?.explanation}</p>
        </div>

        <div className="glass-card rounded-3xl p-6 space-y-4">
          <h2 className="font-semibold text-white">Eligibility & Skill Verification</h2>
          <div className="space-y-2 text-sm text-white">
            <div className="flex items-center gap-2">
              {match?.educationEligible ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-300" />
              )}
              <span>Education: {match?.educationReason}</span>
            </div>
            <div className="flex items-center gap-2">
              {match?.experienceEligible ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-300" />
              )}
              <span>Experience: {match?.experienceReason}</span>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold mb-1.5 text-[#8ef0d6]">Strong Matches</div>
            <div className="flex flex-wrap gap-1.5">
              {(match?.strongMatches || []).map((s) => (
                <span key={s} className="rounded-lg bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-1 text-xs text-emerald-100">
                  {s}
                </span>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold mb-1.5 text-amber-200">Missing / Unverified Skills</div>
            {(match?.missingSkills || []).length === 0 ? (
              <p className="text-xs text-[#E2E8E5]">None — all required skills verified.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {match.missingSkills.map((s) => (
                  <span key={s} className="rounded-lg bg-amber-500/20 border border-amber-400/35 px-2.5 py-1 text-xs text-amber-100">
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
