import { env } from '../config/env.js';

const pad = (n) => String(n).padStart(2, '0');

/** Parts of "now" in the company timezone. */
function nowParts(tz = env.timezone) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}` };
}

export const todayLocal = () => nowParts().date;
export const nowTimeLocal = () => nowParts().time;

/** 'HH:MM[:SS]' → minutes since midnight */
export function timeToMinutes(t) {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}:00`;
}

/** Normalise 'HH:MM' → 'HH:MM:00' */
export const normTime = (t) => (t ? (String(t).length === 5 ? `${t}:00` : String(t)) : null);

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday 1 (Mon) … 7 (Sun) */
export function isoWeekday(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function eachDate(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const startOfMonth = (dateStr) => `${dateStr.slice(0, 7)}-01`;
