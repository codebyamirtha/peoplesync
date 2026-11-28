const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const parse = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`) : null);

export function fmtDate(d, { weekday = false, year = true } = {}) {
  const x = parse(d);
  if (!x || Number.isNaN(x.getTime())) return '—';
  const s = `${x.getDate()} ${MONTHS[x.getMonth()]}${year ? ` ${x.getFullYear()}` : ''}`;
  return weekday ? `${DAYS[x.getDay()]}, ${s}` : s;
}
export const fmtShortDate = (d) => fmtDate(d, { year: false });
export const fmtMonth = (ym) => { if (!ym) return '—'; const [y, m] = ym.split('-'); return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`; };

export function fmtTime(t) {
  if (!t) return '—';
  const [h, m] = String(t).split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}

export function fmtDateTime(dt) {
  if (!dt) return '—';
  const [d, t] = String(dt).replace('T', ' ').split(' ');
  return `${fmtDate(d)}, ${fmtTime(t)}`;
}

export function fmtHours(min) {
  if (!min) return '—';
  const h = Math.floor(min / 60); const m = min % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function timeAgo(dt) {
  if (!dt) return '';
  const then = new Date(String(dt).replace(' ', 'T'));
  const s = Math.max(0, (Date.now() - then.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(dt.slice(0, 10));
}

export const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

/** Local YYYY-MM-DD (browser timezone, matches IST for Indian users). */
export function todayStr(offsetDays = 0) {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const monthStart = () => `${todayStr().slice(0, 8)}01`;
export const pct = (v) => `${Number(v || 0).toFixed(1)}%`;
export const num = (v) => Number(v || 0).toLocaleString('en-IN');
