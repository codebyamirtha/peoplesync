import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import ErrorBoundary from '../ErrorBoundary.jsx';
import clsx from 'clsx';
import toast from 'react-hot-toast';
import Sidebar from './Sidebar.jsx';
import Topbar from './Topbar.jsx';
import { ConfirmDialog } from '../ui/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import DemoBanner from '../DemoBanner.jsx';
import LiveToaster from '../LiveToaster.jsx';

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('peoplesync.sidebar') === 'collapsed');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const { logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const toggle = () => setCollapsed((c) => { localStorage.setItem('peoplesync.sidebar', c ? 'open' : 'collapsed'); return !c; });
  const doLogout = async () => { await logout(); setConfirmLogout(false); toast.success('Signed out'); nav('/login'); };

  return (
    <div className="min-h-screen bg-white">
      <Sidebar collapsed={collapsed} onToggle={toggle} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} onLogout={() => setConfirmLogout(true)} />
      <div className={clsx('transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <DemoBanner />
        <Topbar onOpenMobile={() => setMobileOpen(true)} onLogout={() => setConfirmLogout(true)} />
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <ErrorBoundary resetKey={loc.pathname}><Outlet /></ErrorBoundary>
        </main>
      </div>
      <LiveToaster />
      <ConfirmDialog open={confirmLogout} onClose={() => setConfirmLogout(false)} onConfirm={doLogout} title="Sign out of PeopleSync?" message="You’ll need to sign in again to access your workspace." confirmLabel="Sign out" variant="primary" />
    </div>
  );
}
