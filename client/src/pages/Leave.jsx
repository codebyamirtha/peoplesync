import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Check, X, CircleSlash, CalendarDays, FileSpreadsheet, Plane } from 'lucide-react';
import { api, downloadFile, errorMessage, fieldErrors } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageHeader, Card, Button, Tabs, Select, SearchInput, Input, Textarea, Field, Toggle, TableWrap, PersonCell, RequestBadge, Badge, Pagination, TableSkeleton, EmptyState, ErrorState, Modal, Avatar } from '../components/ui/index.js';
import { fmtDate, fmtDateTime, timeAgo, todayStr } from '../utils/format.js';

function ApplyModal({ open, onClose, onDone, types }) {
  const [form, setForm] = useState({ leave_type_id: '', start_date: '', end_date: '', half_day: false, reason: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setForm({ leave_type_id: '', start_date: todayStr(1), end_date: todayStr(1), half_day: false, reason: '' }); setErrors({}); } }, [open]);
  const set = (k) => (e) => { const v = e.target.value; setForm((f) => ({ ...f, [k]: v, ...(k === 'start_date' && v > f.end_date ? { end_date: v } : {}) })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const submit = async () => {
    const e = {};
    if (!form.leave_type_id) e.leave_type_id = 'Select a leave type';
    if (!form.start_date) e.start_date = 'Required';
    if (!form.end_date) e.end_date = 'Required';
    if (form.end_date < form.start_date) e.end_date = 'End date cannot be before start date';
    if (form.reason.trim().length < 5) e.reason = 'Please describe the reason (min 5 characters)';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try { const r = await api.post('/leaves', { ...form, end_date: form.half_day ? form.start_date : form.end_date }); toast.success(r.data.message); onDone(); onClose(); } catch (err) { setErrors(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Apply for leave" description="Your reporting manager and HR will be notified."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving}>Submit request</Button></>}>
      <div className="space-y-4">
        <Field label="Leave type" required error={errors.leave_type_id}><Select value={form.leave_type_id} onChange={set('leave_type_id')} placeholder="Select leave type" error={errors.leave_type_id}>{types?.map((t) => <option key={t.id} value={t.id}>{t.name}{Number(t.annual_quota) ? ` — ${t.remaining} of ${Number(t.annual_quota)} days left` : ''}</option>)}</Select></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From" required error={errors.start_date}><Input type="date" min={todayStr(-30)} value={form.start_date} onChange={set('start_date')} error={errors.start_date} /></Field>
          <Field label="To" required error={errors.end_date}><Input type="date" min={form.start_date} value={form.half_day ? form.start_date : form.end_date} disabled={form.half_day} onChange={set('end_date')} error={errors.end_date} /></Field>
        </div>
        <Toggle checked={form.half_day} onChange={(v) => setForm((f) => ({ ...f, half_day: v, end_date: f.start_date }))} label="Half-day leave" />
        <Field label="Reason" required error={errors.reason}><Textarea value={form.reason} maxLength={500} onChange={set('reason')} error={errors.reason} placeholder="Briefly describe the reason for your leave" /></Field>
        <p className="text-xs text-slate-500">Weekends and company holidays aren’t counted. Approved leave is added to your attendance automatically.</p>
      </div>
    </Modal>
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
    try { const r = await api.patch(`/leaves/${request.id}/review`, { decision, comment: comment || undefined }); toast.success(r.data.message); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <Modal open onClose={onClose} title="Review leave request" footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button variant="danger-outline" icon={X} loading={busy === 'Rejected'} disabled={Boolean(busy)} onClick={() => decide('Rejected')}>Reject</Button><Button variant="success" icon={Check} loading={busy === 'Approved'} disabled={Boolean(busy)} onClick={() => decide('Approved')}>Approve</Button></>}>
      <div className="space-y-4">
        <div className="flex items-center gap-3"><Avatar name={request.full_name} src={request.profile_image_url} /><div><p className="font-semibold">{request.full_name}</p><p className="text-xs text-slate-500">{request.employee_code} · {request.department_name}</p></div></div>
        <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 p-3 text-sm">
          <div><p className="text-xs text-slate-500">Type</p><p className="font-medium">{request.leave_type}</p></div>
          <div><p className="text-xs text-slate-500">Dates</p><p className="font-medium">{fmtDate(request.start_date, { year: false })} – {fmtDate(request.end_date, { year: false })}</p></div>
          <div><p className="text-xs text-slate-500">Working days</p><p className="font-medium">{Number(request.total_days)}</p></div>
        </div>
        <blockquote className="rounded-lg border-l-4 border-navy-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">{request.reason}</blockquote>
        <Field label="Comment" error={err} hint="Required when rejecting"><Textarea value={comment} onChange={(e) => { setComment(e.target.value); setErr(''); }} error={err} /></Field>
      </div>
    </Modal>
  );
}

export default function Leave() {
  const { user, can } = useAuth();
  const approver = can('leave.approve');
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'team' && approver ? 'team' : 'mine';
  const [status, setStatus] = useState(view === 'team' ? 'Pending' : '');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [apply, setApply] = useState(false);
  const [review, setReview] = useState(null);
  const q = useDebounce(search);
  useEffect(() => { setPage(1); }, [view, status, type, q]);
  useEffect(() => { setStatus(view === 'team' ? 'Pending' : ''); }, [view]);
  const { data: balance, reload: reloadBalance } = useApi('/leaves/balance', {}, { enabled: Boolean(user.employee_id) });
  const { data: types } = useApi('/leaves/types');
  const { data, meta, loading, error, reload } = useApi('/leaves', { view, status, leave_type_id: type, search: q, page, limit: 12 });
  const refresh = () => { reload(); reloadBalance(); };
  const cancel = async (l) => { try { const r = await api.patch(`/leaves/${l.id}/cancel`); toast.success(r.data.message); refresh(); } catch (e) { toast.error(errorMessage(e)); } };
  const exportXlsx = async () => { try { await downloadFile('/leaves', { view, status, leave_type_id: type, format: 'xlsx' }, 'leave-report.xlsx'); } catch (e) { toast.error(errorMessage(e)); } };
  const counts = meta.counts || {};

  return (
    <>
      <PageHeader title="Leave management" description={view === 'team' ? 'Review and decide on leave requests from your team.' : 'Apply for leave and track your requests and balance.'}
        actions={<>{view === 'team' && <Button variant="secondary" icon={FileSpreadsheet} onClick={exportXlsx}>Export</Button>}{user.employee_id && <Button icon={Plus} onClick={() => setApply(true)}>Apply for leave</Button>}</>} />
      {view === 'mine' && balance?.length > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {balance.map((b) => {
            const quota = Number(b.annual_quota);
            return (
              <div key={b.id} className="card p-4">
                <div className="flex items-center justify-between"><p className="text-[13px] font-medium text-slate-600">{b.name}</p><Badge tone="slate">{b.code}</Badge></div>
                <p className="mt-2 text-2xl font-semibold tabular-nums">{quota ? b.remaining : Number(b.used)}<span className="ml-1 text-sm font-normal text-slate-500">{quota ? `/ ${quota} left` : 'days used'}</span></p>
                {quota > 0 && <div className="mt-3 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-navy-600" style={{ width: `${Math.min(100, (Number(b.used) / quota) * 100)}%` }} /></div>}
                <p className="mt-2 text-xs text-slate-500">{Number(b.used)} used{Number(b.pending) ? ` · ${Number(b.pending)} pending` : ''}</p>
              </div>
            );
          })}
        </div>
      )}
      {approver && <Tabs className="mb-4" value={view} onChange={(v) => setParams(v === 'team' ? { view: 'team' } : {}, { replace: true })} tabs={[{ value: 'mine', label: 'My leave', icon: Plane }, { value: 'team', label: 'Team approvals', icon: CalendarDays, count: view === 'team' ? counts.pending : undefined }]} />}
      <Card noPad>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap gap-1.5">
            {[['', 'All', counts.total], ['Pending', 'Pending', counts.pending], ['Approved', 'Approved', counts.approved], ['Rejected', 'Rejected', counts.rejected]].map(([v, l, c]) => (
              <button key={l} onClick={() => setStatus(v)} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${status === v ? 'bg-navy-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{l}{status === v || v === '' ? '' : ''}{c != null && status === v ? ` · ${c}` : ''}</button>
            ))}
          </div>
          <Select value={type} onChange={(e) => setType(e.target.value)} placeholder="All leave types" className="lg:ml-auto lg:w-56">{types?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          {view === 'team' && <SearchInput value={search} onChange={setSearch} placeholder="Search employee" className="lg:w-60" />}
        </div>
        {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.length ? (
          <EmptyState icon={CalendarDays} title="No leave requests" message={view === 'team' ? 'Requests from your team will appear here.' : 'Requests you submit will appear here.'} action={view === 'mine' && user.employee_id && <Button icon={Plus} onClick={() => setApply(true)}>Apply for leave</Button>} />
        ) : (
          <>
            <TableWrap>
              <thead><tr>{view === 'team' && <th className="table-th">Employee</th>}<th className="table-th">Leave type</th><th className="table-th">Dates</th><th className="table-th">Days</th><th className="table-th">Reason</th><th className="table-th">Status</th><th className="table-th">Reviewed by</th><th className="table-th text-right">Action</th></tr></thead>
              <tbody className={loading ? 'opacity-60' : ''}>
                {data.map((l) => (
                  <tr key={l.id} className="table-row">
                    {view === 'team' && <td className="table-td"><PersonCell name={l.full_name} sub={`${l.employee_code} · ${l.department_name}`} src={l.profile_image_url} /></td>}
                    <td className="table-td"><p className="font-medium text-slate-900">{l.leave_type}</p><p className="text-[11px] text-slate-500">Applied {timeAgo(l.created_at)}</p></td>
                    <td className="table-td tabular-nums">{fmtDate(l.start_date)}{l.end_date !== l.start_date && <> – {fmtDate(l.end_date)}</>}</td>
                    <td className="table-td tabular-nums">{Number(l.total_days)}</td>
                    <td className="table-td max-w-[260px] truncate text-slate-600" title={l.reason}>{l.reason}</td>
                    <td className="table-td"><RequestBadge status={l.status} /></td>
                    <td className="table-td text-xs text-slate-600">{l.reviewed_by_name ? <><p className="font-medium text-slate-800">{l.reviewed_by_name}</p><p>{fmtDateTime(l.reviewed_at)}</p>{l.review_comment && <p className="max-w-[180px] truncate italic" title={l.review_comment}>“{l.review_comment}”</p>}</> : '—'}</td>
                    <td className="table-td text-right">
                      {l.status === 'Pending' && view === 'team' && <Button size="xs" onClick={() => setReview(l)}>Review</Button>}
                      {l.status === 'Pending' && view === 'mine' && <Button size="xs" variant="ghost" icon={CircleSlash} onClick={() => cancel(l)}>Cancel</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Pagination {...meta.pagination} onPage={setPage} />
          </>
        )}
      </Card>
      <ApplyModal open={apply} onClose={() => setApply(false)} onDone={refresh} types={balance?.length ? balance : types} />
      <ReviewModal request={review} onClose={() => setReview(null)} onDone={reload} />
    </>
  );
}
