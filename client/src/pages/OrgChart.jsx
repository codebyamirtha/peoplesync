import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronDown, ChevronRight, Minus, Plus, Maximize2, Minimize2, Network, Search } from 'lucide-react';
import { useApi } from '../hooks/useApi.js';
import { PageHeader, Button, Avatar, PageLoader, ErrorState, EmptyState } from '../components/ui/index.js';
import { fmtTime } from '../utils/format.js';

const PRESENCE = {
  in: { dot: 'bg-emerald-500', label: 'In office' }, late: { dot: 'bg-amber-500', label: 'Late' }, wfh: { dot: 'bg-blue-500', label: 'WFH' },
  leave: { dot: 'bg-violet-500', label: 'On leave' }, absent: { dot: 'bg-red-500', label: 'Absent' }, not_in: { dot: 'bg-slate-300', label: 'Not in yet' },
};

function Node({ p, childrenCount, expanded, onToggle, highlighted, onOpen }) {
  const pr = PRESENCE[p.presence] || PRESENCE.not_in;
  return (
    <div id={`org-${p.id}`} className={clsx('relative flex w-[220px] items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-left shadow-card transition-all',
      highlighted ? 'border-navy-700 ring-4 ring-navy-100' : 'border-slate-200 hover:border-slate-300 hover:shadow-md')}>
      <button type="button" onClick={() => onOpen(p.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="relative shrink-0"><Avatar name={p.full_name} src={p.profile_image_url} size="md" /><span className={clsx('absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white', pr.dot)} title={`${pr.label}${p.check_in ? ` · ${fmtTime(p.check_in)}` : ''}`} /></span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-semibold text-slate-900">{p.full_name}</span>
          <span className="block truncate text-[11.5px] text-slate-500">{p.designation_title}</span>
          <span className="block truncate text-[11px] text-slate-400">{p.department_name}</span>
        </span>
      </button>
      {childrenCount > 0 && (
        <button type="button" onClick={() => onToggle(p.id)} title={expanded ? 'Collapse team' : 'Expand team'}
          className="absolute -bottom-3 left-1/2 flex h-6 -translate-x-1/2 items-center gap-0.5 rounded-full bg-navy-800 px-2 text-[11px] font-semibold text-white shadow hover:bg-navy-900">
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}{childrenCount}
        </button>
      )}
    </div>
  );
}

function Branch({ p, kids, expanded, toggle, highlight, open }) {
  const children = kids.get(p.id) || [];
  const isOpen = expanded.has(p.id);
  return (
    <div className="flex flex-col items-center">
      <Node p={p} childrenCount={children.length} expanded={isOpen} onToggle={toggle} highlighted={highlight === p.id} onOpen={open} />
      {isOpen && children.length > 0 && (
        <>
          <div className="h-7 w-0.5 bg-slate-300" />
          <div className="flex">
            {children.map((c, i) => (
              <div key={c.id} className="relative flex flex-col items-center px-2.5">
                {i > 0 && <div className="absolute left-0 right-1/2 top-0 h-0.5 bg-slate-300" />}
                {i < children.length - 1 && <div className="absolute left-1/2 right-0 top-0 h-0.5 bg-slate-300" />}
                <div className="h-6 w-0.5 bg-slate-300" />
                <Branch p={c} kids={kids} expanded={expanded} toggle={toggle} highlight={highlight} open={open} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Interactive org chart built from reporting managers. */
export default function OrgChart() {
  const nav = useNavigate();
  const { data, loading, error, reload } = useApi('/employees/org-chart');
  const [expanded, setExpanded] = useState(new Set());
  const [zoom, setZoom] = useState(0.9);
  const [q, setQ] = useState('');
  const [highlight, setHighlight] = useState(null);
  const scroller = useRef(null);

  const { roots, kids, byId } = useMemo(() => {
    const list = data || [];
    const byIdM = new Map(list.map((p) => [p.id, p]));
    const kidsM = new Map();
    list.forEach((p) => { if (p.reporting_manager_id && byIdM.has(p.reporting_manager_id)) { if (!kidsM.has(p.reporting_manager_id)) kidsM.set(p.reporting_manager_id, []); kidsM.get(p.reporting_manager_id).push(p); } });
    kidsM.forEach((arr) => arr.sort((a, b) => (kidsM.get(b.id)?.length || 0) - (kidsM.get(a.id)?.length || 0) || a.full_name.localeCompare(b.full_name)));
    return { roots: list.filter((p) => !p.reporting_manager_id || !byIdM.has(p.reporting_manager_id)), kids: kidsM, byId: byIdM };
  }, [data]);

  // First load: open the top level
  useEffect(() => { if (roots.length && expanded.size === 0) setExpanded(new Set(roots.map((r) => r.id))); }, [roots]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the top of the tree in view whenever the layout width changes
  useEffect(() => {
    const el = scroller.current; if (!el || !roots.length) return;
    const t = setTimeout(() => {
      const node = document.getElementById(`org-${roots[0].id}`);
      if (!node) return;
      const r = node.getBoundingClientRect(); const c = el.getBoundingClientRect();
      el.scrollLeft += (r.left + r.width / 2) - (c.left + c.width / 2);
    }, 60);
    return () => clearTimeout(t);
  }, [roots, zoom, expanded.size]);

  const toggle = (id) => setExpanded((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const expandAll = () => setExpanded(new Set([...kids.keys()]));
  const collapseAll = () => setExpanded(new Set(roots.map((r) => r.id)));
  const matches = q.trim().length >= 2 ? (data || []).filter((p) => `${p.full_name} ${p.designation_title} ${p.employee_code}`.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : [];
  const focus = (p) => {
    const path = new Set(expanded);
    let cur = byId.get(p.reporting_manager_id);
    while (cur) { path.add(cur.id); cur = byId.get(cur.reporting_manager_id); }
    setExpanded(path); setHighlight(p.id); setQ('');
    setTimeout(() => document.getElementById(`org-${p.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }), 120);
  };
  const counts = useMemo(() => (data || []).reduce((acc, p) => ({ ...acc, [p.presence]: (acc[p.presence] || 0) + 1 }), {}), [data]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading && !data) return <PageLoader label="Building org chart…" />;
  return (
    <>
      <PageHeader eyebrow="Workforce · Organisation" title="Org chart" description={`${data?.length || 0} people · built automatically from reporting managers · dots show today’s attendance`}
        actions={<>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Find a person…" value={q} onChange={(e) => setQ(e.target.value)} />
            {matches.length > 0 && (
              <div className="absolute left-0 right-0 top-11 z-30 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-pop">
                {matches.map((p) => <button key={p.id} onClick={() => focus(p)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50"><Avatar name={p.full_name} src={p.profile_image_url} size="xs" /><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-800">{p.full_name}</span><span className="block truncate text-xs text-slate-500">{p.designation_title}</span></span></button>)}
              </div>
            )}
          </div>
          <Button variant="secondary" size="sm" icon={Maximize2} onClick={expandAll}>Expand all</Button>
          <Button variant="secondary" size="sm" icon={Minimize2} onClick={collapseAll}>Collapse</Button>
          <div className="flex items-center rounded-lg border border-slate-300">
            <button className="p-2 text-slate-600 hover:bg-slate-50" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))} aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
            <span className="w-12 text-center text-xs font-medium tabular-nums text-slate-600">{Math.round(zoom * 100)}%</span>
            <button className="p-2 text-slate-600 hover:bg-slate-50" onClick={() => setZoom((z) => Math.min(1.3, +(z + 0.1).toFixed(1)))} aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
          </div>
        </>} />
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-600">
        {Object.entries(PRESENCE).map(([k, v]) => <span key={k} className="inline-flex items-center gap-1.5"><span className={clsx('h-2.5 w-2.5 rounded-full', v.dot)} />{v.label} <b className="tabular-nums text-slate-800">{counts[k] || 0}</b></span>)}
      </div>
      {!roots.length ? <div className="card"><EmptyState icon={Network} title="No reporting structure yet" message="Set reporting managers on employee records to build the chart." /></div> : (
        <div ref={scroller} className="card overflow-auto bg-slate-50/60 scrollbar-thin" style={{ height: 'calc(100vh - 260px)', minHeight: 420 }}>
          <div className="flex w-max min-w-full justify-center p-10" style={{ zoom }}>
            <div className="flex gap-10">{roots.map((r) => <Branch key={r.id} p={r} kids={kids} expanded={expanded} toggle={toggle} highlight={highlight} open={(id) => nav(`/employees/${id}`)} />)}</div>
          </div>
        </div>
      )}
    </>
  );
}
