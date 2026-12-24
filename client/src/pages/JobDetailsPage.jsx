import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { safeExternalHref } from '../utils/urlUtils.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ArrowLeft, ExternalLink, Sparkles } from 'lucide-react';

export function JobDetailsPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get(`/jobs/${id}`);
        setData(res.data);
      } catch (err) {
        setError(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  if (loading) return <div className="glass-card rounded-3xl p-8 text-sm">Loading job details...</div>;
  if (error) return <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-6 text-sm text-rose-100">{error}</div>;
  if (!data?.job) return <div className="glass-card rounded-3xl p-8 text-sm">Job not found.</div>;

  const { job, match, application } = data;

  return (
    <div className="space-y-6">
      <Link to="/jobs" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8ef0d6]">
        <ArrowLeft className="h-4 w-4" /> Back to Job Discovery
      </Link>

      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-white">{job.title}</h1>
              {match && <StatusBadge status={match.eligibilityStatus} />}
              {application && <StatusBadge status={application.status} />}
            </div>
            <p className="mt-1 text-sm text-[#E2E8E5]">
              {job.company} • {job.location} • {job.workMode} • {job.employmentType} •{' '}
              {job.experienceText} • {job.salaryText}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/jobs/${job._id}/match`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
            >
              <Sparkles className="h-4 w-4 text-[#8ef0d6]" /> AI Match ({match?.overallScore ?? 'N/A'}%)
            </Link>
            <Link
              to={`/applications/prepare/${job._id}`}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Prepare Application
            </Link>
            <a
              href={safeExternalHref(job.originalUrl)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
            >
              Apply Link <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="rounded-2xl border border-white/20 bg-black/25 p-4 text-xs space-y-1 text-white">
            <div className="font-semibold text-[#E2E8E5]">Source & Detection</div>
            <div>Source: {job.sourceName} ({job.sourceType})</div>
            <div>Posted: {new Date(job.postedAt).toLocaleDateString()}</div>
            <div>Detected: {new Date(job.detectedAt).toLocaleString()}</div>
          </div>
          <div className="rounded-2xl border border-white/20 bg-black/25 p-4 text-xs space-y-1 text-white">
            <div className="font-semibold text-[#E2E8E5]">Requirements</div>
            <div>Education: {job.educationRequirement}</div>
            <div>Experience: {job.experienceText}</div>
            <div>Required Skills: {(job.requiredSkills || []).join(', ') || 'See description'}</div>
          </div>
          <div className="rounded-2xl border border-white/20 bg-black/25 p-4 text-xs space-y-1 text-white">
            <div className="font-semibold text-[#E2E8E5]">Submission Capability</div>
            <div>
              Auto-Apply:{' '}
              {job.submissionSupport?.supported
                ? `Supported (${job.submissionSupport.adapterName || job.submissionSupport.method})`
                : 'Not Supported — Needs Manual Submission'}
            </div>
          </div>
        </div>

        <div>
          <h2 className="font-semibold mb-2 text-white">Job Description</h2>
          <p className="whitespace-pre-wrap text-sm text-white leading-relaxed">
            {job.description}
          </p>
        </div>
      </div>
    </div>
  );
}
