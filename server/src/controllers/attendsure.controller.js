/**
 * AttendSure — exceptions, correction requests, approvals and audit trail.
 */
import { z } from 'zod';
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { visibleEmployeeIds, scopeClause, canApproveFor, hasPerm } from '../middleware/auth.js';
import { saveAttendance, sweepMissingCheckouts, detectIncidents, EXCEPTION_TYPES } from '../services/attendSure.js';
import { verifyChain } from '../shared/core.js';
import { notify, approverUserIds, userIdForEmployee } from '../services/notifications.js';
import { todayLocal, nowTimeLocal, addDays, normTime } from '../utils/dates.js';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use date format YYYY-MM-DD');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use time format HH:MM');
const optInt = z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().positive().optional());
const blank = (schema) => schema.optional().or(z.literal('').transform(() => undefined));
const CORRECTION_WINDOW_DAYS = 30;

export const exceptionListSchema = z.object({
  status: blank(z.enum(['Open', 'Resolved', 'Dismissed'])),
  type: blank(z.enum(EXCEPTION_TYPES)),
  severity: blank(z.enum(['Low', 'Medium', 'High'])),
  from: blank(dateStr), to: blank(dateStr),
  employee_id: optInt, department_id: optInt,
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(15),
});
export const exceptionActionSchema = z.object({
  status: z.enum(['Resolved', 'Dismissed']),
  note: z.string().trim().min(3, 'Please add a short note (min 3 characters)').max(255),
});
export const correctionSchema = z.object({
  correction_date: dateStr,
  requested_status: z.enum(['Present', 'Late', 'Half Day', 'Work From Home']),
  requested_check_in: timeStr,
  requested_check_out: timeStr,
  reason: z.string().trim().min(10, 'Please explain the correction (min 10 characters)').max(500),
});
export const correctionListSchema = z.object({
  view: z.enum(['mine', 'team']).default('mine'),
  status: blank(z.enum(['Pending', 'Approved', 'Rejected', 'Cancelled'])),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(15),
});
export const reviewSchema = z.object({
  decision: z.enum(['Approved', 'Rejected']),
  comment: z.string().trim().max(255).optional(),
}).refine((v) => v.decision === 'Approved' || (v.comment && v.comment.length >= 3), { message: 'Please give a reason when rejecting', path: ['comment'] });
export const auditListSchema = z.object({
  employee_id: optInt, department_id: optInt,
  action: blank(z.enum(['CREATE', 'UPDATE', 'DELETE', 'CHECK_IN', 'CHECK_OUT', 'CORRECTION_APPROVED', 'LEAVE_SYNC', 'AUTO_FLAG'])),
  from: blank(dateStr), to: blank(dateStr),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(20),
});

/** Employee ids whose AttendSure data the user may act on as reviewer (excludes self). */
async function reviewableIds(user) {
  const ids = await visibleEmployeeIds(user);
  if (ids === 'all') return 'all';
  return ids.filter((id) => id !== user.employee_id);
}

/** ---------- Overview (HR dashboard + AttendSure page header) ---------- */
export async function overview(req, res) {
  await sweepMissingCheckouts(pool).catch(() => 0);
  await detectIncidents(pool).catch((e) => console.warn('[rain-mode] detection failed', e.message));
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'x.employee_id');
  const from = addDays(todayLocal(), -29);
  const [byType, bySeverity, [totals], trend, top, [corr], [incCount], [latestIncident]] = await Promise.all([
    query(`SELECT x.type, COUNT(*) AS count FROM attendance_exceptions x WHERE ${scope.sql} AND x.status = 'Open' GROUP BY x.type`, scope.params),
    query(`SELECT x.severity, COUNT(*) AS count FROM attendance_exceptions x WHERE ${scope.sql} AND x.status = 'Open' GROUP BY x.severity`, scope.params),
    query(`SELECT SUM(x.status = 'Open') AS open, SUM(x.status = 'Resolved') AS resolved, SUM(x.status = 'Dismissed') AS dismissed,
                  SUM(x.exception_date = ?) AS today, COUNT(*) AS last_30_days
             FROM attendance_exceptions x WHERE ${scope.sql} AND x.exception_date >= ?`, [todayLocal(), ...scope.params, from]),
    query(`SELECT x.exception_date AS date, COUNT(*) AS total, SUM(x.type = 'Late Arrival') AS late, SUM(x.type = 'Early Departure') AS early,
                  SUM(x.type = 'Missing Check-out') AS missing, SUM(x.type IN ('Duplicate Attempt','Short Hours')) AS other
             FROM attendance_exceptions x WHERE ${scope.sql} AND x.exception_date >= ? GROUP BY x.exception_date ORDER BY x.exception_date`, [...scope.params, from]),
    query(`SELECT x.employee_id, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.employee_code, e.profile_image_url, d.name AS department_name, COUNT(*) AS count
             FROM attendance_exceptions x JOIN employees e ON e.id = x.employee_id LEFT JOIN departments d ON d.id = e.department_id
            WHERE ${scope.sql} AND x.exception_date >= ? GROUP BY x.employee_id, e.first_name, e.last_name, e.employee_code, e.profile_image_url, d.name
            ORDER BY count DESC LIMIT 5`, [...scope.params, from]),
    query(`SELECT SUM(x.status = 'Pending') AS pending, SUM(x.status = 'Approved' AND x.reviewed_at >= ?) AS approved_30d,
                  SUM(x.status = 'Rejected' AND x.reviewed_at >= ?) AS rejected_30d
             FROM attendance_corrections x WHERE ${scope.sql}`, [from, from, ...scope.params]),
    query(`SELECT COUNT(*) AS detected FROM delay_incidents WHERE status = 'Detected'`),
    query(`SELECT * FROM delay_incidents WHERE status = 'Detected' ORDER BY incident_date DESC LIMIT 1`),
  ]);
  const typeMap = Object.fromEntries(EXCEPTION_TYPES.map((t) => [t, 0]));
  byType.forEach((r) => { typeMap[r.type] = r.count; });
  const sevMap = { High: 0, Medium: 0, Low: 0 };
  bySeverity.forEach((r) => { sevMap[r.severity] = r.count; });
  const n = (v) => Number(v || 0);
  res.json({
    success: true,
    data: {
      totals: { open: n(totals.open), resolved: n(totals.resolved), dismissed: n(totals.dismissed), today: n(totals.today), last_30_days: n(totals.last_30_days) },
      by_type: Object.entries(typeMap).map(([type, count]) => ({ type, count })),
      by_severity: sevMap,
      trend: trend.map((t) => ({ ...t, total: n(t.total), late: n(t.late), early: n(t.early), missing: n(t.missing), other: n(t.other) })),
      top_employees: top,
      incidents: { detected: n(incCount.detected), latest: latestIncident ? parseCovered(latestIncident) : null },
      corrections: { pending: n(corr.pending), approved_30d: n(corr.approved_30d), rejected_30d: n(corr.rejected_30d) },
    },
  });
}

/** ---------- Exceptions ---------- */
export async function listExceptions(req, res) {
  const q = req.validatedQuery;
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'x.employee_id');
  const where = [scope.sql];
  const params = [...scope.params];
  if (q.status) { where.push('x.status = ?'); params.push(q.status); }
  if (q.type) { where.push('x.type = ?'); params.push(q.type); }
  if (q.severity) { where.push('x.severity = ?'); params.push(q.severity); }
  if (q.from) { where.push('x.exception_date >= ?'); params.push(q.from); }
  if (q.to) { where.push('x.exception_date <= ?'); params.push(q.to); }
  if (q.employee_id) { where.push('x.employee_id = ?'); params.push(q.employee_id); }
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.search) { where.push(`(CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.employee_code LIKE ?)`); params.push(`%${q.search}%`, `%${q.search}%`); }
  const whereSql = where.join(' AND ');
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM attendance_exceptions x JOIN employees e ON e.id = x.employee_id WHERE ${whereSql}`, params);
  const rows = await query(
    `SELECT x.*, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.profile_image_url, d.name AS department_name,
            a.status AS attendance_status, a.check_in, a.check_out, a.work_minutes,
            CONCAT(re.first_name,' ',re.last_name) AS resolved_by_name,
            (SELECT c.id FROM attendance_corrections c WHERE c.employee_id = x.employee_id AND c.correction_date = x.exception_date AND c.status = 'Pending' LIMIT 1) AS pending_correction_id
       FROM attendance_exceptions x
       JOIN employees e ON e.id = x.employee_id
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN attendance a ON a.id = x.attendance_id
  LEFT JOIN users ru ON ru.id = x.resolved_by
  LEFT JOIN employees re ON re.id = ru.employee_id
      WHERE ${whereSql}
   ORDER BY x.status = 'Open' DESC, x.exception_date DESC, FIELD(x.severity, 'High', 'Medium', 'Low'), x.id DESC
      LIMIT ? OFFSET ?`,
    [...params, q.limit, (q.page - 1) * q.limit],
  );
  res.json({ success: true, data: rows, pagination: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) || 1 } });
}

export async function actOnException(req, res) {
  const x = await queryOne('SELECT * FROM attendance_exceptions WHERE id = ?', [req.params.id]);
  if (!x) throw ApiError.notFound('Exception not found');
  if (!(await canApproveFor(req.user, x.employee_id))) throw ApiError.forbidden('Only the employee\'s manager or HR can resolve this exception');
  if (x.status !== 'Open') throw ApiError.conflict(`This exception is already ${x.status.toLowerCase()}`);
  await withTransaction(async (conn) => {
    await conn.query('UPDATE attendance_exceptions SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = NOW() WHERE id = ?', [req.body.status, req.body.note, req.user.id, x.id]);
    await conn.query(`UPDATE attendance SET is_flagged = EXISTS(SELECT 1 FROM attendance_exceptions WHERE employee_id = ? AND exception_date = ? AND status = 'Open')
                       WHERE employee_id = ? AND attendance_date = ?`, [x.employee_id, x.exception_date, x.employee_id, x.exception_date]);
  });
  res.json({ success: true, message: `Exception marked as ${req.body.status.toLowerCase()}` });
}

export async function runScan(req, res) {
  const flagged = await sweepMissingCheckouts(pool, { force: true });
  const incidents = await detectIncidents(pool, { lookbackDays: 14, force: true });
  const parts = [flagged && `${flagged} missing check-out(s) flagged`, incidents && `${incidents} delay incident(s) detected`].filter(Boolean);
  res.json({ success: true, message: parts.length ? `AttendSure scan complete: ${parts.join(', ')}` : 'AttendSure scan complete. No new exceptions.', data: { flagged, incidents } });
}

/** ---------- Correction requests ---------- */
const CORRECTION_SELECT = `
  SELECT c.*, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.profile_image_url, d.name AS department_name,
         CONCAT(re.first_name,' ',re.last_name) AS reviewed_by_name, rr.display_name AS reviewed_by_role,
         (SELECT GROUP_CONCAT(x.type SEPARATOR ', ') FROM attendance_exceptions x
           WHERE x.employee_id = c.employee_id AND x.exception_date = c.correction_date AND x.status = 'Open') AS open_exceptions
    FROM attendance_corrections c
    JOIN employees e ON e.id = c.employee_id
LEFT JOIN departments d ON d.id = e.department_id
LEFT JOIN users ru ON ru.id = c.reviewed_by
LEFT JOIN roles rr ON rr.id = ru.role_id
LEFT JOIN employees re ON re.id = ru.employee_id`;

export async function listCorrections(req, res) {
  const q = req.validatedQuery;
  const where = [];
  const params = [];
  if (q.view === 'team') {
    if (!hasPerm(req.user, 'attendance.corrections.approve')) throw ApiError.forbidden();
    const scope = scopeClause(await reviewableIds(req.user), 'c.employee_id');
    where.push(scope.sql); params.push(...scope.params);
  } else {
    if (!req.user.employee_id) return res.json({ success: true, data: [], pagination: { page: 1, limit: q.limit, total: 0, pages: 1 } });
    where.push('c.employee_id = ?'); params.push(req.user.employee_id);
  }
  if (q.status) { where.push('c.status = ?'); params.push(q.status); }
  if (q.search) { where.push(`(CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.employee_code LIKE ?)`); params.push(`%${q.search}%`, `%${q.search}%`); }
  const whereSql = where.join(' AND ');
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM attendance_corrections c JOIN employees e ON e.id = c.employee_id WHERE ${whereSql}`, params);
  const rows = await query(`${CORRECTION_SELECT} WHERE ${whereSql} ORDER BY c.status = 'Pending' DESC, c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`, [...params, q.limit, (q.page - 1) * q.limit]);
  res.json({ success: true, data: rows, pagination: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) || 1 } });
}

export async function submitCorrection(req, res) {
  const employeeId = req.user.employee_id;
  if (!employeeId) throw ApiError.badRequest('Only employees can request corrections');
  const b = req.body;
  const today = todayLocal();
  if (b.correction_date > today) throw ApiError.badRequest('You cannot request a correction for a future date');
  if (b.correction_date < addDays(today, -CORRECTION_WINDOW_DAYS)) throw ApiError.badRequest(`Corrections can only be requested within ${CORRECTION_WINDOW_DAYS} days`);
  if (normTime(b.requested_check_out) <= normTime(b.requested_check_in)) throw ApiError.badRequest('Requested check-out must be later than check-in');
  const emp = await queryOne('SELECT joining_date FROM employees WHERE id = ?', [employeeId]);
  if (b.correction_date < emp.joining_date) throw ApiError.badRequest('Date is before your joining date');
  const pending = await queryOne(`SELECT id FROM attendance_corrections WHERE employee_id = ? AND correction_date = ? AND status = 'Pending'`, [employeeId, b.correction_date]);
  if (pending) throw ApiError.conflict('You already have a pending correction request for this date');
  const original = await queryOne('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ?', [employeeId, b.correction_date]);
  if (original?.status === 'Leave') throw ApiError.badRequest('This date is covered by approved leave — cancel the leave instead');
  if (original && original.status === b.requested_status && original.check_in === normTime(b.requested_check_in) && original.check_out === normTime(b.requested_check_out)) {
    throw ApiError.badRequest('The requested values are identical to the current record');
  }
  const id = await withTransaction(async (conn) => {
    const [r] = await conn.query(
      `INSERT INTO attendance_corrections (employee_id, attendance_id, correction_date, original_status, original_check_in, original_check_out,
                                           requested_status, requested_check_in, requested_check_out, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [employeeId, original?.id || null, b.correction_date, original?.status || null, original?.check_in || null, original?.check_out || null,
        b.requested_status, normTime(b.requested_check_in), normTime(b.requested_check_out), b.reason],
    );
    const approvers = await approverUserIds(employeeId, req.user.id, conn);
    await notify(approvers, {
      title: 'Attendance correction pending',
      message: `${req.user.full_name} requested a correction for ${b.correction_date}`,
      link: '/attendsure?tab=corrections',
    }, conn);
    return r.insertId;
  });
  const data = await queryOne(`${CORRECTION_SELECT} WHERE c.id = ?`, [id]);
  res.status(201).json({ success: true, message: 'Correction request submitted for approval', data });
}

export async function reviewCorrection(req, res) {
  const c = await queryOne('SELECT * FROM attendance_corrections WHERE id = ?', [req.params.id]);
  if (!c) throw ApiError.notFound('Correction request not found');
  if (c.employee_id === req.user.employee_id) throw ApiError.forbidden('You cannot review your own correction request');
  if (!(await canApproveFor(req.user, c.employee_id))) throw ApiError.forbidden('Only the employee\'s reporting manager or HR can review this request');
  if (c.status !== 'Pending') throw ApiError.conflict(`This request has already been ${c.status.toLowerCase()}`);
  const { decision, comment } = req.body;
  await withTransaction(async (conn) => {
    // Lock & re-check to prevent double approval
    const [[locked]] = await conn.query('SELECT status FROM attendance_corrections WHERE id = ? FOR UPDATE', [c.id]);
    if (locked.status !== 'Pending') throw ApiError.conflict('This request was just reviewed by someone else');
    await conn.query('UPDATE attendance_corrections SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_comment = ? WHERE id = ?', [decision, req.user.id, comment || null, c.id]);
    if (decision === 'Approved') {
      const saved = await saveAttendance(conn, {
        employeeId: c.employee_id, date: c.correction_date, status: c.requested_status, checkIn: c.requested_check_in,
        checkOut: c.requested_check_out, remarks: `Corrected via request #${c.id}`, source: 'HR', mode: 'upsert',
        action: 'CORRECTION_APPROVED', userId: req.user.id, ip: req.ip, correctionId: c.id, note: comment || c.reason.slice(0, 255),
      });
      await conn.query('UPDATE attendance_corrections SET attendance_id = ? WHERE id = ?', [saved.record.id, c.id]);
      await conn.query(
        `UPDATE attendance_exceptions SET status = 'Resolved', resolved_by = ?, resolved_at = NOW(), resolution_note = ?
          WHERE employee_id = ? AND exception_date = ? AND status = 'Open'`,
        [req.user.id, `Resolved by approved correction #${c.id}`, c.employee_id, c.correction_date],
      );
      await conn.query('UPDATE attendance SET is_flagged = 0 WHERE id = ?', [saved.record.id]);
    }
    const uid = await userIdForEmployee(c.employee_id, conn);
    await notify([uid], {
      title: `Correction ${decision.toLowerCase()}`,
      message: `Your attendance correction for ${c.correction_date} was ${decision.toLowerCase()} by ${req.user.full_name}${comment ? `: “${comment}”` : ''}`,
      link: '/attendsure?tab=corrections',
    }, conn);
  });
  const data = await queryOne(`${CORRECTION_SELECT} WHERE c.id = ?`, [c.id]);
  res.json({ success: true, message: `Correction request ${decision.toLowerCase()}`, data });
}

export async function cancelCorrection(req, res) {
  const c = await queryOne('SELECT * FROM attendance_corrections WHERE id = ?', [req.params.id]);
  if (!c) throw ApiError.notFound('Correction request not found');
  if (c.employee_id !== req.user.employee_id) throw ApiError.forbidden('You can only cancel your own requests');
  if (c.status !== 'Pending') throw ApiError.conflict('Only pending requests can be cancelled');
  await query(`UPDATE attendance_corrections SET status = 'Cancelled' WHERE id = ?`, [c.id]);
  res.json({ success: true, message: 'Correction request cancelled' });
}

/** ---------- Audit trail ---------- */
export async function auditTrail(req, res) {
  const q = req.validatedQuery;
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'au.employee_id');
  const where = [scope.sql];
  const params = [...scope.params];
  if (q.employee_id) { where.push('au.employee_id = ?'); params.push(q.employee_id); }
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.action) { where.push('au.action = ?'); params.push(q.action); }
  if (q.from) { where.push('au.attendance_date >= ?'); params.push(q.from); }
  if (q.to) { where.push('au.attendance_date <= ?'); params.push(q.to); }
  if (q.search) { where.push(`(CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.employee_code LIKE ?)`); params.push(`%${q.search}%`, `%${q.search}%`); }
  const whereSql = where.join(' AND ');
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM attendance_audit au LEFT JOIN employees e ON e.id = au.employee_id WHERE ${whereSql}`, params);
  const rows = await query(
    `SELECT au.*, COALESCE(e.employee_code, '—') AS employee_code, COALESCE(CONCAT(e.first_name,' ',e.last_name), 'Deleted employee') AS full_name, e.profile_image_url,
            COALESCE(CONCAT(ce.first_name,' ',ce.last_name), 'System') AS changed_by_name, r.display_name AS changed_by_role
       FROM attendance_audit au
  LEFT JOIN employees e ON e.id = au.employee_id
  LEFT JOIN users u ON u.id = au.changed_by
  LEFT JOIN roles r ON r.id = u.role_id
  LEFT JOIN employees ce ON ce.id = u.employee_id
      WHERE ${whereSql}
   ORDER BY au.created_at DESC, au.id DESC LIMIT ? OFFSET ?`,
    [...params, q.limit, (q.page - 1) * q.limit],
  );
  rows.forEach((r) => {
    for (const k of ['old_values', 'new_values']) if (typeof r[k] === 'string') { try { r[k] = JSON.parse(r[k]); } catch { /* keep raw */ } }
  });
  res.json({ success: true, data: rows, pagination: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) || 1 } });
}

/** ---------- Tamper-evident audit: verify the whole SHA-256 chain ---------- */
export async function verifyAudit(req, res) {
  const entries = await query(
    `SELECT id, attendance_id, employee_id, attendance_date, action, old_values, new_values, changed_by, correction_id, note, created_at, prev_hash, hash
       FROM attendance_audit ORDER BY chain_seq`,
  );
  const result = verifyChain(entries);
  let broken = null;
  if (result.brokenAt) {
    broken = await queryOne(
      `SELECT au.*, COALESCE(e.employee_code, '—') AS employee_code, COALESCE(CONCAT(e.first_name,' ',e.last_name), 'Deleted employee') AS full_name, e.profile_image_url,
              COALESCE(CONCAT(ce.first_name,' ',ce.last_name), 'System') AS changed_by_name, r.display_name AS changed_by_role
         FROM attendance_audit au
    LEFT JOIN employees e ON e.id = au.employee_id
    LEFT JOIN users u ON u.id = au.changed_by
    LEFT JOIN roles r ON r.id = u.role_id
    LEFT JOIN employees ce ON ce.id = u.employee_id
        WHERE au.id = ?`, [result.brokenAt]);
    for (const k of ['old_values', 'new_values']) if (broken && typeof broken[k] === 'string') { try { broken[k] = JSON.parse(broken[k]); } catch { /* keep raw */ } }
  }
  res.json({
    success: true,
    data: {
      ...result, verified_at: `${todayLocal()} ${nowTimeLocal()}`, fingerprint: result.valid ? result.lastHash : null,
      first_id: entries[0]?.id || null, last_id: entries.at(-1)?.id || null, broken_entry: broken, simulation_active: false, demo: false,
    },
  });
}

/** ---------- Rain Mode: delay incidents ---------- */
export const INCIDENT_REASONS = ['Heavy rain / waterlogging', 'Metro disruption', 'Traffic / road block', 'Strike / bandh', 'Other'];
export const incidentListSchema = z.object({ status: blank(z.enum(['Detected', 'Excused', 'Dismissed'])) });
export const excuseSchema = z.object({ reason: z.enum(INCIDENT_REASONS, { message: 'Choose a reason for the delay' }), note: z.string().trim().max(255).optional().nullable() });
export const dismissSchema = z.object({ note: z.string().trim().max(255).optional().nullable() });

function parseCovered(i) {
  return { ...i, covered: typeof i.covered === 'string' ? JSON.parse(i.covered) : (i.covered || []) };
}

/** Attach names to the people an incident covers. */
async function incidentViews(rows) {
  const list = rows.map(parseCovered);
  const ids = [...new Set(list.flatMap((i) => i.covered.map((c) => c.employee_id)))];
  const people = ids.length ? await query(
    `SELECT e.id, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.employee_code, e.profile_image_url, d.name AS department_name
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id WHERE e.id IN (?)`, [ids]) : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  return list.map((i) => ({
    ...i,
    covered: i.covered.map((c) => {
      const p = byId.get(c.employee_id);
      return { ...c, full_name: p?.full_name || 'Deleted employee', employee_code: p?.employee_code, profile_image_url: p?.profile_image_url, department_name: p?.department_name };
    }).sort((a, b) => b.late_by - a.late_by),
  }));
}

const INCIDENT_SELECT = `SELECT i.*, CONCAT(re.first_name,' ',re.last_name) AS reviewed_by_name
  FROM delay_incidents i LEFT JOIN users ru ON ru.id = i.reviewed_by LEFT JOIN employees re ON re.id = ru.employee_id`;

export async function listIncidents(req, res) {
  await detectIncidents(pool).catch((e) => console.warn('[rain-mode] detection failed', e.message));
  const q = req.validatedQuery;
  const rows = await query(
    `${INCIDENT_SELECT} ${q.status ? 'WHERE i.status = ?' : ''} ORDER BY i.status = 'Detected' DESC, i.incident_date DESC`,
    q.status ? [q.status] : [],
  );
  res.json({ success: true, data: await incidentViews(rows) });
}

export async function excuseIncident(req, res) {
  const b = req.body;
  if (b.reason === 'Other' && (!b.note || b.note.length < 3)) throw ApiError.badRequest('Please describe the reason');
  const label = b.reason === 'Other' ? b.note : b.reason;
  const { inc, excused, outliers } = await withTransaction(async (conn) => {
    const [[row]] = await conn.query('SELECT * FROM delay_incidents WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!row) throw ApiError.notFound('Incident not found');
    if (row.status !== 'Detected') throw ApiError.conflict(`This incident is already ${row.status.toLowerCase()}`);
    const covered = parseCovered(row).covered;
    let count = 0;
    for (const c of covered.filter((x) => !x.outlier)) {
      const [[a]] = await conn.query('SELECT * FROM attendance WHERE id = ?', [c.attendance_id]);
      if (!a) continue;
      await saveAttendance(conn, {
        employeeId: a.employee_id, date: a.attendance_date, status: a.status === 'Late' ? 'Present' : a.status, checkIn: a.check_in, checkOut: a.check_out,
        remarks: `Late excused: ${label} (incident #${row.id})`.slice(0, 255), source: a.source, mode: 'update', action: 'UPDATE', userId: req.user.id, ip: req.ip,
        note: `Delay incident #${row.id}: ${label}`.slice(0, 255), excusedIncidentId: row.id,
      });
      count += 1;
      await notify([await userIdForEmployee(a.employee_id, conn)], {
        title: 'Late arrival excused', message: `Your late arrival on ${a.attendance_date} was excused: ${label}`.slice(0, 255), link: '/attendance/history',
      }, conn);
    }
    await conn.query(`UPDATE delay_incidents SET status = 'Excused', reason = ?, note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`,
      [b.reason, b.note || null, req.user.id, row.id]);
    return { inc: row, excused: count, outliers: covered.filter((x) => x.outlier).length };
  });
  const [view] = await incidentViews(await query(`${INCIDENT_SELECT} WHERE i.id = ?`, [inc.id]));
  res.json({
    success: true,
    message: `${excused} late arrival${excused === 1 ? '' : 's'} excused as one incident (${label})${outliers ? `. ${outliers} still flagged for being far later than the group` : ''}.`,
    data: view,
  });
}

export async function dismissIncident(req, res) {
  const row = await queryOne('SELECT * FROM delay_incidents WHERE id = ?', [req.params.id]);
  if (!row) throw ApiError.notFound('Incident not found');
  if (row.status !== 'Detected') throw ApiError.conflict(`This incident is already ${row.status.toLowerCase()}`);
  await query(`UPDATE delay_incidents SET status = 'Dismissed', note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND status = 'Detected'`,
    [req.body.note || 'Reviewed individually', req.user.id, row.id]);
  const [view] = await incidentViews(await query(`${INCIDENT_SELECT} WHERE i.id = ?`, [row.id]));
  res.json({ success: true, message: 'Incident dismissed. Late arrivals stay flagged for individual review.', data: view });
}
