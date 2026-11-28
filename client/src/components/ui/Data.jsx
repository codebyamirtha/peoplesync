import clsx from 'clsx';
import { ChevronLeft, ChevronRight, ArrowUp, ArrowDown, ChevronsUpDown, AlertTriangle, CheckCircle2, Clock, XCircle, MinusCircle, ShieldAlert } from 'lucide-react';
import { STATUS_META } from '../../utils/constants.js';
import { initials } from '../../utils/format.js';

export function Card({ title, subtitle, action, children, className, bodyClass, noPad }) {
  return (
    <section className={clsx('card', className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            {title && <h3 className="text-[15px] font-semibold">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={clsx(!noPad && 'p-5', bodyClass)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions, eyebrow }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-navy-500">{eyebrow}</p>}
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, hint, tone = 'navy', onClick, delta }) {
  const tones = {
    navy: 'bg-navy-50 text-navy-700', green: 'bg-emerald-50 text-emerald-700', red: 'bg-red-50 text-red-600',
    amber: 'bg-amber-50 text-amber-700', violet: 'bg-violet-50 text-violet-700', blue: 'bg-blue-50 text-blue-700', slate: 'bg-slate-100 text-slate-600',
  };
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={clsx('card flex w-full items-start justify-between gap-3 p-4 text-left transition-all duration-500 sm:p-5', onClick && 'hover:border-slate-300 hover:shadow-md', delta && 'border-emerald-300 ring-4 ring-emerald-100')}>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-slate-500">{label}</p>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-2xl font-semibold leading-none tracking-tight text-slate-900 tabular-nums sm:text-[26px]">{value}
          {delta ? <span className={clsx('rounded-md px-1.5 py-0.5 text-[11px] font-semibold tracking-normal', delta > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600')}>{delta > 0 ? '▲' : '▼'} {Math.abs(delta)} just now</span> : null}</p>
        {hint && <p className="mt-2 line-clamp-2 text-xs leading-[18px] text-slate-500">{hint}</p>}
      </div>
      {Icon && <div className={clsx('hidden h-10 w-10 shrink-0 sm:flex items-center justify-center rounded-lg', tones[tone])}><Icon className="h-5 w-5" strokeWidth={1.8} /></div>}
    </Comp>
  );
}

export function Badge({ children, className, tone = 'slate', dot }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700 ring-slate-500/15', navy: 'bg-navy-50 text-navy-700 ring-navy-600/20',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', amber: 'bg-amber-50 text-amber-800 ring-amber-600/25',
    red: 'bg-red-50 text-red-700 ring-red-600/20', violet: 'bg-violet-50 text-violet-700 ring-violet-600/20', blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  };
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', tones[tone], className)}>
      {dot && <span className={clsx('h-1.5 w-1.5 rounded-full', dot)} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  if (!status) return <Badge tone="slate">Not marked</Badge>;
  const m = STATUS_META[status];
  return <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', m?.badge)}><span className={clsx('h-1.5 w-1.5 rounded-full', m?.dot)} />{status}</span>;
}

const REQUEST_META = {
  Pending: { tone: 'amber', icon: Clock }, Approved: { tone: 'green', icon: CheckCircle2 }, Rejected: { tone: 'red', icon: XCircle },
  Cancelled: { tone: 'slate', icon: MinusCircle }, Open: { tone: 'red', icon: ShieldAlert }, Resolved: { tone: 'green', icon: CheckCircle2 }, Dismissed: { tone: 'slate', icon: MinusCircle },
};
export function RequestBadge({ status }) {
  const m = REQUEST_META[status] || { tone: 'slate' };
  const Icon = m.icon;
  return <Badge tone={m.tone}>{Icon && <Icon className="h-3 w-3" />}{status}</Badge>;
}

export function SeverityBadge({ severity }) {
  const tone = { High: 'red', Medium: 'amber', Low: 'slate' }[severity];
  return <Badge tone={tone}><AlertTriangle className="h-3 w-3" />{severity}</Badge>;
}

export function EmploymentBadge({ status }) {
  const tone = { Active: 'green', Probation: 'blue', 'On Notice': 'amber', Inactive: 'slate' }[status] || 'slate';
  return <Badge tone={tone} dot={{ green: 'bg-emerald-500', blue: 'bg-blue-500', amber: 'bg-amber-500', slate: 'bg-slate-400' }[tone]}>{status}</Badge>;
}

const AVATAR_TONES = ['bg-navy-100 text-navy-800', 'bg-sky-100 text-sky-800', 'bg-emerald-100 text-emerald-800', 'bg-amber-100 text-amber-800', 'bg-violet-100 text-violet-800', 'bg-rose-100 text-rose-800'];
export function Avatar({ name = '', src, size = 'md', className }) {
  const sizes = { xs: 'h-6 w-6 text-[10px]', sm: 'h-8 w-8 text-xs', md: 'h-9 w-9 text-xs', lg: 'h-12 w-12 text-sm', xl: 'h-20 w-20 text-xl' };
  const tone = AVATAR_TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  if (src) return <img src={src} alt={name} className={clsx('shrink-0 rounded-full object-cover ring-1 ring-slate-200', sizes[size], className)} />;
  return <div className={clsx('flex shrink-0 items-center justify-center rounded-full font-semibold', tone, sizes[size], className)}>{initials(name)}</div>;
}

export function PersonCell({ name, sub, src, to, onClick }) {
  const inner = (
    <div className="flex items-center gap-3 min-w-0">
      <Avatar name={name} src={src} size="sm" />
      <div className="min-w-0">
        <p className={clsx('truncate font-medium text-slate-900', (to || onClick) && 'group-hover:text-navy-700')}>{name}</p>
        {sub && <p className="truncate text-xs text-slate-500">{sub}</p>}
      </div>
    </div>
  );
  if (onClick) return <button type="button" onClick={onClick} className="group text-left">{inner}</button>;
  return inner;
}

export function SortHeader({ label, field, sort, order, onSort, className }) {
  const active = sort === field;
  const Icon = !active ? ChevronsUpDown : order === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={clsx('table-th', className)}>
      <button type="button" onClick={() => onSort(field, active && order === 'asc' ? 'desc' : 'asc')} className={clsx('inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-800', active && 'text-slate-800')}>
        {label}<Icon className="h-3.5 w-3.5" />
      </button>
    </th>
  );
}

export function Pagination({ page, pages, total, limit, onPage }) {
  if (!total) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row">
      <p className="text-xs text-slate-500">Showing <span className="font-medium text-slate-700">{from}–{to}</span> of <span className="font-medium text-slate-700">{total.toLocaleString('en-IN')}</span></p>
      <div className="flex items-center gap-1">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" />Prev</button>
        <span className="px-3 text-xs text-slate-600">Page {page} of {pages}</span>
        <button disabled={page >= pages} onClick={() => onPage(page + 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40">Next<ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={clsx('flex gap-1 overflow-x-auto border-b border-slate-200 scrollbar-thin', className)}>
      {tabs.map((t) => (
        <button key={t.value} type="button" onClick={() => onChange(t.value)}
          className={clsx('relative -mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors',
            value === t.value ? 'border-navy-700 text-navy-800' : 'border-transparent text-slate-500 hover:text-slate-800')}>
          {t.icon && <t.icon className="h-4 w-4" />}
          {t.label}
          {t.count != null && t.count > 0 && <span className={clsx('rounded-full px-1.5 py-px text-[11px] font-semibold', value === t.value ? 'bg-navy-100 text-navy-800' : 'bg-slate-100 text-slate-600')}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={clsx('rounded-md px-3 py-1.5 text-xs font-medium transition-all', value === o.value ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function TableWrap({ children }) {
  return <div className="overflow-x-auto scrollbar-thin"><table className="min-w-full border-separate border-spacing-0">{children}</table></div>;
}
