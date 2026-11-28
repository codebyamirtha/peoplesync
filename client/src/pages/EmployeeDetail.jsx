import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Mail, Phone, MapPin, Building2, Briefcase, CalendarDays, UserRound, Clock, Pencil, History, ShieldCheck } from 'lucide-react';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Card, Avatar, EmploymentBadge, Badge, Button, PageLoader, ErrorState, StatusBadge, EmptyState } from '../components/ui/index.js';
import EmployeeFormModal from '../components/EmployeeFormModal.jsx';
import { fmtDate, fmtTime, fmtHours, num } from '../utils/format.js';
import { ROLE_LABEL } from '../utils/constants.js';

export default function EmployeeDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [editing, setEditing] = useState(false);
  const { data: e, loading, error, reload } = useApi(`/employees/${id}`);
  const { data: options } = useApi('/employees/options', {}, { enabled: can('employees.manage') });
  if (loading && !e) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const s = e.attendance_summary || {};
  const info = [
    [Mail, 'Email', e.email], [Phone, 'Phone', e.phone || '—'], [Building2, 'Department', e.department_name || '—'],
    [Briefcase, 'Designation', e.designation_title || '—'], [UserRound, 'Reporting manager', e.manager_name || '—'],
    [CalendarDays, 'Joining date', fmtDate(e.joining_date)], [Clock, 'Shift', e.shift_name || 'Default'],
    [MapPin, 'Location', e.work_location || '—'], [CalendarDays, 'Date of birth', fmtDate(e.date_of_birth)],
  ];
  return (
    <>
      <button onClick={() => nav(-1)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />Back</button>
      <div className="card mb-6 flex flex-col gap-5 p-6 md:flex-row md:items-center">
        <Avatar name={e.full_name} src={e.profile_image_url} size="xl" />
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{e.full_name}</h1>
            <EmploymentBadge status={e.status} />
            {e.role && <Badge tone="navy">{ROLE_LABEL[e.role]}</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-500">{e.designation_title} · {e.department_name} · <span className="font-mono">{e.employee_code}</span></p>
          <p className="mt-1 text-xs text-slate-400">{e.employment_type}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/attendance/history?employee_id=${e.id}`}><Button variant="secondary" icon={History}>Attendance</Button></Link>
          {can('employees.manage') && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Employee information">
          <dl className="space-y-4">
            {info.map(([Icon, k, v]) => (
              <div key={k} className="flex gap-3">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0"><dt className="text-xs text-slate-500">{k}</dt><dd className="truncate text-sm font-medium text-slate-800">{v}</dd></div>
              </div>
            ))}
          </dl>
        </Card>
        <div className="space-y-6 xl:col-span-2">
          <Card title="Last 30 days" subtitle="Attendance summary">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[['Present', s.present], ['Late', s.late], ['Absent', s.absent], ['Half day', s.half_day], ['WFH', s.wfh], ['Leave', s.on_leave], ['Days recorded', s.total_days], ['Avg hours', s.avg_hours ?? '—']].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2.5"><p className="text-xs text-slate-500">{k}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{typeof v === 'number' ? num(v) : v}</p></div>
              ))}
            </div>
          </Card>
          <Card title="Recent attendance" noPad>
            {e.recent_attendance.length ? (
              <div className="overflow-x-auto"><table className="min-w-full">
                <thead><tr><th className="table-th">Date</th><th className="table-th">Status</th><th className="table-th">In</th><th className="table-th">Out</th><th className="table-th">Hours</th></tr></thead>
                <tbody>{e.recent_attendance.map((r) => (
                  <tr key={r.id} className="table-row">
                    <td className="table-td font-medium text-slate-900">{fmtDate(r.attendance_date, { weekday: true })}</td>
                    <td className="table-td"><div className="flex items-center gap-2"><StatusBadge status={r.status} />{r.is_flagged ? <ShieldCheck className="h-4 w-4 text-red-500" aria-label="AttendSure flag" /> : null}</div></td>
                    <td className="table-td tabular-nums">{fmtTime(r.check_in)}</td><td className="table-td tabular-nums">{fmtTime(r.check_out)}</td><td className="table-td tabular-nums">{fmtHours(r.work_minutes)}</td>
                  </tr>))}</tbody>
              </table></div>
            ) : <EmptyState title="No attendance records" />}
          </Card>
          {e.direct_reports.length > 0 && (
            <Card title={`Direct reports (${e.direct_reports.length})`}>
              <div className="grid gap-2 sm:grid-cols-2">
                {e.direct_reports.map((r) => (
                  <Link key={r.id} to={`/employees/${r.id}`} className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2 hover:border-slate-300">
                    <Avatar name={r.full_name} size="sm" /><div><p className="text-sm font-medium text-slate-800">{r.full_name}</p><p className="font-mono text-xs text-slate-500">{r.employee_code}</p></div>
                  </Link>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
      {editing && <EmployeeFormModal open employee={e} options={options} onClose={() => setEditing(false)} onSaved={reload} />}
    </>
  );
}
