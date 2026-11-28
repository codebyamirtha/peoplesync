import { ArrowRight, History } from 'lucide-react';
import { useApi } from '../hooks/useApi.js';
import { Modal, PageLoader, EmptyState, Badge, Avatar } from './ui/index.js';
import { fmtDateTime, fmtTime, fmtHours, fmtDate } from '../utils/format.js';

export const ACTION_LABEL = {
  CREATE: ['Record created', 'navy'], UPDATE: ['Record modified', 'amber'], DELETE: ['Record deleted', 'red'], CHECK_IN: ['Self check-in', 'green'],
  CHECK_OUT: ['Self check-out', 'green'], CORRECTION_APPROVED: ['Correction approved', 'violet'], LEAVE_SYNC: ['Leave applied', 'blue'], AUTO_FLAG: ['Auto-flagged', 'red'],
};
const FIELDS = [['status', 'Status', (v) => v || '—'], ['check_in', 'Check in', fmtTime], ['check_out', 'Check out', fmtTime], ['work_minutes', 'Worked', fmtHours], ['remarks', 'Remarks', (v) => v || '—']];

/** Before → after diff of one audit entry. */
export function AuditDiff({ oldValues, newValues }) {
  const rows = FIELDS.filter(([k]) => !oldValues || (oldValues?.[k] ?? null) !== (newValues?.[k] ?? null));
  if (!rows.length) return <p className="text-xs text-slate-500">No field changes</p>;
  return (
    <div className="grid gap-1 text-xs">
      {rows.map(([k, label, f]) => (
        <div key={k} className="flex flex-wrap items-center gap-1.5">
          <span className="w-16 shrink-0 text-slate-500">{label}</span>
          {oldValues && <><span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700 line-through decoration-red-300">{f(oldValues[k])}</span><ArrowRight className="h-3 w-3 text-slate-400" /></>}
          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-800">{newValues ? f(newValues[k]) : 'deleted'}</span>
        </div>
      ))}
    </div>
  );
}

export function AuditModal({ attendance, onClose }) {
  const { data, loading } = useApi(attendance ? `/attendance/${attendance.id}/audit` : null, {}, { enabled: Boolean(attendance) });
  return (
    <Modal open={Boolean(attendance)} onClose={onClose} size="lg" title="Attendance audit trail" description={attendance && `${attendance.full_name} · ${fmtDate(attendance.attendance_date, { weekday: true })}`}>
      {loading ? <PageLoader /> : !data?.length ? <EmptyState icon={History} title="No audit entries" /> : (
        <ol className="relative space-y-5 border-l border-slate-200 pl-6">
          {data.map((a) => {
            const [label, tone] = ACTION_LABEL[a.action] || [a.action, 'slate'];
            return (
              <li key={a.id} className="relative">
                <span className="absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-white bg-navy-600 ring-1 ring-slate-200" />
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={tone}>{label}</Badge>
                  {a.correction_id && <Badge tone="violet">Request #{a.correction_id}</Badge>}
                  <span className="text-xs text-slate-500">{fmtDateTime(a.created_at)}</span>
                </div>
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-600"><Avatar name={a.changed_by_name} size="xs" />By <span className="font-medium text-slate-800">{a.changed_by_name}</span>{a.changed_by_role && <span className="text-slate-400">· {a.changed_by_role}</span>}{a.ip_address && <span className="text-slate-400">· IP {a.ip_address}</span>}</div>
                <div className="mt-2 rounded-lg border border-slate-100 bg-slate-50/60 p-3"><AuditDiff oldValues={a.old_values} newValues={a.new_values} /></div>
                {a.note && <p className="mt-1.5 text-xs italic text-slate-500">“{a.note}”</p>}
              </li>
            );
          })}
        </ol>
      )}
    </Modal>
  );
}
