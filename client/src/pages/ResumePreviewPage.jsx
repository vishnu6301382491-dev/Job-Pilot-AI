import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { AlertTriangle, ArrowLeft, Download } from 'lucide-react';

export function ResumePreviewPage() {
  const { id } = useParams();
  const [resume, setResume] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/resumes/${id}`);
        setResume(data.resume);
      } catch (err) {
        setError(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const handleDownload = async () => {
    if (!resume) return;
    setError('');
    try {
      const res = await api.get(`/resumes/${resume._id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${resume.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to download resume PDF'));
    }
  };

  if (loading) return <div className="glass-card rounded-3xl p-8 text-sm">Loading preview...</div>;
  if (error && !resume) return <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-6 text-sm text-rose-100">{error}</div>;
  if (!resume) return <div className="glass-card rounded-3xl p-8 text-sm">Resume not found.</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link to="/resumes" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8ef0d6]">
          <ArrowLeft className="h-4 w-4" /> Back to Resumes
        </Link>
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
        >
          <Download className="h-4 w-4" /> Download ATS PDF
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {(resume.tailoredContent?.verificationWarnings || []).length > 0 && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-4 text-xs text-amber-100 space-y-1">
          <div className="font-semibold flex items-center gap-1.5 text-amber-200">
            <AlertTriangle className="h-4 w-4" /> Candidate Verification Notices (Zero Fabrication Policy)
          </div>
          {resume.tailoredContent.verificationWarnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}

      <div className="glass-card rounded-3xl p-8 max-w-4xl mx-auto">
        <div className="mb-4 pb-4 border-b border-white/15 flex flex-wrap justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-white">{resume.title}</h1>
            <p className="text-xs text-[#E2E8E5]">
              ATS Score: {resume.analysis?.atsScore ?? 0}% • Completeness:{' '}
              {resume.analysis?.completenessScore ?? 0}%
            </p>
          </div>
          {resume.tailoredForJobId && (
            <span className="rounded-full bg-[#8ef0d6]/18 border border-[#8ef0d6]/30 px-3 py-1 text-xs font-semibold text-[#e3fbb0]">
              Tailored for {resume.tailoredForJobId.title} ({resume.tailoredForJobId.company})
            </span>
          )}
        </div>
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-white">
          {resume.tailoredContent?.renderedText || resume.rawText}
        </pre>
      </div>
    </div>
  );
}
