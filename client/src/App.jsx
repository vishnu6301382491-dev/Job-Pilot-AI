import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { AgentProvider } from './context/AgentContext.jsx';
import { SpatialProvider } from './context/SpatialContext.jsx';
import { HavenRoomBackdrop } from './components/HavenRoomBackdrop.jsx';
import { HavenToast } from './components/HavenToast.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { DashboardLayout } from './layouts/DashboardLayout.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.jsx';

const lazyPage = (importer, exportName) =>
  lazy(() => importer().then((mod) => ({ default: mod[exportName] })));

const OnboardingPage = lazyPage(() => import('./pages/OnboardingPage.jsx'), 'OnboardingPage');
const DashboardPage = lazyPage(() => import('./pages/DashboardPage.jsx'), 'DashboardPage');
const ProfilePage = lazyPage(() => import('./pages/ProfilePage.jsx'), 'ProfilePage');
const ResumesPage = lazyPage(() => import('./pages/ResumesPage.jsx'), 'ResumesPage');
const ResumeAnalyzerPage = lazyPage(() => import('./pages/ResumeAnalyzerPage.jsx'), 'ResumeAnalyzerPage');
const ResumePreviewPage = lazyPage(() => import('./pages/ResumePreviewPage.jsx'), 'ResumePreviewPage');
const ResumeGeneratorPage = lazyPage(() => import('./pages/ResumeGeneratorPage.jsx'), 'ResumeGeneratorPage');
const JobDiscoveryPage = lazyPage(() => import('./pages/JobDiscoveryPage.jsx'), 'JobDiscoveryPage');
const JobDetailsPage = lazyPage(() => import('./pages/JobDetailsPage.jsx'), 'JobDetailsPage');
const JobMatchingPage = lazyPage(() => import('./pages/JobMatchingPage.jsx'), 'JobMatchingPage');
const AgentPage = lazyPage(() => import('./pages/AgentPage.jsx'), 'AgentPage');
const AgentSettingsPage = lazyPage(() => import('./pages/AgentSettingsPage.jsx'), 'AgentSettingsPage');
const ApplicationPrepPage = lazyPage(() => import('./pages/ApplicationPrepPage.jsx'), 'ApplicationPrepPage');
const ApplicationTrackerPage = lazyPage(
  () => import('./pages/ApplicationTrackerPage.jsx'),
  'ApplicationTrackerPage'
);
const NotificationsPage = lazyPage(() => import('./pages/NotificationsPage.jsx'), 'NotificationsPage');
const JobSourcesPage = lazyPage(() => import('./pages/JobSourcesPage.jsx'), 'JobSourcesPage');
const IntegrationsPage = lazyPage(() => import('./pages/IntegrationsPage.jsx'), 'IntegrationsPage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage.jsx'), 'SettingsPage');
const ActivityLogsPage = lazyPage(() => import('./pages/ActivityLogsPage.jsx'), 'ActivityLogsPage');
const DemoCenterPage = lazyPage(() => import('./pages/DemoCenterPage.jsx'), 'DemoCenterPage');
const TestResultsPage = lazyPage(() => import('./pages/TestResultsPage.jsx'), 'TestResultsPage');
const HelpDocsPage = lazyPage(() => import('./pages/HelpDocsPage.jsx'), 'HelpDocsPage');

function PageFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center p-6">
      <div className="glass-card rounded-2xl px-6 py-4 text-sm font-medium text-white">
        Loading view...
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <SpatialProvider>
        <AuthProvider>
          <AgentProvider>
            <HavenRoomBackdrop />
            <HavenToast />
            <BrowserRouter basename={import.meta.env.BASE_URL}>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                {/* Public Routes */}
                <Route path="/" element={<LandingPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ForgotPasswordPage />} />

                {/* Onboarding */}
                <Route
                  path="/onboarding"
                  element={
                    <ProtectedRoute>
                      <OnboardingPage />
                    </ProtectedRoute>
                  }
                />

                {/* Authenticated Workspace */}
                <Route
                  element={
                    <ProtectedRoute>
                      <DashboardLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/resumes" element={<ResumesPage />} />
                  <Route path="/resumes/analyzer" element={<ResumeAnalyzerPage />} />
                  <Route path="/resumes/generator" element={<ResumeGeneratorPage />} />
                  <Route path="/resumes/:id/preview" element={<ResumePreviewPage />} />
                  <Route path="/jobs" element={<JobDiscoveryPage />} />
                  <Route path="/jobs/:id" element={<JobDetailsPage />} />
                  <Route path="/jobs/:id/match" element={<JobMatchingPage />} />
                  <Route path="/agent" element={<AgentPage />} />
                  <Route path="/agent/settings" element={<AgentSettingsPage />} />
                  <Route path="/applications" element={<ApplicationTrackerPage />} />
                  <Route path="/applications/prepare" element={<ApplicationPrepPage />} />
                  <Route path="/applications/prepare/:jobId" element={<ApplicationPrepPage />} />
                  <Route path="/notifications" element={<NotificationsPage />} />
                  <Route path="/job-sources" element={<JobSourcesPage />} />
                  <Route path="/integrations" element={<IntegrationsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/activity-logs" element={<ActivityLogsPage />} />
                  <Route path="/demo" element={<DemoCenterPage />} />
                  <Route path="/test-results" element={<TestResultsPage />} />
                  <Route path="/help" element={<HelpDocsPage />} />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AgentProvider>
      </AuthProvider>
      </SpatialProvider>
    </ThemeProvider>
  );
}
