import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, Menu, Search, ChevronDown, UserCircle2, KeyRound, LogOut, CheckCheck } from 'lucide-react';
import { api } from '../../api/client.js';
import { onLive } from '../../live.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDebounce } from '../../hooks/useApi.js';
import { Avatar } from '../ui/index.js';
import { timeAgo } from '../../utils/format.js';
import { ROLE_LABEL } from '../../utils/constants.js';
import { useNavItems } from './Sidebar.jsx';
import { LiveBadge } from '../LiveToaster.jsx';

function useOutside(ref, onOut) {
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && onOut();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [ref, onOut]);
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const dq = useDebounce(q, 250);
  const nav = useNavigate();
  const ref = useRef(null);
  const pages = useNavItems().filter((i) => i.to && i.label.toLowerCase().includes(q.toLowerCase()) && q);
  useOutside(ref, () => setOpen(false));
  useEffect(() => {
    if (dq.trim().length < 2) { setResults([]); return; }
    api.get('/search', { params: { q: dq } }).then((r) => setResults(r.data.data.employees)).catch(() => setResults([]));
  }, [dq]);
  useEffect(() => {
    const k = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); ref.current?.querySelector('input')?.focus(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const go = (to) => { nav(to); setOpen(false); setQ(''); };
  return (
    <div ref={ref} className="relative hidden w-full max-w-md md:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        placeholder="Search employees, pages…" className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-14 text-sm placeholder:text-slate-400 focus:border-navy-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-navy-100" />
      <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[10px] font-medium text-slate-400">Ctrl K</kbd>
      {open && q.length > 0 && (
        <div className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop animate-fade-in">
          {pages.length > 0 && <p className="px-3 pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Pages</p>}
          {pages.map((p) => (
            <button key={p.to} onClick={() => go(p.to)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"><p.icon className="h-4 w-4 text-slate-400" />{p.label}</button>
          ))}
          {results.length > 0 && <p className="px-3 pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Employees</p>}
          {results.map((e) => (
            <button key={e.id} onClick={() => go(`/employees/${e.id}`)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
              <Avatar name={e.full_name} src={e.profile_image_url} size="xs" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800">{e.full_name}</span><span className="block truncate text-xs text-slate-500">{e.employee_code} · {e.designation_title}</span></span>
            </button>
          ))}
          {!pages.length && !results.length && <p className="px-3 py-4 text-center text-sm text-slate-500">{q.length < 2 ? 'Keep typing…' : 'No matches found'}</p>}
          <div className="h-1.5" />
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef(null);
  const nav = useNavigate();
  useOutside(ref, () => setOpen(false));
  const load = () => api.get('/notifications').then((r) => { setItems(r.data.data); setUnread(r.data.unread); }).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 60000); const off = onLive((ev, meta) => { if (meta.dataChanged) load(); }); return () => { clearInterval(t); off(); }; }, []);
  const openItem = async (n) => {
    if (!n.is_read) { await api.patch(`/notifications/${n.id}/read`).catch(() => {}); load(); }
    setOpen(false);
    if (n.link) nav(n.link);
  };
  const readAll = async () => { await api.patch('/notifications/read-all'); load(); };
  return (
    <div ref={ref} className="relative">
      <button onClick={() => { setOpen((o) => !o); if (!open) load(); }} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label="Notifications">
        <Bell className="h-5 w-5" strokeWidth={1.8} />
        {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white ring-2 ring-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop animate-fade-in">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {unread > 0 && <button onClick={readAll} className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>}
          </div>
          <div className="max-h-96 overflow-y-auto scrollbar-thin">
            {items.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">You’re all caught up</p>}
            {items.map((n) => (
              <button key={n.id} onClick={() => openItem(n)} className={clsx('flex w-full gap-3 border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50', !n.is_read && 'bg-navy-50/40')}>
                <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.is_read ? 'bg-transparent' : 'bg-navy-600')} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-slate-800">{n.title}</span>
                  <span className="block text-xs leading-5 text-slate-500">{n.message}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-400">{timeAgo(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileMenu({ onLogout }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 hover:bg-slate-100">
        <Avatar name={user.full_name} src={user.profile_image_url} size="sm" />
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-[13px] font-semibold text-slate-800">{user.full_name}</span>
          <span className="block text-[11px] text-slate-500">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-pop animate-fade-in">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <Link to="/settings?tab=profile" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><UserCircle2 className="h-4 w-4 text-slate-400" />My profile</Link>
          <Link to="/settings?tab=password" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><KeyRound className="h-4 w-4 text-slate-400" />Change password</Link>
          <button onClick={onLogout} className="flex w-full items-center gap-2.5 border-t border-slate-100 px-4 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}

export default function Topbar({ onOpenMobile, onLogout }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
      <button onClick={onOpenMobile} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
      <GlobalSearch />
      <div className="ml-auto flex items-center gap-1.5">
        <LiveBadge />
        <Notifications />
        <div className="mx-1 h-6 w-px bg-slate-200" />
        <ProfileMenu onLogout={onLogout} />
      </div>
    </header>
  );
}
