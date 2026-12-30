import { useEffect, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';

const splitCsv = (str) =>
  String(str || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const joinCsv = (arr) => (Array.isArray(arr) ? arr.join(', ') : '');

export function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [completeness, setCompleteness] = useState(0);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    currentLocation: '',
    preferredLocations: '',
    linkedinUrl: '',
    githubUrl: '',
    portfolioUrl: '',
    highestQualification: '',
    degree: '',
    branch: '',
    college: '',
    university: '',
    graduationYear: '',
    scoreType: 'CGPA',
    scoreValue: '',
    status: 'Fresher',
    totalExperienceYears: 0,
    internshipExperience: '',
    currentCompany: '',
    noticePeriodDays: 0,
    previousEmployment: [],
    languages: '',
    frontend: '',
    backend: '',
    databases: '',
    frameworks: '',
    tools: '',
    operatingSystems: '',
    projects: [],
    certifications: '',
    achievements: '',
    preferredJobRoles: '',
    keywords: '',
    preferredSalaryMin: 0,
    preferredSalaryCurrency: 'INR',
    workMode: ['Remote', 'Hybrid', 'Work From Office'],
    employmentType: ['Full-time', 'Internship'],
    preferredIndustries: '',
    expectedSalaryLpa: '',
    willingToRelocate: '',
    workAuthorized: '',
    screeningAnswers: [],
  });

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/profile');
        const p = data.profile;
        setCompleteness(p.completenessScore || 0);
        setForm({
          fullName: p.personalInfo?.fullName || '',
          email: p.personalInfo?.email || '',
          phone: p.personalInfo?.phone || '',
          currentLocation: p.personalInfo?.currentLocation || '',
          preferredLocations: joinCsv(p.personalInfo?.preferredLocations),
          linkedinUrl: p.personalInfo?.linkedinUrl || '',
          githubUrl: p.personalInfo?.githubUrl || '',
          portfolioUrl: p.personalInfo?.portfolioUrl || '',
          highestQualification: p.education?.highestQualification || '',
          degree: p.education?.degree || '',
          branch: p.education?.branch || '',
          college: p.education?.college || '',
          university: p.education?.university || '',
          graduationYear: p.education?.graduationYear || '',
          scoreType: p.education?.scoreType || 'CGPA',
          scoreValue: p.education?.scoreValue ?? '',
          status: p.employment?.status || 'Fresher',
          totalExperienceYears: p.employment?.totalExperienceYears ?? 0,
          internshipExperience: p.employment?.internshipExperience || '',
          currentCompany: p.employment?.currentCompany || '',
          noticePeriodDays: p.employment?.noticePeriodDays ?? 0,
          previousEmployment: p.employment?.previousEmployment || [],
          languages: joinCsv(p.technicalSkills?.languages),
          frontend: joinCsv(p.technicalSkills?.frontend),
          backend: joinCsv(p.technicalSkills?.backend),
          databases: joinCsv(p.technicalSkills?.databases),
          frameworks: joinCsv(p.technicalSkills?.frameworks),
          tools: joinCsv(p.technicalSkills?.tools),
          operatingSystems: joinCsv(p.technicalSkills?.operatingSystems),
          projects: p.additionalInfo?.projects || [],
          certifications: joinCsv(p.additionalInfo?.certifications),
          achievements: joinCsv(p.additionalInfo?.achievements),
          preferredJobRoles: joinCsv(p.additionalInfo?.preferredJobRoles),
          keywords: joinCsv(p.additionalInfo?.keywords),
          preferredSalaryMin: p.additionalInfo?.preferredSalaryMin ?? 0,
          preferredSalaryCurrency: p.additionalInfo?.preferredSalaryCurrency || 'INR',
          workMode: p.additionalInfo?.workMode || ['Remote', 'Hybrid', 'Work From Office'],
          employmentType: p.additionalInfo?.employmentType || ['Full-time'],
          preferredIndustries: joinCsv(p.additionalInfo?.preferredIndustries),
          expectedSalaryLpa: p.additionalInfo?.expectedSalaryLpa || '',
          willingToRelocate: p.additionalInfo?.willingToRelocate || '',
          workAuthorized: p.additionalInfo?.workAuthorized || '',
          screeningAnswers: Array.isArray(p.additionalInfo?.screeningAnswers)
            ? p.additionalInfo.screeningAnswers
            : [],
        });
      } catch (err) {
        setError(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setError('');
    try {
      const payload = {
        personalInfo: {
          fullName: form.fullName,
          email: form.email,
          phone: form.phone,
          currentLocation: form.currentLocation,
          preferredLocations: splitCsv(form.preferredLocations),
          linkedinUrl: form.linkedinUrl,
          githubUrl: form.githubUrl,
          portfolioUrl: form.portfolioUrl,
        },
        education: {
          highestQualification: form.highestQualification,
          degree: form.degree,
          branch: form.branch,
          college: form.college,
          university: form.university,
          graduationYear: form.graduationYear ? Number(form.graduationYear) : undefined,
          scoreType: form.scoreType,
          scoreValue: form.scoreValue !== '' ? Number(form.scoreValue) : undefined,
        },
        employment: {
          status: form.status,
          totalExperienceYears: Number(form.totalExperienceYears || 0),
          internshipExperience: form.internshipExperience,
          currentCompany: form.currentCompany,
          noticePeriodDays: Number(form.noticePeriodDays || 0),
          previousEmployment: form.previousEmployment,
        },
        technicalSkills: {
          languages: splitCsv(form.languages),
          frontend: splitCsv(form.frontend),
          backend: splitCsv(form.backend),
          databases: splitCsv(form.databases),
          frameworks: splitCsv(form.frameworks),
          tools: splitCsv(form.tools),
          operatingSystems: splitCsv(form.operatingSystems),
        },
        additionalInfo: {
          projects: form.projects.map((pr) => ({
            ...pr,
            technologies: Array.isArray(pr.technologies)
              ? pr.technologies
              : splitCsv(pr.technologies),
          })),
          certifications: splitCsv(form.certifications),
          achievements: splitCsv(form.achievements),
          preferredJobRoles: splitCsv(form.preferredJobRoles),
          keywords: splitCsv(form.keywords),
          preferredSalaryMin: Number(form.preferredSalaryMin || 0),
          preferredSalaryCurrency: form.preferredSalaryCurrency,
          workMode: form.workMode,
          employmentType: form.employmentType,
          preferredIndustries: splitCsv(form.preferredIndustries),
          expectedSalaryLpa: String(form.expectedSalaryLpa || '').trim(),
          willingToRelocate: String(form.willingToRelocate || '').trim(),
          workAuthorized: String(form.workAuthorized || '').trim(),
          screeningAnswers: (form.screeningAnswers || [])
            .map((sa) => ({
              fieldKey: String(sa.fieldKey || sa.question || '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_+|_+$/g, '')
                .slice(0, 80),
              question: String(sa.question || '').trim(),
              answer: String(sa.answer || '').trim(),
            }))
            .filter((sa) => sa.fieldKey && sa.answer),
        },
        verifiedByCandidate: true,
      };
      const { data } = await api.put('/profile', payload);
      setCompleteness(data.profile.completenessScore || 0);
      setMsg('Candidate profile saved and verified for autonomous applications.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleMulti = (field, value) => {
    const cur = form[field] || [];
    setForm({
      ...form,
      [field]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value],
    });
  };

  if (loading) return <div className="glass-card rounded-3xl p-8 text-sm">Loading profile...</div>;

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Candidate Profile</h1>
          <p className="text-sm text-[#E2E8E5]">
            JobPilot AI uses ONLY verified information stored here when preparing applications.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-xs text-[#E2E8E5]">Profile Completeness</div>
            <div className="text-lg font-bold text-[#8ef0d6]">{completeness}%</div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-3 text-sm text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> {msg}
        </div>
      )}
      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* Personal Information */}
      <Section title="Personal Information">
        <Input label="Full Name" autoComplete="name" value={form.fullName} onChange={(v) => setForm({ ...form, fullName: v })} />
        <Input label="Email" type="email" autoComplete="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
        <Input label="Phone Number" type="tel" autoComplete="tel" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
        <Input label="Current Location" autoComplete="address-level2" value={form.currentLocation} onChange={(v) => setForm({ ...form, currentLocation: v })} />
        <Input label="Preferred Locations (CSV)" value={form.preferredLocations} onChange={(v) => setForm({ ...form, preferredLocations: v })} />
        <Input label="LinkedIn Profile URL" type="url" autoComplete="url" value={form.linkedinUrl} onChange={(v) => setForm({ ...form, linkedinUrl: v })} />
        <Input label="GitHub URL" type="url" autoComplete="url" value={form.githubUrl} onChange={(v) => setForm({ ...form, githubUrl: v })} />
        <Input label="Portfolio URL" type="url" autoComplete="url" value={form.portfolioUrl} onChange={(v) => setForm({ ...form, portfolioUrl: v })} />
      </Section>

      {/* Education */}
      <Section title="Education">
        <Input label="Highest Qualification" value={form.highestQualification} onChange={(v) => setForm({ ...form, highestQualification: v })} />
        <Input label="Degree" value={form.degree} onChange={(v) => setForm({ ...form, degree: v })} />
        <Input label="Branch / Specialization" value={form.branch} onChange={(v) => setForm({ ...form, branch: v })} />
        <Input label="College" value={form.college} onChange={(v) => setForm({ ...form, college: v })} />
        <Input label="University" value={form.university} onChange={(v) => setForm({ ...form, university: v })} />
        <Input label="Graduation Year" type="number" value={form.graduationYear} onChange={(v) => setForm({ ...form, graduationYear: v })} />
        <div>
          <label htmlFor="profile-score-type" className="block text-xs font-medium mb-1">
            Score Type
          </label>
          <select
            id="profile-score-type"
            value={form.scoreType}
            onChange={(e) => setForm({ ...form, scoreType: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value="CGPA">CGPA</option>
            <option value="Percentage">Percentage</option>
            <option value="GPA">GPA</option>
          </select>
        </div>
        <Input label="Percentage / CGPA" type="number" step="0.01" value={form.scoreValue} onChange={(v) => setForm({ ...form, scoreValue: v })} />
      </Section>

      {/* Employment */}
      <Section title="Employment">
        <div>
          <label htmlFor="profile-employment-status" className="block text-xs font-medium mb-1">
            Fresher / Experienced
          </label>
          <select
            id="profile-employment-status"
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value="Fresher">Fresher</option>
            <option value="Experienced">Experienced</option>
          </select>
        </div>
        <Input label="Total Experience (Years)" type="number" step="0.5" value={form.totalExperienceYears} onChange={(v) => setForm({ ...form, totalExperienceYears: v })} />
        <Input label="Current Company" autoComplete="organization" value={form.currentCompany} onChange={(v) => setForm({ ...form, currentCompany: v })} />
        <Input label="Notice Period (Days)" type="number" value={form.noticePeriodDays} onChange={(v) => setForm({ ...form, noticePeriodDays: v })} />
        <div className="sm:col-span-2">
          <label htmlFor="profile-internship-experience" className="block text-xs font-medium mb-1">
            Internship Experience
          </label>
          <textarea
            id="profile-internship-experience"
            rows={2}
            value={form.internshipExperience}
            onChange={(e) => setForm({ ...form, internshipExperience: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
      </Section>

      {/* Technical Skills */}
      <Section title="Technical Skills (Comma-Separated)">
        <Input label="Programming Languages" value={form.languages} onChange={(v) => setForm({ ...form, languages: v })} />
        <Input label="Frontend Technologies" value={form.frontend} onChange={(v) => setForm({ ...form, frontend: v })} />
        <Input label="Backend Technologies" value={form.backend} onChange={(v) => setForm({ ...form, backend: v })} />
        <Input label="Databases" value={form.databases} onChange={(v) => setForm({ ...form, databases: v })} />
        <Input label="Frameworks" value={form.frameworks} onChange={(v) => setForm({ ...form, frameworks: v })} />
        <Input label="Tools" value={form.tools} onChange={(v) => setForm({ ...form, tools: v })} />
        <Input label="Operating Systems" value={form.operatingSystems} onChange={(v) => setForm({ ...form, operatingSystems: v })} />
      </Section>

      {/* Projects */}
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Projects</h2>
          <button
            type="button"
            onClick={() =>
              setForm({
                ...form,
                projects: [
                  ...form.projects,
                  { title: '', description: '', technologies: [], url: '', verified: true },
                ],
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> Add Project
          </button>
        </div>
        {form.projects.map((proj, idx) => (
          <div key={idx} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <input
                aria-label={`Project ${idx + 1} title`}
                placeholder="Project Title"
                value={proj.title}
                onChange={(e) => {
                  const next = [...form.projects];
                  next[idx] = { ...next[idx], title: e.target.value };
                  setForm({ ...form, projects: next });
                }}
                className="flex-1 rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
              />
              <button
                type="button"
                aria-label={`Remove project ${proj.title || idx + 1}`}
                title="Remove project"
                onClick={() =>
                  setForm({
                    ...form,
                    projects: form.projects.filter((_, i) => i !== idx),
                  })
                }
                className="rounded-xl p-2 text-rose-200 hover:bg-rose-500/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <input
              aria-label={`Project ${idx + 1} technologies`}
              placeholder="Technologies (e.g. Java, Spring Boot, SQL)"
              value={Array.isArray(proj.technologies) ? proj.technologies.join(', ') : proj.technologies || ''}
              onChange={(e) => {
                const next = [...form.projects];
                next[idx] = { ...next[idx], technologies: e.target.value };
                setForm({ ...form, projects: next });
              }}
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
            <textarea
              aria-label={`Project ${idx + 1} description`}
              rows={2}
              placeholder="Project description"
              value={proj.description}
              onChange={(e) => {
                const next = [...form.projects];
                next[idx] = { ...next[idx], description: e.target.value };
                setForm({ ...form, projects: next });
              }}
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
          </div>
        ))}
      </div>

      {/* Additional Preferences */}
      <Section title="Additional Information & Job Preferences">
        <Input label="Certifications (CSV)" value={form.certifications} onChange={(v) => setForm({ ...form, certifications: v })} />
        <Input label="Achievements (CSV)" value={form.achievements} onChange={(v) => setForm({ ...form, achievements: v })} />
        <Input label="Preferred Job Roles (CSV)" value={form.preferredJobRoles} onChange={(v) => setForm({ ...form, preferredJobRoles: v })} />
        <Input label="Search Keywords (CSV)" value={form.keywords} onChange={(v) => setForm({ ...form, keywords: v })} />
        <Input label="Preferred Minimum Salary" type="number" value={form.preferredSalaryMin} onChange={(v) => setForm({ ...form, preferredSalaryMin: v })} />
        <Input label="Preferred Industries (CSV)" value={form.preferredIndustries} onChange={(v) => setForm({ ...form, preferredIndustries: v })} />

        <div>
          <label className="block text-xs font-medium mb-1.5">Work Mode</label>
          <div className="flex flex-wrap gap-2">
            {['Remote', 'Hybrid', 'Work From Office'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => toggleMulti('workMode', m)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium border transition ${
                  form.workMode.includes(m)
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5">Employment Type</label>
          <div className="flex flex-wrap gap-2">
            {['Full-time', 'Internship', 'Contract', 'Part-time'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleMulti('employmentType', t)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium border transition ${
                  form.employmentType.includes(t)
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </Section>

      {/* Saved Screening Answers (Reused automatically on future auto-apply runs) */}
      <div className="glass-card rounded-3xl p-6 space-y-4" data-testid="saved-screening-answers-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-white">
              Saved Screening Answers (Auto-Reuse for Zero-Click Apply)
            </h2>
            <p className="text-xs text-[#E2E8E5]">
              Fill these once so JobPilot AI can answer recurring fresher application questions
              automatically without interrupting you or inventing unverified data.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setForm({
                ...form,
                screeningAnswers: [
                  ...(form.screeningAnswers || []),
                  { fieldKey: '', question: '', answer: '' },
                ],
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> Add Custom Answer
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            label="Expected CTC (e.g. 5 LPA)"
            value={form.expectedSalaryLpa}
            onChange={(v) => setForm({ ...form, expectedSalaryLpa: v })}
          />
          <Input
            label="Willing to Relocate (e.g. Yes)"
            value={form.willingToRelocate}
            onChange={(v) => setForm({ ...form, willingToRelocate: v })}
          />
          <Input
            label="Authorized to Work (e.g. Yes - India)"
            value={form.workAuthorized}
            onChange={(v) => setForm({ ...form, workAuthorized: v })}
          />
        </div>

        {(form.screeningAnswers || []).length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-white/15">
            {form.screeningAnswers.map((sa, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-center">
                <input
                  aria-label={`Screening question ${idx + 1}`}
                  placeholder="Question (e.g. Current City)"
                  value={sa.question || sa.fieldKey || ''}
                  onChange={(e) => {
                    const next = [...form.screeningAnswers];
                    next[idx] = { ...next[idx], question: e.target.value, fieldKey: e.target.value };
                    setForm({ ...form, screeningAnswers: next });
                  }}
                  className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
                />
                <input
                  aria-label={`Screening answer ${idx + 1}`}
                  placeholder="Your Verified Answer"
                  value={sa.answer || ''}
                  onChange={(e) => {
                    const next = [...form.screeningAnswers];
                    next[idx] = { ...next[idx], answer: e.target.value };
                    setForm({ ...form, screeningAnswers: next });
                  }}
                  className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
                />
                <button
                  type="button"
                  aria-label={`Remove screening answer ${sa.question || sa.fieldKey || idx + 1}`}
                  title="Remove screening answer"
                  onClick={() =>
                    setForm({
                      ...form,
                      screeningAnswers: form.screeningAnswers.filter((_, i) => i !== idx),
                    })
                  }
                  className="rounded-xl p-2 text-rose-200 hover:bg-rose-500/20 justify-self-end"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </form>
  );
}

function Section({ title, children }) {
  return (
    <div className="glass-card rounded-3xl p-6 space-y-4">
      <h2 className="font-semibold">{title}</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>
    </div>
  );
}

function Input({ label, value, onChange, type = 'text', step, autoComplete = 'off' }) {
  const id = `profile-${String(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium mb-1 text-white">
        {label}
      </label>
      <input
        id={id}
        type={type}
        step={step}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#8ef0d6]"
      />
    </div>
  );
}
