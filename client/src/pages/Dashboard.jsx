import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Users, UserCheck, UserX, Plane, Clock3, Percent, CalendarCheck2, UserPlus, FileDown, ClipboardCheck, ShieldCheck, ArrowRight,
  Cake, Award, PartyPopper, GraduationCap, CalendarDays, LogIn, LogOut, Pencil, FilePenLine, CalendarClock, Trash2, CloudRain, TrendingUp, Radio,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../hooks/useApi.js';
import { Card, StatCard, Button, Avatar, PageLoader, ErrorState, EmptyState, StatusBadge, Badge } from '../components/ui/index.js';
import { ChartTooltip, ChartLegend, axisProps, gridProps } from '../components/charts/ChartParts.jsx';
import CheckInCard from '../components/CheckInCard.jsx';
import { CHART_SERIES, NAVY, EXCEPTION_TYPES } from '../utils/constants.js';
import { fmtShortDate, fmtDate, fmtMonth, fmtTime, fmtHours, timeAgo, num, pct } from '../utils/format.js';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

const ACTIVITY = {
  CHECK_IN: [LogIn, 'checked in'], CHECK_OUT: [LogOut, 'checked out'], CREATE: [CalendarCheck2, 'attendance recorded'],
  UPDATE: [Pencil, 'attendance updated'], CORRECTION_APPROVED: [FilePenLine, 'correction approved'], LEAVE_SYNC: [Plane, 'on approved leave'],
  DELETE: [Trash2, 'record deleted'], AUTO_FLAG: [ShieldCheck, 'flagged'],
};

/** Remember previous stats and report which ones changed (for the live "+1 just now" bump). */
function useDeltas(stats) {
  const prev = useRef(null);
  const [deltas, setDeltas] = useState({});
  useEffect(() => {
    if (!stats) return undefined;
    if (prev.current) {
      const d = {};
      Object.keys(stats).forEach((k) => { const diff = Number(stats[k]) - Number(prev.current[k]); if (diff && Number.isFinite(diff) && Number.isInteger(diff)) d[k] = diff; });
      if (Object.keys(d).length) { setDeltas(d); const t = setTimeout(() => setDeltas({}), 8000); prev.current = stats; return () => clearTimeout(t); }
    }
    prev.current = stats;
    return undefined;
  }, [stats]);
  return deltas;
}
const isFresh = (dt) => dt && Date.now() - new Date(String(dt).replace(' ', 'T')).getTime() < 3 * 60 * 1000;

function ForecastStrip() {
  const { data } = useApi('/reports/forecast', { days: 5 }, { live: false });
  if (!data?.next_day) return null;
  const n = data.next_day;
  const cover = data.teams.filter((t) => t.needs_cover).map((t) => t.department);
  return (
    <Link to="/reports?tab=forecast" className="card mb-6 flex flex-col gap-3 p-4 transition-colors hover:border-slate-300 sm:flex-row sm:items-center">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700"><TrendingUp className="h-5 w-5" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">Forecast for {fmtDate(n.date, { weekday: true, year: false })}: <span className={n.below_normal ? 'text-amber-700' : 'text-emerald-700'}>{n.expected_rate}% expected</span> <span className="font-normal text-slate-500">(usual {data.usual_rate}%)</span></p>
        <p className="truncate text-xs text-slate-500">{n.likely_absent} likely absences{cover.length ? ` · ${cover.join(', ')} may need cover` : ''}{n.reasons[0] ? ` · ${n.reasons[0]}` : ''}</p>
      </div>
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700">View 2-week forecast<ArrowRight className="h-3.5 w-3.5" /></span>
    </Link>
  );
}
const EVENT_ICON = { Birthday: Cake, 'Work Anniversary': Award, Holiday: CalendarDays, Celebration: PartyPopper, Training: GraduationCap, Meeting: CalendarClock, Other: CalendarDays };

function UpcomingEvents({ events }) {
  if (!events?.length) return <EmptyState icon={CalendarDays} title="No upcoming events" message="Birthdays, anniversaries and holidays in the next 30 days appear here." />;
  return (
    <ul className="divide-y divide-slate-100">
      {events.map((e, i) => {
        const Icon = EVENT_ICON[e.type] || CalendarDays;
        return (
          <li key={i} className="flex items-center gap-3 px-5 py-3">
            {e.employee_id ? <Avatar name={e.title} src={e.profile_image_url} size="sm" /> : <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-50 text-navy-700"><Icon className="h-4 w-4" /></div>}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">{e.title}</p>
              <p className="text-xs text-slate-500">{fmtDate(e.date, { weekday: true })}</p>
            </div>
            <Badge tone={e.type === 'Holiday' ? 'violet' : e.type === 'Birthday' ? 'amber' : e.type === 'Work Anniversary' ? 'green' : 'navy'}><Icon className="h-3 w-3" />{e.type}</Badge>
          </li>
        );
      })}
    </ul>
  );
}

function AttendSureStrip() {
  const { data } = useApi('/attendsure/overview');
  if (!data) return null;
  return (
    <Card noPad className="mb-6">
      <div className="flex flex-col gap-4 p-5 2xl:flex-row 2xl:items-center">
        <div className="flex items-center gap-3 2xl:w-64">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-800 text-white"><ShieldCheck className="h-5 w-5" /></div>
          <div>
            <p className="text-sm font-semibold text-slate-900">AttendSure exceptions</p>
            <p className="text-xs text-slate-500">{data.totals.open} open · {data.totals.today} raised today</p>
          </div>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {EXCEPTION_TYPES.slice(0, 5).map((t) => {
            const c = data.by_type.find((x) => x.type === t)?.count || 0;
            return (
              <Link key={t} to={`/attendsure?tab=exceptions&type=${encodeURIComponent(t)}`} className="rounded-lg border border-slate-200 px-3 py-2.5 transition-colors hover:border-navy-300 hover:bg-navy-50/40">
                <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">{t}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{c}</p>
              </Link>
            );
          })}
          <Link to="/attendsure?tab=corrections" className="rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2.5 transition-colors hover:border-amber-300">
            <p className="truncate text-[11px] font-medium uppercase tracking-wide text-amber-800">Pending corrections</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-amber-900">{data.corrections.pending}</p>
          </Link>
        </div>
      </div>
    </Card>
  );
}

function OrgDashboard() {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const { data, loading, error, reload } = useApi('/dashboard');
  const deltas = useDeltas(data?.stats);
  if (loading && !data) return <PageLoader label="Loading dashboard…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const s = data.stats;
  const maxDept = Math.max(...data.department_distribution.map((d) => d.employees), 1);
  const inc = data.active_incident;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[13px] font-medium text-slate-500">{fmtDate(data.date, { weekday: true })}</p>
          <h1 className="mt-1 text-[22px] font-semibold tracking-tight">{greeting()}, {user.first_name || user.full_name}</h1>
          <p className="mt-1 text-sm text-slate-500">{user.role === 'admin' ? 'Here’s what’s happening across the organisation today.' : 'Here’s how your team is doing today.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('attendance.mark') && <Button icon={ClipboardCheck} onClick={() => nav('/attendance')}>Mark attendance</Button>}
          {can('employees.manage') && <Button variant="secondary" icon={UserPlus} onClick={() => nav('/employees?new=1')}>Add employee</Button>}
          {can('leave.approve') && <Button variant="secondary" icon={Plane} onClick={() => nav('/leave?view=team')}>Approvals{s.pending_leaves ? ` (${s.pending_leaves})` : ''}</Button>}
          {can('reports.view') && <Button variant="secondary" icon={FileDown} onClick={() => nav('/reports')}>Reports</Button>}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Total Employees" delta={deltas.total_employees} value={num(s.total_employees)} icon={Users} hint={`${s.new_this_month} joined this month`} onClick={can('employees.view_all', 'employees.view_team') ? () => nav('/employees') : undefined} />
        <StatCard label="Present Today" delta={deltas.present_today} value={num(s.present_today)} icon={UserCheck} tone="green" hint={`${s.work_from_home} WFH · ${s.checked_in_now} checked in now`} onClick={() => nav('/attendance')} />
        <StatCard label="Absent Today" delta={deltas.absent_today} value={num(s.absent_today)} icon={UserX} tone="red" hint={`${s.not_marked} not yet marked`} onClick={() => nav('/attendance')} />
        <StatCard label="On Leave" delta={deltas.on_leave} value={num(s.on_leave)} icon={Plane} tone="violet" hint={`${s.pending_leaves} pending approval`} onClick={() => nav('/leave?view=team')} />
        <StatCard label="Late Arrivals" delta={deltas.late_arrivals} value={num(s.late_arrivals)} icon={Clock3} tone="amber" hint="Validated by AttendSure" onClick={() => nav('/attendance/history?status=Late')} />
        <StatCard label="Attendance Rate" value={pct(s.attendance_percentage)} icon={Percent} tone="blue" hint="Present ÷ expected today" />
      </div>

      {inc && can('attendance.corrections.approve') && (
        <Link to="/attendsure?tab=incidents" className="mb-6 flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/70 p-4 transition-colors hover:bg-amber-50 sm:flex-row sm:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><CloudRain className="h-5 w-5" /></div>
          <div className="flex-1"><p className="font-semibold text-slate-900">Rain Mode: delay incident at {inc.location_name}</p><p className="text-sm text-slate-600">{inc.late_count} of {inc.total_count} employees ({inc.late_share}%) arrived late on {fmtDate(inc.incident_date, { weekday: true })}, against a usual {inc.baseline_share}%. Excuse them as one incident.</p></div>
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-navy-800">Review incident<ArrowRight className="h-4 w-4" /></span>
        </Link>
      )}

      {can('attendance.corrections.approve') && <AttendSureStrip />}
      {can('reports.view') && <ForecastStrip />}

      <div className="mb-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Daily attendance" subtitle="Last 30 days · records by status" action={<ChartLegend items={CHART_SERIES} />}>
          {data.daily_trend.length ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.daily_trend} margin={{ top: 4, right: 4, left: -18, bottom: 0 }} barCategoryGap="22%">
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="date" tickFormatter={fmtShortDate} {...axisProps} minTickGap={18} />
                  <YAxis allowDecimals={false} {...axisProps} axisLine={false} />
                  <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip labelFormatter={(d) => fmtDate(d, { weekday: true })} />} />
                  {CHART_SERIES.map((sr, i) => (
                    <Bar key={sr.key} dataKey={sr.key} name={sr.label} stackId="a" fill={sr.color} stroke="#fff" strokeWidth={1} radius={i === CHART_SERIES.length - 1 ? [3, 3, 0, 0] : 0} maxBarSize={22} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState title="No attendance yet" message="Attendance records from the last 30 days will appear here." />}
        </Card>

        <Card title="Department distribution" subtitle={`${num(s.total_employees)} employees across ${data.department_distribution.length} departments`}>
          <ul className="space-y-3.5">
            {data.department_distribution.map((d) => (
              <li key={d.department}>
                <div className="mb-1.5 flex items-center justify-between text-[13px]"><span className="font-medium text-slate-700">{d.department}</span><span className="tabular-nums text-slate-500">{d.employees}</span></div>
                <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-navy-600 transition-all" style={{ width: `${(d.employees / maxDept) * 100}%` }} title={`${d.department}: ${d.employees} employees`} /></div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Monthly attendance overview" subtitle="Attendance rate by month · last 6 months">
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.monthly_overview} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="month" tickFormatter={fmtMonth} {...axisProps} />
                <YAxis domain={[60, 100]} tickFormatter={(v) => `${v}%`} {...axisProps} axisLine={false} />
                <Tooltip content={<ChartTooltip labelFormatter={fmtMonth} valueFormatter={(v) => `${v}%`} hideZero={false} />} />
                <Line type="monotone" dataKey="attendance_percentage" name="Attendance rate" stroke={NAVY} strokeWidth={2} dot={{ r: 4, fill: '#fff', stroke: NAVY, strokeWidth: 2 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center">
            {['late', 'absent', 'on_leave'].map((k) => (
              <div key={k}><p className="text-[11px] uppercase tracking-wide text-slate-500">{k === 'on_leave' ? 'Leave days' : k}</p><p className="mt-0.5 font-semibold tabular-nums">{num(data.monthly_overview.at(-1)?.[k])}</p></div>
            ))}
          </div>
        </Card>

        <Card title={<span className="inline-flex items-center gap-2">Live activity<span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700"><Radio className="h-3 w-3" />Live</span></span>} noPad action={<Link to="/attendsure?tab=audit" className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline">Audit trail<ArrowRight className="h-3 w-3" /></Link>}>
          {data.recent_activities.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recent_activities.map((a) => {
                const [Icon, verb] = ACTIVITY[a.action] || [CalendarCheck2, a.action];
                return (
                  <li key={a.id} className={`flex items-center gap-3 px-5 py-3 transition-colors duration-700 ${isFresh(a.created_at) ? 'bg-emerald-50/70' : ''}`}>
                    <Avatar name={a.full_name} src={a.profile_image_url} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-700"><span className="font-medium text-slate-900">{a.full_name}</span> {verb}</p>
                      <p className="flex items-center gap-1.5 text-xs text-slate-500"><Icon className="h-3 w-3" />{a.action === 'CHECK_OUT' ? fmtHours(a.new_values?.work_minutes) : fmtTime(a.new_values?.check_in)} · {timeAgo(a.created_at)}</p>
                    </div>
                    {a.new_values?.status && <StatusBadge status={a.new_values.status} />}
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState title="No recent activity" />}
        </Card>

        <Card title="Upcoming events" subtitle="Next 30 days" noPad><UpcomingEvents events={data.upcoming_events} /></Card>
      </div>
    </>
  );
}

function MyDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi('/dashboard/me');
  if (loading && !data) return <PageLoader label="Loading dashboard…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const m = data.month || {};
  return (
    <>
      <div className="mb-6">
        <p className="text-[13px] font-medium text-slate-500">{fmtDate(data.date, { weekday: true })}</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight">{greeting()}, {user.first_name}</h1>
        <p className="mt-1 text-sm text-slate-500">{user.designation} · {user.department_name}</p>
      </div>
      <div className="mb-6 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-1"><CheckInCard onChange={reload} /></div>
        <div className="grid grid-cols-2 gap-4 xl:col-span-2 xl:grid-cols-3">
          <StatCard label="Attendance this month" value={pct(m.attendance_percentage)} icon={Percent} tone="blue" hint={`${num(m.days)} days recorded`} />
          <StatCard label="Late arrivals" value={num(m.late)} icon={Clock3} tone="amber" hint="This month" />
          <StatCard label="Hours logged" value={num(m.hours)} icon={CalendarCheck2} tone="green" hint={`Avg ${m.avg_hours || 0}h / day`} />
          <StatCard label="Leave taken" value={num(data.leave.days_taken)} icon={Plane} tone="violet" hint={`${data.leave.pending} request(s) pending`} />
          <StatCard label="Open exceptions" value={num(data.attendsure.open_exceptions)} icon={ShieldCheck} tone="red" hint="AttendSure flags on your records" />
          <StatCard label="Pending corrections" value={num(data.attendsure.pending_corrections)} icon={FilePenLine} tone="slate" hint="Awaiting manager review" />
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="My recent attendance" noPad action={<Link to="/attendance/history" className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline">Full history<ArrowRight className="h-3 w-3" /></Link>}>
          {data.recent_attendance.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead><tr><th className="table-th">Date</th><th className="table-th">Status</th><th className="table-th">Check in</th><th className="table-th">Check out</th><th className="table-th">Hours</th></tr></thead>
                <tbody>
                  {data.recent_attendance.map((r) => (
                    <tr key={r.id} className="table-row">
                      <td className="table-td font-medium text-slate-900">{fmtDate(r.attendance_date, { weekday: true })}</td>
                      <td className="table-td"><div className="flex items-center gap-2"><StatusBadge status={r.status} />{r.is_flagged ? <Badge tone="red"><ShieldCheck className="h-3 w-3" />Flagged</Badge> : null}</div></td>
                      <td className="table-td tabular-nums">{fmtTime(r.check_in)}</td>
                      <td className="table-td tabular-nums">{fmtTime(r.check_out)}</td>
                      <td className="table-td tabular-nums">{fmtHours(r.work_minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="No attendance yet" message="Check in to start recording your attendance." />}
        </Card>
        <Card title="Upcoming events" subtitle="Next 30 days" noPad><UpcomingEvents events={data.upcoming_events} /></Card>
      </div>
    </>
  );
}

export default function Dashboard() {
  const { can, user } = useAuth();
  if (!can('dashboard.view_org')) return <MyDashboard />;
  return (
    <>
      <OrgDashboard />
      {user.employee_id && user.role !== 'admin' && <div className="mt-6 max-w-md"><CheckInCard /></div>}
    </>
  );
}

export { UpcomingEvents };
