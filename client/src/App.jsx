import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { AppLayout } from './components/AppLayout.jsx';
import { RequireAdmin, RequireAuth } from './components/ProtectedRoute.jsx';
import { LoadingPage } from './components/ui.jsx';

const LoginPage = lazy(() => import('./pages/auth/LoginPage.jsx'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const IssuesPage = lazy(() => import('./pages/IssuesPage.jsx'));
const IssueFormPage = lazy(() => import('./pages/IssueFormPage.jsx'));
const IssueDetailPage = lazy(() => import('./pages/IssueDetailPage.jsx'));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage.jsx'));
const AdminIssuesPage = lazy(() => import('./pages/admin/AdminIssuesPage.jsx'));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage.jsx'));
const AdminCategoriesPage = lazy(() => import('./pages/admin/AdminCategoriesPage.jsx'));

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingPage />;
  return <Navigate to={user ? '/dashboard' : '/login'} replace />;
}

function NotFound() {
  return <main className="auth-page"><div className="auth-card"><span className="eyebrow">404</span><h1>Page not found</h1><p>The page you’re looking for isn’t here.</p><Link className="button button-primary" to="/dashboard">Back to workspace</Link></div></main>;
}

function IssueDetailRoute() {
  const { id } = useParams();
  return <IssueDetailPage key={id} />;
}

export default function App() {
  return (
    <Suspense fallback={<LoadingPage />}>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/issues" element={<IssuesPage />} />
            <Route path="/issues/new" element={<IssueFormPage />} />
            <Route path="/issues/:id" element={<IssueDetailRoute />} />
            <Route path="/issues/:id/edit" element={<IssueFormPage />} />
            <Route element={<RequireAdmin />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/issues" element={<AdminIssuesPage />} />
              <Route path="/admin/users" element={<AdminUsersPage />} />
              <Route path="/admin/categories" element={<AdminCategoriesPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
