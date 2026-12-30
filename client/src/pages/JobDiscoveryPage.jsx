import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { safeExternalHref } from '../utils/urlUtils.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ExternalLink, Loader2, Plus, Radar, Search, Sparkles } from 'lucide-react';

const QUICK_CHIPS = [
  { label: 'Latest Jobs', filters: {} },
  { label: 'Fresher Jobs', filters: { experienceMax: '1' } },
  { label: 'Internship', filters: { employmentType: 'Internship' } },
  { label: 'Java Developer', filters: { role: 'Java Developer' } },
  { label: 'Full Stack Developer', filters: { role: 'Full Stack Developer' } },
  { label: 'Frontend Developer', filters: { role: 'Frontend Developer' } },
  { label: 'Backend Developer', filters: { role: 'Backend Developer' } },
  { label: 'Python Developer', filters: { role: 'Python Developer' } },
  { label: 'Data Analyst', filters: { role: 'Data Analyst' } },
  { label: 'Software Engineer', filters: { role: 'Software Engineer' } },
  { label: 'Graduate Engineer Trainee', filters: { role: 'Graduate Engineer Trainee' } },
  { label: 'Associate Software Engineer', filters: { role: 'Associate Software Engineer' } },
  { label: 'Remote Jobs', filters: { workMode: 'Remote' } },
  { label: 'Work From Office', filters: { workMode: 'Work From Office' } },
  { label: 'Hybrid Jobs', filters: { workMode: 'Hybrid' } },
];

const INITIAL_IMPORT_FORM = {
  title: '',
  company: '',
  location: 'Hyderabad',
  originalUrl: '',
  sourceType: 'manual_linkedin_import',
  workMode: 'Hybrid',
  employmentType: 'Full-time',
  experienceMin: 0,
  experienceMax: 2,
  description: '',
  submissionMethod: 'none',
  atsEndpointUrl: '',
  adapterName: '',
};

export function JobDiscoveryPage() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeChip, setActiveChip] = useState('Latest Jobs');
  const [totalInDb, setTotalInDb] = useState(0);
  const [filters, setFilters] = useState({
    search: '',
    location: '',
    skill: '',
    workMode: '',
    employmentType: '',
    experienceMax: '',
    minSalary: '',
    postedDays: '',
    eligibility: '',
    role: '',
    sort: 'newest',
  });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const dialogRef = useRef(null);
  const [importForm, setImportForm] = useState(INITIAL_IMPORT_FORM);
  const [finderBusy, setFinderBusy] = useState(false);
  const [finderResult, setFinderResult] = useState(null);
  const [finderForm, setFinderForm] = useState({
    role: '',
    location: '',
    postedWithinHours: 24,
    companyBoardsText: '',
    enqueueForApply: false,
    channels: {
      remotive: true,
      arbeitnow: true,
      linkedin_public: true,
      naukri: false,
      rss_and_apis: true,
    },
  });

  const loadJobs = async (overrideFilters = filters) => {
    setLoading(true);
    try {
      const params = {};
      Object.entries(overrideFilters).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) params[k] = v;
      });
      const { data } = await api.get('/jobs', { params });
      setJobs(data.jobs || []);
      setTotalInDb(Number(data.totalInDb ?? data.total ?? (data.jobs || []).length));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load jobs'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (importOpen && !dialog.open) dialog.showModal();
    else if (!importOpen && dialog.open) dialog.close();
  }, [importOpen]);

  const applyChip = (chip) => {
    setActiveChip(chip.label);
    const next = {
      search: '',
      location: '',
      skill: '',
      workMode: '',
      employmentType: '',
      experienceMax: '',
      minSalary: '',
      postedDays: '',
      eligibility: '',
      role: '',
      sort: 'newest',
      ...chip.filters,
    };
    setFilters(next);
    loadJobs(next);
  };

  const handleAnalyzeAll = async () => {
    setMsg('');
    setError('');
    try {
      const { data } = await api.post('/jobs/analyze', {});
      setMsg(`AI matching completed for ${data.analyzedCount} job(s).`);
      await loadJobs();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleRunJobFinder = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    setFinderResult(null);
    setFinderBusy(true);
    try {
      const selectedChannels = Object.entries(finderForm.channels)
        .filter(([, checked]) => checked)
        .map(([ch]) => ch);
      const companyBoards = finderForm.companyBoardsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (companyBoards.length > 0 && !selectedChannels.includes('company_boards')) {
        selectedChannels.push('company_boards');
      }

      const { data } = await api.post('/agent/find-jobs', {
        ...(finderForm.role.trim() ? { role: finderForm.role.trim() } : {}),
        ...(finderForm.location.trim() ? { location: finderForm.location.trim() } : {}),
        postedWithinHours: Number(finderForm.postedWithinHours),
        channels: selectedChannels.length > 0 ? selectedChannels : undefined,
        companyBoards,
        enqueueForApply: finderForm.enqueueForApply,
      });
      setFinderResult(data);
      setMsg(
        `Job Finder discovered ${data.discoveredCount} fresh job(s): ${data.newlyImportedCount} new, ${data.eligibleCount} eligible match(es)${data.queuedForApplyCount ? `, ${data.queuedForApplyCount} queued for auto-apply` : ''}.`
      );
      await loadJobs();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Job Finder run failed'));
    } finally {
      setFinderBusy(false);
    }
  };

  const openImportDialog = () => {
    setError('');
    setImportOpen(true);
  };

  const closeImportDialog = () => {
    setError('');
    setImportOpen(false);
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');

    const trimmedEndpoint = importForm.atsEndpointUrl.trim();
    const trimmedAdapter = importForm.adapterName.trim();

    if (importForm.submissionMethod !== 'none' && !trimmedEndpoint) {
      setError(
        'Please provide an Authorized ATS API Endpoint URL or select "Manual Submission Only".'
      );
      return;
    }

    if (trimmedEndpoint) {
      try {
        const parsedUrl = new URL(trimmedEndpoint);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          setError('Authorized ATS API Endpoint URL must start with http:// or https://');
          return;
        }
      } catch {
        setError('Authorized ATS API Endpoint URL must be a valid http:// or https:// URL.');
        return;
      }
    }

    const { submissionMethod, atsEndpointUrl: _url, adapterName: _adapter, ...jobFields } =
      importForm;

    const submissionSupport = trimmedEndpoint
      ? {
          supported: true,
          method:
            submissionMethod === 'authorized_partner_api'
              ? 'authorized_partner_api'
              : 'employer_ats_api',
          endpointUrl: trimmedEndpoint,
          adapterName: trimmedAdapter,
        }
      : {
          supported: false,
          method: 'none',
          endpointUrl: '',
          adapterName: '',
        };

    try {
      const { data } = await api.post('/jobs/import', {
        ...jobFields,
        experienceMin: Number(jobFields.experienceMin),
        experienceMax: Number(jobFields.experienceMax),
        submissionSupport,
      });
      setImportOpen(false);
      setImportForm(INITIAL_IMPORT_FORM);
      setMsg(
        data.duplicate
          ? 'Duplicate job detected — skipped creating duplicate record.'
          : `Imported "${data.job.title}" at ${data.job.company} and queued for AI analysis.`
      );
      await loadJobs();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AI Job Discovery</h1>
          <p className="text-sm text-[#E2E8E5]">
            Filter discovered opportunities by role, skills, work mode, experience, and AI eligibility.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleAnalyzeAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
          >
            <Sparkles className="h-4 w-4 text-[#8ef0d6]" /> Re-run AI Matching
          </button>
          <button
            type="button"
            onClick={openImportDialog}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" /> Manual / LinkedIn Import
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-3 text-sm text-emerald-100">
          {msg}
        </div>
      )}
      {error && !importOpen && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* Job Finder Agent Panel */}
      <form
        onSubmit={handleRunJobFinder}
        data-testid="job-finder-panel"
        className="glass-card rounded-3xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2 text-white">
              <Radar className="h-4 w-4 text-[#8ef0d6]" />
              Job Finder Agent (Multi-Channel Live Search)
            </h2>
            <p className="text-xs text-[#E2E8E5]">
              Searches public remote/tech APIs, LinkedIn public 24h listings, company ATS boards, and connected sources, then scores every role against your resume.
            </p>
          </div>
          <button
            type="submit"
            disabled={finderBusy}
            data-testid="run-job-finder-btn"
            className="inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold text-[#0B1F1A] shadow-md transition hover:scale-[1.01] disabled:opacity-60"
            style={{ background: 'var(--grad)' }}
          >
            {finderBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
            {finderBusy ? 'Finding Jobs...' : 'Find Live Jobs Now'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input
            aria-label="Job Finder role or keywords"
            placeholder="Role / Keywords (uses Agent Preferences if empty)"
            value={finderForm.role}
            onChange={(e) => setFinderForm({ ...finderForm, role: e.target.value })}
            data-testid="finder-role-input"
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
          />
          <input
            aria-label="Job Finder location"
            placeholder="Location (e.g. Hyderabad, Remote)"
            value={finderForm.location}
            onChange={(e) => setFinderForm({ ...finderForm, location: e.target.value })}
            data-testid="finder-location-input"
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
          />
          <select
            aria-label="Job Finder Freshness"
            value={finderForm.postedWithinHours}
            onChange={(e) =>
              setFinderForm({ ...finderForm, postedWithinHours: Number(e.target.value) })
            }
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white"
          >
            <option value={24} className="text-slate-900">Last 24 Hours</option>
            <option value={72} className="text-slate-900">Last 3 Days</option>
            <option value={168} className="text-slate-900">Last 7 Days</option>
            <option value={0} className="text-slate-900">Any Time</option>
          </select>
          <input
            aria-label="Company ATS boards"
            placeholder="Company Boards (e.g. greenhouse:stripe, lever:figma)"
            value={finderForm.companyBoardsText}
            onChange={(e) => setFinderForm({ ...finderForm, companyBoardsText: e.target.value })}
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-white">
          <div className="flex flex-wrap items-center gap-3">
            {[
              ['remotive', 'Remotive API'],
              ['arbeitnow', 'Arbeitnow API'],
              ['linkedin_public', 'LinkedIn 24h Search'],
              ['naukri', 'Naukri (Connected Session)'],
              ['rss_and_apis', 'Saved RSS / API Sources'],
            ].map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(finderForm.channels[key])}
                  onChange={(e) =>
                    setFinderForm({
                      ...finderForm,
                      channels: { ...finderForm.channels, [key]: e.target.checked },
                    })
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#e3fbb0] font-medium">
            <input
              type="checkbox"
              checked={finderForm.enqueueForApply}
              onChange={(e) =>
                setFinderForm({ ...finderForm, enqueueForApply: e.target.checked })
              }
            />
            <span>Auto-Queue Eligible Matches to Auto-Apply Agent</span>
          </label>
        </div>

        {finderResult?.channelStats && finderResult.channelStats.length > 0 && (
          <div
            data-testid="job-finder-channel-stats"
            className="flex flex-wrap gap-2 pt-2 border-t border-white/15"
          >
            {finderResult.channelStats.map((st) => (
              <span
                key={st.channel}
                className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                  st.status === 'ok'
                    ? 'bg-[#8ef0d6]/12 border-[#8ef0d6]/30 text-[#e3fbb0]'
                    : 'bg-rose-500/15 border-rose-400/35 text-rose-100'
                }`}
              >
                <strong>{st.channel}:</strong>{' '}
                {st.status === 'ok' ? `${st.found} found` : st.error}
              </span>
            ))}
          </div>
        )}
      </form>

      {/* Quick Filter Chips */}
      <div className="flex flex-wrap gap-2">
        {QUICK_CHIPS.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => applyChip(c)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
              activeChip === c.label
                ? 'bg-blue-600 text-white border-[#8ef0d6]'
                : 'glass-card text-white hover:border-white/35'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Detailed Filter Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadJobs();
        }}
        className="glass-card rounded-3xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
      >
        <div className="sm:col-span-2">
          <label htmlFor="jobs-filter-search" className="block text-[11px] font-medium mb-1 text-white">
            Keyword / Company
          </label>
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-2.5 text-[#E2E8E5]" />
            <input
              id="jobs-filter-search"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              placeholder="Search title, company, skill..."
              className="w-full rounded-xl border border-white/25 bg-black/35 pl-9 pr-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
          </div>
        </div>
        <div>
          <label htmlFor="jobs-filter-location" className="block text-[11px] font-medium mb-1">
            Location
          </label>
          <input
            id="jobs-filter-location"
            value={filters.location}
            onChange={(e) => setFilters({ ...filters, location: e.target.value })}
            placeholder="Hyderabad, Remote..."
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="jobs-filter-skill" className="block text-[11px] font-medium mb-1">
            Skill
          </label>
          <input
            id="jobs-filter-skill"
            value={filters.skill}
            onChange={(e) => setFilters({ ...filters, skill: e.target.value })}
            placeholder="Java, React..."
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="jobs-filter-min-salary" className="block text-[11px] font-medium mb-1">
            Min Salary (Annual)
          </label>
          <input
            id="jobs-filter-min-salary"
            type="number"
            min={0}
            value={filters.minSalary}
            onChange={(e) => setFilters({ ...filters, minSalary: e.target.value })}
            placeholder="e.g. 500000"
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="jobs-filter-max-exp" className="block text-[11px] font-medium mb-1">
            Max Experience (Yrs)
          </label>
          <input
            id="jobs-filter-max-exp"
            type="number"
            min={0}
            value={filters.experienceMax}
            onChange={(e) => setFilters({ ...filters, experienceMax: e.target.value })}
            placeholder="e.g. 2"
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <div>
          <label htmlFor="jobs-filter-posted" className="block text-[11px] font-medium mb-1">
            Date Posted
          </label>
          <select
            id="jobs-filter-posted"
            value={filters.postedDays}
            onChange={(e) => setFilters({ ...filters, postedDays: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value="" className="text-slate-900">Any Time</option>
            <option value="1" className="text-slate-900">Last 24 Hours</option>
            <option value="7" className="text-slate-900">Last 7 Days</option>
            <option value="30" className="text-slate-900">Last 30 Days</option>
          </select>
        </div>
        <div>
          <label htmlFor="jobs-filter-sort" className="block text-[11px] font-medium mb-1">
            Sort By
          </label>
          <select
            id="jobs-filter-sort"
            data-testid="jobs-sort-select"
            value={filters.sort}
            onChange={(e) => {
              const next = { ...filters, sort: e.target.value };
              setFilters(next);
              loadJobs(next);
            }}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value="newest" className="text-slate-900">Newest First</option>
            <option value="match" className="text-slate-900">Best Match Score</option>
            <option value="salary" className="text-slate-900">Highest Salary</option>
            <option value="company" className="text-slate-900">Company A–Z</option>
          </select>
        </div>
        <div className="flex gap-2 items-end">
          <div className="flex-1">
            <label htmlFor="jobs-filter-eligibility" className="block text-[11px] font-medium mb-1">
              Eligibility
            </label>
            <select
              id="jobs-filter-eligibility"
              value={filters.eligibility}
              onChange={(e) => setFilters({ ...filters, eligibility: e.target.value })}
              className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            >
              <option value="" className="text-slate-900">All</option>
              <option value="Eligible" className="text-slate-900">Eligible</option>
              <option value="Not Eligible" className="text-slate-900">Not Eligible</option>
              <option value="Needs Review" className="text-slate-900">Needs Review</option>
            </select>
          </div>
          <button
            type="submit"
            className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-semibold text-white shrink-0"
          >
            Apply Filters
          </button>
        </div>
      </form>

      {totalInDb > jobs.length && (
        <div className="text-xs text-[#E2E8E5] px-1">
          Showing {jobs.length} of {totalInDb} matching jobs. Narrow filters to view specific postings.
        </div>
      )}

      {/* Jobs List */}
      <div className="space-y-3">
        {loading ? (
          <div className="glass-card rounded-2xl p-6 text-sm text-white">Loading discovered jobs...</div>
        ) : jobs.length === 0 ? (
          <div className="glass-card rounded-2xl p-6 text-sm text-[#E2E8E5]">
            No matching jobs found. Adjust filters or import jobs from Demo Center / Job Sources.
          </div>
        ) : (
          jobs.map((job) => (
            <div
              key={job._id}
              className="glass-card rounded-3xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/jobs/${job._id}`}
                    className="text-base font-bold text-white hover:text-[#8ef0d6] transition"
                  >
                    {job.title}
                  </Link>
                  {job.match && (
                    <span className="rounded-full bg-[#8ef0d6]/18 border border-[#8ef0d6]/30 px-2.5 py-0.5 text-xs font-bold text-[#e3fbb0]">
                      {job.match.overallScore}% Match
                    </span>
                  )}
                  {job.match && <StatusBadge status={job.match.eligibilityStatus} size="xs" />}
                  {job.application && <StatusBadge status={job.application.status} size="xs" />}
                  {job.isDemo && (
                    <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-100">
                      DEMO
                    </span>
                  )}
                </div>

                <div className="text-xs text-[#E2E8E5]">
                  {job.company} • {job.location} • {job.workMode} • {job.employmentType} •{' '}
                  {job.experienceText} • {job.salaryText}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(job.requiredSkills || []).slice(0, 6).map((sk) => (
                    <span
                      key={sk}
                      className="rounded-md bg-black/35 border border-white/15 px-2 py-0.5 text-[11px] text-white"
                    >
                      {sk}
                    </span>
                  ))}
                  <span className="text-[11px] text-[#E2E8E5] ml-1">
                    {job.submissionSupport?.supported
                      ? '• Authorized Auto-Apply Supported'
                      : '• Manual Submission Required'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  to={`/jobs/${job._id}/match`}
                  className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
                >
                  Match Analysis
                </Link>
                <Link
                  to={`/applications/prepare/${job._id}`}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  Prepare App
                </Link>
                <a
                  href={safeExternalHref(job.originalUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 p-1.5 text-white"
                  aria-label="Original Job URL"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Native Accessible <dialog> for Manual LinkedIn / Job Import */}
      <dialog
        ref={dialogRef}
        aria-labelledby="import-job-title"
        onCancel={(e) => {
          e.preventDefault();
          closeImportDialog();
        }}
        className="w-full max-w-xl rounded-3xl p-6 shadow-2xl"
      >
        <h1 id="import-job-title" className="text-lg font-bold text-white">
          Manual Job / LinkedIn URL Import
        </h1>
        <p className="mt-1 text-xs text-[#E2E8E5]">
          Paste job details directly or upload a saved notification (.txt/.json/.eml). JobPilot AI never scrapes LinkedIn pages or requests LinkedIn passwords.
        </p>
        {error && <p className="mt-2 text-xs text-rose-200">{error}</p>}
        <form onSubmit={handleImportSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="import-notification-file" className="block text-[11px] font-medium mb-1 text-white">
              Upload Supported Job Notification File (Optional)
            </label>
            <input
              id="import-notification-file"
              type="file"
              accept=".txt,.json,.eml"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                try {
                  const parsed = JSON.parse(text);
                  const hasSupport = Boolean(parsed && typeof parsed.submissionSupport === 'object' && parsed.submissionSupport !== null);
                  const parsedSupport = parsed.submissionSupport || {};
                  const parsedEndpoint = String(parsedSupport.endpointUrl || '').trim();
                  const parsedMethod =
                    parsedSupport.supported === false || parsedSupport.method === 'none'
                      ? 'none'
                      : parsedSupport.method && parsedSupport.method !== 'none'
                        ? parsedSupport.method
                        : parsedEndpoint
                          ? 'employer_ats_api'
                          : 'none';

                  setError('');
                  setImportForm((prev) => ({
                    ...prev,
                    title: parsed.title || prev.title,
                    company: parsed.company || prev.company,
                    location: parsed.location || prev.location,
                    originalUrl: parsed.originalUrl || parsed.url || prev.originalUrl,
                    description: parsed.description || prev.description,
                    ...(hasSupport
                      ? {
                          submissionMethod: parsedMethod,
                          atsEndpointUrl: parsedMethod === 'none' ? '' : parsedEndpoint,
                          adapterName:
                            parsedMethod === 'none' ? '' : String(parsedSupport.adapterName || ''),
                        }
                      : {}),
                  }));
                } catch {
                  const getField = (rx) => (text.match(rx)?.[1] || '').trim();
                  setImportForm((prev) => ({
                    ...prev,
                    title: getField(/(?:Job Title|Title)\s*:\s*(.+)/i) || prev.title,
                    company: getField(/Company\s*:\s*(.+)/i) || prev.company,
                    location: getField(/Location\s*:\s*(.+)/i) || prev.location,
                    originalUrl: getField(/(?:URL|Link|Apply)\s*:\s*(https?:\/\/\S+)/i) || prev.originalUrl,
                    description: text.slice(0, 3000),
                  }));
                }
              }}
              className="w-full text-xs text-white file:mr-3 file:rounded-xl file:border-0 file:bg-[#8ef0d6] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#0B1F1A]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              autoFocus
              aria-label="Job Title"
              placeholder="Job Title (e.g. Junior Java Developer)"
              value={importForm.title}
              onChange={(e) => setImportForm({ ...importForm, title: e.target.value })}
              className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
            <input
              required
              aria-label="Company Name"
              placeholder="Company Name"
              value={importForm.company}
              onChange={(e) => setImportForm({ ...importForm, company: e.target.value })}
              className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
            <input
              aria-label="Job Location"
              placeholder="Location"
              value={importForm.location}
              onChange={(e) => setImportForm({ ...importForm, location: e.target.value })}
              className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
            <input
              required
              aria-label="Original Job or LinkedIn URL"
              placeholder="Original Job / LinkedIn URL"
              value={importForm.originalUrl}
              onChange={(e) => setImportForm({ ...importForm, originalUrl: e.target.value })}
              className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
            />
          </div>
          <textarea
            required
            aria-label="Job description and requirements"
            rows={4}
            placeholder="Paste full job description and requirements..."
            value={importForm.description}
            onChange={(e) => setImportForm({ ...importForm, description: e.target.value })}
            className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />

          <div className="rounded-2xl border border-white/20 p-3.5 space-y-2.5 bg-black/30">
            <div>
              <div className="text-xs font-semibold text-white">
                Authorized Employer / Partner ATS API (Optional)
              </div>
              <p className="text-[11px] text-[#E2E8E5]">
                Leave blank for LinkedIn or external links (moves safely to Needs Manual Submission).
                Enter an authorized ATS endpoint only if the employer/partner supports API auto-apply.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="import-submission-method"
                  className="block text-[11px] font-medium mb-1"
                >
                  Submission Method
                </label>
                <select
                  id="import-submission-method"
                  value={importForm.submissionMethod}
                  onChange={(e) => {
                    const nextMethod = e.target.value;
                    setError('');
                    setImportForm((prev) => ({
                      ...prev,
                      submissionMethod: nextMethod,
                      ...(nextMethod === 'none' ? { atsEndpointUrl: '', adapterName: '' } : {}),
                    }));
                  }}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
                >
                  <option value="none" className="text-slate-900">
                    None — Manual Submission Only
                  </option>
                  <option value="employer_ats_api" className="text-slate-900">
                    Authorized Employer ATS API
                  </option>
                  <option value="authorized_partner_api" className="text-slate-900">
                    Authorized Partner API
                  </option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="import-ats-adapter"
                  className="block text-[11px] font-medium mb-1"
                >
                  ATS Adapter Name (Optional)
                </label>
                <input
                  id="import-ats-adapter"
                  placeholder="e.g. Greenhouse, Lever, Employer ATS"
                  value={importForm.adapterName}
                  onChange={(e) =>
                    setImportForm({ ...importForm, adapterName: e.target.value })
                  }
                  disabled={importForm.submissionMethod === 'none' && !importForm.atsEndpointUrl}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1] disabled:opacity-50"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="import-ats-endpoint"
                className="block text-[11px] font-medium mb-1"
              >
                Authorized ATS API Endpoint URL (Optional)
              </label>
              <input
                id="import-ats-endpoint"
                type="url"
                placeholder="https://ats.company.com/api/applications"
                value={importForm.atsEndpointUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setError('');
                  setImportForm((prev) => ({
                    ...prev,
                    atsEndpointUrl: val,
                    submissionMethod:
                      val.trim() && prev.submissionMethod === 'none'
                        ? 'employer_ats_api'
                        : prev.submissionMethod,
                  }));
                }}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-[#CBD5D1]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeImportDialog}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white"
            >
              Import & Analyze
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
