import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, ShieldX, RefreshCw, FlaskConical, Undo2, Fingerprint } from 'lucide-react';
import { api, errorMessage, isDemo } from '../../api/client.js';
import { useApi } from '../../hooks/useApi.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Button } from '../../components/ui/index.js';
import { fmtDateTime, fmtDate, num } from '../../utils/format.js';

/**
 * Tamper-proof audit trail: verifies the SHA-256 hash chain of every audit entry.
 * Returns the verification result to the parent so rows can show their own status.
 */
export default function AuditIntegrity({ onResult }) {
  const { user } = useAuth();
  const { data, loading, reload, error } = useApi('/attendsure/audit/verify', {}, { live: true });
  const [busy, setBusy] = useState(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => { if (data && onResult) onResult(data); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const verify = async () => { setChecking(true); await new Promise((r) => setTimeout(r, 450)); await reload(); setChecking(false); };
  const simulate = async (kind) => {
    setBusy(kind);
    try { const r = await api.post(`/attendsure/audit/${kind}`); toast.success(r.data.message, { duration: 6000 }); await reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  if (error) return null;
  const valid = data?.valid;
  return (
    <div className={`mb-4 rounded-xl border p-4 sm:p-5 ${!data ? 'border-slate-200' : valid ? 'border-emerald-200 bg-emerald-50/60' : 'border-red-200 bg-red-50/60'}`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${valid === false ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-700'}`}>{valid === false ? <ShieldX className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}</div>
        <div className="min-w-0 flex-1">
          {loading && !data ? <p className="text-sm text-slate-500">Verifying the audit chain…</p> : valid ? (
            <>
              <p className="text-[15px] font-semibold text-emerald-900">Integrity verified: all {num(data.total)} audit entries are intact</p>
              <p className="mt-0.5 text-xs text-emerald-800">Each entry stores a SHA-256 fingerprint of the one before it, so any hidden edit breaks the chain. Checked #{data.first_id}–#{data.last_id} · {fmtDateTime(data.verified_at)} · <span className="font-mono">{data.fingerprint?.slice(0, 16)}…</span></p>
            </>
          ) : (
            <>
              <p className="text-[15px] font-semibold text-red-900">Tampering detected: chain broken at entry #{data.brokenAt}</p>
              <p className="mt-0.5 text-xs text-red-800">{data.reason}.{data.broken_entry && ` Entry: ${data.broken_entry.full_name}, ${data.broken_entry.action.replace('_', ' ').toLowerCase()} on ${fmtDate(data.broken_entry.attendance_date)}.`} {num(data.checked)} entries before it are valid; entries after it can no longer be trusted until it is investigated.</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {isDemo && user.role === 'admin' && (data?.simulation_active
            ? <Button variant="secondary" size="sm" icon={Undo2} loading={busy === 'undo-tamper'} onClick={() => simulate('undo-tamper')}>Undo simulation</Button>
            : <Button variant="secondary" size="sm" icon={FlaskConical} loading={busy === 'simulate-tamper'} onClick={() => simulate('simulate-tamper')} title="Demo: secretly edit an old record the way someone with database access might">Simulate tampering</Button>)}
          <Button size="sm" icon={checking ? RefreshCw : Fingerprint} loading={checking} onClick={verify}>Verify integrity</Button>
        </div>
      </div>
    </div>
  );
}

/** Small "previous → this" hash display for a row. */
export function HashChain({ prev, hash }) {
  if (!hash) return <span className="text-xs text-slate-400">—</span>;
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px]">
      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600" title={prev}>{prev?.slice(0, 8)}…</span>
      <span className="text-slate-400">→</span>
      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700" title={hash}>{hash.slice(0, 8)}…</span>
    </span>
  );
}
