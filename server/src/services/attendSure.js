/**
 * AttendSure — Smart Attendance Intelligence
 * ------------------------------------------
 * Validates every attendance record against the employee's assigned shift,
 * derives the correct status, raises/auto-resolves exceptions, and writes an
 * immutable audit trail. All attendance writes in PeopleSync go through
 * `saveAttendance()` so the rules apply uniformly to HR marking, self
 * check-in/out, leave approval and approved correction requests.
 */
import { query } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { todayLocal, nowTimeLocal, timeToMinutes, normTime } from '../utils/dates.js';

export const EXCEPTION_TYPES = ['Late Arrival', 'Early Departure', 'Missing Check-out', 'Duplicate Attempt', 'Short Hours'];
const NO_TIME_STATUSES = ['Absent', 'Leave'];
const MISSING_CHECKOUT_BUFFER_MIN = 120; // flag today's open check-in 2h after shift end

const snapshot = (r) =>
  r ? { status: r.status, check_in: r.check_in, check_out: r.check_out, work_minutes: r.work_minutes, remarks: r.remarks ?? null, source: r.source } : null;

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

/** Pure function: compute work minutes and the shift-validated status. */
export function deriveRecord({ status, check_in, check_out }, shift) {
  const out = { status, check_in: normTime(check_in), check_out: normTime(check_out), work_minutes: 0 };
  if (NO_TIME_STATUSES.includes(status)) return { ...out, check_in: null, check_out: null };
  const inMin = timeToMinutes(out.check_in);
  const outMin = timeToMinutes(out.check_out);
  if (out.check_out && !out.check_in) throw ApiError.badRequest('Check-out cannot be recorded without a check-in');
  if (inMin != null && outMin != null) {
    if (out.check_out <= out.check_in) throw ApiError.badRequest('Check-out time must be later than check-in time');
    const secs = (t) => { const [h, m, x = 0] = t.split(':').map(Number); return h * 3600 + m * 60 + x; };
    out.work_minutes = Math.floor((secs(out.check_out) - secs(out.check_in)) / 60);
  }
  const lateAfter = timeToMinutes(shift.start_time) + shift.late_grace_minutes;
  if (out.status === 'Present' && inMin != null && inMin > lateAfter) out.status = 'Late';
  if (['Present', 'Late'].includes(out.status) && outMin != null && out.work_minutes < shift.half_day_minutes) out.status = 'Half Day';
  return out;
}

/** Pure function: which exceptions does this record violate? */
export function detectExceptions(rec, shift, { today = todayLocal(), now = nowTimeLocal() } = {}) {
  if (NO_TIME_STATUSES.includes(rec.status) || !rec.check_in) return [];
  const list = [];
  const start = timeToMinutes(shift.start_time);
  const end = timeToMinutes(shift.end_time);
  const inMin = timeToMinutes(rec.check_in);
  const outMin = timeToMinutes(rec.check_out);
  const sev = (m) => (m > 60 ? 'High' : m > 30 ? 'Medium' : 'Low');

  const lateBy = inMin - start;
  if (lateBy > shift.late_grace_minutes) {
    list.push({ type: 'Late Arrival', severity: sev(lateBy), details: `Checked in ${lateBy} min after ${shift.name} shift start (${shift.start_time.slice(0, 5)})` });
  }
  if (outMin != null) {
    const earlyBy = end - outMin;
    if (earlyBy > shift.early_exit_grace_minutes) {
      list.push({ type: 'Early Departure', severity: sev(earlyBy), details: `Checked out ${earlyBy} min before shift end (${shift.end_time.slice(0, 5)})` });
    }
    if (rec.work_minutes < shift.half_day_minutes) {
      list.push({ type: 'Short Hours', severity: 'Medium', details: `Worked ${(rec.work_minutes / 60).toFixed(1)}h — below ${(shift.half_day_minutes / 60).toFixed(1)}h half-day threshold` });
    }
  } else {
    const isPast = rec.attendance_date < today;
    const overdue = rec.attendance_date === today && timeToMinutes(now) > end + MISSING_CHECKOUT_BUFFER_MIN;
    if (isPast || overdue) {
      list.push({ type: 'Missing Check-out', severity: 'High', details: `Checked in at ${rec.check_in.slice(0, 5)} but no check-out was recorded` });
    }
  }
  return list;
}

export async function writeAudit(conn, { attendanceId, employeeId, date, action, oldValues, newValues, userId, correctionId = null, note = null, ip = null }) {
  await conn.query(
    `INSERT INTO attendance_audit (attendance_id, employee_id, attendance_date, action, old_values, new_values, changed_by, correction_id, note, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [attendanceId, employeeId, date, action, oldValues ? JSON.stringify(oldValues) : null, newValues ? JSON.stringify(newValues) : null, userId || null, correctionId, note, ip],
  );
}

async function refreshFlag(conn, employeeId, date) {
  await conn.query(
    `UPDATE attendance SET is_flagged = EXISTS(
        SELECT 1 FROM attendance_exceptions x WHERE x.employee_id = ? AND x.exception_date = ? AND x.status = 'Open')
      WHERE employee_id = ? AND attendance_date = ?`,
    [employeeId, date, employeeId, date],
  );
}

/**
 * Re-evaluate exceptions for one record: upsert detected ones, auto-resolve
 * ones that no longer apply (Duplicate Attempt is event-based and untouched).
 */
export async function syncExceptions(conn, row, shift) {
  const detected = detectExceptions(row, shift);
  for (const x of detected) {
    await conn.query(
      `INSERT INTO attendance_exceptions (attendance_id, employee_id, exception_date, type, severity, details)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE attendance_id = VALUES(attendance_id), severity = VALUES(severity), details = VALUES(details)`,
      [row.id, row.employee_id, row.attendance_date, x.type, x.severity, x.details],
    );
  }
  const keep = detected.map((d) => d.type).concat('Duplicate Attempt');
  await conn.query(
    `UPDATE attendance_exceptions SET status = 'Resolved', resolved_at = NOW(), resolution_note = 'Auto-resolved: record now complies with shift rules'
      WHERE employee_id = ? AND exception_date = ? AND status = 'Open' AND type NOT IN (?)`,
    [row.employee_id, row.attendance_date, keep],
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
 */
export async function saveAttendance(conn, { employeeId, date, status, checkIn = null, checkOut = null, remarks = null, source = 'HR', mode = 'upsert', action, userId, ip, correctionId = null, note = null }) {
  const [[existing]] = await conn.query('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ? FOR UPDATE', [employeeId, date]);
  if (existing && mode === 'create') {
    // Caller logs the Duplicate Attempt in its own transaction (this one rolls back)
    throw ApiError.conflict('Attendance has already been recorded for this employee on this date', { attendance_id: existing.id });
  }
  if (!existing && mode === 'update') throw ApiError.notFound('Attendance record not found');

  const shift = await getShift(conn, employeeId);
  const rec = deriveRecord({ status, check_in: checkIn, check_out: checkOut }, shift);

  let id;
  if (existing) {
    await conn.query(
      `UPDATE attendance SET status = ?, check_in = ?, check_out = ?, work_minutes = ?, shift_id = ?, source = ?, remarks = ?, marked_by = ? WHERE id = ?`,
      [rec.status, rec.check_in, rec.check_out, rec.work_minutes, shift.id, source, remarks, userId || null, existing.id],
    );
    id = existing.id;
  } else {
    const [r] = await conn.query(
      `INSERT INTO attendance (employee_id, attendance_date, status, check_in, check_out, work_minutes, shift_id, source, remarks, marked_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [employeeId, date, rec.status, rec.check_in, rec.check_out, rec.work_minutes, shift.id, source, remarks, userId || null],
    );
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

/** Flag missing check-outs for records left open (runs periodically & lazily). */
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
