import { useEffect, useRef } from 'react';
import {
  HashRouter,
  MemoryRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DataProvider } from './context/DataContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastContainer } from './components/common/ToastContainer';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { SharesPage } from './pages/SharesPage';
import { CommittedSharesPage } from './pages/CommittedSharesPage';
import { LoansHubPage } from './pages/LoansHubPage';
import { PayrollPage } from './pages/PayrollPage';
import { DueCalendarPage } from './pages/DueCalendarPage';
import { MembersPage } from './pages/MembersPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { CoMakerPage } from './pages/CoMakerPage';
import { SettingsPage } from './pages/SettingsPage';
import { GroupAdminPage } from './pages/GroupAdminPage';
import { MyGroupsPage } from './pages/MyGroupsPage';
import { InviteClaimPage } from './pages/InviteClaimPage';
import { SelectGroupPage } from './pages/SelectGroupPage';
import { LoginPage } from './pages/LoginPage';
import { getPendingInvite } from './utils/pendingInvite';
import type { UserProfile } from './types';

/**
 * After "Sign in with Google" from an invite link, the OAuth redirect drops the
 * URL hash (#/invite/<token>). The token is kept in localStorage, so once the
 * app is back on the dashboard/login root we send the invitee to the claim page.
 * Only fires once per page load so the invitee can still choose to browse away.
 */
export function PendingInviteRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const routedRef = useRef(false);

  useEffect(() => {
    if (routedRef.current) return;
    const token = getPendingInvite();
    if (!token) return;
    if (location.pathname.startsWith('/invite/')) return;
    if (location.pathname === '/' || location.pathname === '/login') {
      routedRef.current = true;
      navigate(`/invite/${encodeURIComponent(token)}`, { replace: true });
    }
  }, [location.pathname, navigate]);

  return null;
}

/**
 * Route wrapper for protected pages.
 * Redirects unauthenticated users to `/login` with location state preserved.
 * Renders the protected page inside the responsive `AppShell` (Navbar + Sidebar).
 */
export function ProtectedLayout() {
  const { isAuthenticated, currentUser } = useAuth();
  const location = useLocation();

  if (!isAuthenticated || !currentUser) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export function TreasurerOnlyRoute() {
  const { isTreasurer } = useAuth();
  if (!isTreasurer) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

export function SuperAdminOnlyRoute() {
  const { isSuperAdmin } = useAuth();
  if (!isSuperAdmin) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

/**
 * Core application route definitions.
 */
export function AppRoutes() {
  const { isAuthenticated, currentUser, isSuperAdmin } = useAuth();
  const userKey = (currentUser as any)?.authUserId || (currentUser as any)?.id;
  let hasGroupSelection = true;
  try {
    if (import.meta.env.MODE !== 'test' && isAuthenticated && currentUser && !isSuperAdmin && userKey && typeof window !== 'undefined') {
      const stored = window.localStorage.getItem('huluga_active_group_' + userKey);
      hasGroupSelection = !!stored || !!(currentUser as any)?.groupId;
    }
  } catch {}

  return (
    <>
      <PendingInviteRedirect />
      <Routes>
      {/* Protected routes wrapped in AppShell */}
      <Route element={<ProtectedLayout />}>
        {isSuperAdmin ? (
          <>
            <Route path="/admin" element={<GroupAdminPage />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </>
        ) : (
          <>
            <Route path="/" element={hasGroupSelection ? <DashboardPage /> : <Navigate to="/select-group" replace />} />
            <Route path="/co-maker" element={<CoMakerPage />} />
            <Route path="/downloads" element={<DownloadsPage />} />
            <Route element={<TreasurerOnlyRoute />}>
              <Route path="/payroll" element={<PayrollPage />} />
              <Route path="/shares" element={<SharesPage />} />
              <Route path="/committed-shares" element={<CommittedSharesPage />} />
              <Route path="/loans" element={<LoansHubPage />} />
              <Route path="/calendar" element={<DueCalendarPage />} />
              <Route path="/members" element={<MembersPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              {/* Legacy routes redirect to their new tabbed locations */}
              <Route path="/funds" element={<Navigate to="/shares" replace />} />
              <Route path="/dividends" element={<Navigate to="/shares?tab=dividends" replace />} />
              <Route path="/applications" element={<Navigate to="/loans?tab=applications" replace />} />
              <Route path="/my-groups" element={<MyGroupsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
            <Route path="/select-group" element={<SelectGroupPage />} />
            <Route path="/admin" element={<Navigate to="/" replace />} />
          </>
        )}
      </Route>

      <Route path="/invite/:token" element={<InviteClaimPage />} />

      {/* Authentication Route: Redirects to admin (super admin) or home */}
      <Route
        path="/login"
        element={
          isAuthenticated && currentUser ? (
            <Navigate to={isSuperAdmin ? '/admin' : '/'} replace />
          ) : (
            <LoginPage />
          )
        }
      />

      {/* Catch-all Fallback Route */}
      <Route
        path="*"
        element={
          <Navigate to={isAuthenticated && currentUser ? (isSuperAdmin ? '/admin' : '/') : '/login'} replace />
        }
      />
      </Routes>
    </>
  );
}

export interface AppProps {
  initialUser?: UserProfile | null;
  useMemoryRouter?: boolean;
  initialEntries?: string[];
}

/**
 * Root Application Component.
 * Provider Hierarchy: ToastProvider -> AuthProvider -> DataProvider -> Router -> ToastContainer + AppRoutes.
 */
export function App({ initialUser, useMemoryRouter = false, initialEntries }: AppProps = {}) {
  const RouterComponent = useMemoryRouter ? MemoryRouter : HashRouter;
  const routerProps = useMemoryRouter ? { initialEntries: initialEntries ?? ['/'] } : {};

  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider initialUser={initialUser}>
          <DataProvider>
            <RouterComponent {...routerProps}>
              <ToastContainer />
              <AppRoutes />
            </RouterComponent>
          </DataProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
