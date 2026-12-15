import { useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, ChevronRight, CircleHelp, LayoutDashboard, ListChecks, LogOut,
  Menu, Plus, Settings2, ShieldCheck, Users, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { apiErrorMessage } from '../api/client.js';
import { initials } from '../domain/issue.js';

const mainLinks = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/issues', label: 'My issues', icon: ListChecks },
  { to: '/issues/new', label: 'Create issue', icon: Plus },
];
const adminLinks = [
  { to: '/admin', label: 'Admin dashboard', icon: ShieldCheck, end: true },
  { to: '/admin/issues', label: 'All issues', icon: Activity },
  { to: '/admin/users', label: 'User management', icon: Users },
  { to: '/admin/categories', label: 'Categories', icon: Settings2 },
];

function SidebarContent({ user, setMobileOpen, loggingOut, handleLogout }) {
  return (
    <>
      <Link to="/dashboard" className="brand" onClick={() => setMobileOpen(false)}>
        <span className="brand-mark">R</span>
        <span><strong>ResolveIQ</strong><small>Issue workspace</small></span>
      </Link>
      <nav className="sidebar-nav" aria-label="Main navigation">
        <p className="nav-section">WORKSPACE</p>
        {mainLinks.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/issues'} onClick={() => setMobileOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
          </NavLink>
        ))}
        {user?.role === 'ADMIN' && (
          <>
            <p className="nav-section nav-section-spaced">ADMINISTRATION</p>
            {adminLinks.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} onClick={() => setMobileOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              </NavLink>
            ))}
          </>
        )}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-help"><CircleHelp size={17} /><span>Need help?</span><ChevronRight size={15} /></div>
        <div className="sidebar-user">
          <span className="avatar">{initials(user)}</span>
          <span className="sidebar-user-info"><strong>{user?.username}</strong><small>{user?.role === 'ADMIN' ? 'Administrator' : 'Member'}</small></span>
          <button type="button" className="icon-button logout-button" title="Sign out" aria-label="Sign out" disabled={loggingOut} onClick={handleLogout}>
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const { notify } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const pageName = useMemo(() => {
    const routeNames = [
      ['/admin/categories', 'Categories'],
      ['/admin/users', 'User management'],
      ['/admin/issues', 'All issues'],
      ['/admin', 'Admin dashboard'],
      ['/issues/new', 'Create issue'],
      ['/issues/', 'Issue details'],
      ['/issues', 'My issues'],
      ['/dashboard', 'Overview'],
    ];
    return routeNames.find(([path]) => location.pathname.startsWith(path))?.[1] || 'Workspace';
  }, [location.pathname]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      notify(apiErrorMessage(error), 'error');
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="app-shell">
      {mobileOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
        <SidebarContent user={user} setMobileOpen={setMobileOpen} loggingOut={loggingOut} handleLogout={handleLogout} />
        <button className="mobile-close icon-button" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={18} /></button>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{pageName}</strong></div>
          <div className="topbar-right">
            <span className="topbar-date">Resolve issues with clarity</span>
            <span className="avatar avatar-small">{initials(user)}</span>
          </div>
        </header>
        <main className="page-content"><Outlet /></main>
      </div>
    </div>
  );
}
