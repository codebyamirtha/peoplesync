import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { LogIn, LogOut, Home, CloudRain, FilePenLine, Plane, ShieldAlert, Bell, MapPin } from 'lucide-react';
import { onLive, onLiveStatus } from '../live.js';
import { useAuth } from '../context/AuthContext.jsx';
import { fmtTime } from '../utils/format.js';

/** Is this live event about someone the signed-in user may see? */
function relevant(evt, user) {
  if (evt.type === 'notification') return evt.user_id === user.id;
  if (evt.admins_only) return user.role === 'admin' || user.permissions.includes('attendance.corrections.approve');
  if (user.role === 'admin' || user.permissions.includes('employees.view_all')) return true;
  if (!user.employee_id) return false;
  if (evt.employee_id === user.employee_id) return true;
  return user.permissions.includes('employees.view_team') && evt.manager_id === user.employee_id;
}

function describe(evt) {
  const who = evt.employee_name;
  if (evt.type === 'attendance') {
    if (evt.action === 'CHECK_IN') return { icon: evt.status === 'Work From Home' ? Home : LogIn, tone: evt.status === 'Late' ? '#f59e0b' : '#10b981', title: `${who} ${evt.status === 'Work From Home' ? 'started working from home' : 'checked in'}`, sub: `${fmtTime(evt.time)}${evt.status === 'Late' ? ' · Late' : ''}` };
    if (evt.action === 'CHECK_OUT') return { icon: LogOut, tone: '#64748b', title: `${who} checked out`, sub: fmtTime(evt.time) };
    return null;
  }
  if (evt.type === 'exception' && evt.types?.length && !['RESOLVED', 'DISMISSED'].includes(evt.action)) {
    const off = evt.types.includes('Off-site Check-in') || evt.types.includes('Outside Geofence');
    return { icon: off ? MapPin : ShieldAlert, tone: '#f59e0b', title: `AttendSure: ${evt.types.join(', ')}`, sub: who };
  }
  if (evt.type === 'correction') {
    if (evt.action === 'SUBMITTED') return { icon: FilePenLine, tone: '#7c3aed', title: 'New correction request', sub: `${who} · ${evt.date}`, link: '/attendsure?tab=corrections' };
    return null; // the employee gets a notification instead
  }
  if (evt.type === 'leave' && evt.action === 'SUBMITTED') return { icon: Plane, tone: '#7c3aed', title: 'New leave request', sub: `${who} · ${evt.days} day(s) ${evt.leave_type}`, link: '/leave?view=team' };
  if (evt.type === 'incident' && evt.action === 'DETECTED') return { icon: CloudRain, tone: '#0ea5e9', title: `Rain Mode: ${evt.late_share}% of ${evt.location} arrived late`, sub: `${evt.late_count} of ${evt.total_count} on ${evt.date}. Review the delay incident`, link: '/attendsure?tab=incidents' };
  if (evt.type === 'notification') return { icon: Bell, tone: '#1f3554', title: evt.title, sub: evt.message, link: evt.link };
  return null;
}

/** Shows real-time toasts for activity the user is allowed to see. */
export default function LiveToaster() {
  const { user } = useAuth();
  const nav = useNavigate();
  useEffect(() => {
    if (!user) return undefined;
    return onLive((events) => {
      events.forEach((evt) => {
        if (evt.actor_user_id && evt.actor_user_id === user.id) return; // don't announce your own actions
        if (!relevant(evt, user)) return;
        const d = describe(evt);
        if (!d) return;
        const Icon = d.icon;
        toast.custom((t) => (
          <button type="button" onClick={() => { toast.dismiss(t.id); if (d.link) nav(d.link); }}
            className={`flex w-[340px] items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-pop transition-all ${t.visible ? 'animate-fade-in' : 'opacity-0'}`}
            style={{ borderLeft: `4px solid ${d.tone}` }}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: d.tone }} />
            <span className="min-w-0"><span className="block text-[13px] font-semibold text-slate-900">{d.title}</span>{d.sub && <span className="block truncate text-xs text-slate-500">{d.sub}</span>}</span>
            <span className="ml-auto shrink-0 rounded bg-emerald-50 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-emerald-700">Live</span>
          </button>
        ), { duration: 5000, position: 'top-right' });
      });
    });
  }, [user, nav]);
  return null;
}

/** "Live" pill for the top bar. */
export function LiveBadge() {
  const [s, setS] = useState({ connected: false, mode: 'off' });
  useEffect(() => onLiveStatus(setS), []);
  const on = s.connected;
  return (
    <span title={on ? (s.mode === 'demo' ? 'Live updates between browser tabs (demo mode)' : 'Connected for real-time updates') : 'Reconnecting…'}
      className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold sm:inline-flex ${on ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
      <span className={`h-2 w-2 rounded-full ${on ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,.2)]' : 'bg-slate-400'}`} />
      {on ? 'Live' : 'Offline'}
    </span>
  );
}
