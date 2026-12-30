import { useEffect, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { AlertTriangle, CheckCircle2, Save, Sparkles } from 'lucide-react';

export function ResumeAnalyzerPage() {
  const [resumes, setResumes] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [targetSkills, setTargetSkills] = useState('Java, Spring Boot, SQL, React, REST APIs, Docker');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const { data } = await api.get('/resumes');
      const list = data.resumes || [];
      setResumes(list);
      if (list.length > 0 && !selectedId) {
        selectResume(list[0]);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const selectResume = (r) => {
    setSelectedId(r._id);
    setFullName(r.parsedData?.personal?.fullName || '');
    setEmail(r.parsedData?.personal?.email || '');
    setPhone(r.parsedData?.personal?.phone || '');
    setSkillsText((r.parsedData?.technicalSkills || []).join(', '));
  };

  useEffect(() => {
    load();
  }, []);

  const current = resumes.find((r) => r._id === selectedId);

  const handleSaveCorrections = async () => {
    if (!current) return;
    setMsg('');
    setError('');
    try {
      const { data } = await api.put(`/resumes/${current._id}`, {
        parsedData: {
          ...current.parsedData,
          personal: {
            ...current.parsedData?.personal,
            fullName,
            email,
            phone,
          },
          technicalSkills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
        },
      });
      setResumes((prev) => prev.map((x) => (x._id === current._id ? data.resume : x)));
      setMsg('Extracted resume details updated and re-scored.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleAnalyzeTarget = async () => {
    if (!current) return;
    setMsg('');
    try {
      const { data } = await api.post(`/resumes/${current._id}/analyze`, {
        targetRoleSkills: targetSkills.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setResumes((prev) => prev.map((x) => (x._id === current._id ? data.resume : x)));
      setMsg('ATS & skill-gap analysis refreshed against target skills.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AI Resume Analyzer</h1>
          <p className="text-sm text-[#E2E8E5]">
            Inspect extracted details, correct parsing errors, check completeness, and detect missing skills.
          </p>
        </div>
        <select
          aria-label="Select resume to analyze"
          value={selectedId}
          onChange={(e) => {
            const found = resumes.find((r) => r._id === e.target.value);
            if (found) selectResume(found);
          }}
          className="rounded-xl border border-white/25 bg-black/35 px-3.5 py-2 text-sm text-white"
        >
          {resumes.map((r) => (
            <option key={r._id} value={r._id} className="text-slate-900">
              {r.title}
            </option>
          ))}
        </select>
      </div>

      {msg && <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100">{msg}</div>}
      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      {!current ? (
        <div className="glass-card rounded-3xl p-6 text-sm text-[#E2E8E5]">
          Upload a resume first to analyze it.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="glass-card rounded-3xl p-6 space-y-4">
            <h2 className="font-semibold">Extracted & Editable Details</h2>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label htmlFor="analyzer-full-name" className="block text-xs font-medium mb-1">
                  Full Name
                </label>
                <input
                  id="analyzer-full-name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="analyzer-email" className="block text-xs font-medium mb-1">
                  Email
                </label>
                <input
                  id="analyzer-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="analyzer-phone" className="block text-xs font-medium mb-1">
                  Phone
                </label>
                <input
                  id="analyzer-phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="analyzer-skills" className="block text-xs font-medium mb-1">
                  Technical Skills (CSV)
                </label>
                <textarea
                  id="analyzer-skills"
                  rows={3}
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveCorrections}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white"
              >
                <Save className="h-4 w-4" /> Save Verified Corrections
              </button>
            </div>

            <div className="pt-4 border-t border-white/15 space-y-3 text-xs">
              <div>
                <div className="font-semibold mb-1 text-white">
                  Education ({(current.parsedData?.education || []).length})
                </div>
                {(current.parsedData?.education || []).map((ed, i) => (
                  <div key={i} className="text-[#E2E8E5]">
                    • {ed.summary || `${ed.degree || ''} ${ed.branch || ''} ${ed.college || ''}`.trim()}
                  </div>
                ))}
              </div>
              <div>
                <div className="font-semibold mb-1 text-white">
                  Projects ({(current.parsedData?.projects || []).length})
                </div>
                {(current.parsedData?.projects || []).map((pr, i) => (
                  <div key={i} className="text-[#E2E8E5]">
                    • {pr.title || pr.description}
                  </div>
                ))}
              </div>
              <div>
                <div className="font-semibold mb-1 text-white">
                  Internships / Experience ({(current.parsedData?.internships || []).length + (current.parsedData?.experience || []).length})
                </div>
                {[...(current.parsedData?.internships || []), ...(current.parsedData?.experience || [])].map((ex, i) => (
                  <div key={i} className="text-[#E2E8E5]">
                    • {ex.summary || `${ex.role || ''} at ${ex.company || ''}`.trim()}
                  </div>
                ))}
              </div>
              <div>
                <div className="font-semibold mb-1 text-white">
                  Certifications ({(current.parsedData?.certifications || []).length})
                </div>
                {(current.parsedData?.certifications || []).map((c, i) => (
                  <div key={i} className="text-[#E2E8E5]">
                    • {c}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="glass-card rounded-3xl p-6 space-y-5">
            <h2 className="font-semibold text-white">Completeness & Missing Skill Diagnostics</h2>

            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-2xl border border-white/20 bg-black/25 p-4">
                <div className="text-xs text-[#E2E8E5]">Completeness Score</div>
                <div className="mt-1 text-3xl font-bold text-[#8ef0d6]">
                  {current.analysis?.completenessScore ?? 0}%
                </div>
              </div>
              <div className="rounded-2xl border border-white/20 bg-black/25 p-4">
                <div className="text-xs text-[#E2E8E5]">ATS Compatibility</div>
                <div className="mt-1 text-3xl font-bold text-[#e3fbb0]">
                  {current.analysis?.atsScore ?? 0}%
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="analyzer-target-skills" className="block text-xs font-medium mb-1">
                Benchmark Against Target Role Skills
              </label>
              <div className="flex gap-2">
                <input
                  id="analyzer-target-skills"
                  value={targetSkills}
                  onChange={(e) => setTargetSkills(e.target.value)}
                  className="flex-1 rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
                <button
                  type="button"
                  onClick={handleAnalyzeTarget}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  <Sparkles className="h-4 w-4" /> Analyze
                </button>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold mb-2">Missing Relevant Skills</div>
              {(current.analysis?.missingRelevantSkills || []).length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-[#8ef0d6]">
                  <CheckCircle2 className="h-4 w-4" /> All benchmark skills present!
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {current.analysis.missingRelevantSkills.map((sk) => (
                    <span
                      key={sk}
                      className="rounded-lg bg-amber-500/20 border border-amber-400/35 px-2.5 py-1 text-xs text-amber-100"
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {(current.analysis?.suggestions || []).length > 0 && (
              <div>
                <div className="text-xs font-semibold mb-1.5">Suggestions</div>
                <ul className="list-disc pl-5 text-xs text-[#E2E8E5] space-y-1">
                  {current.analysis.suggestions.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {(current.analysis?.verificationFlags || []).length > 0 && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3 text-xs space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-amber-200">
                  <AlertTriangle className="h-4 w-4" /> Needs Candidate Verification
                </div>
                {current.analysis.verificationFlags.map((f, i) => (
                  <p key={i}>{f}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
