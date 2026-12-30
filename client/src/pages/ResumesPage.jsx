import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { Download, Eye, FileText, Sparkles, Star, Trash2, Upload } from 'lucide-react';

export function ResumesPage() {
  const [resumes, setResumes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(null);
  const fileInputRef = useRef(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadResumes = async () => {
    try {
      const { data } = await api.get('/resumes');
      setResumes(data.resumes || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load resumes'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResumes();
  }, []);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Select a PDF, DOCX, or TXT resume file.');
      return;
    }
    setUploading(true);
    setError('');
    setMsg('');
    try {
      const formData = new FormData();
      formData.append('resume', file);
      if (title) formData.append('title', title);
      await api.post('/resumes/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setTitle('');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setMsg('Resume uploaded, parsed, and analyzed successfully.');
      await loadResumes();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleSetDefault = async (id) => {
    setError('');
    try {
      await api.put(`/resumes/${id}`, { isDefault: true });
      await loadResumes();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleDelete = async (id) => {
    setError('');
    try {
      await api.delete(`/resumes/${id}`);
      await loadResumes();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleDownload = async (r) => {
    setError('');
    try {
      const res = await api.get(`/resumes/${r._id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${r.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to download resume PDF'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Resume Manager</h1>
          <p className="text-sm text-[#E2E8E5]">
            Upload PDF or DOCX resumes, inspect parsed skills, manage versions, and generate job-specific ATS versions.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/resumes/analyzer"
            className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
          >
            Resume Analyzer
          </Link>
          <Link
            to="/resumes/generator"
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
          >
            <Sparkles className="h-4 w-4" /> AI Resume Generator
          </Link>
        </div>
      </div>

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="glass-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold flex items-center gap-2 text-white">
          <Upload className="h-4 w-4 text-[#8ef0d6]" /> Upload Resume (PDF / DOCX / TXT)
        </h2>
        {msg && <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-xs text-emerald-100">{msg}</div>}
        {error && <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-100">{error}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label htmlFor="resume-upload-title" className="block text-xs font-medium mb-1 text-white">
              Resume Title (Optional)
            </label>
            <input
              id="resume-upload-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Java Full Stack Resume v2"
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
          </div>
          <div>
            <label htmlFor="resume-upload-file" className="block text-xs font-medium mb-1 text-white">
              Resume File (Max 5MB)
            </label>
            <input
              id="resume-upload-file"
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-sm text-white file:mr-3 file:rounded-xl file:border-0 file:bg-[#8ef0d6] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0B1F1A]"
            />
          </div>
          <button
            type="submit"
            disabled={uploading}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white"
          >
            {uploading ? 'Parsing & Analyzing...' : 'Upload & Parse Resume'}
          </button>
        </div>
      </form>

      {/* Resume List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {loading ? (
          <div className="glass-card rounded-2xl p-6 text-sm text-white">Loading resumes...</div>
        ) : resumes.length === 0 ? (
          <div className="glass-card rounded-2xl p-6 text-sm text-[#E2E8E5]">
            No resumes uploaded yet. Upload a PDF/DOCX resume above or load Demo Data.
          </div>
        ) : (
          resumes.map((r) => (
            <div key={r._id} className="glass-card rounded-3xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <FileText className="h-5 w-5 text-[#8ef0d6] shrink-0" />
                    <div>
                      <h3 className="font-semibold text-sm text-white">{r.title}</h3>
                      <div className="text-xs text-[#E2E8E5]">
                        v{r.version} • {r.isTailored ? 'Tailored ATS Version' : 'Base Resume'}
                      </div>
                    </div>
                  </div>
                  {r.isDefault && (
                    <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-100">
                      Default
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-lg bg-[#8ef0d6]/18 border border-[#8ef0d6]/30 px-2.5 py-1 font-medium text-[#e3fbb0]">
                    ATS Score: {r.analysis?.atsScore ?? 0}%
                  </span>
                  <span className="rounded-lg bg-black/35 border border-white/15 px-2.5 py-1 font-medium text-white">
                    Completeness: {r.analysis?.completenessScore ?? 0}%
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(r.parsedData?.technicalSkills || []).slice(0, 8).map((sk) => (
                    <span
                      key={sk}
                      className="rounded-md bg-black/35 border border-white/15 px-2 py-0.5 text-[11px] text-white"
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/15">
                <Link
                  to={`/resumes/${r._id}/preview`}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Eye className="h-3.5 w-3.5" /> Preview
                </Link>
                <button
                  type="button"
                  onClick={() => handleDownload(r)}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
                {!r.isDefault && !r.isTailored && (
                  <button
                    type="button"
                    onClick={() => handleSetDefault(r._id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
                  >
                    <Star className="h-3.5 w-3.5" /> Set Default
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(r._id)}
                  className="ml-auto rounded-xl p-1.5 text-rose-200 hover:bg-rose-500/20"
                  aria-label="Delete resume"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
