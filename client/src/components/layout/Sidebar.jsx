import { NavLink } from 'react-router-dom';
import clsx from 'clsx';
import { LayoutDashboard, Users, CalendarCheck2, History, ShieldCheck, CalendarDays, BarChart3, Building2, Settings, LogOut, PanelLeftClose, PanelLeftOpen, X, Network } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import Logo from './Logo.jsx';

export function useNavItems() {
  const { can } = useAuth();
  return [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    can('employees.view_all', 'employees.view_team') && { to: '/employees', label: 'Employees', icon: Users },
    { section: 'Attendance' },
    { to: '/attendance', label: 'Attendance', icon: CalendarCheck2 },
    { to: '/attendance/history', label: 'Attendance History', icon: History },
    { to: '/attendsure', label: 'AttendSure', icon: ShieldCheck, tag: 'Smart' },
    { section: 'Workforce' },
    { to: '/leave', label: 'Leave Management', icon: CalendarDays },
    { to: '/org-chart', label: 'Org Chart', icon: Network },
    can('reports.view') && { to: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
    can('org.manage') && { to: '/departments', label: 'Departments', icon: Building2 },
    { to: '/settings', label: 'Settings', icon: Settings },
  ].filter(Boolean);
}

function NavItem({ item, collapsed, onNavigate }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.end} onClick={onNavigate} title={collapsed ? item.label : undefined}
      className={({ isActive }) => clsx(
        'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors',
        isActive ? 'bg-navy-50 text-navy-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
        collapsed && 'justify-center px-0',
      )}>
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-navy-700" />}
          <Icon className={clsx('h-[18px] w-[18px] shrink-0', isActive ? 'text-navy-700' : 'text-slate-400 group-hover:text-slate-600')} strokeWidth={1.9} />
          {!collapsed && <span className="truncate">{item.label}</span>}
          {!collapsed && item.tag && <span className="ml-auto rounded bg-navy-800 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white">{item.tag}</span>}
        </>
      )}
    </NavLink>
  );
}

export default function Sidebar({ collapsed, onToggle, mobileOpen, onCloseMobile, onLogout }) {
  const items = useNavItems();
  const body = (isMobile) => (
    <div className="flex h-full flex-col">
      <div className={clsx('flex h-16 items-center border-b border-slate-100', collapsed && !isMobile ? 'justify-center px-2' : 'justify-between px-5')}>
        <Logo collapsed={collapsed && !isMobile} />
        {isMobile && <button onClick={onCloseMobile} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Close menu"><X className="h-5 w-5" /></button>}
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4 scrollbar-thin">
        {items.map((item, i) => item.section
          ? (collapsed && !isMobile ? <div key={i} className="mx-3 my-3 border-t border-slate-100" /> : <p key={i} className="px-3 pb-1.5 pt-5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{item.section}</p>)
          : <NavItem key={item.to} item={item} collapsed={collapsed && !isMobile} onNavigate={isMobile ? onCloseMobile : undefined} />)}
      </nav>
      <div className="space-y-0.5 border-t border-slate-100 p-3">
        <button onClick={onLogout} title={collapsed ? 'Logout' : undefined}
          className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700', collapsed && !isMobile && 'justify-center px-0')}>
          <LogOut className="h-[18px] w-[18px]" strokeWidth={1.9} />{(!collapsed || isMobile) && 'Logout'}
        </button>
        {!isMobile && (
          <button onClick={onToggle} className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] text-slate-400 hover:bg-slate-50 hover:text-slate-700', collapsed && 'justify-center px-0')}>
            {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <><PanelLeftClose className="h-[18px] w-[18px]" />Collapse</>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className={clsx('fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200 bg-white transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-64')}>{body(false)}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30" onClick={onCloseMobile} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-pop animate-fade-in">{body(true)}</aside>
        </div>
      )}
    </>
  );
}
