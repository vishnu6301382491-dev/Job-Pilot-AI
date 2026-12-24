export function StatusBadge({ status, size = 'sm' }) {
  const s = String(status || 'Unknown');
  const map = {
    Eligible: 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    Connected: 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    Submitted: 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    Passed: 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    'Offer Received': 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    REAL_API_CONFIRMED: 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    'Monitoring Jobs': 'bg-teal-400/20 text-teal-100 border-teal-300/35',
    Interview: 'bg-teal-400/20 text-teal-100 border-teal-300/35',
    'Ready for Submission': 'bg-teal-400/20 text-teal-100 border-teal-300/35',
    'Browser Automation': 'bg-cyan-400/18 text-cyan-100 border-cyan-300/35',
    DEMO_SUBMISSION: 'bg-violet-400/20 text-violet-100 border-violet-300/35',
    BROWSER_AUTOMATION_CONFIRMED: 'bg-emerald-400/18 text-emerald-100 border-emerald-300/35',
    'Needs Review': 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    'Needs Manual Submission': 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    MANUAL_REQUIRED: 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    'Authorization Required': 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    'Session Expired': 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    'CAPTCHA Paused': 'bg-rose-400/22 text-rose-100 border-rose-300/40',
    Paused: 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    Skipped: 'bg-black/30 text-white border-white/25',
    Preparing: 'bg-sky-400/20 text-sky-100 border-sky-300/35',
    'Not Eligible': 'bg-rose-400/20 text-rose-100 border-rose-300/35',
    Failed: 'bg-rose-400/20 text-rose-100 border-rose-300/35',
    'Submission Failed': 'bg-rose-400/20 text-rose-100 border-rose-300/35',
    'Emergency Stopped': 'bg-rose-500/28 text-rose-100 border-rose-300/45',
    Rejected: 'bg-rose-400/20 text-rose-100 border-rose-300/35',
    Disconnected: 'bg-black/30 text-[#E2E8E5] border-white/25',
    'Integration Unavailable': 'bg-black/30 text-[#E2E8E5] border-white/25',
    Idle: 'bg-black/30 text-white border-white/25',
  };

  const cls = map[s] || 'bg-black/30 text-white border-white/25';
  const sizeCls = size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border font-medium ${sizeCls} ${cls}`}>
      {s}
    </span>
  );
}
