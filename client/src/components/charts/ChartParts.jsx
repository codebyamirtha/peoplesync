/** Shared chart pieces: tooltip in text tokens, legend with swatches (identity never colour-only). */
export function ChartTooltip({ active, payload, label, labelFormatter, valueFormatter = (v) => v, hideZero = true }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => !hideZero || Number(p.value) !== 0);
  return (
    <div className="min-w-[160px] rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-pop">
      <p className="mb-1.5 font-semibold text-slate-900">{labelFormatter ? labelFormatter(label) : label}</p>
      {rows.map((p) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-600"><span className="h-2 w-2 rounded-sm" style={{ background: p.color || p.fill }} />{p.name}</span>
          <span className="font-medium tabular-nums text-slate-900">{valueFormatter(p.value, p)}</span>
        </div>
      ))}
      {!rows.length && <p className="text-slate-500">No records</p>}
    </div>
  );
}

export function ChartLegend({ items }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />{i.label}
        </span>
      ))}
    </div>
  );
}

export const axisProps = {
  tick: { fill: '#64748b', fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: '#e2e8f0' },
};
export const gridProps = { stroke: '#f1f5f9', vertical: false };
