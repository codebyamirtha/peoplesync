/**
 * PeopleSync shared core: pure functions used by BOTH the browser demo mode
 * (client/src/demo) and the Node.js backend (server/src/shared/core.js is an
 * identical copy). No imports, no I/O, so results are identical everywhere.
 *
 *  - AttendSure rules: deriveRecord, detectExceptions
 *  - Geofence: haversineMeters
 *  - Tamper-proof audit: sha256, canonicalJson, auditHash
 *  - Rain Mode: analyseDelayIncident
 *  - Absence forecast: buildForecast
 */

/* ------------------------------------------------------------------ time helpers */
export function timeToMinutes(t) {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}
export const normTime = (t) => (t ? (String(t).length === 5 ? `${t}:00` : String(t)) : null);
const secs = (t) => { const [h, m, x = 0] = String(t).split(':').map(Number); return h * 3600 + m * 60 + x; };

export class CoreError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

/* ------------------------------------------------------------------ AttendSure rules */
const NO_TIME = ['Absent', 'Leave'];

/** Compute worked minutes and the shift-validated status. `excused` skips the Late rule (Rain Mode). */
export function deriveRecord({ status, check_in, check_out, excused = false }, shift) {
  const out = { status, check_in: normTime(check_in), check_out: normTime(check_out), work_minutes: 0 };
  if (NO_TIME.includes(status)) return { ...out, check_in: null, check_out: null };
  if (out.check_out && !out.check_in) throw new CoreError(400, 'Check-out cannot be recorded without a check-in');
  const inMin = timeToMinutes(out.check_in);
  const outMin = timeToMinutes(out.check_out);
  if (inMin != null && outMin != null) {
    if (out.check_out <= out.check_in) throw new CoreError(400, 'Check-out time must be later than check-in time');
    out.work_minutes = Math.floor((secs(out.check_out) - secs(out.check_in)) / 60);
  }
  const lateAfter = timeToMinutes(shift.start_time) + shift.late_grace_minutes;
  if (excused && out.status === 'Late') out.status = 'Present';
  if (!excused && out.status === 'Present' && inMin != null && inMin > lateAfter) out.status = 'Late';
  if (['Present', 'Late'].includes(out.status) && outMin != null && out.work_minutes < shift.half_day_minutes) out.status = 'Half Day';
  return out;
}

/** Which exceptions does a record violate? */
export function detectExceptions(rec, shift, { today, now, excused = false } = {}) {
  if (NO_TIME.includes(rec.status) || !rec.check_in) return [];
  const list = [];
  const start = timeToMinutes(shift.start_time);
  const end = timeToMinutes(shift.end_time);
  const inMin = timeToMinutes(rec.check_in);
  const outMin = timeToMinutes(rec.check_out);
  const sev = (m) => (m > 60 ? 'High' : m > 30 ? 'Medium' : 'Low');
  const lateBy = inMin - start;
  if (!excused && lateBy > shift.late_grace_minutes) {
    list.push({ type: 'Late Arrival', severity: sev(lateBy), details: `Checked in ${lateBy} min after ${shift.name} shift start (${shift.start_time.slice(0, 5)})` });
  }
  if (outMin != null) {
    const earlyBy = end - outMin;
    if (earlyBy > shift.early_exit_grace_minutes) list.push({ type: 'Early Departure', severity: sev(earlyBy), details: `Checked out ${earlyBy} min before shift end (${shift.end_time.slice(0, 5)})` });
    if (rec.work_minutes < shift.half_day_minutes) list.push({ type: 'Short Hours', severity: 'Medium', details: `Worked ${(rec.work_minutes / 60).toFixed(1)}h, below the ${(shift.half_day_minutes / 60).toFixed(1)}h half-day threshold` });
  } else if (rec.attendance_date < today || (rec.attendance_date === today && timeToMinutes(now) > end + 120)) {
    list.push({ type: 'Missing Check-out', severity: 'High', details: `Checked in at ${rec.check_in.slice(0, 5)} but no check-out was recorded` });
  }
  return list;
}

/* ------------------------------------------------------------------ Geofence */
/** Great-circle distance in metres between two lat/lng points. */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(a))));
}

/* ------------------------------------------------------------------ Tamper-proof audit (SHA-256 hash chain) */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
/** Synchronous SHA-256 (hex) of a UTF-8 string. Matches Node's crypto.createHash('sha256'). */
export function sha256(message) {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, bitLen >>> 0);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32));
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
}

/** Deterministic JSON: object keys sorted recursively (databases may reorder JSON keys). */
export function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export const GENESIS_HASH = '0'.repeat(64);
const parseJson = (v) => { if (typeof v !== 'string') return v ?? null; try { return JSON.parse(v); } catch { return v; } };
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** The fingerprint of one audit entry, chained to the previous entry's hash. */
export function auditHash(prevHash, e) {
  const payload = {
    attendance_id: num(e.attendance_id), employee_id: num(e.employee_id), attendance_date: String(e.attendance_date).slice(0, 10), action: e.action,
    old_values: parseJson(e.old_values), new_values: parseJson(e.new_values), changed_by: num(e.changed_by), correction_id: num(e.correction_id),
    note: e.note ?? null, created_at: String(e.created_at).replace('T', ' ').slice(0, 19),
  };
  return sha256(`${prevHash}|${canonicalJson(payload)}`);
}

/** Walk the chain in id order. Returns { valid, total, brokenAt, reason, lastHash }. */
export function verifyChain(entries) {
  let prev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.prev_hash !== prev) return { valid: false, total: entries.length, checked: i, brokenAt: e.id, reason: 'Link to the previous entry is broken (an entry was deleted or reordered)' };
    if (auditHash(prev, e) !== e.hash) return { valid: false, total: entries.length, checked: i, brokenAt: e.id, reason: 'Contents no longer match the stored fingerprint (the entry was edited)' };
    prev = e.hash;
  }
  return { valid: true, total: entries.length, checked: entries.length, brokenAt: null, reason: null, lastHash: prev };
}

/* ------------------------------------------------------------------ Rain Mode: mass delay detection */
export const INCIDENT_RULES = { minLate: 4, minShare: 0.3, baselineMultiplier: 3, outlierExtraMinutes: 60 };

/**
 * rows: on-site check-ins for one office and one date: [{ employee_id, attendance_id, late_by, check_in }]
 * (late_by = minutes after the employee's own shift start, minus nothing; grace applied via `graceOf`)
 * baselineShare: usual share of late arrivals at this office (0..1)
 */
export function analyseDelayIncident(rows, baselineShare, graceOf = () => 15) {
  const total = rows.length;
  const late = rows.filter((r) => r.late_by > graceOf(r));
  const share = total ? late.length / total : 0;
  const threshold = Math.max(INCIDENT_RULES.minShare, baselineShare * INCIDENT_RULES.baselineMultiplier);
  const triggered = late.length >= INCIDENT_RULES.minLate && share >= threshold;
  const sorted = late.map((r) => r.late_by).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const cutoff = median + INCIDENT_RULES.outlierExtraMinutes;
  const ins = late.map((r) => r.check_in).sort();
  return {
    triggered, total_count: total, late_count: late.length, late_share: Math.round(share * 1000) / 10, baseline_share: Math.round(baselineShare * 1000) / 10,
    window_start: ins[0] || null, window_end: ins[ins.length - 1] || null, median_late: median,
    employees: late.map((r) => ({ employee_id: r.employee_id, attendance_id: r.attendance_id, check_in: r.check_in, late_by: r.late_by, outlier: r.late_by > cutoff })),
  };
}

/* ------------------------------------------------------------------ Absence forecast */
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : 0; };
const WD = ['', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const r1 = (x) => Math.round(x * 10) / 10;

/**
 * Predict attendance for the next `days` working days.
 * input: {
 *   today, records: [{date, employee_id, dept, status}] (history), headcount: {deptName: n}, totalHeadcount,
 *   approvedLeave: {date: [{employee_id, dept}]}, holidays: {date: title}, workingDays: [1..7],
 *   isoWeekday(date), addDays(date, n), days
 * }
 */
export function buildForecast(input) {
  const { today, records, headcount, totalHeadcount, approvedLeave, holidays, workingDays, isoWeekday, addDays, days = 10 } = input;
  const attendedOf = (list) => list.filter((r) => ['Present', 'Late', 'Work From Home'].includes(r.status)).length + list.filter((r) => r.status === 'Half Day').length * 0.5;
  const isWorking = (d) => workingDays.includes(isoWeekday(d)) && !holidays[d];
  const nextWorking = (d) => { let x = addDays(d, 1); while (!isWorking(x) && !holidays[x] && x < addDays(d, 10)) x = addDays(x, 1); return x; };

  // Daily attendance rate over the history (leave days are planned, so they're excluded from the rate)
  const byDate = new Map();
  records.forEach((r) => { if (!byDate.has(r.date)) byDate.set(r.date, []); byDate.get(r.date).push(r); });
  const daily = [...byDate.entries()].filter(([d]) => d < today).map(([date, list]) => {
    const countable = list.filter((r) => r.status !== 'Leave').length;
    return { date, wd: isoWeekday(date), rate: countable ? (attendedOf(list) / countable) * 100 : null, preHoliday: Boolean(holidays[nextWorking(date)] || holidays[addDays(date, 1)]) };
  }).filter((d) => d.rate != null).sort((a, b) => (a.date < b.date ? -1 : 1));

  const overall = mean(daily.map((d) => d.rate)) ?? 90;
  const byWd = {};
  daily.forEach((d) => { (byWd[d.wd] ||= []).push(d.rate); });
  const wdMean = (wd, exclude) => { const arr = daily.filter((d) => d.wd === wd && d.date !== exclude && !d.preHoliday).map((d) => d.rate); return arr.length >= 2 ? mean(arr) : overall; };
  const pre = daily.filter((d) => d.preHoliday).map((d) => d.rate);
  const preFactor = pre.length >= 2 ? Math.min(1, mean(pre) / overall) : 0.88;
  const spread = Math.max(2, sd(daily.map((d) => d.rate)) * 0.8);

  const predictRate = (date, exclude) => {
    let rate = wdMean(isoWeekday(date), exclude);
    const preHol = Boolean(holidays[nextWorking(date)]);
    if (preHol) rate *= preFactor;
    return { rate: Math.min(100, rate), preHol };
  };

  // Backtest the last 15 working days to report honest accuracy
  const test = daily.slice(-15).map((d) => Math.abs(predictRate(d.date, d.date).rate - d.rate));
  const accuracy = test.length ? r1(mean(test)) : null;

  const series = [];
  let d = today;
  while (series.length < days) {
    d = addDays(d, 1);
    if (!isWorking(d)) continue;
    const { rate, preHol } = predictRate(d);
    const leaves = approvedLeave[d] || [];
    const available = Math.max(totalHeadcount - leaves.length, 0);
    const expectedPresent = (available * rate) / 100;
    const expectedRate = totalHeadcount ? (expectedPresent / totalHeadcount) * 100 : 0;
    const reasons = [];
    const wd = isoWeekday(d);
    const diff = wdMean(wd) - overall;
    if (Math.abs(diff) >= 1.5) reasons.push(`${WD[wd]} average ${Math.abs(r1(diff))}% ${diff < 0 ? 'lower' : 'higher'} than other days`);
    if (preHol) reasons.push(`Day before ${holidays[nextWorking(d)]}: attendance usually dips about ${r1((1 - preFactor) * 100)}%`);
    if (leaves.length) reasons.push(`${leaves.length} approved leave${leaves.length > 1 ? 's' : ''}`);
    series.push({
      date: d, expected_rate: r1(expectedRate), low: r1(Math.max(0, expectedRate - spread)), high: r1(Math.min(100, expectedRate + spread)),
      expected_present: Math.round(expectedPresent), likely_absent: Math.max(0, totalHeadcount - Math.round(expectedPresent)), approved_leave: leaves.length,
      below_normal: expectedRate < overall - 4, pre_holiday: preHol, reasons,
    });
  }

  // Team outlook for the next working day
  const first = series[0];
  const teams = Object.entries(headcount).map(([dept, hc]) => {
    const hist = daily.map((day) => {
      const list = (byDate.get(day.date) || []).filter((r) => r.dept === dept);
      const countable = list.filter((r) => r.status !== 'Leave').length;
      return countable ? { wd: day.wd, rate: (attendedOf(list) / countable) * 100 } : null;
    }).filter(Boolean);
    const same = hist.filter((h) => h.wd === isoWeekday(first.date)).map((h) => h.rate);
    let rate = same.length >= 2 ? mean(same) : mean(hist.map((h) => h.rate)) ?? overall;
    if (first.pre_holiday) rate *= preFactor;
    const leaves = (approvedLeave[first.date] || []).filter((l) => l.dept === dept).length;
    const present = ((hc - leaves) * rate) / 100;
    const pctTeam = hc ? (present / hc) * 100 : 0;
    return { department: dept, headcount: hc, expected_rate: r1(pctTeam), likely_absent: Math.max(0, hc - Math.round(present)), needs_cover: pctTeam < 80 };
  }).sort((a, b) => a.expected_rate - b.expected_rate);

  const lowest = series.reduce((m, s) => (s.expected_rate < m.expected_rate ? s : m), series[0]);
  return { generated_for: today, usual_rate: r1(overall), accuracy_mae: accuracy, history_days: daily.length, series, next_day: first, lowest_day: lowest, teams };
}
