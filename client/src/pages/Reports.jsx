import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Forecast from './Forecast.jsx';
import toast from 'react-hot-toast';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileSpreadsheet, FileText, BarChart3, Building2, Users, Clock3, Plane, ShieldCheck, Percent, CalendarRange, Timer, TrendingUp } from 'lucide-react';
import { downloadFile, errorMessage } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { PageHeader, Card, Button, Tabs, Segmented, Select, Input, Field, StatCard, TableWrap, PageLoader, ErrorState, EmptyState, SearchInput, Badge } from '../components/ui/index.js';
import { ChartTooltip, ChartLegend, axisProps, gridProps } from '../components/charts/ChartParts.jsx';
import { CHART_SERIES, NAVY } from '../utils/constants.js';
import { fmtDate, fmtShortDate, fmtMonth, fmtTime, todayStr, monthStart, num, pct } from '../utils/format.js';

const PRESETS = [
  { value: 'today', label: 'Daily', range: () => [todayStr(), todayStr()] },
  { value: 'week', label: 'Weekly', range: () => { const d = new Date(); const dow = (d.getDay() + 6) % 7; return [todayStr(-dow), todayStr()]; } },
  { value: 'month', label: 'Monthly', range: () => [monthStart(), todayStr()] },
  { value: 'quarter', label: '90 days', range: () => [todayStr(-89), todayStr()] },
];

function DownloadButtons({ type, params }) {
  const [busy, setBusy] = useState(null);
  const go = async (format) => {
    setBusy(format);
    try { await downloadFile('/reports/export', { ...params, type, format }, `${type}-report.${format}`); toast.success('Report downloaded'); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="secondary" icon={FileText} loading={busy === 'csv'} onClick={() => go('csv')}>CSV</Button>
      <Button size="sm" variant="secondary" icon={FileSpreadsheet} loading={busy === 'xlsx'} onClick={() => go('xlsx')}>Excel</Button>
    </div>
  );
}

function PctBar({ value }) {
  const tone = value >= 90 ? 'bg-emerald-600' : value >= 75 ? 'bg-navy-600' : 'bg-amber-500';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${Math.min(100, value)}%` }} /></div>
      <span className="w-12 text-right text-xs font-medium tabular-nums text-slate-700">{pct(value)}</span>
    </div>
  );
}

export default function Reports() {
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(PRESETS[2].range());
  const [dept, setDept] = useState('');
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'overview');
  const [grain, setGrain] = useState('daily');
  const [empSearch, setEmpSearch] = useState('');
  const { data: options } = useApi('/employees/options');
  const qparams = { from: range[0], to: range[1], department_id: dept };
  const { data, loading, error, reload } = useApi('/reports', qparams);

  const pickPreset = (v) => { setPreset(v); setRange(PRESETS.find((p) => p.value === v).range()); setGrain(v === 'quarter' ? 'weekly' : 'daily'); };
  const employees = useMemo(() => (data?.employee || []).filter((e) => !empSearch || `${e.full_name} ${e.employee_code}`.toLowerCase().includes(empSearch.toLowerCase())), [data, empSearch]);
  const trend = data?.[grain] || [];
  const s = data?.summary || {};

  return (
    <>
      <PageHeader title="Reports & analytics" description="Attendance, punctuality and leave insights from live records. Every report can be downloaded."
        actions={tab !== 'forecast' && <DownloadButtons type={{ overview: 'daily', department: 'department', employee: 'employee', late: 'late', leave: 'leave', exceptions: 'exceptions' }[tab]} params={qparams} />} />
      <Tabs className="mb-6" value={tab} onChange={setTab} tabs={[
        { value: 'overview', label: 'Attendance trend', icon: BarChart3 }, { value: 'forecast', label: 'Forecast', icon: TrendingUp }, { value: 'department', label: 'Department-wise', icon: Building2 },
        { value: 'employee', label: 'Employee-wise', icon: Users }, { value: 'late', label: 'Late arrivals', icon: Clock3, count: data?.late.length },
        { value: 'leave', label: 'Leave', icon: Plane }, { value: 'exceptions', label: 'AttendSure', icon: ShieldCheck },
      ]} />
      {tab === 'forecast' ? <Forecast departmentId={dept} /> : <>
      <Card className="mb-6" bodyClass="flex flex-col gap-4 lg:flex-row lg:items-end">
        <Field label="Report period"><Segmented value={preset} onChange={pickPreset} options={[...PRESETS, { value: 'custom', label: 'Custom' }].map(({ value, label }) => ({ value, label }))} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><Input type="date" value={range[0]} max={range[1]} onChange={(e) => { setPreset('custom'); setRange([e.target.value, range[1]]); }} /></Field>
          <Field label="To"><Input type="date" value={range[1]} min={range[0]} max={todayStr()} onChange={(e) => { setPreset('custom'); setRange([range[0], e.target.value]); }} /></Field>
        </div>
        <Field label="Department" className="lg:w-60"><Select value={dept} onChange={(e) => setDept(e.target.value)} placeholder="All departments">{options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
        <p className="text-xs text-slate-500 lg:ml-auto lg:pb-2.5"><CalendarRange className="mr-1 inline h-3.5 w-3.5" />{fmtDate(range[0])} – {fmtDate(range[1])}</p>
      </Card>

      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <PageLoader label="Building report…" /> : (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 2xl:grid-cols-6">
            <StatCard label="Attendance rate" value={pct(s.attendance_percentage)} icon={Percent} tone="blue" hint="Attended ÷ working records" />
            <StatCard label="Present" value={num(Number(s.present) + Number(s.wfh))} icon={Users} tone="green" hint={`${num(s.wfh)} work from home`} />
            <StatCard label="Late arrivals" value={num(s.late)} icon={Clock3} tone="amber" hint={`${num(s.half_day)} half days`} />
            <StatCard label="Absences" value={num(s.absent)} icon={Users} tone="red" hint={`${num(s.on_leave)} leave days`} />
            <StatCard label="Total hours" value={num(s.total_hours)} icon={Timer} tone="navy" hint={`Avg ${s.avg_hours || 0}h per day`} />
            <StatCard label="Employees" value={num(s.employees)} icon={Building2} tone="slate" hint={`${num(s.records)} records`} />
          </div>


          {tab === 'overview' && (
            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Attendance percentage" subtitle={`${grain[0].toUpperCase()}${grain.slice(1)} attendance rate`} action={<Segmented value={grain} onChange={setGrain} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />}>
                {trend.length ? (
                  <div className="h-72"><ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="period" tickFormatter={grain === 'monthly' ? fmtMonth : fmtShortDate} {...axisProps} minTickGap={16} />
                      <YAxis domain={[(min) => Math.max(0, Math.floor(min / 10) * 10 - 10), 100]} tickFormatter={(v) => `${v}%`} {...axisProps} axisLine={false} />
                      <Tooltip content={<ChartTooltip labelFormatter={(v) => (grain === 'monthly' ? fmtMonth(v) : grain === 'weekly' ? `Week of ${fmtDate(v)}` : fmtDate(v, { weekday: true }))} valueFormatter={(v) => `${v}%`} hideZero={false} />} />
                      <Line type="monotone" dataKey="attendance_percentage" name="Attendance rate" stroke={NAVY} strokeWidth={2} dot={trend.length < 20 ? { r: 4, fill: '#fff', stroke: NAVY, strokeWidth: 2 } : false} activeDot={{ r: 5 }} />
                    </LineChart>
                  </ResponsiveContainer></div>
                ) : <EmptyState title="No records in this period" />}
              </Card>
              <Card title="Daily status composition" subtitle="Attendance records by status" action={<ChartLegend items={CHART_SERIES} />}>
                {data.daily.length ? (
                  <div className="h-72"><ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.daily} margin={{ top: 4, right: 4, left: -20, bottom: 0 }} barCategoryGap="22%">
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="period" tickFormatter={fmtShortDate} {...axisProps} minTickGap={16} />
                      <YAxis allowDecimals={false} {...axisProps} axisLine={false} />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip labelFormatter={(d) => fmtDate(d, { weekday: true })} />} />
                      {CHART_SERIES.map((sr, i) => <Bar key={sr.key} dataKey={sr.key} name={sr.label} stackId="a" fill={sr.color} stroke="#fff" strokeWidth={1} radius={i === CHART_SERIES.length - 1 ? [3, 3, 0, 0] : 0} maxBarSize={24} />)}
                    </BarChart>
                  </ResponsiveContainer></div>
                ) : <EmptyState title="No records in this period" />}
              </Card>
              <Card className="xl:col-span-2" title={`${grain[0].toUpperCase()}${grain.slice(1)} attendance report`} noPad>
                <TableWrap>
                  <thead><tr><th className="table-th">Period</th><th className="table-th">Attendance</th><th className="table-th">Late</th><th className="table-th">Absent</th><th className="table-th">Leave</th>{grain !== 'daily' && <th className="table-th">Avg hours</th>}</tr></thead>
                  <tbody>{[...trend].reverse().map((r) => (
                    <tr key={r.period} className="table-row">
                      <td className="table-td font-medium text-slate-900">{grain === 'monthly' ? fmtMonth(r.period) : grain === 'weekly' ? `Week of ${fmtDate(r.period)}` : fmtDate(r.period, { weekday: true })}</td>
                      <td className="table-td"><PctBar value={r.attendance_percentage} /></td><td className="table-td tabular-nums">{num(r.late)}</td><td className="table-td tabular-nums">{num(r.absent)}</td><td className="table-td tabular-nums">{num(r.on_leave)}</td>
                      {grain !== 'daily' && <td className="table-td tabular-nums">{r.avg_hours ?? '—'}</td>}
                    </tr>))}</tbody>
                </TableWrap>
              </Card>
            </div>
          )}

          {tab === 'department' && (
            <div className="grid gap-6 xl:grid-cols-5">
              <Card className="xl:col-span-2" title="Attendance rate by department">
                <div className="h-80"><ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.department} layout="vertical" margin={{ top: 0, right: 16, left: 10, bottom: 0 }} barCategoryGap="28%">
                    <CartesianGrid stroke="#f1f5f9" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} {...axisProps} />
                    <YAxis type="category" dataKey="department" width={120} {...axisProps} axisLine={false} />
                    <Tooltip cursor={{ fill: '#f8fafc' }} content={<ChartTooltip valueFormatter={(v) => `${v}%`} hideZero={false} />} />
                    <Bar dataKey="attendance_percentage" name="Attendance rate" fill={NAVY} radius={[0, 4, 4, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer></div>
              </Card>
              <Card className="xl:col-span-3" title="Department-wise attendance report" noPad>
                <TableWrap>
                  <thead><tr><th className="table-th">Department</th><th className="table-th">Employees</th><th className="table-th">Attendance</th><th className="table-th">Late</th><th className="table-th">Absent</th><th className="table-th">Leave</th><th className="table-th">Avg hours</th></tr></thead>
                  <tbody>{data.department.map((d) => (
                    <tr key={d.department} className="table-row"><td className="table-td font-medium text-slate-900">{d.department}</td><td className="table-td tabular-nums">{d.employees}</td><td className="table-td"><PctBar value={d.attendance_percentage} /></td><td className="table-td tabular-nums">{num(d.late)}</td><td className="table-td tabular-nums">{num(d.absent)}</td><td className="table-td tabular-nums">{num(d.on_leave)}</td><td className="table-td tabular-nums">{d.avg_hours ?? '—'}</td></tr>
                  ))}</tbody>
                </TableWrap>
              </Card>
            </div>
          )}

          {tab === 'employee' && (
            <Card noPad title="Employee-wise attendance report" subtitle={`${employees.length} employees`} action={<SearchInput value={empSearch} onChange={setEmpSearch} placeholder="Filter employees" className="w-60" />}>
              {employees.length ? (
                <TableWrap>
                  <thead><tr><th className="table-th">Employee</th><th className="table-th">Department</th><th className="table-th">Days</th><th className="table-th">Present</th><th className="table-th">WFH</th><th className="table-th">Late</th><th className="table-th">Half day</th><th className="table-th">Absent</th><th className="table-th">Leave</th><th className="table-th">Hours</th><th className="table-th">Attendance</th><th className="table-th">Flags</th></tr></thead>
                  <tbody>{employees.map((e) => (
                    <tr key={e.employee_id} className="table-row">
                      <td className="table-td"><p className="font-medium text-slate-900">{e.full_name}</p><p className="font-mono text-[11px] text-slate-500">{e.employee_code}</p></td>
                      <td className="table-td text-slate-600">{e.department}</td>
                      {['days', 'present', 'wfh', 'late', 'half_day', 'absent', 'on_leave', 'total_hours'].map((k) => <td key={k} className="table-td tabular-nums">{num(e[k])}</td>)}
                      <td className="table-td"><PctBar value={e.attendance_percentage} /></td>
                      <td className="table-td">{Number(e.flagged) ? <Badge tone="red">{e.flagged}</Badge> : <span className="text-slate-400">0</span>}</td>
                    </tr>
                  ))}</tbody>
                </TableWrap>
              ) : <EmptyState title="No employees match" />}
            </Card>
          )}

          {tab === 'late' && (
            <Card noPad title="Late arrival report" subtitle="Measured against each employee’s assigned shift">
              {data.late.length ? (
                <TableWrap>
                  <thead><tr><th className="table-th">Date</th><th className="table-th">Employee</th><th className="table-th">Department</th><th className="table-th">Shift</th><th className="table-th">Shift start</th><th className="table-th">Checked in</th><th className="table-th">Late by</th></tr></thead>
                  <tbody>{data.late.map((l, i) => (
                    <tr key={i} className="table-row"><td className="table-td font-medium text-slate-900">{fmtDate(l.attendance_date, { weekday: true })}</td><td className="table-td"><p className="font-medium text-slate-900">{l.full_name}</p><p className="font-mono text-[11px] text-slate-500">{l.employee_code}</p></td><td className="table-td text-slate-600">{l.department}</td><td className="table-td">{l.shift_name}</td><td className="table-td tabular-nums">{fmtTime(l.shift_start)}</td><td className="table-td tabular-nums">{fmtTime(l.check_in)}</td><td className="table-td"><Badge tone={l.minutes_late > 60 ? 'red' : l.minutes_late > 30 ? 'amber' : 'slate'}>{l.minutes_late} min</Badge></td></tr>
                  ))}</tbody>
                </TableWrap>
              ) : <EmptyState icon={Clock3} title="No late arrivals in this period" />}
            </Card>
          )}

          {tab === 'leave' && (
            <div className="grid gap-6 xl:grid-cols-3">
              <Card className="xl:col-span-2" title="Leave by type" subtitle="Requests overlapping this period">
                {data.leave.by_type.length ? (
                  <div className="h-72"><ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.leave.by_type} margin={{ top: 4, right: 4, left: -20, bottom: 0 }} barCategoryGap="30%">
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="leave_type" {...axisProps} />
                      <YAxis allowDecimals={false} {...axisProps} axisLine={false} />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip hideZero={false} />} />
                      <Bar dataKey="requests" name="Requests" fill={NAVY} radius={[4, 4, 0, 0]} maxBarSize={36} />
                      <Bar dataKey="approved_days" name="Approved days" fill="#9fb3cd" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer></div>
                ) : <EmptyState icon={Plane} title="No leave in this period" />}
                <div className="mt-3"><ChartLegend items={[{ label: 'Requests', color: NAVY }, { label: 'Approved days', color: '#9fb3cd' }]} /></div>
              </Card>
              <Card title="Requests by status">
                <ul className="space-y-3">
                  {['Pending', 'Approved', 'Rejected', 'Cancelled'].map((st) => (
                    <li key={st} className="flex items-center justify-between rounded-lg border border-slate-100 px-4 py-3"><span className="text-sm font-medium text-slate-700">{st}</span><span className="text-lg font-semibold tabular-nums">{num(data.leave.by_status.find((x) => x.status === st)?.count)}</span></li>
                  ))}
                </ul>
              </Card>
            </div>
          )}

          {tab === 'exceptions' && (
            <Card noPad title="AttendSure exception report" subtitle="Exceptions raised in this period, with how they were handled">
              {data.exceptions.length ? (
                <TableWrap>
                  <thead><tr><th className="table-th">Exception type</th><th className="table-th">Total</th><th className="table-th">Open</th><th className="table-th">Resolved</th><th className="table-th">Dismissed</th><th className="table-th">Resolution rate</th></tr></thead>
                  <tbody>{data.exceptions.map((x) => (
                    <tr key={x.type} className="table-row"><td className="table-td font-medium text-slate-900">{x.type}</td><td className="table-td tabular-nums">{num(x.total)}</td><td className="table-td tabular-nums">{num(x.open)}</td><td className="table-td tabular-nums">{num(x.resolved)}</td><td className="table-td tabular-nums">{num(x.dismissed)}</td><td className="table-td"><PctBar value={x.total ? ((Number(x.resolved) + Number(x.dismissed)) / x.total) * 100 : 0} /></td></tr>
                  ))}</tbody>
                </TableWrap>
              ) : <EmptyState icon={ShieldCheck} title="No exceptions in this period" />}
            </Card>
          )}
        </div>
      )}
      </>}
    </>
  );
}
