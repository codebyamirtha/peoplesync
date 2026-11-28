import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from 'recharts';
import { TrendingUp, Users, CalendarDays, Target, Lightbulb, AlertTriangle } from 'lucide-react';
import { useApi } from '../hooks/useApi.js';
import { Card, StatCard, PageLoader, ErrorState, EmptyState, Badge, TableWrap } from '../components/ui/index.js';
import { axisProps, gridProps } from '../components/charts/ChartParts.jsx';
import { NAVY } from '../utils/constants.js';
import { fmtDate } from '../utils/format.js';

const shortDay = (d) => fmtDate(d, { year: false, weekday: true }).replace(',', '');

function ForecastTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="min-w-[220px] rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-pop">
      <p className="mb-1.5 font-semibold text-slate-900">{fmtDate(p.date, { weekday: true })}</p>
      <div className="flex justify-between gap-4"><span className="text-slate-600">Expected attendance</span><b className="tabular-nums">{p.expected_rate}%</b></div>
      <div className="flex justify-between gap-4"><span className="text-slate-600">Likely range</span><span className="tabular-nums">{p.low}–{p.high}%</span></div>
      <div className="flex justify-between gap-4"><span className="text-slate-600">Likely absences</span><span className="tabular-nums">{p.likely_absent}</span></div>
      {p.reasons.length > 0 && <div className="mt-2 border-t border-slate-100 pt-1.5 text-slate-600">{p.reasons.map((r) => <p key={r}>• {r}</p>)}</div>}
    </div>
  );
}

const Dot = ({ cx, cy, payload }) => (cx == null ? null : <circle cx={cx} cy={cy} r={payload.below_normal ? 6 : 4} fill={payload.below_normal ? '#f59e0b' : '#fff'} stroke={payload.below_normal ? '#fff' : NAVY} strokeWidth={2} />);

/** Absence forecast: predicted attendance for the next 2 weeks. */
export default function Forecast({ departmentId }) {
  const { data, loading, error, reload } = useApi('/reports/forecast', { days: 10, department_id: departmentId });
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading && !data) return <PageLoader label="Building forecast…" />;
  if (!data?.series?.length || data.history_days < 10) return <EmptyState icon={TrendingUp} title="Not enough history yet" message="The forecast needs at least 2 weeks of attendance records." />;
  const n = data.next_day; const low = data.lowest_day;
  const chart = data.series.map((s) => ({ ...s, range: [s.low, s.high] }));
  const minY = Math.max(0, Math.floor(Math.min(...data.series.map((s) => s.low)) / 10) * 10 - 10);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label={`Expected on ${fmtDate(n.date, { weekday: true, year: false })}`} value={`${n.expected_rate}%`} icon={TrendingUp} tone={n.below_normal ? 'amber' : 'green'} hint={`Usual rate is ${data.usual_rate}%`} />
        <StatCard label="Likely absences next working day" value={n.likely_absent} icon={Users} tone="red" hint={`${n.approved_leave} on approved leave`} />
        <StatCard label="Lowest day ahead" value={fmtDate(low.date, { weekday: true, year: false })} icon={CalendarDays} tone="violet" hint={`${low.expected_rate}% expected`} />
        <StatCard label="Forecast accuracy" value={data.accuracy_mae != null ? `±${data.accuracy_mae}%` : '—'} icon={Target} tone="blue" hint="Average error over the last 15 working days" />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Expected attendance rate" subtitle="Next 10 working days · dashed line = forecast, band = likely range, amber = below normal"
          action={<div className="flex items-center gap-3 text-xs text-slate-600"><span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-navy-700" />Forecast</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-navy-100" />Likely range</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" />Below normal</span></div>}>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="date" tickFormatter={shortDay} {...axisProps} interval={0} tick={{ fill: '#64748b', fontSize: 10.5 }} />
                <YAxis domain={[minY, 100]} tickFormatter={(v) => `${v}%`} {...axisProps} axisLine={false} />
                <Tooltip content={<ForecastTooltip />} />
                <ReferenceLine y={data.usual_rate} stroke="#94a3b8" strokeDasharray="2 4" label={{ value: `Usual ${data.usual_rate}%`, position: 'insideTopRight', fill: '#64748b', fontSize: 11 }} />
                <Area dataKey="range" stroke="none" fill="#2b4567" fillOpacity={0.12} isAnimationActive={false} />
                <Line type="monotone" dataKey="expected_rate" name="Expected" stroke={NAVY} strokeWidth={2.5} strokeDasharray="7 5" dot={<Dot />} activeDot={{ r: 6 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={`${fmtDate(n.date, { weekday: true, year: false })} by team`} subtitle="Teams in amber may need cover">
          <ul className="space-y-3.5">
            {data.teams.map((t) => (
              <li key={t.department}>
                <div className="mb-1.5 flex items-center justify-between text-[13px]"><span className="font-medium text-slate-700">{t.department}</span><span className="tabular-nums text-slate-500">{t.expected_rate}% · {t.likely_absent} likely absent</span></div>
                <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${t.needs_cover ? 'bg-amber-500' : 'bg-navy-600'}`} style={{ width: `${Math.min(100, t.expected_rate)}%` }} /></div>
              </li>
            ))}
          </ul>
          {n.reasons.length > 0 && <div className="mt-5 flex gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-600"><Lightbulb className="h-4 w-4 shrink-0 text-amber-500" /><span><b className="text-slate-800">Why?</b> {n.reasons.join('. ')}.</span></div>}
        </Card>
      </div>
      <Card title="Day-by-day forecast" noPad>
        <TableWrap>
          <thead><tr><th className="table-th">Date</th><th className="table-th">Expected rate</th><th className="table-th">Likely range</th><th className="table-th">Expected present</th><th className="table-th">Likely absent</th><th className="table-th">Why</th></tr></thead>
          <tbody>{data.series.map((s) => (
            <tr key={s.date} className="table-row">
              <td className="table-td font-medium text-slate-900">{fmtDate(s.date, { weekday: true })}</td>
              <td className="table-td">{s.below_normal ? <Badge tone="amber"><AlertTriangle className="h-3 w-3" />{s.expected_rate}%</Badge> : <span className="tabular-nums">{s.expected_rate}%</span>}</td>
              <td className="table-td tabular-nums text-slate-600">{s.low}–{s.high}%</td>
              <td className="table-td tabular-nums">{s.expected_present}</td>
              <td className="table-td tabular-nums">{s.likely_absent}</td>
              <td className="table-td whitespace-normal text-xs text-slate-600">{s.reasons.join(' · ') || 'Normal day'}</td>
            </tr>
          ))}</tbody>
        </TableWrap>
      </Card>
      <p className="text-xs text-slate-500">How it works: for each upcoming day PeopleSync takes the average attendance of the same weekday over the last 12 weeks, lowers it on days before holidays (using the dips it has seen), then subtracts approved leave. Accuracy is measured by forecasting the last 15 working days and comparing with what actually happened.</p>
    </div>
  );
}
