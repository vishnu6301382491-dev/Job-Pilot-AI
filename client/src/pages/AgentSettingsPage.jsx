import { useEffect, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { useAgent } from '../context/AgentContext.jsx';
import { CheckCircle2, Save, ShieldAlert } from 'lucide-react';

const csv = (arr) => (Array.isArray(arr) ? arr.join(', ') : '');
const parseCsv = (s) =>
  String(s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export function AgentSettingsPage() {
  const { refreshAgentStatus } = useAgent();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    minMatchPercentage: 75,
    maxApplicationsPerDay: 10,
    maxApplicationsPerHour: 10,
    maxApplicationsPerCompany: 2,
    preferredJobRoles: '',
    preferredLocations: '',
    keywords: '',
    minSalary: 0,
    experienceLevel: 'Fresher',
    employmentTypes: ['Full-time', 'Internship'],
    excludedCompanies: '',
    excludedIndustries: '',
    postedWithinHours: 24,
    resumePreference: 'tailored_per_job',
    preferredWorkMode: ['Remote', 'Hybrid', 'Work From Office'],
    reviewBeforeSubmit: false,
    tosAutomationAccepted: false,
    consentGranted: false,
  });

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/agent/status');
        const s = data.settings;
        setForm({
          minMatchPercentage: s.minMatchPercentage ?? 75,
          maxApplicationsPerDay: s.maxApplicationsPerDay ?? 10,
          maxApplicationsPerHour: s.maxApplicationsPerHour ?? 10,
          maxApplicationsPerCompany: s.maxApplicationsPerCompany ?? 2,
          preferredJobRoles: csv(s.preferredJobRoles),
          preferredLocations: csv(s.preferredLocations),
          keywords: csv(s.keywords),
          minSalary: s.minSalary ?? 0,
          experienceLevel: s.experienceLevel || 'Any',
          employmentTypes: s.employmentTypes?.length ? s.employmentTypes : ['Full-time'],
          excludedCompanies: csv(s.excludedCompanies),
          excludedIndustries: csv(s.excludedIndustries),
          postedWithinHours: s.postedWithinHours ?? 24,
          resumePreference: s.resumePreference || 'tailored_per_job',
          preferredWorkMode: s.preferredWorkMode?.length
            ? s.preferredWorkMode
            : ['Remote', 'Hybrid', 'Work From Office'],
          reviewBeforeSubmit: Boolean(s.reviewBeforeSubmit),
          tosAutomationAccepted: Boolean(s.tosAutomationAccepted),
          consentGranted: Boolean(s.consentGranted),
        });
      } catch (err) {
        setError(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const toggleItem = (field, val) => {
    const cur = form[field] || [];
    setForm({
      ...form,
      [field]: cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val],
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setError('');
    try {
      await api.put('/agent/settings', {
        minMatchPercentage: Number(form.minMatchPercentage),
        maxApplicationsPerDay: Number(form.maxApplicationsPerDay),
        maxApplicationsPerHour: Number(form.maxApplicationsPerHour || 10),
        maxApplicationsPerCompany: Number(form.maxApplicationsPerCompany),
        preferredJobRoles: parseCsv(form.preferredJobRoles),
        preferredLocations: parseCsv(form.preferredLocations),
        keywords: parseCsv(form.keywords),
        minSalary: Number(form.minSalary || 0),
        experienceLevel: form.experienceLevel,
        employmentTypes: form.employmentTypes,
        excludedCompanies: parseCsv(form.excludedCompanies),
        excludedIndustries: parseCsv(form.excludedIndustries),
        postedWithinHours: Number(form.postedWithinHours ?? 24),
        resumePreference: form.resumePreference,
        preferredWorkMode: form.preferredWorkMode,
        reviewBeforeSubmit: Boolean(form.reviewBeforeSubmit),
        tosAutomationAccepted: Boolean(form.tosAutomationAccepted),
        consentGranted: form.consentGranted,
      });
      await refreshAgentStatus();
      setMsg('AUTONOMOUS APPLICATION SETTINGS saved.');
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="glass-card rounded-3xl p-8 text-sm">Loading agent settings...</div>;

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AUTONOMOUS APPLICATION SETTINGS</h1>
          <p className="text-sm text-[#E2E8E5]">
            Configure eligibility thresholds, daily limits, exclusions, resume strategy, and authorization consent.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>

      {msg && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> {msg}
        </div>
      )}
      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      <div className="glass-card rounded-3xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label htmlFor="agent-min-match" className="block text-xs font-medium mb-1">
            Minimum Match Percentage (%)
          </label>
          <input
            id="agent-min-match"
            type="number"
            min={0}
            max={100}
            value={form.minMatchPercentage}
            onChange={(e) => setForm({ ...form, minMatchPercentage: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-max-day" className="block text-xs font-medium mb-1">
            Max Applications Per Day
          </label>
          <input
            id="agent-max-day"
            type="number"
            min={1}
            max={100}
            value={form.maxApplicationsPerDay}
            onChange={(e) => setForm({ ...form, maxApplicationsPerDay: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-max-hour" className="block text-xs font-medium mb-1">
            Max Applications Per Hour
          </label>
          <input
            id="agent-max-hour"
            type="number"
            min={1}
            max={50}
            value={form.maxApplicationsPerHour}
            onChange={(e) => setForm({ ...form, maxApplicationsPerHour: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-max-company" className="block text-xs font-medium mb-1">
            Max Applications Per Company
          </label>
          <input
            id="agent-max-company"
            type="number"
            min={1}
            max={20}
            value={form.maxApplicationsPerCompany}
            onChange={(e) => setForm({ ...form, maxApplicationsPerCompany: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-min-salary" className="block text-xs font-medium mb-1">
            Minimum Salary
          </label>
          <input
            id="agent-min-salary"
            type="number"
            min={0}
            value={form.minSalary}
            onChange={(e) => setForm({ ...form, minSalary: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-exp-level" className="block text-xs font-medium mb-1">
            Experience Level
          </label>
          <select
            id="agent-exp-level"
            value={form.experienceLevel}
            onChange={(e) => setForm({ ...form, experienceLevel: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            {['Any', 'Fresher', '0-2 Years', '2-5 Years', '5+ Years'].map((lv) => (
              <option key={lv} value={lv} className="text-slate-900">
                {lv}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="agent-freshness" className="block text-xs font-medium mb-1">
            Job Freshness Filter (Search Window)
          </label>
          <select
            id="agent-freshness"
            value={form.postedWithinHours}
            onChange={(e) => setForm({ ...form, postedWithinHours: Number(e.target.value) })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value={24} className="text-slate-900">
              Last 24 Hours (Recommended)
            </option>
            <option value={72} className="text-slate-900">
              Last 3 Days
            </option>
            <option value={168} className="text-slate-900">
              Last 7 Days
            </option>
            <option value={0} className="text-slate-900">
              Any Time
            </option>
          </select>
        </div>
        <div>
          <label htmlFor="agent-resume-pref" className="block text-xs font-medium mb-1">
            Resume Preference
          </label>
          <select
            id="agent-resume-pref"
            value={form.resumePreference}
            onChange={(e) => setForm({ ...form, resumePreference: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value="tailored_per_job" className="text-slate-900">
              Generate Tailored ATS Resume Per Job
            </option>
            <option value="default_resume" className="text-slate-900">
              Always Use Default Resume
            </option>
            <option value="highest_ats" className="text-slate-900">
              Select Highest ATS Resume
            </option>
          </select>
        </div>
      </div>

      <div className="glass-card rounded-3xl p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="agent-roles" className="block text-xs font-medium mb-1">
            Preferred Job Roles (CSV)
          </label>
          <input
            id="agent-roles"
            value={form.preferredJobRoles}
            onChange={(e) => setForm({ ...form, preferredJobRoles: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-locations" className="block text-xs font-medium mb-1">
            Preferred Locations (CSV)
          </label>
          <input
            id="agent-locations"
            value={form.preferredLocations}
            onChange={(e) => setForm({ ...form, preferredLocations: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-keywords" className="block text-xs font-medium mb-1">
            Search Keywords (CSV)
          </label>
          <input
            id="agent-keywords"
            value={form.keywords}
            onChange={(e) => setForm({ ...form, keywords: e.target.value })}
            placeholder="Java, Spring Boot, React"
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-excluded-companies" className="block text-xs font-medium mb-1">
            Excluded Companies (CSV)
          </label>
          <input
            id="agent-excluded-companies"
            value={form.excludedCompanies}
            onChange={(e) => setForm({ ...form, excludedCompanies: e.target.value })}
            placeholder="Company A, Company B"
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="agent-excluded-industries" className="block text-xs font-medium mb-1">
            Excluded Industries (CSV)
          </label>
          <input
            id="agent-excluded-industries"
            value={form.excludedIndustries}
            onChange={(e) => setForm({ ...form, excludedIndustries: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5">Preferred Work Mode</label>
          <div className="flex flex-wrap gap-2">
            {['Remote', 'Hybrid', 'Work From Office'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => toggleItem('preferredWorkMode', m)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium border ${
                  form.preferredWorkMode.includes(m)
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
          <label className="block text-xs font-medium mb-1.5">Employment Types</label>
          <div className="flex flex-wrap gap-2">
            {['Full-time', 'Internship', 'Contract', 'Part-time'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleItem('employmentTypes', t)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium border ${
                  form.employmentTypes.includes(t)
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="glass-card rounded-3xl p-6 space-y-4">
        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={form.reviewBeforeSubmit}
            onChange={(e) => setForm({ ...form, reviewBeforeSubmit: e.target.checked })}
            className="mt-1"
          />
          <span>
            <strong>Review Before Submit:</strong> Hold browser-automated applications in{' '}
            <code>Ready for Submission</code> so you can review the tailored resume &amp; cover
            letter and click <strong>Approve &amp; Submit</strong> before submission.
          </span>
        </label>

        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-3.5 text-xs space-y-2 text-amber-100">
          <div className="flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-200" />
            <span>
              <strong>Terms-of-Service Risk Notice:</strong> Browser automation on LinkedIn and
              Naukri may violate their Terms of Service and risk account restriction. JobPilot AI
              never solves or bypasses CAPTCHAs and immediately pauses on security challenges.
            </span>
          </div>
          <label className="flex items-start gap-2 cursor-pointer font-semibold text-white">
            <input
              type="checkbox"
              checked={form.tosAutomationAccepted}
              onChange={(e) => setForm({ ...form, tosAutomationAccepted: e.target.checked })}
              className="mt-0.5"
            />
            <span>I acknowledge the LinkedIn &amp; Naukri Terms-of-Service automation risk.</span>
          </label>
        </div>

        <label className="flex items-start gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={form.consentGranted}
            onChange={(e) => setForm({ ...form, consentGranted: e.target.checked })}
            className="mt-1"
          />
          <span>
            <strong>Grant One-Time Workflow Authorization:</strong> Allow JobPilot AI to analyze,
            prepare, and automatically submit eligible applications through authorized integrations
            without asking for per-application approval.
          </span>
        </label>
      </div>
    </form>
  );
}
