import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { FileSpreadsheet, FileText, History, FilterX, ShieldAlert, CalendarSearch, MapPin, Home } from 'lucide-react';
import { downloadFile, errorMessage } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageHeader, Card, Button, IconButton, SearchInput, Select, Input, TableWrap, SortHeader, PersonCell, StatusBadge, Badge, Pagination, TableSkeleton, EmptyState, ErrorState, Field } from '../components/ui/index.js';
import { AuditModal } from '../components/AuditTimeline.jsx';
import { ATTENDANCE_STATUSES } from '../utils/constants.js';
import { fmtDate, fmtTime, fmtHours, todayStr, num, pct } from '../utils/format.js';

function GeoBadge({ r }) {
  const d = r.check_in_distance_m; const dist = d == null ? '' : d >= 1000 ? ` · ${(d / 1000).toFixed(1)} km` : ` · ${d} m`;
  if (r.geo_status === 'Inside') return <Badge tone="green"><MapPin className="h-3 w-3" />In zone{dist}</Badge>;
  if (r.geo_status === 'WFH') return <Badge tone="blue"><Home className="h-3 w-3" />Remote</Badge>;
  if (r.geo_status === 'Off-site') return <Badge tone="violet"><MapPin className="h-3 w-3" />On-site{dist}</Badge>;
  if (r.geo_status === 'Outside') return <Badge tone="amber"><MapPin className="h-3 w-3" />Outside{dist}</Badge>;
  if (r.excused_incident_id) return <Badge tone="slate">Incident #{r.excused_incident_id}</Badge>;
  return <span className="text-xs text-slate-400">—</span>;
}

export default function AttendanceHistory() {
  const { can } = useAuth();
  const [params] = useSearchParams();
  const multi = can('employees.view_all', 'employees.view_team');
  const [filters, setFilters] = useState({
    from: params.get('from') || todayStr(-30), to: params.get('to') || todayStr(), employee_id: params.get('employee_id') || '',
    department_id: '', status: params.get('status') || '', flagged: params.get('flagged') || '',
  });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ sort: 'date', order: 'desc' });
  const [page, setPage] = useState(1);
  const [audit, setAudit] = useState(null);
  const [exporting, setExporting] = useState(null);
  const q = useDebounce(search);
  const { data: options } = useApi('/employees/options', {}, { enabled: multi });
  const query = { ...filters, search: q, ...sort };
  const { data, meta, loading, error, reload } = useApi('/attendance/history', { ...query, page, limit: 15 });
  useEffect(() => { setPage(1); }, [q, filters, sort]);
  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const s = meta.summary || {};

  const exportAs = async (format) => {
    setExporting(format);
    try { await downloadFile('/attendance/export', { ...query, format }, `attendance.${format}`); toast.success('Export downloaded'); } catch (err) { toast.error(errorMessage(err)); } finally { setExporting(null); }
  };
  const reset = () => { setSearch(''); setFilters({ from: todayStr(-30), to: todayStr(), employee_id: '', department_id: '', status: '', flagged: '' }); };

  return (
    <>
      <PageHeader eyebrow="Attendance" title="Attendance history" description={multi ? 'Search and filter attendance records, then export them for payroll or audits.' : 'Your complete attendance record.'}
        actions={<><Button variant="secondary" icon={FileText} loading={exporting === 'csv'} onClick={() => exportAs('csv')}>Export CSV</Button><Button variant="secondary" icon={FileSpreadsheet} loading={exporting === 'xlsx'} onClick={() => exportAs('xlsx')}>Export Excel</Button></>} />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[['Records', num(s.total)], ['Attendance rate', pct(s.attendance_percentage)], ['Late', num(s.late)], ['Absent', num(s.absent)], ['Avg hours / day', s.avg_hours ?? '—'], ['AttendSure flags', num(s.flagged)]].map(([k, v]) => (
          <div key={k} className="card px-4 py-3"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 text-lg font-semibold tabular-nums">{v}</p></div>
        ))}
      </div>

      <Card noPad>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <Field label="From"><Input type="date" value={filters.from} max={filters.to} onChange={setF('from')} /></Field>
          <Field label="To"><Input type="date" value={filters.to} min={filters.from} max={todayStr()} onChange={setF('to')} /></Field>
          {multi && <Field label="Employee"><Select value={filters.employee_id} onChange={setF('employee_id')} placeholder="All employees">{options?.employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</Select></Field>}
          {multi && <Field label="Department"><Select value={filters.department_id} onChange={setF('department_id')} placeholder="All departments">{options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
          <Field label="Status"><Select value={filters.status} onChange={setF('status')} placeholder="All statuses">{ATTENDANCE_STATUSES.map((st) => <option key={st}>{st}</option>)}</Select></Field>
          <Field label="AttendSure"><Select value={filters.flagged} onChange={setF('flagged')} placeholder="All records"><option value="1">Flagged only</option><option value="0">Valid only</option></Select></Field>
          <Field label="Search"><SearchInput value={search} onChange={setSearch} placeholder="Name or ID" /></Field>
        </div>
        <div className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-500">
          <span>{fmtDate(filters.from)} – {fmtDate(filters.to)} · {num(s.total_hours)} hours logged</span>
          <Button variant="ghost" size="xs" icon={FilterX} onClick={reset}>Reset filters</Button>
        </div>
        {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton rows={10} /> : !data?.length ? (
          <EmptyState icon={CalendarSearch} title="No records found" message="No attendance matches these filters. Try widening the date range." />
        ) : (
          <>
            <TableWrap>
              <thead><tr>
                <SortHeader label="Date" field="date" {...sort} onSort={(f, o) => setSort({ sort: f, order: o })} />
                {multi && <SortHeader label="Employee" field="name" {...sort} onSort={(f, o) => setSort({ sort: f, order: o })} />}
                {multi && <th className="table-th">Department</th>}
                <SortHeader label="Status" field="status" {...sort} onSort={(f, o) => setSort({ sort: f, order: o })} />
                <th className="table-th">Check in</th><th className="table-th">Check out</th>
                <SortHeader label="Hours" field="hours" {...sort} onSort={(f, o) => setSort({ sort: f, order: o })} />
                <th className="table-th">Source</th><th className="table-th">Location</th><th className="table-th">AttendSure</th><th className="table-th">Remarks</th><th className="table-th text-right">Audit</th>
              </tr></thead>
              <tbody className={loading ? 'opacity-60' : ''}>
                {data.map((r) => (
                  <tr key={r.id} className="table-row">
                    <td className="table-td font-medium text-slate-900">{fmtDate(r.attendance_date, { weekday: true })}</td>
                    {multi && <td className="table-td"><PersonCell name={r.full_name} sub={r.employee_code} src={r.profile_image_url} /></td>}
                    {multi && <td className="table-td text-slate-600">{r.department_name}</td>}
                    <td className="table-td"><StatusBadge status={r.status} /></td>
                    <td className="table-td tabular-nums">{fmtTime(r.check_in)}</td>
                    <td className="table-td tabular-nums">{fmtTime(r.check_out)}</td>
                    <td className="table-td tabular-nums">{fmtHours(r.work_minutes)}</td>
                    <td className="table-td"><Badge tone={r.source === 'Self' ? 'blue' : 'slate'}>{r.source}</Badge></td>
                    <td className="table-td"><GeoBadge r={r} /></td>
                    <td className="table-td">{r.is_flagged ? <Badge tone="red"><ShieldAlert className="h-3 w-3" />Flagged</Badge> : <Badge tone="green">Valid</Badge>}</td>
                    <td className="table-td max-w-[220px] truncate text-xs text-slate-500" title={r.remarks || ''}>{r.remarks || '—'}</td>
                    <td className="table-td text-right"><IconButton icon={History} label="Audit trail" onClick={() => setAudit(r)} /></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Pagination {...meta.pagination} onPage={setPage} />
          </>
        )}
      </Card>
      <AuditModal attendance={audit} onClose={() => setAudit(null)} />
    </>
  );
}
