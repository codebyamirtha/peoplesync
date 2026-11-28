import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ShieldCheck, ShieldAlert, FilePenLine, History, LayoutGrid, ScanSearch, Plus, Check, X, ArrowRight, CircleSlash, CheckCircle2, AlertTriangle, Clock3, LogOut as LogOutIcon, Copy, Hourglass, CloudRain, MapPin, ShieldX } from 'lucide-react';
import RainMode from './RainMode.jsx';
import AuditIntegrity, { HashChain } from './AuditIntegrity.jsx';
import { api, errorMessage, fieldErrors } from '../../api/client.js';
import { useApi, useDebounce } from '../../hooks/useApi.js';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  PageHeader, Card, Button, StatCard, Tabs, Segmented, SearchInput, Select, Input, Textarea, Field, TableWrap, PersonCell, RequestBadge, SeverityBadge,
  StatusBadge, Badge, Pagination, TableSkeleton, EmptyState, ErrorState, Modal, PageLoader, Avatar,
} from '../../components/ui/index.js';
import { ChartTooltip, ChartLegend, axisProps, gridProps } from '../../components/charts/ChartParts.jsx';
import { AuditDiff, ACTION_LABEL } from '../../components/AuditTimeline.jsx';
import { EXCEPTION_TYPES } from '../../utils/constants.js';
import { fmtDate, fmtShortDate, fmtTime, fmtHours, fmtDateTime, timeAgo, todayStr, num } from '../../utils/format.js';

const TYPE_ICON = { 'Late Arrival': Clock3, 'Early Departure': LogOutIcon, 'Missing Check-out': Hourglass, 'Duplicate Attempt': Copy, 'Short Hours': AlertTriangle, 'Off-site Check-in': MapPin, 'Outside Geofence': MapPin };
const TREND_SERIES = [
  { key: 'late', label: 'Late arrival', color: '#f2a600' },
  { key: 'early', label: 'Early departure', color: '#257de0' },
  { key: 'missing', label: 'Missing check-out', color: '#ec4647' },
  { key: 'other', label: 'Other', color: '#6a4ce2' },
];
const t5 = (t) => (t ? String(t).slice(0, 5) : '');

/* ------------------------------------------------------------------ Overview */
function Overview({ onJump }) {
  const { data, loading, error, reload } = useApi('/attendsure/overview');
  const [scanning, setScanning] = useState(false);
  const scan = async () => {
    setScanning(true);
    try { const r = await api.post('/attendsure/scan'); toast.success(r.data.message); reload(); } catch (err) { toast.error(errorMessage(err)); } finally { setScanning(false); }
  };
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const max = Math.max(...data.by_type.map((t) => t.count), 1);
  const inc = data.incidents?.latest;
  return (
    <div className="space-y-6">
      {inc && (
        <button type="button" onClick={() => onJump('incidents')} className="flex w-full flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/70 p-4 text-left transition-colors hover:bg-amber-50 sm:flex-row sm:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><CloudRain className="h-5 w-5" /></div>
          <div className="flex-1"><p className="font-semibold text-slate-900">Rain Mode: delay incident detected at {inc.location_name}</p><p className="text-sm text-slate-600">{inc.late_count} of {inc.total_count} employees ({inc.late_share}%) were late on {fmtDate(inc.incident_date, { weekday: true })}. The usual rate is {inc.baseline_share}%. Review it as one incident.</p></div>
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-navy-800">Review<ArrowRight className="h-4 w-4" /></span>
        </button>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Open exceptions" value={num(data.totals.open)} icon={ShieldAlert} tone="red" hint={`${data.by_severity.High} high severity`} onClick={() => onJump('exceptions', { status: 'Open' })} />
        <StatCard label="Raised today" value={num(data.totals.today)} icon={ScanSearch} tone="amber" hint="Auto-detected by AttendSure" />
        <StatCard label="Pending corrections" value={num(data.corrections.pending)} icon={FilePenLine} tone="navy" hint="Awaiting your review" onClick={() => onJump('corrections')} />
        <StatCard label="Resolved (30 days)" value={num(data.totals.resolved)} icon={CheckCircle2} tone="green" hint={`${data.corrections.approved_30d} approved · ${data.corrections.rejected_30d} rejected corrections`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Exception trend" subtitle="Exceptions raised per day · last 30 days" action={<ChartLegend items={TREND_SERIES} />}>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.trend} margin={{ top: 4, right: 4, left: -22, bottom: 0 }} barCategoryGap="25%">
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="date" tickFormatter={fmtShortDate} {...axisProps} minTickGap={18} />
                <YAxis allowDecimals={false} {...axisProps} axisLine={false} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip labelFormatter={(d) => fmtDate(d, { weekday: true })} />} />
                {TREND_SERIES.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} stackId="x" fill={s.color} stroke="#fff" strokeWidth={1} radius={i === TREND_SERIES.length - 1 ? [3, 3, 0, 0] : 0} maxBarSize={20} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Open by type" action={<Button size="xs" variant="secondary" icon={ScanSearch} loading={scanning} onClick={scan}>Run scan</Button>}>
          <ul className="space-y-3.5">
            {data.by_type.map((t) => {
              const Icon = TYPE_ICON[t.type];
              return (
                <li key={t.type}>
                  <button type="button" onClick={() => onJump('exceptions', { type: t.type, status: 'Open' })} className="w-full text-left">
                    <div className="mb-1.5 flex items-center justify-between text-[13px]"><span className="flex items-center gap-2 font-medium text-slate-700"><Icon className="h-3.5 w-3.5 text-slate-400" />{t.type}</span><span className="tabular-nums text-slate-500">{t.count}</span></div>
                    <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-navy-600" style={{ width: `${(t.count / max) * 100}%` }} /></div>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-slate-100 pt-4 text-center">
            {['High', 'Medium', 'Low'].map((s) => <div key={s}><SeverityBadge severity={s} /><p className="mt-1.5 text-lg font-semibold tabular-nums">{data.by_severity[s]}</p></div>)}
          </div>
        </Card>
      </div>
      <Card title="Employees with most exceptions" subtitle="Last 30 days" noPad>
        {data.top_employees.length ? (
          <ul className="divide-y divide-slate-100">
            {data.top_employees.map((e) => (
              <li key={e.employee_id} className="flex items-center gap-4 px-5 py-3">
                <PersonCell name={e.full_name} sub={`${e.employee_code} · ${e.department_name}`} src={e.profile_image_url} />
                <span className="ml-auto text-sm font-semibold tabular-nums">{e.count}</span>
                <Button size="xs" variant="ghost" icon={ArrowRight} onClick={() => onJump('exceptions', { employee_id: String(e.employee_id), status: '' })}>View</Button>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={ShieldCheck} title="No exceptions in the last 30 days" />}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Exceptions */
function ResolveModal({ exception, onClose, onDone }) {
  const [status, setStatus] = useState('Resolved');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setStatus('Resolved'); setNote(''); setErr(''); }, [exception]);
  const submit = async () => {
    if (note.trim().length < 3) return setErr('Please add a short note (min 3 characters)');
    setSaving(true);
    try { const r = await api.patch(`/attendsure/exceptions/${exception.id}`, { status, note }); toast.success(r.data.message); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <Modal open={Boolean(exception)} onClose={onClose} size="sm" title="Close exception" description={exception && `${exception.full_name} · ${exception.type} · ${fmtDate(exception.exception_date)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving}>Confirm</Button></>}>
      <div className="space-y-4">
        <Segmented value={status} onChange={setStatus} options={[{ value: 'Resolved', label: 'Resolve' }, { value: 'Dismissed', label: 'Dismiss (not an issue)' }]} />
        <Field label="Note" required error={err}><Textarea value={note} onChange={(e) => { setNote(e.target.value); setErr(''); }} placeholder="e.g. Spoke with employee — client visit pre-approved" error={err} /></Field>
      </div>
    </Modal>
  );
}

function Exceptions({ initial, approver, onRequestCorrection, onChanged }) {
  const [f, setF] = useState({ status: 'Open', type: '', severity: '', employee_id: '', from: '', to: '', ...initial });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [resolve, setResolve] = useState(null);
  const q = useDebounce(search);
  useEffect(() => { setF((x) => ({ ...x, ...initial })); }, [initial]);
  useEffect(() => { setPage(1); }, [f, q]);
  const { data, meta, loading, error, reload } = useApi('/attendsure/exceptions', { ...f, search: q, page, limit: 15 });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Card noPad>
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-5">
        {approver && <SearchInput value={search} onChange={setSearch} placeholder="Search employee" />}
        <Select value={f.status} onChange={set('status')} placeholder="All statuses"><option>Open</option><option>Resolved</option><option>Dismissed</option></Select>
        <Select value={f.type} onChange={set('type')} placeholder="All exception types">{EXCEPTION_TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
        <Select value={f.severity} onChange={set('severity')} placeholder="All severities"><option>High</option><option>Medium</option><option>Low</option></Select>
        <Input type="date" value={f.from} max={todayStr()} onChange={set('from')} aria-label="From date" />
      </div>
      {f.employee_id && <div className="flex items-center gap-2 border-b border-slate-100 bg-navy-50/40 px-4 py-2 text-xs text-navy-800">Filtered to one employee<button className="font-medium underline" onClick={() => setF((x) => ({ ...x, employee_id: '' }))}>Clear</button></div>}
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.length ? (
        <EmptyState icon={ShieldCheck} title="No exceptions found" message={f.status === 'Open' ? 'All clear: AttendSure found no open issues for these filters.' : 'Try different filters.'} />
      ) : (
        <>
          <TableWrap>
            <thead><tr>
              {approver && <th className="table-th">Employee</th>}<th className="table-th">Date</th><th className="table-th">Exception</th><th className="table-th">Severity</th>
              <th className="table-th">Details</th><th className="table-th">Record</th><th className="table-th">Status</th><th className="table-th text-right">Action</th>
            </tr></thead>
            <tbody className={loading ? 'opacity-60' : ''}>
              {data.map((x) => {
                const Icon = TYPE_ICON[x.type];
                return (
                  <tr key={x.id} className="table-row">
                    {approver && <td className="table-td"><PersonCell name={x.full_name} sub={`${x.employee_code} · ${x.department_name}`} src={x.profile_image_url} /></td>}
                    <td className="table-td font-medium text-slate-900">{fmtDate(x.exception_date, { weekday: true })}</td>
                    <td className="table-td"><span className="inline-flex items-center gap-2 font-medium text-slate-800"><Icon className="h-4 w-4 text-slate-400" />{x.type}</span>{x.occurrences > 1 && <span className="ml-1.5 text-xs text-slate-500">×{x.occurrences}</span>}</td>
                    <td className="table-td"><SeverityBadge severity={x.severity} /></td>
                    <td className="table-td max-w-[280px] whitespace-normal text-xs leading-5 text-slate-600">{x.details}</td>
                    <td className="table-td text-xs tabular-nums text-slate-600">{x.attendance_status ? <><StatusBadge status={x.attendance_status} /><div className="mt-1">{fmtTime(x.check_in)} → {fmtTime(x.check_out)}</div></> : '—'}</td>
                    <td className="table-td">
                      <RequestBadge status={x.status} />
                      {x.status !== 'Open' && <p className="mt-1 max-w-[200px] truncate text-[11px] text-slate-500" title={x.resolution_note}>{x.resolved_by_name ? `${x.resolved_by_name}: ` : ''}{x.resolution_note}</p>}
                      {x.pending_correction_id && <p className="mt-1 text-[11px] font-medium text-amber-700">Correction #{x.pending_correction_id} pending</p>}
                    </td>
                    <td className="table-td text-right">
                      {x.status === 'Open' && approver && <Button size="xs" variant="secondary" onClick={() => setResolve(x)}>Close</Button>}
                      {x.status === 'Open' && !approver && !x.pending_correction_id && x.type !== 'Duplicate Attempt' && <Button size="xs" variant="secondary" icon={FilePenLine} onClick={() => onRequestCorrection(x.exception_date)}>Request correction</Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
          <Pagination {...meta.pagination} onPage={setPage} />
        </>
      )}
      <ResolveModal exception={resolve} onClose={() => setResolve(null)} onDone={() => { reload(); onChanged?.(); }} />
    </Card>
  );
}

/* ------------------------------------------------------------------ Corrections */
function Compare({ label, original, requested }) {
  const changed = (original || '—') !== (requested || '—');
  return (
    <div className="grid grid-cols-[110px_1fr_auto_1fr] items-center gap-2 py-2 text-sm">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <span className={clsx('rounded-md px-2 py-1 text-center tabular-nums', changed ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-600')}>{original || '—'}</span>
      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
      <span className={clsx('rounded-md px-2 py-1 text-center font-medium tabular-nums', changed ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-600')}>{requested || '—'}</span>
    </div>
  );
}

function ReviewModal({ request, onClose, onDone }) {
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  useEffect(() => { setComment(''); setErr(''); }, [request]);
  if (!request) return null;
  const decide = async (decision) => {
    if (decision === 'Rejected' && comment.trim().length < 3) return setErr('Please give a reason when rejecting');
    setBusy(decision);
    try { const r = await api.patch(`/attendsure/corrections/${request.id}/review`, { decision, comment: comment || undefined }); toast.success(r.data.message); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <Modal open onClose={onClose} size="lg" title={`Review correction #${request.id}`} description={`Submitted ${timeAgo(request.created_at)} · ${fmtDateTime(request.created_at)}`}
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button variant="danger-outline" icon={X} loading={busy === 'Rejected'} disabled={Boolean(busy)} onClick={() => decide('Rejected')}>Reject</Button><Button variant="success" icon={Check} loading={busy === 'Approved'} disabled={Boolean(busy)} onClick={() => decide('Approved')}>Approve & apply</Button></>}>
      <div className="space-y-5">
        <div className="flex items-center gap-3"><Avatar name={request.full_name} src={request.profile_image_url} /><div><p className="font-semibold text-slate-900">{request.full_name}</p><p className="text-xs text-slate-500">{request.employee_code} · {request.department_name}</p></div><span className="ml-auto text-sm font-medium text-slate-700">{fmtDate(request.correction_date, { weekday: true })}</span></div>
        {request.open_exceptions && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-100 bg-red-50/50 px-3 py-2 text-xs text-red-800"><ShieldAlert className="h-4 w-4" />Open exceptions: {request.open_exceptions.split(', ').map((t) => <Badge key={t} tone="red">{t}</Badge>)}</div>}
        <div className="rounded-xl border border-slate-200 px-4 py-2">
          <div className="grid grid-cols-[110px_1fr_auto_1fr] gap-2 border-b border-slate-100 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400"><span /><span className="text-center">Original</span><span className="w-3.5" /><span className="text-center">Requested</span></div>
          <Compare label="Status" original={request.original_status || 'No record'} requested={request.requested_status} />
          <Compare label="Check in" original={fmtTime(request.original_check_in)} requested={fmtTime(request.requested_check_in)} />
          <Compare label="Check out" original={fmtTime(request.original_check_out)} requested={fmtTime(request.requested_check_out)} />
        </div>
        <div><p className="label">Employee’s explanation</p><blockquote className="rounded-lg border-l-4 border-navy-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700">{request.reason}</blockquote></div>
        <Field label="Reviewer comment" error={err} hint="Required when rejecting. The employee will be notified."><Textarea value={comment} onChange={(e) => { setComment(e.target.value); setErr(''); }} placeholder="e.g. Verified with access-card logs" error={err} /></Field>
        <p className="text-xs text-slate-500">When you approve, the attendance record is updated, AttendSure re-checks it against the shift, related exceptions are resolved, and the before/after values go into the audit trail under your name.</p>
      </div>
    </Modal>
  );
}

function NewCorrectionModal({ open, date: initialDate, onClose, onDone }) {
  const [form, setForm] = useState({ correction_date: '', requested_status: 'Present', requested_check_in: '', requested_check_out: '', reason: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const { data: original, loading } = useApi('/attendance/history', { from: form.correction_date, to: form.correction_date, limit: 1 }, { enabled: open && Boolean(form.correction_date) });
  const rec = original?.[0];
  useEffect(() => { if (open) { setForm({ correction_date: initialDate || todayStr(-1), requested_status: 'Present', requested_check_in: '', requested_check_out: '', reason: '' }); setErrors({}); } }, [open, initialDate]);
  useEffect(() => { if (rec) setForm((f) => ({ ...f, requested_check_in: f.requested_check_in || t5(rec.check_in), requested_check_out: f.requested_check_out || t5(rec.check_out) })); }, [rec]);
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const submit = async () => {
    const e = {};
    if (!form.correction_date) e.correction_date = 'Pick a date';
    if (!form.requested_check_in) e.requested_check_in = 'Required';
    if (!form.requested_check_out) e.requested_check_out = 'Required';
    if (form.requested_check_in && form.requested_check_out && form.requested_check_out <= form.requested_check_in) e.requested_check_out = 'Must be after check-in';
    if (form.reason.trim().length < 10) e.reason = 'Please explain the correction (min 10 characters)';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try { const r = await api.post('/attendsure/corrections', form); toast.success(r.data.message); onDone(); onClose(); } catch (err) { setErrors(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Request attendance correction" description="Your manager or HR will review the request. Your attendance stays unchanged until it’s approved."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving} icon={FilePenLine}>Submit request</Button></>}>
      <div className="space-y-5">
        <Field label="Date to correct" required error={errors.correction_date} hint="Within the last 30 days"><Input type="date" min={todayStr(-30)} max={todayStr()} value={form.correction_date} onChange={set('correction_date')} error={errors.correction_date} /></Field>
        <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-sm">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Current record</p>
          {loading ? <p className="text-slate-500">Loading…</p> : rec ? (
            <div className="flex flex-wrap items-center gap-3"><StatusBadge status={rec.status} /><span className="tabular-nums text-slate-700">{fmtTime(rec.check_in)} → {fmtTime(rec.check_out)}</span><span className="text-slate-500">{fmtHours(rec.work_minutes)}</span>{rec.is_flagged ? <Badge tone="red"><ShieldAlert className="h-3 w-3" />Flagged</Badge> : null}</div>
          ) : <p className="text-slate-500">No attendance recorded for this date. Your request will create one if approved.</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Correct status" required><Select value={form.requested_status} onChange={set('requested_status')}><option>Present</option><option>Work From Home</option><option>Half Day</option><option>Late</option></Select></Field>
          <Field label="Actual check-in" required error={errors.requested_check_in}><Input type="time" value={form.requested_check_in} onChange={set('requested_check_in')} error={errors.requested_check_in} /></Field>
          <Field label="Actual check-out" required error={errors.requested_check_out}><Input type="time" value={form.requested_check_out} onChange={set('requested_check_out')} error={errors.requested_check_out} /></Field>
        </div>
        <Field label="Explanation" required error={errors.reason} hint={`${form.reason.length}/500`}><Textarea maxLength={500} value={form.reason} onChange={set('reason')} error={errors.reason} placeholder="Explain what happened, e.g. forgot to check out after a client meeting; badge logs show exit at 18:40." /></Field>
      </div>
    </Modal>
  );
}

function Corrections({ approver, openNew, newDate, onCloseNew, onOpenNew, onChanged }) {
  const { user } = useAuth();
  const [view, setView] = useState(approver ? 'team' : 'mine');
  const [status, setStatus] = useState(approver ? 'Pending' : '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [review, setReview] = useState(null);
  const q = useDebounce(search);
  useEffect(() => { setPage(1); }, [view, status, q]);
  const { data, meta, loading, error, reload } = useApi('/attendsure/corrections', { view, status, search: q, page, limit: 15 });
  const cancel = async (c) => { try { const r = await api.patch(`/attendsure/corrections/${c.id}/cancel`); toast.success(r.data.message); reload(); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <Card noPad>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
        {approver && <Segmented value={view} onChange={setView} options={[{ value: 'team', label: 'Team queue' }, { value: 'mine', label: 'My requests' }]} />}
        <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" className="lg:w-48"><option>Pending</option><option>Approved</option><option>Rejected</option><option>Cancelled</option></Select>
        {view === 'team' && <SearchInput value={search} onChange={setSearch} placeholder="Search employee" className="lg:w-64" />}
        {user.employee_id && <Button icon={Plus} className="lg:ml-auto" onClick={() => onOpenNew()}>New correction request</Button>}
      </div>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.length ? (
        <EmptyState icon={FilePenLine} title={view === 'team' ? 'No correction requests' : 'You have no correction requests'} message={view === 'team' ? 'Requests from your team will appear here for approval.' : 'If your attendance is wrong, submit a request with an explanation.'} />
      ) : (
        <>
          <TableWrap>
            <thead><tr>
              {view === 'team' && <th className="table-th">Employee</th>}<th className="table-th">Date</th><th className="table-th">Original</th><th className="table-th">Requested</th>
              <th className="table-th">Reason</th><th className="table-th">Status</th><th className="table-th">Reviewer</th><th className="table-th text-right">Action</th>
            </tr></thead>
            <tbody className={loading ? 'opacity-60' : ''}>
              {data.map((c) => (
                <tr key={c.id} className="table-row">
                  {view === 'team' && <td className="table-td"><PersonCell name={c.full_name} sub={`${c.employee_code} · ${c.department_name}`} src={c.profile_image_url} /></td>}
                  <td className="table-td"><p className="font-medium text-slate-900">{fmtDate(c.correction_date, { weekday: true })}</p><p className="text-[11px] text-slate-500">#{c.id} · {timeAgo(c.created_at)}</p></td>
                  <td className="table-td text-xs"><StatusBadge status={c.original_status} /><p className="mt-1 tabular-nums text-slate-500">{fmtTime(c.original_check_in)} → {fmtTime(c.original_check_out)}</p></td>
                  <td className="table-td text-xs"><StatusBadge status={c.requested_status} /><p className="mt-1 font-medium tabular-nums text-slate-800">{fmtTime(c.requested_check_in)} → {fmtTime(c.requested_check_out)}</p></td>
                  <td className="table-td max-w-[260px] whitespace-normal text-xs leading-5 text-slate-600"><span className="line-clamp-2" title={c.reason}>{c.reason}</span></td>
                  <td className="table-td"><RequestBadge status={c.status} /></td>
                  <td className="table-td text-xs text-slate-600">{c.reviewed_by_name ? <><p className="font-medium text-slate-800">{c.reviewed_by_name}</p><p className="text-slate-500">{fmtDateTime(c.reviewed_at)}</p>{c.review_comment && <p className="mt-0.5 max-w-[200px] truncate italic" title={c.review_comment}>“{c.review_comment}”</p>}</> : '—'}</td>
                  <td className="table-td text-right">
                    {c.status === 'Pending' && view === 'team' && <Button size="xs" onClick={() => setReview(c)}>Review</Button>}
                    {c.status === 'Pending' && c.employee_id === user.employee_id && <Button size="xs" variant="ghost" icon={CircleSlash} onClick={() => cancel(c)}>Cancel</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination {...meta.pagination} onPage={setPage} />
        </>
      )}
      <ReviewModal request={review} onClose={() => setReview(null)} onDone={() => { reload(); onChanged?.(); }} />
      <NewCorrectionModal open={openNew} date={newDate} onClose={onCloseNew} onDone={() => { setView('mine'); setStatus(''); reload(); }} />
    </Card>
  );
}

/* ------------------------------------------------------------------ Audit trail */
function AuditTrail() {
  const [f, setF] = useState({ action: '', from: '', to: '' });
  const [chain, setChain] = useState(null);
  const rowCheck = (id) => {
    if (!chain) return null;
    if (chain.valid || id < chain.brokenAt) return <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-3 w-3" />Valid</span>;
    if (id === chain.brokenAt) return <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700"><ShieldX className="h-3 w-3" />Hash mismatch</span>;
    return <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">Unverifiable</span>;
  };
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(search);
  useEffect(() => { setPage(1); }, [f, q]);
  const { data, meta, loading, error, reload } = useApi('/attendsure/audit', { ...f, search: q, page, limit: 20 });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <>
    <AuditIntegrity onResult={(r) => { if (!chain || chain.verified_at !== r.verified_at) setChain(r); }} />
    <Card noPad>
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search employee" />
        <Select value={f.action} onChange={set('action')} placeholder="All actions">{Object.entries(ACTION_LABEL).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Input type="date" value={f.from} onChange={set('from')} aria-label="Attendance date from" />
        <Input type="date" value={f.to} onChange={set('to')} aria-label="Attendance date to" />
      </div>
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.length ? <EmptyState icon={History} title="No audit entries" /> : (
        <>
          <TableWrap>
            <thead><tr><th className="table-th">Timestamp</th><th className="table-th">Employee</th><th className="table-th">Action</th><th className="table-th">Hash chain (previous → this)</th><th className="table-th">Check</th><th className="table-th">Changes (original → modified)</th><th className="table-th">Changed by</th></tr></thead>
            <tbody className={loading ? 'opacity-60' : ''}>
              {data.map((a) => {
                const [label, tone] = ACTION_LABEL[a.action] || [a.action, 'slate'];
                return (
                  <tr key={a.id} className="table-row align-top">
                    <td className="table-td text-xs tabular-nums text-slate-600">{fmtDateTime(a.created_at)}</td>
                    <td className="table-td"><PersonCell name={a.full_name} sub={`${a.employee_code} · ${fmtDate(a.attendance_date)}`} src={a.profile_image_url} /></td>
                    <td className="table-td"><Badge tone={tone}>{label}</Badge><p className="mt-1 text-[11px] text-slate-400">Entry #{a.id}</p>{a.correction_id && <p className="text-[11px] text-violet-700">Request #{a.correction_id}</p>}</td>
                    <td className="table-td"><HashChain prev={a.prev_hash} hash={a.hash} /></td>
                    <td className="table-td">{rowCheck(a.id)}</td>
                    <td className="table-td min-w-[240px] whitespace-normal"><AuditDiff oldValues={a.old_values} newValues={a.new_values} />{a.note && <p className="mt-1 text-[11px] italic text-slate-500">“{a.note}”</p>}</td>
                    <td className="table-td text-xs"><p className="font-medium text-slate-800">{a.changed_by_name}</p><p className="text-slate-500">{a.changed_by_role}{a.ip_address ? ` · ${a.ip_address}` : ''}</p></td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
          <Pagination {...meta.pagination} onPage={setPage} />
        </>
      )}
    </Card>
    </>
  );
}

/* ------------------------------------------------------------------ Page */
export default function AttendSure() {
  const { can } = useAuth();
  const approver = can('attendance.corrections.approve');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || (approver ? 'overview' : 'exceptions');
  const [excFilter, setExcFilter] = useState(() => ({ ...(params.get('type') ? { type: params.get('type') } : {}), ...(params.get('employee_id') ? { employee_id: params.get('employee_id'), status: '' } : {}) }));
  const [newReq, setNewReq] = useState({ open: params.get('new') === '1', date: null });
  const { data: ov, reload: reloadOv } = useApi('/attendsure/overview', {}, { enabled: approver });

  const go = (t, filter) => {
    if (filter) setExcFilter(filter);
    setParams({ tab: t }, { replace: true });
  };
  const requestCorrection = (date) => { setNewReq({ open: true, date }); setParams({ tab: 'corrections' }, { replace: true }); };
  const tabs = [
    approver && { value: 'overview', label: 'Overview', icon: LayoutGrid },
    { value: 'exceptions', label: approver ? 'Exceptions' : 'My exceptions', icon: ShieldAlert, count: ov?.totals.open },
    { value: 'corrections', label: 'Correction requests', icon: FilePenLine, count: ov?.corrections.pending },
    approver && { value: 'incidents', label: 'Rain Mode', icon: CloudRain, count: ov?.incidents?.detected },
    can('attendance.audit.view') && { value: 'audit', label: 'Audit trail', icon: History },
  ].filter(Boolean);

  return (
    <>
      <PageHeader eyebrow="Attendance · Smart attendance intelligence" title={<span className="inline-flex items-center gap-2.5"><ShieldCheck className="h-6 w-6 text-navy-700" />AttendSure</span>}
        description={approver ? 'Every attendance record is checked against its assigned shift. Review exceptions, approve corrections and trace every change.' : 'See issues AttendSure found on your attendance and request corrections for your manager to review.'} />
      <Tabs tabs={tabs} value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })} className="mb-6" />
      {tab === 'overview' && approver && <Overview onJump={go} />}
      {tab === 'exceptions' && <Exceptions initial={excFilter} approver={approver} onRequestCorrection={requestCorrection} onChanged={reloadOv} />}
      {tab === 'corrections' && <Corrections approver={approver} openNew={newReq.open} newDate={newReq.date} onOpenNew={() => setNewReq({ open: true, date: null })} onChanged={reloadOv} onCloseNew={() => { setNewReq({ open: false, date: null }); if (params.get('new')) setParams({ tab: 'corrections' }, { replace: true }); }} />}
      {tab === 'audit' && can('attendance.audit.view') && <AuditTrail />}
      {tab === 'incidents' && approver && <RainMode />}
    </>
  );
}
