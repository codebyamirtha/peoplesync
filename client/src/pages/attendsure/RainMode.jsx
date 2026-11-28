import { useState } from 'react';
import toast from 'react-hot-toast';
import { CloudRain, CheckCircle2, XCircle, Clock3, Users, AlertTriangle, TrainFront, Car, Megaphone, PenLine } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useApi } from '../../hooks/useApi.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Card, Button, Badge, Avatar, Modal, Field, Textarea, EmptyState, ErrorState, TableSkeleton, TableWrap } from '../../components/ui/index.js';
import { fmtDate, fmtTime, fmtDateTime } from '../../utils/format.js';

const REASONS = [
  { value: 'Heavy rain / waterlogging', icon: CloudRain }, { value: 'Metro disruption', icon: TrainFront },
  { value: 'Traffic / road block', icon: Car }, { value: 'Strike / bandh', icon: Megaphone }, { value: 'Other', icon: PenLine },
];
const statusTone = { Detected: 'amber', Excused: 'green', Dismissed: 'slate' };

function ExcuseModal({ incident, onClose, onDone }) {
  const [reason, setReason] = useState('Heavy rain / waterlogging');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  if (!incident) return null;
  const covered = incident.covered.filter((c) => !c.outlier);
  const outliers = incident.covered.filter((c) => c.outlier);
  const act = async (kind) => {
    if (kind === 'excuse' && reason === 'Other' && note.trim().length < 3) { toast.error('Please describe the reason'); return; }
    setBusy(kind);
    try { const r = await api.post(`/attendsure/incidents/${incident.id}/${kind}`, { reason, note }); toast.success(r.data.message, { duration: 6000 }); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <Modal open onClose={onClose} size="lg" title={`Delay incident #${incident.id}`} description={`${incident.location_name} · ${fmtDate(incident.incident_date, { weekday: true })}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger-outline" icon={XCircle} loading={busy === 'dismiss'} disabled={Boolean(busy)} onClick={() => act('dismiss')}>Review individually</Button><Button icon={CheckCircle2} loading={busy === 'excuse'} disabled={Boolean(busy)} onClick={() => act('excuse')}>Excuse {covered.length} as one incident</Button></>}>
      <div className="space-y-5">
        <div>
          <p className="label">What caused the delay?</p>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button key={r.value} type="button" onClick={() => setReason(r.value)} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${reason === r.value ? 'border-navy-800 bg-navy-800 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'}`}>
                <r.icon className="h-4 w-4" />{r.value}
              </button>
            ))}
          </div>
        </div>
        <Field label={reason === 'Other' ? 'Describe the reason' : 'Note (optional)'} required={reason === 'Other'}><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. IMD orange alert, ORR waterlogged near Bellandur" /></Field>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-900"><b>{covered.length} late arrivals</b> will be excused. Their Late marks and AttendSure exceptions are cleared, each change is recorded in the audit trail, and every employee is notified.</div>
        {outliers.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm text-amber-900"><b>{outliers.length} still flagged:</b> {outliers.map((o) => `${o.full_name} (${o.late_by} min late)`).join(', ')}. They arrived far later than the group, so they need individual review.</div>}
      </div>
    </Modal>
  );
}

export default function RainMode() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useApi('/attendsure/incidents');
  const [open, setOpen] = useState(null);
  const manage = can('attendance.incidents.manage');
  if (error) return <Card><ErrorState message={error} onRetry={reload} /></Card>;
  if (loading && !data) return <Card noPad><TableSkeleton /></Card>;
  return (
    <div className="space-y-6">
      <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><CloudRain className="h-5 w-5" /></div>
        <div className="flex-1 text-sm leading-6 text-slate-600">
          <p className="font-semibold text-slate-900">How Rain Mode works</p>
          AttendSure compares each office’s late arrivals with its usual level. If at least 4 people and 30% or more of an office are late on the same morning (and at least 3× the normal rate), it raises one <b>delay incident</b> instead of many individual late marks. HR can excuse the whole group in one click. Anyone far later than the group stays flagged.
        </div>
      </div>
      {!data?.length ? <Card><EmptyState icon={CloudRain} title="No delay incidents" message="When rain, a metro breakdown or a strike makes many people late at once, it will appear here." /></Card> : data.map((i) => {
        const covered = i.covered.filter((c) => !c.outlier).length;
        const outliers = i.covered.filter((c) => c.outlier).length;
        return (
          <Card key={i.id} noPad className={i.status === 'Detected' ? 'border-amber-300' : ''}>
            <div className={`flex flex-col gap-4 p-5 lg:flex-row lg:items-center ${i.status === 'Detected' ? 'bg-amber-50/40' : ''}`}>
              <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${i.status === 'Detected' ? 'bg-amber-100 text-amber-700' : i.status === 'Excused' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}><CloudRain className="h-6 w-6" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><p className="text-base font-semibold text-slate-900">{i.location_name}: {i.late_count} of {i.total_count} employees ({i.late_share}%) arrived late</p><Badge tone={statusTone[i.status]}>{i.status}</Badge></div>
                <p className="mt-1 text-sm text-slate-600">{fmtDate(i.incident_date, { weekday: true })} · late arrivals between {fmtTime(i.window_start)} and {fmtTime(i.window_end)} · usual late rate {i.baseline_share}%</p>
                {i.status !== 'Detected' && <p className="mt-1 text-xs text-slate-500">{i.status === 'Excused' ? `Excused as “${i.reason === 'Other' ? i.note : i.reason}”` : 'Dismissed for individual review'} by {i.reviewed_by_name} · {fmtDateTime(i.reviewed_at)}</p>}
              </div>
              <div className="flex shrink-0 gap-6 text-center">
                <div><p className="flex items-center justify-center gap-1 text-xs text-slate-500"><Users className="h-3.5 w-3.5" />Covered</p><p className="text-lg font-semibold tabular-nums">{covered}</p></div>
                <div><p className="flex items-center justify-center gap-1 text-xs text-slate-500"><AlertTriangle className="h-3.5 w-3.5" />Still flagged</p><p className="text-lg font-semibold tabular-nums text-amber-700">{outliers}</p></div>
              </div>
              {i.status === 'Detected' && manage && <Button icon={CheckCircle2} onClick={() => setOpen(i)}>Review incident</Button>}
            </div>
            <TableWrap>
              <thead><tr><th className="table-th">Employee</th><th className="table-th">Checked in</th><th className="table-th">Late by</th><th className="table-th">Status</th></tr></thead>
              <tbody>
                {i.covered.slice(0, 8).map((c) => (
                  <tr key={c.employee_id} className="table-row">
                    <td className="table-td"><div className="flex items-center gap-3"><Avatar name={c.full_name} src={c.profile_image_url} size="sm" /><div><p className="font-medium text-slate-900">{c.full_name}</p><p className="text-xs text-slate-500">{c.department_name}</p></div></div></td>
                    <td className="table-td tabular-nums">{fmtTime(c.check_in)}</td>
                    <td className="table-td"><Badge tone={c.outlier ? 'red' : 'amber'}><Clock3 className="h-3 w-3" />{c.late_by} min</Badge></td>
                    <td className="table-td">{c.outlier ? <Badge tone="red"><AlertTriangle className="h-3 w-3" />Far beyond group, still flagged</Badge> : i.status === 'Excused' ? <Badge tone="green"><CheckCircle2 className="h-3 w-3" />Excused</Badge> : i.status === 'Detected' ? <Badge tone="navy">Covered by incident</Badge> : <Badge tone="slate">Individual review</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            {i.covered.length > 8 && <p className="px-4 py-2.5 text-xs text-slate-500">+ {i.covered.length - 8} more</p>}
          </Card>
        );
      })}
      {open && <ExcuseModal incident={open} onClose={() => setOpen(null)} onDone={reload} />}
    </div>
  );
}
