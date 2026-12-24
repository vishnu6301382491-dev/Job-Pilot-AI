import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export const WORKSPACE_ASSETS = {
  backdropImage: `${import.meta.env.BASE_URL}workspace-bg.jpg`,
};

export const JOB_TRACKER_TABS = {
  favorites: {
    id: 'favorites',
    label: 'Favorites',
    subtitle: 'Top AI-Curated Job Matches',
    defaultMatchScore: 92,
  },
  applied: {
    id: 'applied',
    label: 'Applied',
    subtitle: 'Submitted & Active Applications',
    defaultMatchScore: 89,
  },
  interviews: {
    id: 'interviews',
    label: 'Interviews',
    subtitle: 'Upcoming Interview Pipeline',
    defaultMatchScore: 94,
  },
  offers: {
    id: 'offers',
    label: 'Offers',
    subtitle: 'Active Compensation & Offer Reviews',
    defaultMatchScore: 96,
  },
  saved: {
    id: 'saved',
    label: 'Saved Jobs',
    subtitle: 'Bookmarked Roles Ready to Apply',
    defaultMatchScore: 88,
  },
};

export const SAMPLE_TRACKER_JOBS = [
  {
    id: 'sample-1',
    title: 'Senior Full-Stack Engineer',
    company: 'LinearFlow AI',
    location: 'Remote · San Francisco, CA',
    salary: '$165k – $195k',
    matchScore: 94,
    url: 'https://careers.linearflow.example/jobs/senior-fullstack',
    tabBuckets: ['favorites', 'saved'],
    status: 'Matched',
  },
  {
    id: 'sample-2',
    title: 'Backend Software Engineer (Node / Java)',
    company: 'CloudScale Systems',
    location: 'Hybrid · Bengaluru',
    salary: '₹24L – ₹32L',
    matchScore: 92,
    url: 'https://careers.cloudscale.example/jobs/backend-swe',
    tabBuckets: ['favorites', 'applied'],
    status: 'Submitted',
  },
  {
    id: 'sample-3',
    title: 'Frontend Platform Engineer (React / Vite)',
    company: 'Verge Studio',
    location: 'Remote · New York, NY',
    salary: '$150k – $180k',
    matchScore: 91,
    url: 'https://careers.vergestudio.example/jobs/frontend-platform',
    tabBuckets: ['favorites', 'interviews'],
    status: 'Interview',
  },
  {
    id: 'sample-4',
    title: 'AI Automation Engineer',
    company: 'Northstar Labs',
    location: 'Hybrid · Austin, TX',
    salary: '$160k – $185k',
    matchScore: 95,
    url: 'https://careers.northstar.example/jobs/ai-automation',
    tabBuckets: ['interviews', 'offers'],
    status: 'Offer Received',
  },
  {
    id: 'sample-5',
    title: 'Product Engineer — Developer Tools',
    company: 'Craftwork Cloud',
    location: 'Remote · Worldwide',
    salary: '$145k – $175k',
    matchScore: 88,
    url: 'https://careers.craftwork.example/jobs/product-engineer',
    tabBuckets: ['saved', 'applied'],
    status: 'Saved',
  },
];

export const INTERVIEW_PREP_PROMPTS = [
  {
    id: 'prep-1',
    topic: 'System Design · High-Throughput Queue',
    question:
      'How would you architect an idempotent job-application worker queue that safely retries transient 429/5xx errors without duplicate submissions?',
    tip: 'Highlight MongoDB idempotency keys, exponential backoff, and atomic status transitions.',
    durationSec: 120,
  },
  {
    id: 'prep-2',
    topic: 'Frontend Architecture · Spatial UI',
    question:
      'Walk through how you keep glassmorphism dashboards responsive on 390px mobile screens while maintaining 60fps animations.',
    tip: 'Discuss compositor-only transforms, prefers-reduced-motion, and CSS grid fallbacks.',
    durationSec: 90,
  },
  {
    id: 'prep-3',
    topic: 'Behavioral · Ownership & Guardrails',
    question:
      'Tell me about a time you introduced safety guardrails or human-in-the-loop verification into an automated workflow.',
    tip: 'Connect Review Before Submit, CAPTCHA pause, and zero-fabrication profile verification.',
    durationSec: 120,
  },
  {
    id: 'prep-4',
    topic: 'API & Security · Credential Protection',
    question:
      'How do you protect user session cookies and prevent SSRF when integrating external job portals and ATS endpoints?',
    tip: 'Mention AES-GCM encryption at rest, URL validation blocking private IPs, and strict CORS.',
    durationSec: 90,
  },
];

export const DEFAULT_COVER_LETTER = `Dear Hiring Team,

I am excited to apply for the Senior Full-Stack Engineer role at LinearFlow AI. Across my recent engineering work building React, Node.js, and MongoDB automation platforms, I have delivered resilient distributed workflows, clean type-safe APIs, and accessible glassmorphic user interfaces.

I would welcome the opportunity to bring this execution focus to your product team and contribute immediately to your upcoming roadmap.

Best regards,
Aarav Sharma`;

const SpatialContext = createContext(null);

export function SpatialProvider({ children }) {
  const [activeTab, setActiveTab] = useState('favorites');
  const [displayTab, setDisplayTab] = useState('favorites');
  const [wiping, setWiping] = useState(false);
  const [dipKey, setDipKey] = useState(0);

  const [brightness, setBrightness] = useState(86);
  const [lightsOn, setLightsOn] = useState(true);

  const [matchThresholdByTab, setMatchThresholdByTab] = useState({
    favorites: 92,
    applied: 89,
    interviews: 94,
    offers: 96,
    saved: 88,
  });
  const [autoApplyActive, setAutoApplyActive] = useState(true);
  const [resumeOptimizerActive, setResumeOptimizerActive] = useState(true);
  const [autoApplyBotRunning, setAutoApplyBotRunning] = useState(true);
  const [feedExpanded, setFeedExpanded] = useState(false);

  const [coverLetterText, setCoverLetterText] = useState(DEFAULT_COVER_LETTER);
  const [prepIndex, setPrepIndex] = useState(0);
  const [isPrepPlaying, setIsPrepPlaying] = useState(false);
  const [prepProgress, setPrepProgress] = useState(28);

  const [favoriteIds, setFavoriteIds] = useState(() => new Set(['sample-1', 'sample-2', 'sample-3']));
  const [savedIds, setSavedIds] = useState(() => new Set(['sample-1', 'sample-5']));

  const [havenToast, setHavenToast] = useState(null);
  const toastTimerRef = useRef(null);
  const wipeTimerRef = useRef(null);

  const showHavenToast = useCallback((message) => {
    if (!message) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setHavenToast({ id: Date.now(), message });
    toastTimerRef.current = setTimeout(() => {
      setHavenToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (wipeTimerRef.current) clearTimeout(wipeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isPrepPlaying) return undefined;
    const id = setInterval(() => {
      setPrepProgress((p) => {
        if (p >= 100) {
          setPrepIndex((idx) => (idx + 1) % INTERVIEW_PREP_PROMPTS.length);
          return 0;
        }
        return p + 1.5;
      });
    }, 500);
    return () => clearInterval(id);
  }, [isPrepPlaying]);

  const switchTab = useCallback(
    (tabId) => {
      if (!JOB_TRACKER_TABS[tabId] || tabId === activeTab) return;
      setActiveTab(tabId);
      setFeedExpanded(false);
      setWiping(true);
      setDipKey((k) => k + 1);
      if (wipeTimerRef.current) clearTimeout(wipeTimerRef.current);
      wipeTimerRef.current = setTimeout(() => {
        setDisplayTab(tabId);
        setWiping(false);
      }, 220);
      showHavenToast(`Switched to ${JOB_TRACKER_TABS[tabId].label}`);
    },
    [activeTab, showHavenToast]
  );

  const updateMatchScore = useCallback((tabId, val) => {
    setMatchThresholdByTab((prev) => ({ ...prev, [tabId]: val }));
  }, []);

  const toggleAutoApply = useCallback(() => {
    setAutoApplyActive((prev) => {
      const next = !prev;
      showHavenToast(`Auto-apply ${next ? 'Active' : 'Paused'}`);
      return next;
    });
  }, [showHavenToast]);

  const toggleResumeOptimizer = useCallback(() => {
    setResumeOptimizerActive((prev) => {
      const next = !prev;
      showHavenToast(`Resume Optimizer ${next ? 'Active' : 'Paused'}`);
      return next;
    });
  }, [showHavenToast]);

  const toggleAutoApplyBot = useCallback(() => {
    setAutoApplyBotRunning((prev) => {
      const next = !prev;
      showHavenToast(`Auto-Apply Bot: ${next ? 'Running' : 'Idle'}`);
      return next;
    });
  }, [showHavenToast]);

  const toggleLights = useCallback(() => {
    setLightsOn((prev) => {
      const next = !prev;
      showHavenToast(`Workspace daylight ${next ? 'brightened' : 'dimmed'}`);
      return next;
    });
  }, [showHavenToast]);

  const selectPrepPrompt = useCallback(
    (dirOrIndex, isAbsolute = false) => {
      setPrepIndex((prev) => {
        const len = INTERVIEW_PREP_PROMPTS.length;
        const next = isAbsolute ? dirOrIndex % len : (prev + dirOrIndex + len) % len;
        const prompt = INTERVIEW_PREP_PROMPTS[next];
        showHavenToast(`Interview Prep: ${prompt.topic}`);
        return next;
      });
      setPrepProgress(0);
    },
    [showHavenToast]
  );

  const toggleFavoriteJob = useCallback(
    (jobId, title) => {
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        const added = !next.has(jobId);
        if (added) next.add(jobId);
        else next.delete(jobId);
        showHavenToast(added ? `Added "${title}" to Favorites` : `Removed "${title}" from Favorites`);
        return next;
      });
    },
    [showHavenToast]
  );

  const toggleSavedJob = useCallback(
    (jobId, title) => {
      setSavedIds((prev) => {
        const next = new Set(prev);
        const added = !next.has(jobId);
        if (added) next.add(jobId);
        else next.delete(jobId);
        showHavenToast(added ? `Saved "${title}" to Saved Jobs` : `Removed "${title}" from Saved Jobs`);
        return next;
      });
    },
    [showHavenToast]
  );

  return (
    <SpatialContext.Provider
      value={{
        activeTab,
        displayTab,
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
        setAutoApplyActive,
        toggleAutoApply,
        resumeOptimizerActive,
        toggleResumeOptimizer,
        autoApplyBotRunning,
        setAutoApplyBotRunning,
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
        havenToast,
        showHavenToast,
      }}
    >
      {children}
    </SpatialContext.Provider>
  );
}

export function useSpatial() {
  return useContext(SpatialContext);
}
