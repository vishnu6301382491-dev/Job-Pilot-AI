import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Bot,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileText,
  FlaskConical,
  HelpCircle,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  OctagonAlert,
  PlayCircle,
  Settings,
  Sliders,
  Sparkles,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAgent } from '../context/AgentContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useSpatial } from '../context/SpatialContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { getToastId } from '../utils/toastUtils.js';

const ICON_RAIL_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { id: 'jobs', label: 'Job Feed', to: '/jobs', icon: Compass },
  { id: 'agent', label: 'Auto-Apply', to: '/agent', icon: Bot },
  { id: 'tracker', label: 'Tracker', to: '/applications', icon: ClipboardCheck },
  { id: 'settings', label: 'Settings', to: '/settings', icon: Settings },
];

const NAV_GROUPS = [
  {
    label: 'Command Center',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/agent', label: 'Autonomous Agent', icon: Bot },
      { to: '/agent/settings', label: 'Agent Settings', icon: Sliders },
      { to: '/demo', label: 'Demo Center', icon: PlayCircle },
    ],
  },
  {
    label: 'Profile & Resumes',
    items: [
      { to: '/profile', label: 'Candidate Profile', icon: User },
      { to: '/resumes', label: 'Resume Manager', icon: FileText },
      { to: '/resumes/analyzer', label: 'Resume Analyzer', icon: Sparkles },
      { to: '/resumes/generator', label: 'AI Resume Generator', icon: CheckCircle2 },
    ],
  },
  {
    label: 'Jobs & Applications',
    items: [
      { to: '/jobs', label: 'Job Discovery', icon: Compass },
      { to: '/applications/prepare', label: 'App Preparation', icon: ClipboardCheck },
      { to: '/applications', label: 'Application Tracker', icon: Briefcase },
    ],
  },
  {
    label: 'Sources & Observability',
    items: [
      { to: '/job-sources', label: 'Job Sources', icon: Link2 },
      { to: '/integrations', label: 'Integrations', icon: Link2 },
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/activity-logs', label: 'Activity Logs', icon: Activity },
      { to: '/test-results', label: 'Test Results', icon: FlaskConical },
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/help', label: 'Help & Docs', icon: HelpCircle },
    ],
  },
];

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const { agentSettings, unreadCount, liveToasts, dismissToast, emergencyStop } = useAgent();
  const { resolvedTheme, toggleQuick } = useTheme();
  const { brightness, lightsOn, showHavenToast } = useSpatial();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [stopDialogOpen, setStopDialogOpen] = useState(false);

  const handleLogout = async () => {
    navigate('/login', { replace: true });
    await logout();
  };

  const handleEmergencyStop = async () => {
    await emergencyStop();
  };

  const activeRailId =
    ICON_RAIL_ITEMS.find((r) => location.pathname === r.to)?.id || 'dashboard';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4 text-white">
      <div className="space-y-5 overflow-y-auto pr-1">
        <Link to="/dashboard" className="flex items-center gap-2.5 px-2 py-1">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#0B1F1A] shadow-md"
            style={{ background: 'var(--grad)' }}
          >
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-white">JobPilot AI</div>
            <div className="text-[11px] text-[#E2E8E5] truncate">Spatial Autonomous Job Search</div>
          </div>
        </Link>

        <nav className="space-y-4" aria-label="Main navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#E2E8E5]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={
                        item.to === '/resumes' ||
                        item.to === '/agent' ||
                        item.to === '/applications'
                      }
                      onClick={() => setMobileNavOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition ${
                          isActive
                            ? 'bg-white text-[#0B1F1A] font-semibold shadow-sm'
                            : 'text-white hover:bg-white/15 hover:text-white'
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.to === '/notifications' && unreadCount > 0 && (
                        <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="mt-4 border-t border-white/15 pt-3">
        <div className="mb-2 flex items-center justify-between px-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">{user?.name}</div>
            <div className="truncate text-[11px] text-[#E2E8E5]">
              {user?.isDemo ? 'Demo Sandbox Account' : user?.email}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-white hover:bg-rose-500/25 hover:text-rose-100 transition"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="haven-shell haven-stage relative z-10 min-h-screen w-full overflow-x-hidden flex flex-col lg:flex-row lg:gap-4 lg:p-4">
      {/* Slim Left JobPilot 5-Button Spatial Icon Rail (Desktop) */}
      <aside
        aria-label="Spatial quick rail"
        data-testid="haven-icon-rail"
        className="hidden lg:flex flex-col items-center justify-center shrink-0 sticky top-4 h-[calc(100vh-2rem)] z-30"
      >
        <div className="glass flex flex-col items-center gap-2 rounded-full p-2">
          {ICON_RAIL_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRailId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={`Spatial ${item.label}`}
                onClick={() => {
                  navigate(item.to);
                  showHavenToast(`Opened ${item.label}`);
                }}
                className={`group relative flex h-11 w-11 items-center justify-center rounded-full transition-all duration-300 hover:scale-[1.08] ${
                  isActive
                    ? 'bg-white text-[#0B1F1A] shadow-md'
                    : 'text-white hover:bg-white/15 hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.9} />
                <span className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-full glass px-3 py-1 text-xs font-semibold text-white opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 z-50">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Desktop Frosted Navigation Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 haven-window rounded-[2rem] sticky top-4 h-[calc(100vh-2rem)] overflow-hidden z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] haven-window h-full shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-3 rounded-lg p-1.5 text-white hover:bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Spatial Window Area */}
      <div className="haven-stage-tilt flex-1 flex flex-col min-w-0 gap-3 p-3 sm:p-4 lg:p-0">
        {/* Top Floating Glass Control Pill Bar */}
        <header className="glass sticky top-2 lg:top-0 z-30 rounded-full px-3.5 sm:px-5 py-2.5">
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden rounded-full border border-white/20 bg-white/10 p-2 text-white"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-xs font-medium text-[#E2E8E5] hidden sm:inline">
                  Agent:
                </span>
                <StatusBadge status={agentSettings?.currentStatus || 'Idle'} />
                {user?.isDemo && (
                  <span className="rounded-full bg-violet-400/20 border border-violet-300/35 px-2.5 py-0.5 text-[11px] font-semibold text-violet-100">
                    DEMO MODE
                  </span>
                )}
                <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] font-medium text-[#8ef0d6]">
                  {lightsOn ? `Workspace ${brightness}%` : 'Workspace Dimmed'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setStopDialogOpen(true)}
                data-testid="emergency-stop-btn"
                className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-rose-600/30 transition"
              >
                <OctagonAlert className="h-4 w-4" />
                <span className="hidden sm:inline">STOP AGENT</span>
                <span className="sm:hidden">STOP</span>
              </button>

              <Link
                to="/notifications"
                className="relative rounded-full border border-white/20 bg-white/10 p-2 text-white hover:bg-white/20 transition"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>

              <button
                type="button"
                onClick={toggleQuick}
                aria-label={
                  resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
                }
                className="rounded-full border border-white/20 bg-white/10 p-2 text-white hover:bg-white/20 transition"
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-4 w-4 text-[#e3fbb0]" />
                ) : (
                  <Moon className="h-4 w-4 text-[#8ef0d6]" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Main Frosted-Glass Spatial Workspace Window */}
        <main className="haven-window flex-1 rounded-3xl sm:rounded-[2.25rem] p-4 sm:p-6 lg:p-7 w-full max-w-7xl mx-auto min-w-0">
          <Suspense
            key={location.pathname}
            fallback={
              <div className="glass-card rounded-3xl p-8 text-sm text-white">
                Loading spatial workspace...
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>

      {/* Live Real-Time SSE Toast Stack (outside transformed tilt container so fixed = viewport) */}
      {liveToasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none">
          {liveToasts.map((t) => {
            const toastId = getToastId(t);
            return (
              <div
                key={toastId}
                data-testid="live-toast"
                className="pointer-events-auto glass-card rounded-2xl p-3.5 shadow-xl border-l-4 border-l-[#7ee8d0] flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#8ef0d6]">{t.title}</div>
                  <div className="mt-0.5 text-xs text-[#E2E8E5] line-clamp-2">{t.message}</div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => dismissToast(toastId)}
                  className="text-[#E2E8E5] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={stopDialogOpen}
        title="Emergency Stop Autonomous Agent?"
        description="This immediately disables Autonomous Mode, stops new tasks and submissions, and cancels queued jobs. Any in-flight API call completes safely and records its outcome."
        confirmLabel="STOP AGENT NOW"
        cancelLabel="Keep Running"
        variant="danger"
        onConfirm={handleEmergencyStop}
        onClose={() => setStopDialogOpen(false)}
      />
    </div>
  );
}
