import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { Save, CheckCheck, RotateCcw, History, ShieldAlert, CalendarCheck2, ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { api, errorMessage } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageHeader, Card, Button, IconButton, SearchInput, Select, Input, TableWrap, PersonCell, TableSkeleton, EmptyState, ErrorState, Badge } from '../components/ui/index.js';
import CheckInCard from '../components/CheckInCard.jsx';
import { AuditModal } from '../components/AuditTimeline.jsx';
import { ATTENDANCE_STATUSES, STATUS_META } from '../utils/constants.js';
import { fmtDate, fmtHours, todayStr } from '../utils/format.js';

const NO_TIME = ['Absent', 'Leave'];
const t5 = (t) => (t ? String(t).slice(0, 5) : '');
const shiftDate = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const minutes = (a, b) => { if (!a || !b) return 0; const [h1, m1] = a.split(':').map(Number); const [h2, m2] = b.split(':').map(Number); return h2 * 60 + m2 - (h1 * 60 + m1); };

function MarkingSheet() {
  const [date, setDate] = useState(todayStr());
  const [dept, setDept] = useState('');
  const [search, setSearch] = useState('');
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);
  const [audit, setAudit] = useState(null);
  const q = useDebounce(search);
  const { data: options } = useApi('/employees/options');
  const { data, loading, error, reload } = useApi('/attendance/sheet', { date, department_id: dept, search: q });
  useEffect(() => { setEdits({}); }, [date]);

  const rows = useMemo(() => (data?.rows || []).map((r) => ({ ...r, ...(edits[r.employee_id] || {}), dirty: Boolean(edits[r.employee_id]) })), [data, edits]);
  const dirtyRows = rows.filter((r) => r.dirty);
  const invalid = dirtyRows.filter((r) => !r.status || (!NO_TIME.includes(r.status) && r.check_in && r.check_out && minutes(t5(r.check_in), t5(r.check_out)) <= 0));

  const edit = (r, patch) => setEdits((e) => {
    const base = e[r.employee_id] || { status: r.status, check_in: t5(r.check_in), check_out: t5(r.check_out) };
    const next = { ...base, ...patch };
    if (NO_TIME.includes(next.status)) { next.check_in = ''; next.check_out = ''; }
    return { ...e, [r.employee_id]: next };
  });

  const markUnmarkedPresent = () => {
    const add = {};
    rows.filter((r) => !r.status && !r.dirty).forEach((r) => { add[r.employee_id] = { status: 'Present', check_in: t5(r.shift_start), check_out: date < todayStr() ? t5(r.shift_end) : '' }; });
    if (!Object.keys(add).length) return toast('Everyone is already marked for this date', { icon: 'ℹ️' });
    setEdits((e) => ({ ...e, ...add }));
    toast.success(`${Object.keys(add).length} employee(s) set to Present — review and save`);
  };

  const save = async () => {
    if (invalid.length) return toast.error('Fix highlighted rows: check-out must be after check-in');
    setSaving(true);
    try {
      const r = await api.post('/attendance/bulk', { attendance_date: date, records: dirtyRows.map((x) => ({ employee_id: x.employee_id, status: x.status, check_in: x.check_in || null, check_out: x.check_out || null })) });
      toast.success(r.data.message);
      setEdits({});
      reload();
    } catch (err) { toast.error(errorMessage(err)); } finally { setSaving(false); }
  };

  const summary = data?.summary || {};
  return (
    <Card noPad title="Daily attendance sheet" subtitle="Mark or adjust attendance. AttendSure validates every entry against the employee’s shift, and every change goes into the audit trail."
      action={<div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" icon={CheckCheck} onClick={markUnmarkedPresent} disabled={!data}>Mark unmarked present</Button>
        {dirtyRows.length > 0 && <Button variant="ghost" size="sm" icon={RotateCcw} onClick={() => setEdits({})}>Discard</Button>}
        <Button size="sm" icon={Save} loading={saving} disabled={!dirtyRows.length} onClick={save}>Save {dirtyRows.length ? `(${dirtyRows.length})` : ''}</Button>
      </div>}>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous day" onClick={() => setDate((d) => shiftDate(d, -1))} />
          <Input type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" />
          <IconButton icon={ChevronRight} label="Next day" disabled={date >= todayStr()} onClick={() => setDate((d) => shiftDate(d, 1))} />
        </div>
        <Select value={dept} onChange={(e) => setDept(e.target.value)} placeholder="All departments" className="lg:w-56">{options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <SearchInput value={search} onChange={setSearch} placeholder="Search employee" className="lg:w-64" />
        <div className="flex flex-wrap gap-1.5 lg:ml-auto">
          {[...ATTENDANCE_STATUSES, 'Unmarked'].map((s) => (summary[s] ? <Badge key={s} tone="slate" dot={STATUS_META[s]?.dot || 'bg-slate-300'}>{s} {summary[s]}</Badge> : null))}
        </div>
      </div>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton rows={8} /> : !rows.length ? <EmptyState icon={CalendarCheck2} title="No employees to show" message="Adjust the filters or pick another date." /> : (
        <TableWrap>
          <thead><tr>
            <th className="table-th">Employee</th><th className="table-th">Shift</th><th className="table-th w-48">Status</th><th className="table-th">Check in</th><th className="table-th">Check out</th><th className="table-th">Worked</th><th className="table-th">AttendSure</th><th className="table-th text-right">Audit</th>
          </tr></thead>
          <tbody className={loading ? 'opacity-60' : ''}>
            {rows.map((r) => {
              const bad = invalid.includes(r);
              const noTime = NO_TIME.includes(r.status);
              return (
                <tr key={r.employee_id} className={clsx('table-row', r.dirty && 'bg-navy-50/40', bad && 'bg-red-50/60')}>
                  <td className="table-td"><PersonCell name={r.full_name} sub={`${r.employee_code} · ${r.department_name || ''}`} src={r.profile_image_url} /></td>
                  <td className="table-td text-xs text-slate-500">{r.shift_name}<br />{t5(r.shift_start)}–{t5(r.shift_end)}</td>
                  <td className="table-td">
                    <Select value={r.status || ''} onChange={(e) => edit(r, { status: e.target.value })} placeholder="— Not marked —" className={clsx('h-9', !r.status && 'text-slate-400')}>
                      {ATTENDANCE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </Select>
                  </td>
                  <td className="table-td"><Input type="time" className="h-9 w-[132px]" disabled={noTime || !r.status} value={t5(r.check_in)} onChange={(e) => edit(r, { check_in: e.target.value })} /></td>
                  <td className="table-td"><Input type="time" className={clsx('h-9 w-[132px]', bad && 'input-error')} disabled={noTime || !r.status} value={t5(r.check_out)} onChange={(e) => edit(r, { check_out: e.target.value })} /></td>
                  <td className="table-td tabular-nums text-slate-600">{r.dirty ? fmtHours(Math.max(0, minutes(t5(r.check_in), t5(r.check_out)))) : fmtHours(r.work_minutes)}</td>
                  <td className="table-td">{r.is_flagged && !r.dirty ? <Link to={`/attendsure?tab=exceptions&employee_id=${r.employee_id}`}><Badge tone="red"><ShieldAlert className="h-3 w-3" />Flagged</Badge></Link> : r.dirty ? <Badge tone="navy">Unsaved</Badge> : r.attendance_id ? <Badge tone="green">Valid</Badge> : <span className="text-xs text-slate-400">—</span>}</td>
                  <td className="table-td text-right">{r.attendance_id && <IconButton icon={History} label="View audit trail" onClick={() => setAudit({ id: r.attendance_id, full_name: r.full_name, attendance_date: date })} />}</td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      <AuditModal attendance={audit} onClose={() => setAudit(null)} />
    </Card>
  );
}

export default function Attendance() {
  const { user, can } = useAuth();
  const canMark = can('attendance.mark');
  return (
    <>
      <PageHeader eyebrow="Attendance" title={canMark ? 'Attendance management' : 'My attendance'} description={canMark ? `Today is ${fmtDate(todayStr(), { weekday: true })}. Record attendance for ${can('employees.view_all') ? 'the organisation' : 'your team'}.` : 'Check in and out each day. Times are taken from the server clock.'}
        actions={<><Link to="/attendance/history"><Button variant="secondary" icon={History}>History</Button></Link><Link to="/attendsure"><Button variant="secondary" icon={ShieldAlert}>AttendSure</Button></Link></>} />
      {user.employee_id && (
        <div className={clsx('mb-6 grid gap-6', canMark ? 'lg:grid-cols-[380px_1fr]' : 'lg:grid-cols-2')}>
          <CheckInCard />
          <div className="card flex gap-3 p-5 text-sm text-slate-600">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-navy-500" />
            <div className="space-y-2 leading-6">
              <p className="font-semibold text-slate-900">How AttendSure validates attendance</p>
              <p>Check-ins after your shift start plus the grace period are marked <b>Late</b>. Leaving before the shift ends (minus grace) raises an <b>Early Departure</b>. Fewer hours than the half-day threshold makes the day a <b>Half Day</b>. A check-in with no check-out is flagged as <b>Missing Check-out</b>, and repeat check-ins are logged as <b>Duplicate Attempts</b>.</p>
              <p>Need a fix? Employees can’t edit attendance directly. <Link to="/attendsure?tab=corrections&new=1" className="link">Submit a correction request</Link> for your manager to review.</p>
            </div>
          </div>
        </div>
      )}
      {canMark && <MarkingSheet />}
    </>
  );
}
