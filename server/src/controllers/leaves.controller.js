import { z } from 'zod';
import { query, queryOne, withTransaction } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { visibleEmployeeIds, scopeClause, canApproveFor, hasPerm } from '../middleware/auth.js';
import { saveAttendance } from '../services/attendSure.js';
import { notify, approverUserIds, userIdForEmployee } from '../services/notifications.js';
import { eachDate, isoWeekday, todayLocal, addDays } from '../utils/dates.js';
import { sendExport } from '../utils/exporter.js';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use date format YYYY-MM-DD');
const blank = (s) => s.optional().or(z.literal('').transform(() => undefined));
const optInt = z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().positive().optional());

export const applySchema = z.object({
  leave_type_id: z.coerce.number().int().positive('Select a leave type'),
  start_date: dateStr,
  end_date: dateStr,
  half_day: z.boolean().optional().default(false),
  reason: z.string().trim().min(5, 'Please describe the reason (min 5 characters)').max(500),
}).refine((v) => v.end_date >= v.start_date, { message: 'End date cannot be before start date', path: ['end_date'] })
  .refine((v) => !v.half_day || v.start_date === v.end_date, { message: 'Half-day leave must be a single date', path: ['half_day'] });

export const listSchema = z.object({
  view: z.enum(['mine', 'team']).default('mine'),
  status: blank(z.enum(['Pending', 'Approved', 'Rejected', 'Cancelled'])),
  leave_type_id: optInt, department_id: optInt,
  from: blank(dateStr), to: blank(dateStr),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(15),
  format: z.enum(['csv', 'xlsx']).optional(),
});
export const reviewSchema = z.object({
  decision: z.enum(['Approved', 'Rejected']),
  comment: z.string().trim().max(255).optional(),
}).refine((v) => v.decision === 'Approved' || (v.comment && v.comment.length >= 3), { message: 'Please give a reason when rejecting', path: ['comment'] });

async function workingDays() {
  const s = await queryOne('SELECT working_days FROM company_settings WHERE id = 1');
  return (s?.working_days || '1,2,3,4,5').split(',').map(Number);
}

async function holidayDates(from, to) {
  const rows = await query(`SELECT event_date FROM events WHERE event_type = 'Holiday' AND event_date BETWEEN ? AND ?`, [from, to]);
  return new Set(rows.map((r) => r.event_date));
}

async function leaveDates(from, to) {
  const days = await workingDays();
  const holidays = await holidayDates(from, to);
  return eachDate(from, to).filter((d) => days.includes(isoWeekday(d)) && !holidays.has(d));
}

const SELECT = `
  SELECT l.*, lt.name AS leave_type, lt.code AS leave_code, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name,
         e.profile_image_url, d.name AS department_name, CONCAT(re.first_name,' ',re.last_name) AS reviewed_by_name
    FROM leave_requests l
    JOIN leave_types lt ON lt.id = l.leave_type_id
    JOIN employees e ON e.id = l.employee_id
LEFT JOIN departments d ON d.id = e.department_id
LEFT JOIN users ru ON ru.id = l.reviewed_by
LEFT JOIN employees re ON re.id = ru.employee_id`;

async function buildWhere(req, q) {
  const where = [];
  const params = [];
  if (q.view === 'team') {
    if (!hasPerm(req.user, 'leave.approve')) throw ApiError.forbidden();
    const ids = await visibleEmployeeIds(req.user);
    const scope = scopeClause(ids === 'all' ? 'all' : ids.filter((i) => i !== req.user.employee_id), 'l.employee_id');
    where.push(scope.sql); params.push(...scope.params);
  } else {
    where.push('l.employee_id = ?'); params.push(req.user.employee_id || 0);
  }
  if (q.status) { where.push('l.status = ?'); params.push(q.status); }
  if (q.leave_type_id) { where.push('l.leave_type_id = ?'); params.push(q.leave_type_id); }
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.from) { where.push('l.end_date >= ?'); params.push(q.from); }
  if (q.to) { where.push('l.start_date <= ?'); params.push(q.to); }
  if (q.search) { where.push(`(CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.employee_code LIKE ?)`); params.push(`%${q.search}%`, `%${q.search}%`); }
  return { whereSql: where.join(' AND '), params };
}

export async function listLeaves(req, res) {
  const q = req.validatedQuery;
  const { whereSql, params } = await buildWhere(req, q);
  if (q.format) {
    const rows = await query(`${SELECT} WHERE ${whereSql} ORDER BY l.start_date DESC`, params);
    return sendExport(res, {
      format: q.format, filename: `peoplesync-leave-report-${todayLocal()}`, sheetName: 'Leave',
      columns: [
        { header: 'Employee ID', key: 'employee_code' }, { header: 'Name', key: 'full_name', width: 24 }, { header: 'Department', key: 'department_name', width: 20 },
        { header: 'Leave Type', key: 'leave_type' }, { header: 'From', key: 'start_date' }, { header: 'To', key: 'end_date' },
        { header: 'Days', key: 'total_days', width: 8 }, { header: 'Status', key: 'status' }, { header: 'Reason', key: 'reason', width: 40 },
        { header: 'Reviewed By', key: 'reviewed_by_name', width: 22 }, { header: 'Comment', key: 'review_comment', width: 30 },
      ],
      rows,
    });
  }
  const [counts] = await query(
    `SELECT COUNT(*) AS total, SUM(l.status='Pending') AS pending, SUM(l.status='Approved') AS approved, SUM(l.status='Rejected') AS rejected
       FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE ${whereSql}`, params,
  );
  const rows = await query(`${SELECT} WHERE ${whereSql} ORDER BY l.status = 'Pending' DESC, l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`, [...params, q.limit, (q.page - 1) * q.limit]);
  const n = (v) => Number(v || 0);
  res.json({
    success: true, data: rows,
    counts: { total: n(counts.total), pending: n(counts.pending), approved: n(counts.approved), rejected: n(counts.rejected) },
    pagination: { page: q.page, limit: q.limit, total: n(counts.total), pages: Math.ceil(n(counts.total) / q.limit) || 1 },
  });
}

export async function leaveTypes(req, res) {
  res.json({ success: true, data: await query('SELECT * FROM leave_types ORDER BY id') });
}

export async function balance(req, res) {
  const employeeId = req.query.employee_id ? Number(req.query.employee_id) : req.user.employee_id;
  if (!employeeId) return res.json({ success: true, data: [] });
  const ids = await visibleEmployeeIds(req.user);
  if (ids !== 'all' && !ids.includes(employeeId)) throw ApiError.forbidden();
  const year = todayLocal().slice(0, 4);
  const data = await query(
    `SELECT lt.id, lt.name, lt.code, lt.annual_quota, lt.is_paid,
            COALESCE(SUM(CASE WHEN l.status = 'Approved' THEN l.total_days END), 0) AS used,
            COALESCE(SUM(CASE WHEN l.status = 'Pending' THEN l.total_days END), 0) AS pending
       FROM leave_types lt
  LEFT JOIN leave_requests l ON l.leave_type_id = lt.id AND l.employee_id = ? AND YEAR(l.start_date) = ?
   GROUP BY lt.id, lt.name, lt.code, lt.annual_quota, lt.is_paid ORDER BY lt.id`,
    [employeeId, year],
  );
  data.forEach((d) => { d.remaining = Math.max(0, Number(d.annual_quota) - Number(d.used)); });
  res.json({ success: true, data });
}

export async function applyLeave(req, res) {
  const employeeId = req.user.employee_id;
  if (!employeeId) throw ApiError.badRequest('Only employees can apply for leave');
  const b = req.body;
  if (b.start_date < addDays(todayLocal(), -30)) throw ApiError.badRequest('Leave cannot be backdated by more than 30 days');
  const type = await queryOne('SELECT * FROM leave_types WHERE id = ?', [b.leave_type_id]);
  if (!type) throw ApiError.badRequest('Invalid leave type');
  const dates = await leaveDates(b.start_date, b.end_date);
  if (!dates.length) throw ApiError.badRequest('The selected range has no working days');
  const totalDays = b.half_day ? 0.5 : dates.length;
  const overlap = await queryOne(
    `SELECT id, start_date, end_date FROM leave_requests WHERE employee_id = ? AND status IN ('Pending','Approved') AND start_date <= ? AND end_date >= ?`,
    [employeeId, b.end_date, b.start_date],
  );
  if (overlap) throw ApiError.conflict(`Overlaps with an existing request (${overlap.start_date} → ${overlap.end_date})`);
  if (Number(type.annual_quota) > 0) {
    const [{ used }] = await query(
      `SELECT COALESCE(SUM(total_days),0) AS used FROM leave_requests WHERE employee_id = ? AND leave_type_id = ? AND status IN ('Pending','Approved') AND YEAR(start_date) = ?`,
      [employeeId, type.id, b.start_date.slice(0, 4)],
    );
    if (Number(used) + totalDays > Number(type.annual_quota)) throw ApiError.badRequest(`Insufficient ${type.name} balance — ${Number(type.annual_quota) - Number(used)} day(s) remaining`);
  }
  const id = await withTransaction(async (conn) => {
    const [r] = await conn.query(
      'INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, total_days, reason) VALUES (?, ?, ?, ?, ?, ?)',
      [employeeId, type.id, b.start_date, b.end_date, totalDays, b.reason],
    );
    await notify(await approverUserIds(employeeId, req.user.id, conn), {
      title: 'New leave request', message: `${req.user.full_name} applied for ${totalDays} day(s) of ${type.name}`, link: '/leave?view=team',
    }, conn);
    return r.insertId;
  });
  res.status(201).json({ success: true, message: 'Leave request submitted', data: await queryOne(`${SELECT} WHERE l.id = ?`, [id]) });
}

export async function reviewLeave(req, res) {
  const l = await queryOne('SELECT * FROM leave_requests WHERE id = ?', [req.params.id]);
  if (!l) throw ApiError.notFound('Leave request not found');
  if (!(await canApproveFor(req.user, l.employee_id))) throw ApiError.forbidden('Only the reporting manager or HR can review this request');
  if (l.status !== 'Pending') throw ApiError.conflict(`This request is already ${l.status.toLowerCase()}`);
  const { decision, comment } = req.body;
  await withTransaction(async (conn) => {
    const [[locked]] = await conn.query('SELECT status FROM leave_requests WHERE id = ? FOR UPDATE', [l.id]);
    if (locked.status !== 'Pending') throw ApiError.conflict('This request was just reviewed by someone else');
    await conn.query('UPDATE leave_requests SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_comment = ? WHERE id = ?', [decision, req.user.id, comment || null, l.id]);
    if (decision === 'Approved') {
      // Sync approved leave into attendance (one Leave row per working day), with audit trail
      for (const d of await leaveDates(l.start_date, l.end_date)) {
        if (Number(l.total_days) === 0.5) {
          await saveAttendance(conn, { employeeId: l.employee_id, date: d, status: 'Half Day', remarks: `Half-day leave #${l.id}`, source: 'HR', mode: 'upsert', action: 'LEAVE_SYNC', userId: req.user.id, ip: req.ip, note: `Approved leave #${l.id}` });
        } else {
          await saveAttendance(conn, { employeeId: l.employee_id, date: d, status: 'Leave', remarks: `Approved leave #${l.id}`, source: 'HR', mode: 'upsert', action: 'LEAVE_SYNC', userId: req.user.id, ip: req.ip, note: `Approved leave #${l.id}` });
        }
      }
    }
    await notify([await userIdForEmployee(l.employee_id, conn)], {
      title: `Leave ${decision.toLowerCase()}`,
      message: `Your leave from ${l.start_date} to ${l.end_date} was ${decision.toLowerCase()} by ${req.user.full_name}`,
      link: '/leave',
    }, conn);
  });
  res.json({ success: true, message: `Leave request ${decision.toLowerCase()}`, data: await queryOne(`${SELECT} WHERE l.id = ?`, [l.id]) });
}

export async function cancelLeave(req, res) {
  const l = await queryOne('SELECT * FROM leave_requests WHERE id = ?', [req.params.id]);
  if (!l) throw ApiError.notFound('Leave request not found');
  if (l.employee_id !== req.user.employee_id) throw ApiError.forbidden('You can only cancel your own requests');
  if (l.status !== 'Pending') throw ApiError.conflict('Only pending requests can be cancelled');
  await query(`UPDATE leave_requests SET status = 'Cancelled' WHERE id = ?`, [l.id]);
  res.json({ success: true, message: 'Leave request cancelled' });
}
