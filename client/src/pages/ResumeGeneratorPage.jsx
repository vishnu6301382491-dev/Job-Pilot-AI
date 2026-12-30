import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { Download, Eye, ShieldCheck, Sparkles } from 'lucide-react';

export function ResumeGeneratorPage() {
  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [generated, setGenerated] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/jobs');
        const list = data.jobs || [];
        setJobs(list);
        if (list.length > 0) setSelectedJobId(list[0]._id);
      } catch (err) {
        setError(getApiErrorMessage(err));
      }
    })();
  }, []);

  const handleGenerate = async () => {
    if (!selectedJobId) return;
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/ai/generate-resume', { jobId: selectedJobId });
      setGenerated(data.resume);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    if (!generated) return;
    setError('');
    try {
      const res = await api.get(`/resumes/${generated._id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${generated.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to download resume PDF'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">AI ATS Resume Generator</h1>
        <p className="mt-1 text-sm text-[#E2E8E5]">
          Tailors skill ordering and project emphasis for a specific job using ONLY verified candidate profile facts.
        </p>

        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-2.5 text-xs text-emerald-100">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#8ef0d6]" />
          Never invents employment history, skills, certifications, or education. Missing requirements are flagged for verification.
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <select
            aria-label="Select target job for resume generation"
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="flex-1 min-w-64 rounded-xl border border-white/25 bg-black/35 px-3.5 py-2.5 text-sm text-white"
          >
            {jobs.map((j) => (
              <option key={j._id} value={j._id} className="text-slate-900">
                {j.title} — {j.company} ({j.location})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={loading || !selectedJobId}
            onClick={handleGenerate}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? 'Generating...' : 'Generate Tailored ATS Resume'}
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-rose-200">{error}</p>}
      </div>

      {generated && (
        <div className="glass-card rounded-3xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-white">{generated.title}</h2>
              <p className="text-xs text-[#E2E8E5]">
                ATS Score: {generated.analysis?.atsScore}% • Highlighted Skills:{' '}
                {(generated.tailoredContent?.highlightedSkills || []).slice(0, 6).join(', ')}
              </p>
            </div>
            <div className="flex gap-2">
              <Link
                to={`/resumes/${generated._id}/preview`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Eye className="h-4 w-4" /> Full Preview
              </Link>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-4 w-4" /> Download PDF
              </button>
            </div>
          </div>

          {(generated.tailoredContent?.verificationWarnings || []).length > 0 && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-3 text-xs text-amber-100">
              {generated.tailoredContent.verificationWarnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          <pre className="whitespace-pre-wrap rounded-2xl border border-white/20 bg-black/35 p-4 font-sans text-xs text-white leading-relaxed">
            {generated.tailoredContent?.renderedText || generated.rawText}
          </pre>
        </div>
      )}
    </div>
  );
}
