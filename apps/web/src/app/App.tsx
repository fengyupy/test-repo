import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { AppShell } from '../components/AppShell';
import { Loading } from '../components/ui';
import { LoginPage } from '../features/auth/LoginPage';
import { ApplicationsPage } from '../features/applications/ApplicationsPage';
import { ApplicationDetailPage } from '../features/applications/ApplicationDetailPage';
import { VersionsPage } from '../features/versions/VersionsPage';
import { VersionFormPage } from '../features/versions/VersionFormPage';
import { VersionDetailPage } from '../features/versions/VersionDetailPage';
import { UsersPage } from '../features/users/UsersPage';
import { SecurityAuditPage } from '../features/audit/SecurityAuditPage';

function RequireAuth() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!session)
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  return <AppShell />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/applications" element={<ApplicationsPage />} />
        <Route path="/applications/:appId" element={<ApplicationDetailPage />} />
        <Route path="/versions" element={<VersionsPage />} />
        <Route path="/versions/new" element={<VersionFormPage />} />
        <Route path="/versions/:versionId/edit" element={<VersionFormPage />} />
        <Route path="/versions/:versionId" element={<VersionDetailPage />} />
        <Route path="/admin/users" element={<UsersPage />} />
        <Route path="/admin/security-audit" element={<SecurityAuditPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/applications" replace />} />
    </Routes>
  );
}
