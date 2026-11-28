/**
 * AttendSure — Smart Attendance Intelligence
 * ------------------------------------------
 * Validates every attendance record against the employee's assigned shift,
 * derives the correct status, raises/auto-resolves exceptions, and writes a
 * tamper-evident (SHA-256 hash-chained) audit trail. All attendance writes go
 * through `saveAttendance()` so the rules apply uniformly to HR marking, self
 * check-in/out, leave approval, approved corrections and Rain Mode excusals.
 *
 * The rules themselves live in src/shared/core.js, which the browser demo
 * mode uses too, so both behave identically.
 */
import { query } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { todayLocal, nowTimeLocal, timeToMinutes, addDays, isoWeekday } from '../utils/dates.js';
import { deriveRecord as coreDerive, detectExceptions as coreDetect, auditHash, analyseDelayIncident, GENESIS_HASH, CoreError } from '../shared/core.js';

export const EXCEPTION_TYPES = ['Late Arrival', 'Early Departure', 'Missing Check-out', 'Duplicate Attempt', 'Short Hours', 'Off-site Check-in', 'Outside Geofence'];
/** Event-based exceptions that the shift rules never raise or auto-resolve. */
const EVENT_EXCEPTIONS = ['Duplicate Attempt', 'Off-site Check-in', 'Outside Geofence'];

const toApiError = (e) => (e instanceof CoreError ? new ApiError(e.status, e.message, e.details) : e);

/** Shift-validated status and worked minutes. `excused` skips the Late rule (Rain Mode). */
export function deriveRecord(input, shift) {
  try { return coreDerive(input, shift); } catch (e) { throw toApiError(e); }
}

/** Which exceptions does this record violate right now? */
export function detectExceptions(rec, shift, { today = todayLocal(), now = nowTimeLocal(), excused = false } = {}) {
  return coreDetect(rec, shift, { today, now, excused });
}

const num = (v) => (v === null || v === undefined ? null : Number(v));
const snapshot = (r) => (r ? {
  status: r.status, check_in: r.check_in, check_out: r.check_out, work_minutes: r.work_minutes, remarks: r.remarks ?? null, source: r.source,
  geo_status: r.geo_status ?? null, distance_m: num(r.check_in_distance_m),
} : null);

export async function getShift(conn, employeeId) {
  const [rows] = await conn.query(
    `SELECT s.* FROM shifts s
      WHERE s.id = COALESCE((SELECT shift_id FROM employees WHERE id = ?), (SELECT id FROM shifts WHERE is_default = 1 LIMIT 1))`,
    [employeeId],
  );
  if (rows[0]) return rows[0];
  const [fallback] = await conn.query('SELECT * FROM shifts ORDER BY is_default DESC, id LIMIT 1');
  return fallback[0] || { id: null, name: 'Standard', start_time: '09:30:00', end_time: '18:30:00', late_grace_minutes: 15, early_exit_grace_minutes: 15, half_day_minutes: 270 };
}

/** "YYYY-MM-DD HH:MM:SS" in company time: stored as created_at AND hashed, so both match exactly. */
const nowStamp = () => `${todayLocal()} ${nowTimeLocal()}`;

/**
 * Append an audit entry chained to the previous one with SHA-256.
 * Must run inside a transaction: the chain head row is locked until commit,
 * so concurrent writers are chained one after another.
 */
export async function writeAudit(conn, { attendanceId, employeeId, date, action, oldValues, newValues, userId, correctionId = null, note = null, ip = null }) {
  let [[head]] = await conn.query('SELECT seq, hash FROM audit_chain_head WHERE id = 1 FOR UPDATE');
  if (!head) {
    await conn.query('INSERT IGNORE INTO audit_chain_head (id, seq, hash) VALUES (1, 0, ?)', [GENESIS_HASH]);
    [[head]] = await conn.query('SELECT seq, hash FROM audit_chain_head WHERE id = 1 FOR UPDATE');
  }
  const entry = {
    attendance_id: attendanceId, employee_id: employeeId, attendance_date: date, action, old_values: oldValues ?? null, new_values: newValues ?? null,
    changed_by: userId || null, correction_id: correctionId, note, created_at: nowStamp(),
  };
  const hash = auditHash(head.hash, entry);
  const seq = Number(head.seq) + 1;
  await conn.query(
    `INSERT INTO attendance_audit (attendance_id, employee_id, attendance_date, action, old_values, new_values, changed_by, correction_id, note, ip_address, created_at, chain_seq, prev_hash, hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [attendanceId, employeeId, date, action, oldValues ? JSON.stringify(oldValues) : null, newValues ? JSON.stringify(newValues) : null,
      userId || null, correctionId, note, ip, entry.created_at, seq, head.hash, hash],
  );
  await conn.query('UPDATE audit_chain_head SET seq = ?, hash = ? WHERE id = 1', [seq, hash]);
}

export async function refreshFlag(conn, employeeId, date) {
  await conn.query(
    `UPDATE attendance SET is_flagged = EXISTS(
        SELECT 1 FROM attendance_exceptions x WHERE x.employee_id = ? AND x.exception_date = ? AND x.status = 'Open')
      WHERE employee_id = ? AND attendance_date = ?`,
    [employeeId, date, employeeId, date],
  );
}

/** Raise (or refresh) one exception on a record. `reopen` re-opens a resolved one. */
export async function upsertException(conn, row, x) {
  await conn.query(
    `INSERT INTO attendance_exceptions (attendance_id, employee_id, exception_date, type, severity, details)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE attendance_id = VALUES(attendance_id), severity = VALUES(severity), details = VALUES(details)
       ${x.reopen ? ", status = 'Open', resolved_at = NULL, resolved_by = NULL, resolution_note = NULL" : ''}`,
    [row.id, row.employee_id, row.attendance_date, x.type, x.severity, x.details],
  );
}

/**
 * Re-evaluate exceptions for one record: upsert detected ones, auto-resolve
 * ones that no longer apply (event-based exceptions are left untouched).
 */
export async function syncExceptions(conn, row, shift) {
  const excused = Boolean(row.excused_incident_id);
  const detected = detectExceptions(row, shift, { excused });
  for (const x of detected) await upsertException(conn, row, x);
  const keep = detected.map((d) => d.type).concat(EVENT_EXCEPTIONS);
  await conn.query(
    `UPDATE attendance_exceptions SET status = 'Resolved', resolved_at = NOW(),
            resolution_note = IF(? AND type = 'Late Arrival', ?, 'Auto-resolved: record now complies with shift rules')
      WHERE employee_id = ? AND exception_date = ? AND status = 'Open' AND type NOT IN (?)`,
    [excused, `Excused by Delay Incident #${row.excused_incident_id}`, row.employee_id, row.attendance_date, keep],
  );
  await refreshFlag(conn, row.employee_id, row.attendance_date);
  return detected;
}

export async function logDuplicateAttempt(conn, { employeeId, date, attendanceId, details }) {
  await conn.query(
    `INSERT INTO attendance_exceptions (attendance_id, employee_id, exception_date, type, severity, details)
     VALUES (?, ?, ?, 'Duplicate Attempt', 'Low', ?)
     ON DUPLICATE KEY UPDATE occurrences = occurrences + 1, details = VALUES(details), status = 'Open',
                             resolved_at = NULL, resolved_by = NULL, resolution_note = NULL`,
    [attendanceId, employeeId, date, details],
  );
  await refreshFlag(conn, employeeId, date);
}

/**
 * The single write path for attendance.
 * mode: 'create' (fails on duplicate) | 'update' (must exist) | 'upsert'
 * geo: undefined keeps the stored location; { lat, lng, distance, status } replaces it.
 * excusedIncidentId: undefined keeps the stored value; a number excuses the Late rule.
 */
export async function saveAttendance(conn, {
  employeeId, date, status, checkIn = null, checkOut = null, remarks = null, source = 'HR', mode = 'upsert', action, userId, ip,
  correctionId = null, note = null, geo, excusedIncidentId,
}) {
  const [[existing]] = await conn.query('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ? FOR UPDATE', [employeeId, date]);
  if (existing && mode === 'create') {
    // Caller logs the Duplicate Attempt in its own transaction (this one rolls back)
    throw ApiError.conflict('Attendance has already been recorded for this employee on this date', { attendance_id: existing.id });
  }
  if (!existing && mode === 'update') throw ApiError.notFound('Attendance record not found');

  const shift = await getShift(conn, employeeId);
  const excused = excusedIncidentId !== undefined ? excusedIncidentId : existing?.excused_incident_id ?? null;
  const rec = deriveRecord({ status, check_in: checkIn, check_out: checkOut, excused: Boolean(excused) }, shift);
  const geoCols = geo !== undefined
    ? { check_in_lat: geo?.lat ?? null, check_in_lng: geo?.lng ?? null, check_in_distance_m: geo?.distance ?? null, geo_status: geo?.status ?? null }
    : rec.status === 'Work From Home' && !existing?.geo_status ? { geo_status: 'WFH' } : {};
  const cols = {
    status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes, shift_id: shift.id,
    source, remarks, marked_by: userId || null, excused_incident_id: excused, ...geoCols,
  };

  let id;
  if (existing) {
    await conn.query(`UPDATE attendance SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(cols), existing.id]);
    id = existing.id;
  } else {
    const all = { employee_id: employeeId, attendance_date: date, ...cols };
    const [r] = await conn.query(`INSERT INTO attendance (${Object.keys(all).join(', ')}) VALUES (?)`, [Object.values(all)]);
    id = r.insertId;
  }
  const [[row]] = await conn.query('SELECT * FROM attendance WHERE id = ?', [id]);
  await writeAudit(conn, {
    attendanceId: id, employeeId, date, action: action || (existing ? 'UPDATE' : 'CREATE'),
    oldValues: snapshot(existing), newValues: snapshot(row), userId, correctionId, note, ip,
  });
  const exceptions = await syncExceptions(conn, row, shift);
  const [[final]] = await conn.query('SELECT * FROM attendance WHERE id = ?', [id]);
  return { record: final, exceptions, shift };
}

/** Flag missing check-outs for records left open (runs lazily on reads). */
let lastSweep = 0;
export async function sweepMissingCheckouts(pool, { force = false } = {}) {
  if (!force && Date.now() - lastSweep < 10 * 60 * 1000) return 0;
  lastSweep = Date.now();
  const rows = await query(
    `SELECT a.* FROM attendance a
      WHERE a.check_in IS NOT NULL AND a.check_out IS NULL AND a.attendance_date <= ?
        AND NOT EXISTS (SELECT 1 FROM attendance_exceptions x WHERE x.employee_id = a.employee_id
                        AND x.exception_date = a.attendance_date AND x.type = 'Missing Check-out')`,
    [todayLocal()],
  );
  let flagged = 0;
  for (const row of rows) {
    const conn = await pool.getConnection();
    try {
      const shift = await getShift(conn, row.employee_id);
      const found = await syncExceptions(conn, row, shift);
      if (found.some((f) => f.type === 'Missing Check-out')) flagged += 1;
    } finally {
      conn.release();
    }
  }
  return flagged;
}

/* ---------------- Rain Mode: detect mass delays per office per day ---------------- */
const ONSITE = ['Present', 'Late', 'Half Day'];

/**
 * Look back `lookbackDays` days for offices where an unusual share of people
 * arrived late on the same day, and record each as a delay incident.
 * Returns the number of new incidents.
 */
let lastDetect = 0;
export async function detectIncidents(pool, { lookbackDays = 7, force = false } = {}) {
  if (!force && Date.now() - lastDetect < 5 * 60 * 1000) return 0;
  lastDetect = Date.now();
  const today = todayLocal();
  const from = addDays(today, -Math.max(30, lookbackDays) - 1);
  const offices = await query('SELECT id, name FROM office_locations WHERE is_active = 1');
  if (!offices.length) return 0;
  const rows = await query(
    `SELECT a.id AS attendance_id, a.employee_id, a.attendance_date, a.check_in, e.office_location_id,
            s.start_time, s.late_grace_minutes
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       JOIN shifts s ON s.id = COALESCE(a.shift_id, e.shift_id, (SELECT id FROM shifts WHERE is_default = 1 LIMIT 1))
      WHERE a.attendance_date BETWEEN ? AND ? AND a.check_in IS NOT NULL AND a.status IN (?) AND e.office_location_id IS NOT NULL`,
    [from, today, ONSITE],
  );
  const existing = await query('SELECT location_id, incident_date FROM delay_incidents WHERE incident_date >= ?', [from]);
  let created = 0;
  for (const office of offices) {
    const incidentDays = new Set(existing.filter((i) => i.location_id === office.id).map((i) => i.incident_date));
    const dayRows = (date) => rows.filter((r) => r.office_location_id === office.id && r.attendance_date === date)
      .map((r) => ({ employee_id: r.employee_id, attendance_id: r.attendance_id, check_in: r.check_in, late_by: timeToMinutes(r.check_in) - timeToMinutes(r.start_time), grace: r.late_grace_minutes }));
    // Baseline: the usual late share at this office over the previous 30 working days (median, incident days excluded)
    const shares = [];
    for (let k = 1; k <= 30; k++) {
      const d = addDays(today, -k);
      if (isoWeekday(d) > 5 || incidentDays.has(d)) continue;
      const list = dayRows(d);
      if (list.length >= 5) shares.push(list.filter((r) => r.late_by > r.grace).length / list.length);
    }
    shares.sort((a, b) => a - b);
    const baseline = shares.length ? shares[Math.floor(shares.length / 2)] : 0.08;
    for (let k = 0; k <= lookbackDays; k++) {
      const date = addDays(today, -k);
      if (incidentDays.has(date)) continue;
      const list = dayRows(date);
      if (list.length < 5) continue;
      const res = analyseDelayIncident(list, baseline, (r) => r.grace);
      if (!res.triggered) continue;
      const [ins] = await pool.query(
        `INSERT IGNORE INTO delay_incidents (incident_date, location_id, location_name, late_count, total_count, late_share, baseline_share, window_start, window_end, covered)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [date, office.id, office.name, res.late_count, res.total_count, res.late_share, res.baseline_share, res.window_start, res.window_end, JSON.stringify(res.employees)],
      );
      if (ins.affectedRows) {
        created += 1;
        // Tell HR admins a group delay is waiting for review
        await pool.query(
          `INSERT INTO notifications (user_id, title, message, link)
           SELECT u.id, 'Delay incident detected', ?, '/attendsure?tab=incidents'
             FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin' AND u.is_active = 1`,
          [`${res.late_count} of ${res.total_count} people at ${office.name} arrived late on ${date}. Review it in Rain Mode.`],
        );
      }
    }
  }
  return created;
}
