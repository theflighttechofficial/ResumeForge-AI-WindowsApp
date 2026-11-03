import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import type { ComponentType } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AppProvider, useApp } from '@/lib/app';
import { ThemeProvider, useTheme } from '@/lib/theme';
import { ApiError } from '@/lib/api';
import { TooltipProvider } from '@/components/ui/misc';
import { AppShell } from '@/components/layout/AppShell';
import { CoreUnavailable, FullPageSpinner } from '@/components/layout/Guards';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import Dashboard from '@/pages/Dashboard';

// Route-level code splitting keeps start-up fast.
const Setup = lazy(() => import('@/pages/Setup'));
const SignIn = lazy(() => import('@/pages/SignIn'));
const LockScreen = lazy(() => import('@/pages/LockScreen'));
const BuilderEntry = lazy(() => import('@/pages/BuilderEntry'));
const Builder = lazy(() => import('@/pages/Builder'));
const Analyzer = lazy(() => import('@/pages/Analyzer'));
const Readiness = lazy(() => import('@/pages/Readiness'));
const Career = lazy(() => import('@/pages/Career'));
const Toolkit = lazy(() => import('@/pages/Toolkit'));
const AnalysisPage = lazy(() => import('@/pages/AnalysisPage'));
const JobMatcher = lazy(() => import('@/pages/JobMatcher'));
const Optimize = lazy(() => import('@/pages/Optimize'));
const Versions = lazy(() => import('@/pages/Versions'));
const Preview = lazy(() => import('@/pages/Preview'));
const Jobs = lazy(() => import('@/pages/Jobs'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Settings = lazy(() => import('@/pages/Settings'));
const Learn = lazy(() => import('@/pages/Learn'));
const Help = lazy(() => import('@/pages/Help'));
const NotFound = lazy(() => import('@/pages/NotFound'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // the API runs on this computer: always show current data when a page opens
      staleTime: 2_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster theme={resolved} position="bottom-right" richColors closeButton />;
}

/**
 * Pages hold state derived from the URL (which resume, which job). Re-mounting them when
 * that changes guarantees nothing from the previous resume or job is shown — or saved —
 * under the new one.
 */
function ById({ page: Page }: { page: ComponentType }) {
  const { id } = useParams();
  return <Page key={id} />;
}
function BySearch({ page: Page }: { page: ComponentType }) {
  const { search } = useLocation();
  return <Page key={search} />;
}

function Root() {
  const { status, profile } = useApp();
  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'unreachable') return <CoreUnavailable />;
  if (status === 'locked') return <Suspense fallback={<FullPageSpinner />}><SignIn /></Suspense>;
  if (status === 'signed_out') return <Suspense fallback={<FullPageSpinner />}><LockScreen /></Suspense>;
  return (
    <HashRouter>
      <ErrorBoundary>
        <Suspense fallback={<FullPageSpinner />}>
          <Routes>
            <Route path="setup" element={<Setup />} />
            {!profile?.preferences.setupComplete ? (
              <Route path="*" element={<Navigate to="/setup" replace />} />
            ) : (
              <Route element={<AppShell />}>
                <Route index element={<Dashboard />} />
                <Route path="resumes" element={<Versions />} />
                <Route path="resumes/import" element={<Analyzer />} />
                <Route path="resumes/:id/edit" element={<ById page={Builder} />} />
                <Route path="resumes/:id/preview" element={<ById page={Preview} />} />
                <Route path="builder" element={<BuilderEntry />} />
                <Route path="analysis/:id" element={<ById page={AnalysisPage} />} />
                <Route path="ats" element={<BySearch page={Readiness} />} />
                <Route path="match" element={<BySearch page={JobMatcher} />} />
                <Route path="optimize" element={<BySearch page={Optimize} />} />
                <Route path="applications" element={<Jobs />} />
                <Route path="career" element={<Career />} />
                <Route path="toolkit" element={<Toolkit />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="learn" element={<Learn />} />
                <Route path="help" element={<Help />} />
                <Route path="settings" element={<Settings />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            )}
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </HashRouter>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AppProvider>
            <Root />
          </AppProvider>
        </TooltipProvider>
        <ThemedToaster />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
