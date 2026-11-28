import { z } from 'zod';
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { visibleEmployeeIds, scopeClause } from '../middleware/auth.js';
import { saveAttendance, writeAudit, getShift, logDuplicateAttempt, sweepMissingCheckouts, upsertException, refreshFlag } from '../services/attendSure.js';
import { notify, approverUserIds } from '../services/notifications.js';
import { haversineMeters } from '../shared/core.js';
import { todayLocal, nowTimeLocal } from '../utils/dates.js';
import { sendExport } from '../utils/exporter.js';

export const STATUSES = ['Present', 'Absent', 'Late', 'Half Day', 'Work From Home', 'Leave'];
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use date format YYYY-MM-DD');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use time format HH:MM').nullable().optional().or(z.literal('').transform(() => null));
const optInt = z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().positive().optional());

export const markSchema = z.object({
  employee_id: z.coerce.number().int().positive(),
  attendance_date: dateStr,
  status: z.enum(STATUSES),
  check_in: timeStr,
  check_out: timeStr,
  remarks: z.string().trim().max(255).optional().nullable(),
});
export const updateSchema = markSchema.omit({ employee_id: true, attendance_date: true }).extend({
  reason: z.string().trim().min(3, 'Please give a reason for this change (min 3 characters)').max(255),
});
export const bulkSchema = z.object({
  attendance_date: dateStr,
  records: z.array(z.object({
    employee_id: z.coerce.number().int().positive(),
    status: z.enum(STATUSES),
    check_in: timeStr,
    check_out: timeStr,
    remarks: z.string().trim().max(255).optional().nullable(),
  })).min(1, 'Select at least one employee').max(500),
});
const coord = (min, max) => z.coerce.number().min(min).max(max);
export const checkInSchema = z.object({
  mode: z.enum(['Office', 'WFH', 'OnSite']).default('Office'),
  location: z.object({ lat: coord(-90, 90), lng: coord(-180, 180), accuracy: z.coerce.number().nonnegative().nullable().optional() }).nullable().optional(),
  onsite_note: z.string().trim().max(200).optional().nullable(),
});
export const historySchema = z.object({
  from: dateStr.optional(), to: dateStr.optional(),
  employee_id: optInt, department_id: optInt,
  status: z.enum(STATUSES).optional().or(z.literal('').transform(() => undefined)),
  flagged: z.enum(['1', '0']).optional().or(z.literal('').transform(() => undefined)),
  search: z.string().trim().optional(),
  sort: z.enum(['date', 'name', 'status', 'hours']).default('date'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(15),
  format: z.enum(['csv', 'xlsx']).optional(),
});
export const sheetSchema = z.object({ date: dateStr.optional(), department_id: optInt, search: z.string().trim().optional() });

async function assertInScope(user, employeeId) {
  const ids = await visibleEmployeeIds(user);
  if (ids !== 'all' && !ids.includes(Number(employeeId))) throw ApiError.forbidden('This employee is outside your team');
}

function assertNotFuture(date) {
  if (date > todayLocal()) throw ApiError.badRequest('Attendance cannot be recorded for a future date');
}

/** Daily marking sheet: every in-scope active employee with that day's record (if any). */
export async function dailySheet(req, res) {
  const q = req.validatedQuery;
  const date = q.date || todayLocal();
  const scope = scopeClause(await visibleEmployeeIds(req.user));
  const where = [scope.sql, `e.status <> 'Inactive'`, 'e.joining_date <= ?'];
  const params = [...scope.params, date];
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.search) { where.push(`(CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.employee_code LIKE ?)`); params.push(`%${q.search}%`, `%${q.search}%`); }
  const rows = await query(
    `SELECT e.id AS employee_id, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.profile_image_url,
            d.name AS department_name, dg.title AS designation_title, s.name AS shift_name, s.start_time AS shift_start, s.end_time AS shift_end,
            a.id AS attendance_id, a.status, a.check_in, a.check_out, a.work_minutes, a.source, a.remarks, a.is_flagged
       FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations dg ON dg.id = e.designation_id
  LEFT JOIN shifts s ON s.id = COALESCE(e.shift_id, (SELECT id FROM shifts WHERE is_default = 1 LIMIT 1))
  LEFT JOIN attendance a ON a.employee_id = e.id AND a.attendance_date = ?
      WHERE ${where.join(' AND ')}
   ORDER BY e.first_name`,
    [date, ...params],
  );
  const summary = STATUSES.reduce((acc, s) => ({ ...acc, [s]: rows.filter((r) => r.status === s).length }), {});
  summary.Unmarked = rows.filter((r) => !r.status).length;
  res.json({ success: true, data: { date, rows, summary } });
}

export async function markAttendance(req, res) {
  const b = req.body;
  assertNotFuture(b.attendance_date);
  await assertInScope(req.user, b.employee_id);
  const emp = await queryOne('SELECT id, joining_date FROM employees WHERE id = ?', [b.employee_id]);
  if (!emp) throw ApiError.notFound('Employee not found');
  if (b.attendance_date < emp.joining_date) throw ApiError.badRequest('Date is before the employee joined');
  const result = await withTransaction((conn) => saveAttendance(conn, {
    employeeId: b.employee_id, date: b.attendance_date, status: b.status, checkIn: b.check_in, checkOut: b.check_out,
    remarks: b.remarks, source: 'HR', mode: 'create', userId: req.user.id, ip: req.ip,
  })).catch(async (err) => {
    // Duplicate attempts are logged by AttendSure even though the write is rejected
    if (err.status === 409) await withTransaction((c) => logDuplicateAttempt(c, { employeeId: b.employee_id, date: b.attendance_date, attendanceId: err.details?.attendance_id, details: 'Duplicate attendance entry attempted by HR/Manager' }));
    throw err;
  });
  res.status(201).json({ success: true, message: 'Attendance recorded', data: result.record, exceptions: result.exceptions });
}

export async function updateAttendance(req, res) {
  const row = await queryOne('SELECT * FROM attendance WHERE id = ?', [req.params.id]);
  if (!row) throw ApiError.notFound('Attendance record not found');
  await assertInScope(req.user, row.employee_id);
  const b = req.body;
  const result = await withTransaction((conn) => saveAttendance(conn, {
    employeeId: row.employee_id, date: row.attendance_date, status: b.status, checkIn: b.check_in, checkOut: b.check_out,
    remarks: b.remarks ?? row.remarks, source: 'HR', mode: 'update', userId: req.user.id, ip: req.ip, note: b.reason,
  }));
  res.json({ success: true, message: 'Attendance updated', data: result.record, exceptions: result.exceptions });
}

export async function deleteAttendance(req, res) {
  const row = await queryOne('SELECT * FROM attendance WHERE id = ?', [req.params.id]);
  if (!row) throw ApiError.notFound('Attendance record not found');
  await withTransaction(async (conn) => {
    await writeAudit(conn, {
      attendanceId: row.id, employeeId: row.employee_id, date: row.attendance_date, action: 'DELETE',
      oldValues: { status: row.status, check_in: row.check_in, check_out: row.check_out, work_minutes: row.work_minutes, remarks: row.remarks, source: row.source },
      newValues: null, userId: req.user.id, ip: req.ip, note: 'Record deleted by administrator',
    });
    await conn.query(`UPDATE attendance_exceptions SET status = 'Dismissed', resolution_note = 'Attendance record deleted', resolved_by = ?, resolved_at = NOW()
                       WHERE employee_id = ? AND exception_date = ? AND status = 'Open'`, [req.user.id, row.employee_id, row.attendance_date]);
    await conn.query('DELETE FROM attendance WHERE id = ?', [row.id]);
  });
  res.json({ success: true, message: 'Attendance record deleted' });
}

export async function bulkMark(req, res) {
  const { attendance_date: date, records } = req.body;
  assertNotFuture(date);
  const ids = await visibleEmployeeIds(req.user);
  const outside = records.filter((r) => ids !== 'all' && !ids.includes(r.employee_id));
  if (outside.length) throw ApiError.forbidden('Some employees are outside your team');
  let created = 0; let updated = 0; let flagged = 0;
  await withTransaction(async (conn) => {
    for (const r of records) {
      const [[exists]] = await conn.query('SELECT id FROM attendance WHERE employee_id = ? AND attendance_date = ?', [r.employee_id, date]);
      const out = await saveAttendance(conn, {
        employeeId: r.employee_id, date, status: r.status, checkIn: r.check_in, checkOut: r.check_out, remarks: r.remarks,
        source: 'HR', mode: 'upsert', userId: req.user.id, ip: req.ip, note: 'Saved from daily attendance sheet',
      });
      if (exists) updated += 1; else created += 1;
      if (out.exceptions.length) flagged += 1;
    }
  });
  res.json({ success: true, message: `Attendance saved — ${created} new, ${updated} updated${flagged ? `, ${flagged} flagged by AttendSure` : ''}`, data: { created, updated, flagged } });
}

/** ---------- Self-service: employees may only check in/out with the server clock ---------- */
export async function myToday(req, res) {
  if (!req.user.employee_id) return res.json({ success: true, data: { record: null, shift: null, date: todayLocal() } });
  const date = todayLocal();
  const record = await queryOne('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ?', [req.user.employee_id, date]);
  const conn = await pool.getConnection();
  let shift;
  try { shift = await getShift(conn, req.user.employee_id); } finally { conn.release(); }
  const exceptions = await query(`SELECT type, severity, details, status FROM attendance_exceptions WHERE employee_id = ? AND exception_date = ?`, [req.user.employee_id, date]);
  const office = await queryOne('SELECT o.* FROM office_locations o JOIN employees e ON e.office_location_id = o.id WHERE e.id = ?', [req.user.employee_id]);
  res.json({ success: true, data: { date, office, record, shift, exceptions, server_time: nowTimeLocal() } });
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
const geoError = (status, message, code) => Object.assign(new ApiError(status, message), { code });

/**
 * Validate a self check-in location against the employee's office.
 * mode: Office (must be inside the zone) | WFH (no zone needed) | OnSite (outside, sent for review)
 * Returns the geo columns to store, the result shown to the employee, and an optional exception.
 */
async function geofenceCheck(employeeId, body) {
  const office = await queryOne('SELECT o.* FROM office_locations o JOIN employees e ON e.office_location_id = o.id WHERE e.id = ?', [employeeId]);
  const loc = body.location ? { lat: Number(body.location.lat), lng: Number(body.location.lng) } : null;
  const mode = body.mode || 'Office';
  if (!office || !office.is_active) {
    const geo = loc ? { lat: loc.lat, lng: loc.lng, distance: null, status: mode === 'WFH' ? 'WFH' : null } : (mode === 'WFH' ? { status: 'WFH' } : undefined);
    return { office, geo, result: { checked: false } };
  }
  const distance = loc ? haversineMeters(loc.lat, loc.lng, Number(office.latitude), Number(office.longitude)) : null;
  const inside = distance != null && distance <= office.radius_m;
  const result = { checked: true, office: office.name, distance_m: distance, radius_m: office.radius_m, inside };
  if (mode === 'WFH') return { office, geo: { lat: loc?.lat ?? null, lng: loc?.lng ?? null, distance, status: 'WFH' }, result };
  if (mode === 'OnSite') {
    if (!loc) throw ApiError.badRequest('Location is required for an on-site check-in. Allow location access and try again.');
    const note = String(body.onsite_note || '').trim();
    if (note.length < 3) throw ApiError.badRequest('Please say where you are working (e.g. client name and site)');
    return {
      office, result, geo: { lat: loc.lat, lng: loc.lng, distance, status: 'Off-site' },
      exception: { type: 'Off-site Check-in', severity: 'Low', details: `Checked in ${fmtDist(distance)} from ${office.name}: ${note.slice(0, 120)}`, reopen: true },
    };
  }
  if (!loc) throw geoError(400, `Location access is needed to check in at ${office.name}. Allow location in your browser, or check in as Work from home.`, 'GEO_REQUIRED');
  if (inside) return { office, geo: { lat: loc.lat, lng: loc.lng, distance, status: 'Inside' }, result };
  if (office.outside_policy === 'flag') {
    return {
      office, result, geo: { lat: loc.lat, lng: loc.lng, distance, status: 'Outside' },
      exception: { type: 'Outside Geofence', severity: 'Medium', details: `Office check-in from ${fmtDist(distance)} away (allowed ${office.radius_m} m)`, reopen: true },
    };
  }
  throw geoError(403, office.outside_policy === 'block'
    ? `You're ${fmtDist(distance)} from ${office.name}. Office check-in is only allowed within ${office.radius_m} m.`
    : `You're ${fmtDist(distance)} from ${office.name}. Office check-in needs you within ${office.radius_m} m. Check in as Work from home, or request an on-site exception.`, 'GEO_OUTSIDE');
}

export async function checkIn(req, res) {
  const employeeId = req.user.employee_id;
  if (!employeeId) throw ApiError.badRequest('Only employees can check in');
  const date = todayLocal();
  const now = nowTimeLocal();
  const b = req.body;
  const result = await withTransaction(async (conn) => {
    const [[existing]] = await conn.query('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ? FOR UPDATE', [employeeId, date]);
    if (existing?.status === 'Leave') throw ApiError.conflict('You are on approved leave today');
    if (existing?.check_in) {
      await logDuplicateAttempt(conn, { employeeId, date, attendanceId: existing.id, details: `Repeated check-in attempt at ${now.slice(0, 5)}` });
      return { duplicate: true, existing };
    }
    const g = await geofenceCheck(employeeId, b);
    const saved = await saveAttendance(conn, {
      employeeId, date, status: b.mode === 'WFH' ? 'Work From Home' : 'Present', checkIn: now,
      source: 'Self', mode: 'upsert', action: 'CHECK_IN', userId: req.user.id, ip: req.ip, geo: g.geo,
      remarks: b.mode === 'OnSite' ? `On-site: ${String(b.onsite_note || '').trim().slice(0, 200)}` : null,
    });
    if (g.exception) {
      await upsertException(conn, saved.record, g.exception);
      await refreshFlag(conn, employeeId, date);
      if (b.mode === 'OnSite') {
        await notify(await approverUserIds(employeeId, req.user.id, conn), {
          title: 'Off-site check-in to review',
          message: `${req.user.full_name} checked in from ${fmtDist(g.geo.distance)} away: ${String(b.onsite_note || '').slice(0, 80)}`,
          link: '/attendsure?tab=exceptions',
        }, conn);
      }
    }
    return { ...saved, g };
  });
  // The duplicate is logged in a committed transaction, then reported as an error
  if (result.duplicate) throw ApiError.conflict(`You already checked in today at ${result.existing.check_in.slice(0, 5)}. This attempt has been logged.`);
  const { g } = result;
  const place = g.geo?.status === 'Inside' ? ` at ${g.office.name}` : b.mode === 'WFH' ? ' (work from home)' : b.mode === 'OnSite' ? ' (on-site, sent for review)' : '';
  const late = result.record.status === 'Late';
  res.status(201).json({
    success: true,
    message: late ? `Checked in${place} at ${now.slice(0, 5)}. Marked Late against your ${result.shift.name} shift` : `Checked in${place} at ${now.slice(0, 5)}`,
    data: result.record, exceptions: result.exceptions, geofence: g.result,
  });
}

export async function checkOut(req, res) {
  const employeeId = req.user.employee_id;
  if (!employeeId) throw ApiError.badRequest('Only employees can check out');
  const date = todayLocal();
  const now = nowTimeLocal();
  const result = await withTransaction(async (conn) => {
    const [[existing]] = await conn.query('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ? FOR UPDATE', [employeeId, date]);
    if (!existing?.check_in) throw ApiError.badRequest('You have not checked in today');
    if (existing.check_out) {
      await logDuplicateAttempt(conn, { employeeId, date, attendanceId: existing.id, details: `Repeated check-out attempt at ${now.slice(0, 5)}` });
      return { duplicate: true, existing };
    }
    return saveAttendance(conn, {
      employeeId, date, status: existing.status === 'Late' ? 'Present' : existing.status, checkIn: existing.check_in, checkOut: now,
      remarks: existing.remarks, source: 'Self', mode: 'update', action: 'CHECK_OUT', userId: req.user.id, ip: req.ip,
    });
  });
  if (result.duplicate) throw ApiError.conflict(`You already checked out today at ${result.existing.check_out.slice(0, 5)}. This attempt has been logged.`);
  const h = (result.record.work_minutes / 60).toFixed(2);
  res.json({ success: true, message: `Checked out at ${now.slice(0, 5)} — ${h} hours logged`, data: result.record, exceptions: result.exceptions });
}

/** ---------- History & export ---------- */
function buildHistoryFilters(q, scope) {
  const where = [scope.sql];
  const params = [...scope.params];
  if (q.from) { where.push('a.attendance_date >= ?'); params.push(q.from); }
  if (q.to) { where.push('a.attendance_date <= ?'); params.push(q.to); }
  if (q.employee_id) { where.push('a.employee_id = ?'); params.push(q.employee_id); }
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.status) { where.push('a.status = ?'); params.push(q.status); }
  if (q.flagged) { where.push('a.is_flagged = ?'); params.push(Number(q.flagged)); }
  if (q.search) { where.push(`(CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.employee_code LIKE ?)`); params.push(`%${q.search}%`, `%${q.search}%`); }
  return { whereSql: `WHERE ${where.join(' AND ')}`, params };
}

const HISTORY_SORT = { date: 'a.attendance_date', name: 'e.first_name', status: 'a.status', hours: 'a.work_minutes' };
const HISTORY_SELECT = `
  SELECT a.id, a.employee_id, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.profile_image_url,
         d.name AS department_name, dg.title AS designation_title, a.attendance_date, a.status, a.check_in, a.check_out,
         a.work_minutes, ROUND(a.work_minutes / 60, 2) AS work_hours, a.source, a.remarks, a.is_flagged, s.name AS shift_name,
         a.geo_status, a.check_in_distance_m, a.excused_incident_id
    FROM attendance a
    JOIN employees e ON e.id = a.employee_id
LEFT JOIN departments d ON d.id = e.department_id
LEFT JOIN designations dg ON dg.id = e.designation_id
LEFT JOIN shifts s ON s.id = a.shift_id`;

export async function history(req, res) {
  sweepMissingCheckouts(pool).catch(() => {});
  const q = req.validatedQuery;
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'a.employee_id');
  const { whereSql, params } = buildHistoryFilters(q, scope);
  const base = `FROM attendance a JOIN employees e ON e.id = a.employee_id ${whereSql}`;
  const [stats] = await query(
    `SELECT COUNT(*) AS total, SUM(a.status IN ('Present','Late','Work From Home')) + SUM(a.status = 'Half Day') * 0.5 AS attended,
            SUM(a.status <> 'Leave') AS countable, SUM(a.status = 'Late') AS late, SUM(a.status = 'Absent') AS absent,
            SUM(a.is_flagged) AS flagged, ROUND(SUM(a.work_minutes) / 60, 1) AS total_hours,
            ROUND(AVG(NULLIF(a.work_minutes, 0)) / 60, 2) AS avg_hours ${base}`,
    params,
  );
  const rows = await query(
    `${HISTORY_SELECT} ${whereSql} ORDER BY ${HISTORY_SORT[q.sort]} ${q.order === 'asc' ? 'ASC' : 'DESC'}, a.id DESC LIMIT ? OFFSET ?`,
    [...params, q.limit, (q.page - 1) * q.limit],
  );
  const pct = stats.countable ? Math.round((Number(stats.attended) / Number(stats.countable)) * 1000) / 10 : 0;
  res.json({
    success: true, data: rows,
    summary: { ...stats, attendance_percentage: pct },
    pagination: { page: q.page, limit: q.limit, total: stats.total, pages: Math.ceil(stats.total / q.limit) || 1 },
  });
}

export async function exportHistory(req, res) {
  const q = req.validatedQuery;
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'a.employee_id');
  const { whereSql, params } = buildHistoryFilters(q, scope);
  const rows = await query(`${HISTORY_SELECT} ${whereSql} ORDER BY a.attendance_date DESC, e.first_name LIMIT 20000`, params);
  rows.forEach((r) => { r.flag = r.is_flagged ? 'Flagged' : ''; });
  await sendExport(res, {
    format: q.format || 'csv',
    filename: `peoplesync-attendance-${q.from || 'all'}-to-${q.to || todayLocal()}`,
    sheetName: 'Attendance',
    columns: [
      { header: 'Date', key: 'attendance_date', width: 12 }, { header: 'Employee ID', key: 'employee_code', width: 12 },
      { header: 'Name', key: 'full_name', width: 24 }, { header: 'Department', key: 'department_name', width: 20 },
      { header: 'Designation', key: 'designation_title', width: 24 }, { header: 'Shift', key: 'shift_name', width: 12 },
      { header: 'Status', key: 'status', width: 15 }, { header: 'Check In', key: 'check_in', width: 10 },
      { header: 'Check Out', key: 'check_out', width: 10 }, { header: 'Hours', key: 'work_hours', width: 8 },
      { header: 'Source', key: 'source', width: 8 }, { header: 'AttendSure', key: 'flag', width: 11 }, { header: 'Remarks', key: 'remarks', width: 30 },
    ],
    rows,
  });
}

export async function recordAudit(req, res) {
  const row = await queryOne('SELECT employee_id FROM attendance WHERE id = ?', [req.params.id]);
  if (!row) throw ApiError.notFound('Attendance record not found');
  await assertInScope(req.user, row.employee_id);
  const data = await query(
    `SELECT au.*, COALESCE(CONCAT(ce.first_name,' ',ce.last_name), 'System') AS changed_by_name, r.display_name AS changed_by_role
       FROM attendance_audit au
  LEFT JOIN users u ON u.id = au.changed_by
  LEFT JOIN roles r ON r.id = u.role_id
  LEFT JOIN employees ce ON ce.id = u.employee_id
      WHERE au.attendance_id = ? ORDER BY au.created_at DESC, au.id DESC`,
    [req.params.id],
  );
  data.forEach((r) => {
    for (const k of ['old_values', 'new_values']) if (typeof r[k] === 'string') { try { r[k] = JSON.parse(r[k]); } catch { /* keep raw */ } }
  });
  res.json({ success: true, data });
}
