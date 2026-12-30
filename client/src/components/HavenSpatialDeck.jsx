import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Award,
  Bookmark,
  Bot,
  Briefcase,
  CalendarCheck2,
  Check,
  Compass,
  Copy,
  Edit3,
  FileCheck2,
  Heart,
  Link2,
  MapPin,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Power,
  Send,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  INTERVIEW_PREP_PROMPTS,
  JOB_TRACKER_TABS,
  SAMPLE_TRACKER_JOBS,
  useSpatial,
} from '../context/SpatialContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api, getApiErrorMessage } from '../services/api.js';
import { deriveJobFromUrl, safeExternalHref } from '../utils/urlUtils.js';
import { LOCAL_LOGIN_URL, isStaticPreviewHost } from '../utils/envUtils.js';

function buildRoleCoverLetter(job, candidateName = '') {
  const nameLine = candidateName.trim() || 'Candidate';
  const title = job?.title || 'the open role';
  const company = job?.company || 'your team';
  return `Dear Hiring Team at ${company},

I am writing to express my interest in the ${title} position at ${company}. I have prepared my resume and application details through JobPilot AI and would welcome the opportunity to discuss how my background aligns with this role.

Best regards,
${nameLine}`;
}

const TAB_ITEMS = [
  { id: 'favorites', label: 'Favorites', icon: Heart },
  { id: 'applied', label: 'Applied', icon: Send },
  { id: 'interviews', label: 'Interviews', icon: CalendarCheck2 },
  { id: 'offers', label: 'Offers', icon: Award },
  { id: 'saved', label: 'Saved Jobs', icon: Bookmark },
];

export function JobPilotSpatialDeck({
  mode = 'dashboard',
  agentStatus = 'Idle',
  dailyCount = 0,
  dailyLimit = 10,
  matchThreshold = 75,
  isAutonomousOn,
  onToggleAutonomous,
  dialBusy = false,
  interviewsCount = 0,
  onRefreshSummary,
}) {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const staticPreview = isStaticPreviewHost();
  const {
    activeTab,
    wiping,
    dipKey,
    switchTab,
    brightness,
    setBrightness,
    lightsOn,
    toggleLights,
    matchThresholdByTab,
    updateMatchScore,
    autoApplyActive,
    toggleAutoApply,
    resumeOptimizerActive,
    toggleResumeOptimizer,
    autoApplyBotRunning,
    toggleAutoApplyBot,
    feedExpanded,
    setFeedExpanded,
    coverLetterText,
    setCoverLetterText,
    prepIndex,
    isPrepPlaying,
    setIsPrepPlaying,
    prepProgress,
    selectPrepPrompt,
    favoriteIds,
    savedIds,
    toggleFavoriteJob,
    toggleSavedJob,
    showHavenToast,
  } = useSpatial();

  const tabMeta = JOB_TRACKER_TABS[activeTab];
  const dialValue = matchThresholdByTab[activeTab] ?? 92;
  const isDialOn = mode === 'dashboard' && typeof isAutonomousOn === 'boolean' ? isAutonomousOn : autoApplyActive;
  const botRunningDisplay =
    mode === 'dashboard'
      ? isAutonomousOn
        ? 'Running'
        : agentStatus || 'Idle'
      : autoApplyBotRunning
        ? 'Running'
        : 'Idle';

  const currentPrep = INTERVIEW_PREP_PROMPTS[prepIndex];

  // Live jobs & profile completeness when authenticated
  const [liveJobs, setLiveJobs] = useState([]);
  const [profileCompleteness, setProfileCompleteness] = useState(0);

  const fetchDeckData = useCallback(
    async (signal) => {
      if (!isAuthenticated || !localStorage.getItem('jobpilot_token')) {
        setLiveJobs([]);
        setProfileCompleteness(0);
        return;
      }
      try {
        const config = signal ? { signal } : undefined;
        const [jobsRes, profileRes] = await Promise.all([
          api.get('/jobs', config).catch(() => ({ data: { jobs: [] } })),
          api.get('/profile', config).catch(() => ({ data: { profile: null } })),
        ]);
        if (signal?.aborted) return;
        setLiveJobs(jobsRes.data?.jobs || []);
        setProfileCompleteness(profileRes.data?.profile?.completenessScore || 0);
      } catch {
        // fallback cleanly to sample jobs
      }
    },
    [isAuthenticated]
  );

  useEffect(() => {
    const ac = new AbortController();
    fetchDeckData(ac.signal);
    return () => ac.abort();
  }, [fetchDeckData]);

  const effectiveProfileStrength = profileCompleteness > 0 ? profileCompleteness : 82;
  const effectiveInterviewsCount = interviewsCount > 0 ? interviewsCount : 3;

  // Build job list for active tab
  const feedJobs = useMemo(() => {
    const normalizedLive = liveJobs.map((j) => {
      const score = j.match?.overallScore ?? 85;
      const appStatus = j.application?.status || 'New';
      const salary =
        j.salaryText ||
        (j.salaryMin && j.salaryMax
          ? `₹${Math.round(j.salaryMin / 100000)}L – ₹${Math.round(j.salaryMax / 100000)}L`
          : 'Competitive');
      return {
        id: String(j._id),
        _id: j._id,
        isLive: true,
        title: j.title,
        company: j.company,
        location: j.location || j.workMode || 'Remote',
        salary,
        matchScore: score,
        url: j.originalUrl,
        status: appStatus,
      };
    });

    if (normalizedLive.length > 0) {
      let filtered = [];
      if (activeTab === 'favorites') {
        filtered = normalizedLive
          .filter((j) => favoriteIds.has(j.id) || j.matchScore >= 70)
          .sort((a, b) => b.matchScore - a.matchScore);
      } else if (activeTab === 'applied') {
        filtered = normalizedLive.filter((j) =>
          ['Submitted', 'Ready for Submission', 'Preparing', 'Needs Manual Submission'].includes(
            j.status
          )
        );
      } else if (activeTab === 'interviews') {
        filtered = normalizedLive.filter((j) => j.status === 'Interview');
      } else if (activeTab === 'offers') {
        filtered = normalizedLive.filter((j) => j.status === 'Offer Received');
      } else if (activeTab === 'saved') {
        filtered = normalizedLive.filter((j) => savedIds.has(j.id) || j.status === 'New');
      }
      if (filtered.length > 0) return filtered.slice(0, feedExpanded ? 10 : 4);
    }

    if (activeTab === 'favorites') {
      return SAMPLE_TRACKER_JOBS.filter((j) => favoriteIds.has(j.id)).slice(0, feedExpanded ? 6 : 3);
    }
    if (activeTab === 'saved') {
      return SAMPLE_TRACKER_JOBS.filter((j) => savedIds.has(j.id)).slice(0, feedExpanded ? 6 : 3);
    }

    const fallback = SAMPLE_TRACKER_JOBS.filter((j) => j.tabBuckets.includes(activeTab));
    return (fallback.length > 0 ? fallback : SAMPLE_TRACKER_JOBS).slice(0, feedExpanded ? 6 : 3);
  }, [activeTab, favoriteIds, feedExpanded, liveJobs, savedIds]);

  // Spring-animated indicator measurement for top pill tab bar
  const tabBarRef = useRef(null);
  const tabRefs = useRef({});
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0, opacity: 0 });

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const btn = tabRefs.current[activeTab];
      if (!btn) return;
      setIndicatorStyle({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        opacity: 1,
      });
    };
    updateIndicator();
    const ro = new ResizeObserver(updateIndicator);
    if (tabBarRef.current) ro.observe(tabBarRef.current);
    window.addEventListener('resize', updateIndicator);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateIndicator);
    };
  }, [activeTab]);

  // Escape key docks expanded job feed
  useEffect(() => {
    if (!feedExpanded) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setFeedExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [feedExpanded, setFeedExpanded]);

  // Card dip choreography without unmounting the deck
  const [isDipping, setIsDipping] = useState(false);
  useEffect(() => {
    if (dipKey === 0) return undefined;
    setIsDipping(true);
    const id = setTimeout(() => setIsDipping(false), 520);
    return () => clearTimeout(id);
  }, [dipKey]);

  // 270-degree SVG dial math (-135 deg to +135 deg), range 50%..100%
  const DIAL_MIN = 50;
  const DIAL_MAX = 100;
  const dialRatio = Math.max(0, Math.min(1, (dialValue - DIAL_MIN) / (DIAL_MAX - DIAL_MIN)));
  const START_DEG = -135;
  const END_DEG = 135;
  const CURRENT_DEG = START_DEG + dialRatio * 270;

  const dialSvgRef = useRef(null);
  const draggingRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const latestDialValRef = useRef(dialValue);
  latestDialValRef.current = dialValue;
  const lastDegRef = useRef(CURRENT_DEG);
  if (!isDragging) {
    lastDegRef.current = CURRENT_DEG;
  }

  const applyPointerToDial = (clientX, clientY) => {
    const svg = dialSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let deg = (Math.atan2(clientX - cx, -(clientY - cy)) * 180) / Math.PI;
    if (deg < -135 || deg > 135) {
      deg = lastDegRef.current < 0 ? -135 : 135;
    } else {
      lastDegRef.current = deg;
    }
    const pct = (deg + 135) / 270;
    const nextVal = Math.round(DIAL_MIN + pct * (DIAL_MAX - DIAL_MIN));
    latestDialValRef.current = nextVal;
    updateMatchScore(activeTab, nextVal);
  };

  const handleDialPointerDown = (e) => {
    if (e.target.closest('[data-dial-power]')) return;
    draggingRef.current = true;
    setIsDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    applyPointerToDial(e.clientX, e.clientY);
  };

  const handleDialPointerMove = (e) => {
    if (!draggingRef.current) return;
    applyPointerToDial(e.clientX, e.clientY);
  };

  const handleDialPointerUp = (e) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    showHavenToast(`Match Score set to ${latestDialValRef.current}%`);
  };

  const R = 86;
  const CX = 110;
  const CY = 110;

  const polarToXY = (deg, radius = R) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: CX + radius * Math.cos(rad),
      y: CY + radius * Math.sin(rad),
    };
  };

  const describeArc = (startAngle, endAngle, radius = R) => {
    if (Math.abs(endAngle - startAngle) < 0.5) return '';
    const start = polarToXY(startAngle, radius);
    const end = polarToXY(endAngle, radius);
    const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };

  const trackPath = describeArc(START_DEG, END_DEG);
  const activeDashOffset = isDialOn ? 270 - dialRatio * 270 : 270;

  const ticks = Array.from({ length: 31 }, (_, i) => {
    const tDeg = START_DEG + (i / 30) * 270;
    const isLit = isDialOn && tDeg <= CURRENT_DEG + 0.5;
    const inner = polarToXY(tDeg, R - 13);
    const outer = polarToXY(tDeg, R - 6);
    return { i, inner, outer, isLit };
  });

  // Cover letter editing state
  const [isEditingLetter, setIsEditingLetter] = useState(false);
  const [letterDraft, setLetterDraft] = useState(coverLetterText);
  const [copiedLetter, setCopiedLetter] = useState(false);

  useEffect(() => {
    if (!isEditingLetter) setLetterDraft(coverLetterText);
  }, [coverLetterText, isEditingLetter]);

  const handleSaveCoverLetter = () => {
    const trimmed = letterDraft.trim() || coverLetterText;
    setCoverLetterText(trimmed);
    setFormCoverLetter(trimmed);
    setCoverLetterCustomized(true);
    setIsEditingLetter(false);
    showHavenToast('Cover letter updated');
  };

  const handleCopyCoverLetter = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(coverLetterText);
      }
    } catch {
      // ignore clipboard permission errors in restricted contexts
    }
    setCopiedLetter(true);
    showHavenToast('Cover letter copied to clipboard');
    setTimeout(() => setCopiedLetter(false), 2000);
  };

  // Quick Application Form state
  const formRef = useRef(null);
  const nameInputRef = useRef(null);
  const emailInputRef = useRef(null);
  const jobLinkInputRef = useRef(null);
  const resumeInputRef = useRef(null);
  const agentPickIdxRef = useRef(0);
  const selectedAgentJobRef = useRef(null);
  const [formName, setFormName] = useState(user?.name || '');
  const [formEmail, setFormEmail] = useState(user?.email || '');
  const [formJobLink, setFormJobLink] = useState('');
  const [formResumeFile, setFormResumeFile] = useState(null);
  const [formCoverLetter, setFormCoverLetter] = useState(coverLetterText);
  const [coverLetterCustomized, setCoverLetterCustomized] = useState(false);
  const [autoQueueAfterPrep, setAutoQueueAfterPrep] = useState(Boolean(isAutonomousOn));
  const [formBusy, setFormBusy] = useState(false);
  const [formErrors, setFormErrors] = useState({ name: false, email: false, jobLink: false });
  const [formStatus, setFormStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    if (mode === 'dashboard' && typeof isAutonomousOn === 'boolean') {
      setAutoQueueAfterPrep(isAutonomousOn);
    }
  }, [isAutonomousOn, mode]);

  useEffect(() => {
    if (user?.name && !formName) setFormName(user.name);
    if (user?.email && !formEmail) setFormEmail(user.email);
  }, [user?.email, user?.name, formEmail, formName]);

  // Keep auto-generated role cover letter signature synced when user types/autofills Full Name
  useEffect(() => {
    if (coverLetterCustomized || !selectedAgentJobRef.current) return;
    const expected = buildRoleCoverLetter(selectedAgentJobRef.current, formName || user?.name || '');
    setFormCoverLetter((prev) => (prev === expected ? prev : expected));
  }, [coverLetterCustomized, formName, user?.name]);

  const focusFirstMissingField = (errs) => {
    if (errs.name) nameInputRef.current?.focus({ preventScroll: true });
    else if (errs.email) emailInputRef.current?.focus({ preventScroll: true });
    else if (errs.jobLink) jobLinkInputRef.current?.focus({ preventScroll: true });
  };

  const applySelectedJobToForm = (job, { sourceLabel = 'Quick Application' } = {}) => {
    const safeUrl = safeExternalHref(job?.url || job?.originalUrl || '');
    const targetUrl = safeUrl !== '#' ? safeUrl : 'https://careers.jobpilot.example/apply';
    selectedAgentJobRef.current = job;
    setFormJobLink(targetUrl);
    if (user?.name && !formName.trim()) setFormName(user.name);
    if (user?.email && !formEmail.trim()) setFormEmail(user.email);
    if (!coverLetterCustomized) {
      setFormCoverLetter(buildRoleCoverLetter(job, formName || user?.name || ''));
    }
    setFormErrors({ name: false, email: false, jobLink: false });
    const missingName = !(formName.trim() || user?.name?.trim());
    const missingEmail = !(formEmail.trim() || user?.email?.trim());
    if (missingName || missingEmail) {
      const missingParts = [missingName ? 'Full Name' : '', missingEmail ? 'Email Address' : ''].filter(
        Boolean
      );
      setFormStatus({
        type: 'info',
        message: `${sourceLabel} filled apply link for ${job.title} at ${job.company}. Enter your ${missingParts.join(' and ')} to prepare the packet.`,
      });
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      focusFirstMissingField({ name: missingName, email: missingEmail, jobLink: false });
    } else {
      setFormStatus({
        type: 'info',
        message: `${sourceLabel} filled apply link for ${job.title} at ${job.company}. Ready to prepare & submit.`,
      });
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      jobLinkInputRef.current?.focus({ preventScroll: true });
    }
    showHavenToast(`${sourceLabel}: ${job.title} at ${job.company}`);
  };

  const handleAgentFillApplyLink = () => {
    if (isAuthenticated && liveJobs.length > 0) {
      const eligibleLive = liveJobs
        .filter((j) => {
          const safeUrl = safeExternalHref(j.originalUrl || '');
          if (safeUrl === '#') return false;
          if (/\/jobs\/search\/?/i.test(safeUrl)) return false;
          if (/\.example(\/|$)/i.test(safeUrl)) return false;
          const st = j.application?.status || '';
          if (['Submitted', 'Skipped', 'Interview', 'Rejected', 'Offer Received'].includes(st)) {
            return false;
          }
          if (/captcha|recaptcha|hcaptcha|no longer accepting/i.test(j.application?.skipReason || '')) {
            return false;
          }
          if (j.match?.eligibilityStatus === 'Not Eligible') return false;
          return true;
        })
        .sort((a, b) => (b.match?.overallScore ?? 0) - (a.match?.overallScore ?? 0));

      if (eligibleLive.length === 0) {
        setFormStatus({
          type: 'info',
          message:
            'No unapplied eligible direct job links are available yet. Run Find Live Jobs in Job Discovery or paste a job URL manually.',
        });
        showHavenToast('No unapplied eligible job links found');
        return;
      }

      const pick = eligibleLive[agentPickIdxRef.current % eligibleLive.length];
      agentPickIdxRef.current += 1;
      applySelectedJobToForm(
        {
          title: pick.title,
          company: pick.company,
          url: pick.originalUrl,
        },
        { sourceLabel: 'Agent' }
      );
      return;
    }

    const pool = (feedJobs.length > 0 ? feedJobs : SAMPLE_TRACKER_JOBS).filter(
      (j) => safeExternalHref(j.url || '') !== '#'
    );
    if (pool.length === 0) {
      setFormStatus({
        type: 'info',
        message: 'No sample jobs available to prefill. Paste any http(s) job link into Job Link.',
      });
      return;
    }
    const pick = pool[agentPickIdxRef.current % pool.length];
    agentPickIdxRef.current += 1;
    applySelectedJobToForm(pick, { sourceLabel: 'Agent (Demo Link)' });
  };

  const handleApplyJobFromFeed = (job) => {
    if (job.isLive && isAuthenticated) {
      setFormJobLink(job.url || 'https://careers.jobpilot.example/apply');
      showHavenToast(`Opening application prep for ${job.title}`);
      navigate(`/applications/prepare/${job._id}`);
      return;
    }
    applySelectedJobToForm(job, { sourceLabel: 'Quick Application' });
  };

  const handleQuickApplySubmit = async (e) => {
    e.preventDefault();
    setFormStatus({ type: '', message: '' });

    const nameTrim = formName.trim();
    const emailTrim = formEmail.trim();
    const linkTrim = formJobLink.trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim);
    const linkOk = safeExternalHref(linkTrim) !== '#';
    const nextErrors = {
      name: !nameTrim,
      email: !emailOk,
      jobLink: !linkOk,
    };

    if (nextErrors.name || nextErrors.email || nextErrors.jobLink) {
      setFormErrors(nextErrors);
      const missing = [
        nextErrors.name ? 'Full Name' : '',
        nextErrors.email ? (!emailTrim ? 'Email Address' : 'valid Email Address') : '',
        nextErrors.jobLink ? 'valid http(s) Job Link' : '',
      ].filter(Boolean);
      setFormStatus({
        type: 'error',
        message: `Please enter your name, email, and a valid job link to submit. (Missing/invalid: ${missing.join(', ')})`,
      });
      focusFirstMissingField(nextErrors);
      return;
    }
    setFormErrors({ name: false, email: false, jobLink: false });

    if (!isAuthenticated) {
      const resumeNote = formResumeFile
        ? ` Note: "${formResumeFile.name}" was selected locally only and not uploaded.`
        : '';
      setFormStatus({
        type: 'success',
        message: `Preview packet prepared for ${nameTrim} (${linkTrim}).${resumeNote} This static preview does not send real applications — run locally or sign in with a live backend to auto-apply.`,
      });
      showHavenToast('Preview packet ready — sign in locally to submit');
      return;
    }

    setFormBusy(true);
    try {
      if (formResumeFile) {
        const fd = new FormData();
        fd.append('resume', formResumeFile);
        fd.append('title', `${formName.trim()} Resume`);
        await api.post('/resumes/upload', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }

      const derived = deriveJobFromUrl(formJobLink.trim());
      const importRes = await api.post('/jobs/import', {
        title: derived.title,
        company: derived.company,
        originalUrl: formJobLink.trim(),
        description: `Application submitted via JobPilot AI Quick Application Form for ${derived.title} at ${derived.company}.`,
        sourceType: 'manual_import',
        enqueueForAgent: false,
      });

      const savedJob = importRes.data?.job;
      const jobId = savedJob?._id;
      const jobTitle = savedJob?.title || derived.title;
      const jobCompany = savedJob?.company || derived.company;
      let queuedMessage = '';
      if (jobId) {
        const prepRes = await api.post('/applications/prepare', { jobId });
        const appId = prepRes.data?.application?._id;
        if (appId && formCoverLetter.trim()) {
          await api.put(`/applications/${appId}/answers`, {
            coverLetter: formCoverLetter.trim(),
          });
        }
        const isPlaceholder = /\.example(\/|$)/i.test(formJobLink.trim());
        if (appId && autoQueueAfterPrep && !isPlaceholder) {
          try {
            const autoRes = await api.post(`/applications/${appId}/auto-apply`, {});
            queuedMessage = autoRes.data?.message || 'Queued for Auto-Apply Agent.';
          } catch (autoErr) {
            queuedMessage = `Packet saved, but auto-apply could not queue: ${getApiErrorMessage(autoErr)}`;
          }
        }
      }

      if (formResumeFile) {
        setFormResumeFile(null);
        if (resumeInputRef.current) resumeInputRef.current.value = '';
      }

      setFormStatus({
        type: 'success',
        message: queuedMessage
          ? `${jobTitle} at ${jobCompany}: ${queuedMessage}`
          : importRes.data?.duplicate
            ? `Existing job matched — updated application packet for ${jobTitle} at ${jobCompany}. Review & submit anytime in Application Tracker.`
            : `Application packet prepared for ${jobTitle} at ${jobCompany}. Review & submit anytime in Application Tracker.`,
      });
      showHavenToast(`Application prepared for ${jobTitle}`);
      await Promise.all([
        fetchDeckData(),
        onRefreshSummary ? onRefreshSummary() : Promise.resolve(),
      ]);
    } catch (err) {
      setFormStatus({
        type: 'error',
        message: getApiErrorMessage(err, 'Could not prepare quick application'),
      });
    } finally {
      setFormBusy(false);
    }
  };

  const handleDialPowerClick = () => {
    if (mode === 'dashboard' && onToggleAutonomous) {
      onToggleAutonomous();
      return;
    }
    toggleAutoApply();
  };

  return (
    <section
      aria-label="JobPilot AI Spatial Job Application Tracker"
      data-testid="haven-spatial-deck"
      className="relative space-y-4"
    >
      {/* Top Pill Tab Bar (Spring Indicator) */}
      <div className="flex justify-center">
        <div
          ref={tabBarRef}
          role="tablist"
          aria-label="Job tracker categories"
          data-testid="haven-room-tablist"
          className="glass relative inline-flex max-w-full flex-nowrap items-center gap-1 rounded-full p-1.5 overflow-x-auto"
        >
          {/* Sliding spring white indicator pill */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-1.5 bottom-1.5 rounded-full bg-white shadow-sm pointer-events-none"
            style={{
              left: `${indicatorStyle.left}px`,
              width: `${indicatorStyle.width}px`,
              opacity: indicatorStyle.opacity,
              transition:
                'left 0.7s var(--spring), width 0.7s var(--spring), opacity 0.25s ease',
            }}
          />

          {TAB_ITEMS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`haven-tab-${tab.id}`}
                onClick={(e) => {
                  switchTab(tab.id);
                  e.currentTarget.scrollIntoView({
                    block: 'nearest',
                    inline: 'nearest',
                    behavior: 'smooth',
                  });
                }}
                className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 sm:gap-2 rounded-full px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors duration-300 ${
                  isActive
                    ? 'bg-white sm:bg-transparent text-[#0B1F1A]'
                    : 'text-white hover:text-white hover:bg-white/15'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <span>{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            aria-label="Jump to quick application form"
            onClick={() => {
              formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              setTimeout(() => jobLinkInputRef.current?.focus(), 200);
              showHavenToast('Quick Application Form ready');
            }}
            className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 hover:rotate-90 transition-all duration-300"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Floating Frosted-Glass Spatial Window */}
      <div className="haven-deck-frame rounded-3xl sm:rounded-[2.6rem] p-4 sm:p-6 space-y-4">
        {/* Row 1: Main Job Feed Card + Match Score 270° Dial Card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Main Card: Job Feed / Live Matches */}
          <div
            data-testid="job-feed-card"
            className={`haven-card relative overflow-hidden rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4 ${
              feedExpanded ? 'lg:col-span-12' : 'lg:col-span-7'
            } ${isDipping ? 'haven-card-dip' : ''}`}
          >
            {/* Wipe transition curtain */}
            <div className={`haven-cam-curtain ${wiping ? 'is-wiping' : ''}`} />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="haven-title-roll" key={`feed-${activeTab}`}>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-0.5 text-[11px] font-semibold text-[#8ef0d6]">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Live
                  </span>
                  <span className="text-xs font-medium text-[#E2E8E5]">{tabMeta.label}</span>
                </div>
                <h2 className="mt-1.5 text-lg sm:text-xl font-bold tracking-tight text-white">
                  Job Feed / Live Matches
                </h2>
                <p className="text-xs text-[#E2E8E5]">{tabMeta.subtitle}</p>
              </div>

              <button
                type="button"
                aria-label={feedExpanded ? 'Dock job feed' : 'Expand job feed'}
                data-testid="feed-expand-toggle"
                onClick={() => setFeedExpanded(!feedExpanded)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 transition"
              >
                {feedExpanded ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span>Dock</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>Expand</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-2.5">
              {feedJobs.length === 0 ? (
                <div className="rounded-2xl border border-white/20 bg-black/30 p-5 text-center text-xs text-[#E2E8E5]">
                  No roles pinned in {tabMeta.label} yet — tap the heart or bookmark icon on any
                  matched role to pin it here.
                </div>
              ) : (
                feedJobs.map((job) => {
                  const isFav = favoriteIds.has(job.id);
                  const isSaved = savedIds.has(job.id);
                  return (
                    <div
                      key={job.id}
                      data-testid="job-feed-item"
                      className="rounded-2xl border border-white/20 bg-black/25 hover:bg-black/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white truncate">{job.title}</span>
                          <span className="rounded-full bg-[#8ef0d6]/18 border border-[#8ef0d6]/30 px-2 py-0.5 text-[11px] font-bold text-[#e3fbb0]">
                            {job.matchScore}% Match
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#E2E8E5]">
                          <span className="inline-flex items-center gap-1 font-medium text-white">
                            <Briefcase className="h-3.5 w-3.5 text-[#8ef0d6]" />
                            {job.company}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-[#E2E8E5]" />
                            {job.location}
                          </span>
                          <span className="font-semibold text-[#8ef0d6]">{job.salary}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Favorite ${job.title}`}
                          onClick={() => toggleFavoriteJob(job.id, job.title)}
                          className={`rounded-full p-2 border transition ${
                            isFav
                              ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                              : 'bg-black/30 border-white/20 text-[#E2E8E5] hover:text-white hover:bg-black/45'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Save ${job.title}`}
                          onClick={() => toggleSavedJob(job.id, job.title)}
                          className={`rounded-full p-2 border transition ${
                            isSaved
                              ? 'bg-[#8ef0d6]/20 border-[#8ef0d6]/40 text-[#e3fbb0]'
                              : 'bg-black/30 border-white/20 text-[#E2E8E5] hover:text-white hover:bg-black/45'
                          }`}
                        >
                          <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          data-testid="job-feed-apply-btn"
                          onClick={() => handleApplyJobFromFeed(job)}
                          className="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold text-[#0B1F1A] shadow-md transition hover:scale-[1.03]"
                          style={{ background: 'var(--grad)' }}
                        >
                          <span>Apply</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Dial Card: Match Score 92% + Auto-apply: Active badge + Power toggle */}
          <div
            data-testid="match-score-card"
            className={`haven-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between select-none ${
              feedExpanded ? 'lg:col-span-12' : 'lg:col-span-5'
            } ${isDipping ? 'haven-card-dip' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="haven-title-roll"
                key={`dial-title-${activeTab}`}
                style={{ animationDelay: '45ms' }}
              >
                <div className="text-sm sm:text-base font-bold text-white">Match Score</div>
                <div className="text-xs text-[#E2E8E5]">
                  {mode === 'dashboard'
                    ? `Quota ${dailyCount}/${dailyLimit} · Agent Min ${matchThreshold}%`
                    : `${tabMeta.label} Auto-Apply Gate`}
                </div>
              </div>
              <span
                data-testid="auto-apply-badge"
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                  isDialOn
                    ? 'bg-[#8ef0d6]/15 border-[#8ef0d6]/35 text-[#8ef0d6]'
                    : 'bg-black/30 border-white/20 text-[#E2E8E5]'
                }`}
              >
                {isDialOn ? 'Auto-apply: Active' : 'Auto-apply: Paused'}
              </span>
            </div>

            <div className="relative flex flex-1 items-center justify-center my-2">
              <svg
                ref={dialSvgRef}
                viewBox="0 0 220 220"
                role="slider"
                tabIndex={0}
                aria-label="Match Score dial"
                aria-valuemin={DIAL_MIN}
                aria-valuemax={DIAL_MAX}
                aria-valuenow={dialValue}
                data-testid="match-score-dial"
                onPointerDown={handleDialPointerDown}
                onPointerMove={handleDialPointerMove}
                onPointerUp={handleDialPointerUp}
                onPointerCancel={handleDialPointerUp}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const next = Math.min(DIAL_MAX, dialValue + 1);
                    updateMatchScore(activeTab, next);
                    showHavenToast(`Match Score set to ${next}%`);
                  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = Math.max(DIAL_MIN, dialValue - 1);
                    updateMatchScore(activeTab, next);
                    showHavenToast(`Match Score set to ${next}%`);
                  }
                }}
                className="h-48 w-48 sm:h-52 sm:w-52 cursor-grab active:cursor-grabbing touch-none"
              >
                <defs>
                  <linearGradient id="jobpilotDialGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#e3fbb0" />
                    <stop offset="50%" stopColor="#8ef0d6" />
                    <stop offset="100%" stopColor="#3cc4b4" />
                  </linearGradient>
                </defs>

                {ticks.map((t) => (
                  <line
                    key={t.i}
                    x1={t.inner.x}
                    y1={t.inner.y}
                    x2={t.outer.x}
                    y2={t.outer.y}
                    stroke={t.isLit ? '#8ef0d6' : 'rgba(255,255,255,0.22)'}
                    strokeWidth={t.i % 5 === 0 ? 2.2 : 1.3}
                    strokeLinecap="round"
                  />
                ))}

                <path
                  d={trackPath}
                  pathLength="270"
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="12"
                  strokeLinecap="round"
                />

                <path
                  d={trackPath}
                  pathLength="270"
                  fill="none"
                  stroke="url(#jobpilotDialGrad)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray="270 270"
                  strokeDashoffset={activeDashOffset}
                  style={{
                    opacity: isDialOn ? 1 : 0,
                    transition: isDragging
                      ? 'none'
                      : 'stroke-dashoffset 0.7s var(--out), opacity 0.25s ease',
                  }}
                />

                {isDialOn && (
                  <g
                    style={{
                      transform: `rotate(${CURRENT_DEG}deg)`,
                      transformOrigin: '110px 110px',
                      transition: isDragging ? 'none' : 'transform 0.7s var(--out)',
                    }}
                  >
                    <circle
                      cx={CX}
                      cy={CY - R}
                      r="8.5"
                      fill="#ffffff"
                      stroke="#3cc4b4"
                      strokeWidth="3"
                    />
                  </g>
                )}

                <text
                  x="110"
                  y="104"
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="36"
                  fontWeight="800"
                >
                  {dialValue}%
                </text>
                <text
                  x="110"
                  y="126"
                  textAnchor="middle"
                  fill="#E2E8E5"
                  fontSize="11"
                  fontWeight="600"
                >
                  {isDialOn ? 'MIN MATCH GATE' : 'AUTO-APPLY OFF'}
                </text>
              </svg>

              {/* Center Power Toggle */}
              <button
                type="button"
                data-dial-power="true"
                data-testid="match-dial-power-btn"
                aria-label="Toggle Auto-apply power"
                disabled={mode === 'dashboard' && dialBusy}
                onClick={handleDialPowerClick}
                style={
                  isDialOn
                    ? { boxShadow: '0 0 24px rgba(126, 232, 208, 0.5)' }
                    : undefined
                }
                className={`absolute bottom-1 z-10 cursor-pointer disabled:opacity-60 disabled:cursor-wait flex h-10 w-10 items-center justify-center rounded-full border transition-all duration-300 ${
                  isDialOn
                    ? 'bg-[#7ee8d0]/25 border-[#8ef0d6] text-[#e3fbb0]'
                    : 'bg-black/35 border-white/25 text-[#E2E8E5]'
                }`}
              >
                <Power className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: 4 Small Status Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Small Card 1: Resume Optimizer */}
          <button
            type="button"
            data-testid="card-resume-optimizer"
            onClick={toggleResumeOptimizer}
            className={`haven-card rounded-3xl p-4 flex items-center justify-between text-left ${
              resumeOptimizerActive ? 'ring-1 ring-[#8ef0d6]/45' : ''
            } ${isDipping ? 'haven-card-dip' : ''}`}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#E2E8E5]">ATS Tailoring</div>
              <div className="text-sm sm:text-base font-bold text-white truncate">
                Resume Optimizer
              </div>
              <div className="text-xs font-semibold text-[#8ef0d6]">
                {resumeOptimizerActive ? 'Active' : 'Paused'}
              </div>
            </div>
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                resumeOptimizerActive ? 'bg-[#8ef0d6]/25 text-[#e3fbb0]' : 'bg-black/30 text-[#E2E8E5]'
              }`}
            >
              <FileCheck2 className="h-5 w-5" />
            </div>
          </button>

          {/* Small Card 2: Auto-Apply Bot */}
          <button
            type="button"
            data-testid="card-auto-apply-bot"
            onClick={() => {
              if (mode === 'dashboard' && onToggleAutonomous) onToggleAutonomous();
              else toggleAutoApplyBot();
            }}
            className={`haven-card rounded-3xl p-4 flex items-center justify-between text-left ${
              isDipping ? 'haven-card-dip' : ''
            }`}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#E2E8E5]">Agent Worker</div>
              <div className="text-sm sm:text-base font-bold text-white truncate">
                Auto-Apply Bot
              </div>
              <div className="text-xs font-semibold text-[#7ee8d0]">{botRunningDisplay}</div>
            </div>
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                botRunningDisplay === 'Running'
                  ? 'bg-[#3cc4b4]/30 text-[#e3fbb0]'
                  : 'bg-black/30 text-[#E2E8E5]'
              }`}
            >
              <Bot className="h-5 w-5" />
            </div>
          </button>

          {/* Small Card 3: Profile Strength 82% */}
          <button
            type="button"
            data-testid="card-profile-strength"
            onClick={() => {
              if (isAuthenticated) navigate('/profile');
              else showHavenToast(`Profile Strength: ${effectiveProfileStrength}% complete`);
            }}
            className={`haven-card rounded-3xl p-4 flex flex-col justify-between gap-2 text-left ${
              isDipping ? 'haven-card-dip' : ''
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#E2E8E5]">Readiness</div>
                <div className="text-sm sm:text-base font-bold text-white truncate">
                  Profile Strength
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-base font-extrabold text-[#e3fbb0]">
                  {effectiveProfileStrength}%
                </span>
                <UserCheck className="h-4 w-4 text-[#8ef0d6]" />
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(100, effectiveProfileStrength)}%`,
                  background: 'var(--grad)',
                }}
              />
            </div>
          </button>

          {/* Small Card 4: Interviews This Week: 3 */}
          <button
            type="button"
            data-testid="card-interviews-week"
            onClick={() => switchTab('interviews')}
            className={`haven-mint-card rounded-3xl p-4 flex items-center justify-between text-left transition hover:scale-[1.01] ${
              isDipping ? 'haven-card-dip' : ''
            }`}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#0B1F1A]">Calendar Sync</div>
              <div className="text-sm sm:text-base font-bold text-[#0B1F1A] truncate">
                Interviews This Week
              </div>
              <div className="text-lg font-extrabold text-[#0B1F1A]">
                {effectiveInterviewsCount}
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#0B1F1A]/15 text-[#0B1F1A]">
              <CalendarCheck2 className="h-5 w-5" />
            </div>
          </button>
        </div>

        {/* Row 3: Cover Letter Card + Interview Prep Card & Workspace Brightness */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Cover Letter Card */}
          <div
            data-testid="cover-letter-card"
            className={`haven-card lg:col-span-7 rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 ${
              isDipping ? 'haven-card-dip' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#8ef0d6]/18 text-[#e3fbb0]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    AI Cover Letter Preview
                  </h3>
                  <p className="text-[11px] text-[#E2E8E5]">
                    Tailored using verified candidate facts
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isEditingLetter ? (
                  <>
                    <button
                      type="button"
                      data-testid="cover-letter-save-btn"
                      onClick={handleSaveCoverLetter}
                      className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-[#0B1F1A]"
                      style={{ background: 'var(--grad)' }}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLetterDraft(coverLetterText);
                        setIsEditingLetter(false);
                      }}
                      className="rounded-full border border-white/25 bg-black/35 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/45"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-testid="cover-letter-edit-btn"
                    onClick={() => {
                      setLetterDraft(coverLetterText);
                      setIsEditingLetter(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/35 px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/45 transition"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  data-testid="cover-letter-copy-btn"
                  onClick={handleCopyCoverLetter}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-[#0B1F1A] transition hover:scale-[1.02]"
                  style={{ background: 'var(--grad)' }}
                >
                  {copiedLetter ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLetter ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            {isEditingLetter ? (
              <textarea
                aria-label="Cover letter editor"
                rows={6}
                data-testid="cover-letter-editor"
                value={letterDraft}
                onChange={(e) => setLetterDraft(e.target.value)}
                className="w-full rounded-2xl border border-white/25 bg-black/35 p-3.5 text-xs sm:text-sm text-white placeholder:text-[#CBD5D1] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#8ef0d6]"
              />
            ) : (
              <div
                data-testid="cover-letter-preview"
                className="rounded-2xl border border-white/20 bg-black/35 p-3.5 text-xs sm:text-sm text-white whitespace-pre-line leading-relaxed max-h-44 overflow-y-auto"
              >
                {coverLetterText}
              </div>
            )}
          </div>

          {/* Right Column: Interview Prep Card + Workspace Brightness Control */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            {/* Interview Prep Card */}
            <div
              data-testid="interview-prep-card"
              className={`haven-card flex-1 rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 ${
                isDipping ? 'haven-card-dip' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium text-[#8ef0d6]">
                    Interview Prep · {prepIndex + 1} / {INTERVIEW_PREP_PROMPTS.length}
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white truncate">
                    {currentPrep.topic}
                  </h3>
                </div>
                <span className="rounded-full bg-black/30 border border-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  {isPrepPlaying ? 'Practicing' : 'Ready'}
                </span>
              </div>

              <div className="space-y-2">
                <p
                  data-testid="interview-prep-question"
                  className="text-xs sm:text-sm text-white leading-relaxed"
                >
                  {currentPrep.question}
                </p>
                <p className="text-[11px] text-[#E2E8E5]">Tip: {currentPrep.tip}</p>
                <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, prepProgress)}%`,
                      background: 'var(--grad)',
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  aria-label="Previous interview question"
                  data-testid="prep-prev-btn"
                  onClick={() => selectPrepPrompt(-1)}
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>

                <button
                  type="button"
                  aria-label={isPrepPlaying ? 'Pause interview prep' : 'Play interview prep'}
                  data-testid="prep-play-btn"
                  onClick={() => {
                    const next = !isPrepPlaying;
                    setIsPrepPlaying(next);
                    showHavenToast(
                      next
                        ? `Practice timer started: ${currentPrep.topic}`
                        : 'Interview prep paused'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#1b1d19] px-4 py-2 text-xs font-bold shadow-md hover:scale-105 transition"
                >
                  {isPrepPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>Play</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Next interview question"
                  data-testid="prep-next-btn"
                  onClick={() => selectPrepPrompt(1)}
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
                >
                  <span>Next</span>
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Workspace Brightness Pill */}
            <div className="haven-card rounded-3xl p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sun className="h-4 w-4 text-[#e3fbb0]" />
                  <span className="text-xs sm:text-sm font-bold text-white">
                    Workspace Daylight
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#8ef0d6]">{brightness}%</span>
                  <button
                    type="button"
                    data-testid="haven-lights-card"
                    onClick={toggleLights}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                      lightsOn ? 'haven-mint-card text-[#0B1F1A]' : 'bg-black/35 border border-white/25 text-white'
                    }`}
                  >
                    {lightsOn ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={brightness}
                aria-label="Workspace brightness"
                data-testid="haven-brightness-slider"
                onChange={(e) => setBrightness(Number(e.target.value))}
                onPointerUp={(e) =>
                  showHavenToast(`Workspace brightness set to ${e.currentTarget.value}%`)
                }
                className="haven-range"
                style={{
                  background: `linear-gradient(to right, #e3fbb0 0%, #7ee8d0 ${brightness}%, rgba(255,255,255,0.16) ${brightness}%, rgba(255,255,255,0.16) 100%)`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Row 4: Quick Application Form */}
        <form
          ref={formRef}
          noValidate
          onSubmit={handleQuickApplySubmit}
          data-testid="quick-application-form"
          className="haven-card rounded-3xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Compass className="h-4 w-4 text-[#8ef0d6]" />
                Quick Application Form
              </h3>
              <p className="text-xs text-[#E2E8E5]">
                {isAuthenticated
                  ? 'Upload your resume, paste a job link (or let the agent pick one), and generate an ATS-ready application packet.'
                  : 'Static preview only — resume files stay in your browser and applications are not sent. Run locally to auto-apply.'}
              </p>
            </div>
            <button
              type="button"
              data-testid="agent-fill-link-btn"
              onClick={handleAgentFillApplyLink}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#8ef0d6]/40 bg-[#8ef0d6]/12 hover:bg-[#8ef0d6]/20 px-3.5 py-1.5 text-xs font-semibold text-[#e3fbb0] transition"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#8ef0d6]" />
              Agent Fill Apply Link
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-white mb-1" htmlFor="quick-name">
                Full Name
              </label>
              <input
                ref={nameInputRef}
                id="quick-name"
                name="name"
                type="text"
                autoComplete="name"
                aria-invalid={formErrors.name || undefined}
                data-testid="quick-app-name"
                value={formName}
                onChange={(e) => {
                  setFormName(e.target.value);
                  if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: false }));
                }}
                placeholder="Aarav Sharma"
                className={`w-full rounded-xl border bg-black/35 px-3 py-2 text-xs sm:text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#8ef0d6] ${
                  formErrors.name ? 'border-rose-400 ring-1 ring-rose-400' : 'border-white/25'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-white mb-1" htmlFor="quick-email">
                Email Address
              </label>
              <input
                ref={emailInputRef}
                id="quick-email"
                name="email"
                type="email"
                autoComplete="email"
                aria-invalid={formErrors.email || undefined}
                data-testid="quick-app-email"
                value={formEmail}
                onChange={(e) => {
                  setFormEmail(e.target.value);
                  if (formErrors.email) setFormErrors((prev) => ({ ...prev, email: false }));
                }}
                placeholder="you@example.com"
                className={`w-full rounded-xl border bg-black/35 px-3 py-2 text-xs sm:text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#8ef0d6] ${
                  formErrors.email ? 'border-rose-400 ring-1 ring-rose-400' : 'border-white/25'
                }`}
              />
            </div>

            <div>
              <label
                className="block text-xs font-medium text-white mb-1"
                htmlFor="quick-job-link"
              >
                Job Link
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#E2E8E5]" />
                <input
                  ref={jobLinkInputRef}
                  id="quick-job-link"
                  name="jobLink"
                  type="url"
                  autoComplete="url"
                  aria-invalid={formErrors.jobLink || undefined}
                  data-testid="quick-app-job-link"
                  value={formJobLink}
                  onChange={(e) => {
                    setFormJobLink(e.target.value);
                    if (formErrors.jobLink) setFormErrors((prev) => ({ ...prev, jobLink: false }));
                  }}
                  placeholder="https://careers.company.com/role"
                  className={`w-full rounded-xl border bg-black/35 pl-8 pr-3 py-2 text-xs sm:text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#8ef0d6] ${
                    formErrors.jobLink ? 'border-rose-400 ring-1 ring-rose-400' : 'border-white/25'
                  }`}
                />
              </div>
            </div>

            <div>
              <label
                className="block text-xs font-medium text-white mb-1"
                htmlFor="quick-resume-upload"
              >
                Resume Upload (PDF / DOCX / TXT)
              </label>
              <label
                htmlFor="quick-resume-upload"
                className="flex items-center justify-between gap-2 w-full rounded-xl border border-dashed border-white/25 bg-black/35 hover:bg-black/45 px-3 py-2 text-xs text-white cursor-pointer transition"
              >
                <span className={`truncate ${formResumeFile ? 'text-white' : 'text-[#CBD5D1]'}`}>
                  {formResumeFile ? formResumeFile.name : 'Choose resume file...'}
                </span>
                <Upload className="h-3.5 w-3.5 shrink-0 text-[#8ef0d6]" />
                <input
                  ref={resumeInputRef}
                  id="quick-resume-upload"
                  name="resume"
                  type="file"
                  accept=".pdf,.docx,.txt"
                  data-testid="quick-app-resume"
                  onChange={(e) => setFormResumeFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div>
            <label
              className="block text-xs font-medium text-white mb-1"
              htmlFor="quick-cover-letter"
            >
              Cover Letter
            </label>
            <textarea
              id="quick-cover-letter"
              name="coverLetter"
              autoComplete="off"
              rows={5}
              data-testid="quick-app-cover-letter"
              value={formCoverLetter}
              onChange={(e) => {
                setFormCoverLetter(e.target.value);
                setCoverLetterCustomized(true);
              }}
              placeholder="Write or paste your tailored cover letter..."
              className="w-full rounded-2xl border border-white/25 bg-black/35 p-3 text-xs sm:text-sm text-white placeholder:text-[#CBD5D1] focus:outline-none focus:ring-2 focus:ring-[#8ef0d6]"
            />
          </div>

          {formStatus.message && (
            <div
              role={formStatus.type === 'error' ? 'alert' : 'status'}
              data-testid="quick-app-status"
              className={`rounded-2xl border px-3.5 py-2.5 text-xs ${
                formStatus.type === 'error'
                  ? 'bg-rose-500/15 border-rose-400/35 text-rose-100'
                  : formStatus.type === 'info'
                    ? 'bg-sky-500/15 border-sky-400/35 text-sky-100'
                    : 'bg-[#8ef0d6]/12 border-[#8ef0d6]/30 text-[#e3fbb0]'
              }`}
            >
              {formStatus.message}
              {!isAuthenticated && formStatus.type === 'success' && (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {staticPreview ? (
                    <>
                      <a
                        href={LOCAL_LOGIN_URL}
                        data-testid="quick-app-status-login-link"
                        className="font-semibold underline text-white hover:text-[#8ef0d6]"
                      >
                        Open Local Login ({LOCAL_LOGIN_URL})
                      </a>
                      <Link
                        to="/login"
                        className="font-semibold underline text-[#8ef0d6] hover:text-white"
                      >
                        View Login Page
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link
                        to="/login"
                        data-testid="quick-app-status-login-link"
                        className="font-semibold underline text-white hover:text-[#8ef0d6]"
                      >
                        Sign In to Auto-Apply
                      </Link>
                      <Link
                        to="/register"
                        className="font-semibold underline text-[#8ef0d6] hover:text-white"
                      >
                        Create Account
                      </Link>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] text-[#E2E8E5]">
                {isAuthenticated
                  ? 'Verified profile & encrypted session protection enabled.'
                  : 'Static preview mode — run locally & sign in for encrypted auto-apply.'}
              </span>
              {!isAuthenticated && (
                <div className="flex flex-wrap items-center gap-2">
                  {staticPreview ? (
                    <>
                      <a
                        href={LOCAL_LOGIN_URL}
                        data-testid="quick-app-login-link"
                        className="inline-flex items-center rounded-full border border-[#8ef0d6]/40 bg-[#8ef0d6]/12 hover:bg-[#8ef0d6]/20 px-3 py-1 text-[11px] font-semibold text-[#e3fbb0] transition"
                      >
                        Open Local Login (localhost:5173)
                      </a>
                      <Link
                        to="/login"
                        className="text-[11px] font-semibold text-[#8ef0d6] hover:underline"
                      >
                        Preview Login Page
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link
                        to="/login"
                        data-testid="quick-app-login-link"
                        className="inline-flex items-center rounded-full border border-[#8ef0d6]/40 bg-[#8ef0d6]/12 hover:bg-[#8ef0d6]/20 px-3 py-1 text-[11px] font-semibold text-[#e3fbb0] transition"
                      >
                        Sign In to Auto-Apply
                      </Link>
                      <Link
                        to="/register"
                        className="text-[11px] font-semibold text-[#8ef0d6] hover:underline"
                      >
                        Create Account
                      </Link>
                    </>
                  )}
                </div>
              )}
              {isAuthenticated && mode === 'dashboard' && (
                <label className="inline-flex items-center gap-1.5 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="quick-app-auto-queue"
                    checked={autoQueueAfterPrep}
                    onChange={(e) => setAutoQueueAfterPrep(e.target.checked)}
                    className="accent-[#8ef0d6]"
                  />
                  <span>Auto-Queue Agent to Submit</span>
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={formBusy}
              data-testid="quick-app-submit"
              className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs sm:text-sm font-bold text-[#0B1F1A] shadow-lg transition hover:scale-[1.02] disabled:opacity-60"
              style={{ background: 'var(--grad)' }}
            >
              <Send className="h-4 w-4" />
              {formBusy ? 'Preparing Packet...' : 'Prepare & Submit Application'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

export const HavenSpatialDeck = JobPilotSpatialDeck;
