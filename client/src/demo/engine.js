/**
 * AttendSure engine: browser port of server/src/services/attendSure.js.
 * Shift validation, exception detection, tamper-proof (hash-chained) audit,
 * Rain Mode incident detection and live-event emission.
 */
import { getDb, insert, todayLocal, nowTimeLocal, nowDT, addDays, isoWeekday, timeToMinutes } from './store.js';
import { deriveRecord, detectExceptions, auditHash, analyseDelayIncident, CoreError } from '../shared/core.js';

export { deriveRecord, detectExceptions };
export class DemoError extends CoreError {}

/* ---------------- live events (collected per request, broadcast by the adapter) ---------------- */
let pending = [];
export function emit(type, payload) { pending.push({ type, at: nowDT(), ...payload }); }
export function drainEvents() { const out = pending; pending = []; return out; }
export function clearEvents() { pending = []; }

export function employeeEventInfo(employeeId) {
  const e = getDb().employees.find((x) => x.id === Number(employeeId));
  return { employee_id: e?.id, employee_name: e ? `${e.first_name} ${e.last_name}` : 'Employee', manager_id: e?.reporting_manager_id ?? null, department_id: e?.department_id };
}

const snapshot = (r) => (r ? {
  status: r.status, check_in: r.check_in, check_out: r.check_out, work_minutes: r.work_minutes, remarks: r.remarks ?? null, source: r.source,
  geo_status: r.geo_status ?? null, distance_m: r.check_in_distance_m ?? null,
} : null);

export function getShift(employeeId) {
  const db = getDb();
  const e = db.employees.find((x) => x.id === Number(employeeId));
  return db.shifts.find((s) => s.id === e?.shift_id) || db.shifts.find((s) => s.is_default) || db.shifts[0];
}

/** Append an audit entry, chained to the previous one with SHA-256. */
export function writeAudit({ attendanceId, employeeId, date, action, oldValues, newValues, userId, correctionId = null, note = null }) {
  const db = getDb();
  const entry = { attendance_id: attendanceId, employee_id: employeeId, attendance_date: date, action, old_values: oldValues, new_values: newValues,
    changed_by: userId || null, correction_id: correctionId, note, ip_address: null, created_at: nowDT() };
  entry.prev_hash = db.audit_head;
  entry.hash = auditHash(db.audit_head, entry);
  db.audit_head = entry.hash;
  return insert('attendance_audit', entry);
}

export function refreshFlag(employeeId, date) {
  const db = getDb();
  const open = db.attendance_exceptions.some((x) => x.employee_id === employeeId && x.exception_date === date && x.status === 'Open');
  const a = db.attendance.find((r) => r.employee_id === employeeId && r.attendance_date === date);
  if (a) a.is_flagged = open ? 1 : 0;
}

export function upsertException(row, x) {
  const db = getDb();
  const ex = db.attendance_exceptions.find((e) => e.employee_id === row.employee_id && e.exception_date === row.attendance_date && e.type === x.type);
  if (ex) Object.assign(ex, { attendance_id: row.id, severity: x.severity, details: x.details, updated_at: nowDT(), ...(x.reopen ? { status: 'Open', resolved_at: null, resolved_by: null, resolution_note: null } : {}) });
  else insert('attendance_exceptions', { attendance_id: row.id, employee_id: row.employee_id, exception_date: row.attendance_date, type: x.type, severity: x.severity, details: x.details, occurrences: 1, status: 'Open', resolved_by: null, resolved_at: null, resolution_note: null });
}

export function syncExceptions(row, shift) {
  const db = getDb();
  const excused = Boolean(row.excused_incident_id);
  const detected = detectExceptions(row, shift, { today: todayLocal(), now: nowTimeLocal(), excused });
  detected.forEach((x) => upsertException(row, x));
  const keep = detected.map((d) => d.type).concat('Duplicate Attempt', 'Off-site Check-in', 'Outside Geofence');
  db.attendance_exceptions.forEach((e) => {
    if (e.employee_id === row.employee_id && e.exception_date === row.attendance_date && e.status === 'Open' && !keep.includes(e.type)) {
      Object.assign(e, { status: 'Resolved', resolved_at: nowDT(), resolution_note: excused && e.type === 'Late Arrival' ? `Excused by Delay Incident #${row.excused_incident_id}` : 'Auto-resolved: record now complies with shift rules' });
    }
  });
  refreshFlag(row.employee_id, row.attendance_date);
  return detected;
}

export function logDuplicateAttempt({ employeeId, date, attendanceId, details }) {
  const db = getDb();
  const ex = db.attendance_exceptions.find((e) => e.employee_id === employeeId && e.exception_date === date && e.type === 'Duplicate Attempt');
  if (ex) Object.assign(ex, { occurrences: ex.occurrences + 1, details, status: 'Open', resolved_at: null, resolved_by: null, resolution_note: null });
  else insert('attendance_exceptions', { attendance_id: attendanceId, employee_id: employeeId, exception_date: date, type: 'Duplicate Attempt', severity: 'Low', details, occurrences: 1, status: 'Open', resolved_by: null, resolved_at: null, resolution_note: null });
  refreshFlag(employeeId, date);
}

/** Single write path for attendance (mode: create | update | upsert). */
export function saveAttendance({ employeeId, date, status, checkIn = null, checkOut = null, remarks = null, source = 'HR', mode = 'upsert', action, userId, correctionId = null, note = null, geo, excusedIncidentId }) {
  const db = getDb();
  employeeId = Number(employeeId);
  const existing = db.attendance.find((a) => a.employee_id === employeeId && a.attendance_date === date);
  if (existing && mode === 'create') throw new DemoError(409, 'Attendance has already been recorded for this employee on this date', { attendance_id: existing.id });
  if (!existing && mode === 'update') throw new DemoError(404, 'Attendance record not found');
  const shift = getShift(employeeId);
  const excused = excusedIncidentId !== undefined ? excusedIncidentId : existing?.excused_incident_id ?? null;
  const rec = deriveRecord({ status, check_in: checkIn, check_out: checkOut, excused: Boolean(excused) }, shift);
  const before = snapshot(existing);
  const geoFields = geo !== undefined ? {
    check_in_lat: geo?.lat ?? null, check_in_lng: geo?.lng ?? null, check_in_distance_m: geo?.distance ?? null, geo_status: geo?.status ?? null,
  } : {};
  let row;
  if (existing) {
    Object.assign(existing, { status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes, shift_id: shift.id, source, remarks, marked_by: userId || null, updated_at: nowDT(), excused_incident_id: excused, ...geoFields });
    if (rec.status === 'Work From Home' && geo === undefined) existing.geo_status = 'WFH';
    row = existing;
  } else {
    row = insert('attendance', { employee_id: employeeId, attendance_date: date, status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes, shift_id: shift.id,
      is_flagged: 0, source, remarks, marked_by: userId || null, check_in_lat: null, check_in_lng: null, check_in_distance_m: null, geo_status: rec.status === 'Work From Home' ? 'WFH' : null, excused_incident_id: excused, ...geoFields });
  }
  writeAudit({ attendanceId: row.id, employeeId, date, action: action || (existing ? 'UPDATE' : 'CREATE'), oldValues: before, newValues: snapshot(row), userId, correctionId, note });
  const exceptions = syncExceptions(row, shift);
  emit('attendance', { ...employeeEventInfo(employeeId), action: action || (existing ? 'UPDATE' : 'CREATE'), status: row.status, time: row.check_out && action === 'CHECK_OUT' ? row.check_out : row.check_in, date, actor_user_id: userId || null });
  if (exceptions.length && (action === 'CHECK_IN' || action === 'CHECK_OUT')) emit('exception', { ...employeeEventInfo(employeeId), types: exceptions.map((x) => x.type), date, actor_user_id: userId || null });
  return { record: { ...row }, exceptions, shift };
}

let lastSweep = 0;
export function sweepMissingCheckouts(force = false) {
  if (!force && Date.now() - lastSweep < 10 * 60 * 1000) return 0;
  lastSweep = Date.now();
  const db = getDb();
  let flagged = 0;
  db.attendance.filter((a) => a.check_in && !a.check_out && a.attendance_date <= todayLocal()
    && !db.attendance_exceptions.some((x) => x.employee_id === a.employee_id && x.exception_date === a.attendance_date && x.type === 'Missing Check-out'))
    .forEach((a) => { if (syncExceptions(a, getShift(a.employee_id)).some((x) => x.type === 'Missing Check-out')) flagged += 1; });
  return flagged;
}

/* ---------------- Rain Mode: detect mass delays per office per day ---------------- */
function officeDayRows(officeId, date) {
  const db = getDb();
  return db.attendance.filter((a) => a.attendance_date === date && a.check_in && ['Present', 'Late', 'Half Day'].includes(a.status)
    && db.employees.find((e) => e.id === a.employee_id)?.office_location_id === officeId)
    .map((a) => { const s = db.shifts.find((x) => x.id === a.shift_id) || getShift(a.employee_id); return { employee_id: a.employee_id, attendance_id: a.id, check_in: a.check_in, late_by: timeToMinutes(a.check_in) - timeToMinutes(s.start_time), grace: s.late_grace_minutes }; });
}

export function detectIncidents(lookbackDays = 7) {
  const db = getDb();
  const today = todayLocal();
  let created = 0;
  db.office_locations.filter((o) => o.is_active).forEach((office) => {
    const incidentDays = new Set(db.delay_incidents.filter((i) => i.location_id === office.id).map((i) => i.incident_date));
    // Baseline: usual late share at this office over the previous 30 days (excluding incident days)
    const shares = [];
    for (let k = 1; k <= 30; k++) {
      const d = addDays(today, -k);
      if (isoWeekday(d) > 5 || incidentDays.has(d)) continue;
      const rows = officeDayRows(office.id, d);
      if (rows.length >= 5) shares.push(rows.filter((r) => r.late_by > r.grace).length / rows.length);
    }
    shares.sort((a, b) => a - b);
    const baseline = shares.length ? shares[Math.floor(shares.length / 2)] : 0.08; // median: robust to the incident day itself
    for (let k = 0; k <= lookbackDays; k++) {
      const date = addDays(today, -k);
      if (incidentDays.has(date)) continue;
      const rows = officeDayRows(office.id, date);
      if (rows.length < 5) continue;
      const res = analyseDelayIncident(rows, baseline, (r) => r.grace);
      if (!res.triggered) continue;
      const inc = insert('delay_incidents', {
        incident_date: date, location_id: office.id, location_name: office.name, late_count: res.late_count, total_count: res.total_count,
        late_share: res.late_share, baseline_share: res.baseline_share, window_start: res.window_start, window_end: res.window_end,
        covered: res.employees, status: 'Detected', reason: null, note: null, reviewed_by: null, reviewed_at: null,
      });
      created += 1;
      emit('incident', { action: 'DETECTED', incident_id: inc.id, location: office.name, date, late_count: res.late_count, total_count: res.total_count, late_share: res.late_share, admins_only: true });
    }
  });
  return created;
}

export { addDays, isoWeekday };
