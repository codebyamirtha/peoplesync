import { z } from 'zod';
import { query } from '../config/db.js';
import { visibleEmployeeIds, scopeClause } from '../middleware/auth.js';
import { todayLocal, addDays, startOfMonth, isoWeekday, eachDate } from '../utils/dates.js';
import { buildForecast } from '../shared/core.js';
import { sendExport } from '../utils/exporter.js';
import { ApiError } from '../utils/ApiError.js';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optInt = z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().positive().optional());
export const reportSchema = z.object({
  from: dateStr.optional(), to: dateStr.optional(), department_id: optInt, employee_id: optInt,
  type: z.enum(['daily', 'weekly', 'monthly', 'department', 'employee', 'late', 'leave', 'exceptions']).optional(),
  format: z.enum(['csv', 'xlsx']).optional(),
});

const n = (v) => Number(v || 0);
const pct = (a, c) => (n(c) ? Math.round((n(a) / n(c)) * 1000) / 10 : 0);
const ATTENDED = `SUM(a.status IN ('Present','Late','Work From Home')) + SUM(a.status = 'Half Day') * 0.5`;
const COUNTABLE = `SUM(a.status <> 'Leave')`;

async function context(req) {
  const q = req.validatedQuery;
  const to = q.to || todayLocal();
  const from = q.from || startOfMonth(to);
  if (from > to) throw ApiError.badRequest('"From" date must be before "To" date');
  const ids = await visibleEmployeeIds(req.user);
  const scope = scopeClause(ids, 'a.employee_id');
  const where = [scope.sql, 'a.attendance_date BETWEEN ? AND ?'];
  const params = [...scope.params, from, to];
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.employee_id) { where.push('a.employee_id = ?'); params.push(q.employee_id); }
  return { q, from, to, ids, whereSql: where.join(' AND '), params };
}

async function datasets(ctx) {
  const { whereSql, params, from, to, ids, q } = ctx;
  const J = 'FROM attendance a JOIN employees e ON e.id = a.employee_id LEFT JOIN departments d ON d.id = e.department_id';
  const lScope = scopeClause(ids, 'l.employee_id');
  const lWhere = [lScope.sql, 'l.start_date <= ? AND l.end_date >= ?'];
  const lParams = [...lScope.params, to, from];
  if (q.department_id) { lWhere.push('e.department_id = ?'); lParams.push(q.department_id); }
  if (q.employee_id) { lWhere.push('l.employee_id = ?'); lParams.push(q.employee_id); }
  const xScope = scopeClause(ids, 'x.employee_id');
  const xWhere = [xScope.sql, 'x.exception_date BETWEEN ? AND ?'];
  const xParams = [...xScope.params, from, to];
  if (q.department_id) { xWhere.push('e.department_id = ?'); xParams.push(q.department_id); }
  if (q.employee_id) { xWhere.push('x.employee_id = ?'); xParams.push(q.employee_id); }

  const [[summary], daily, weekly, monthly, department, employee, late, leaveByType, leaveByStatus, exceptions] = await Promise.all([
    query(`SELECT COUNT(*) AS records, ${ATTENDED} AS attended, ${COUNTABLE} AS countable, SUM(a.status='Present') AS present, SUM(a.status='Late') AS late,
                  SUM(a.status='Absent') AS absent, SUM(a.status='Half Day') AS half_day, SUM(a.status='Work From Home') AS wfh, SUM(a.status='Leave') AS on_leave,
                  ROUND(SUM(a.work_minutes)/60,1) AS total_hours, ROUND(AVG(NULLIF(a.work_minutes,0))/60,2) AS avg_hours, COUNT(DISTINCT a.employee_id) AS employees
             ${J} WHERE ${whereSql}`, params),
    query(`SELECT a.attendance_date AS period, ${ATTENDED} AS attended, ${COUNTABLE} AS countable, SUM(a.status='Present') AS present, SUM(a.status='Late') AS late,
                  SUM(a.status='Absent') AS absent, SUM(a.status='Half Day') AS half_day, SUM(a.status='Work From Home') AS wfh, SUM(a.status='Leave') AS on_leave
             ${J} WHERE ${whereSql} GROUP BY a.attendance_date ORDER BY a.attendance_date`, params),
    query(`SELECT MIN(a.attendance_date) AS week_start, YEARWEEK(a.attendance_date, 3) AS yw, ${ATTENDED} AS attended, ${COUNTABLE} AS countable,
                  SUM(a.status='Late') AS late, SUM(a.status='Absent') AS absent, SUM(a.status='Leave') AS on_leave, ROUND(AVG(NULLIF(a.work_minutes,0))/60,2) AS avg_hours
             ${J} WHERE ${whereSql} GROUP BY YEARWEEK(a.attendance_date, 3) ORDER BY yw`, params),
    query(`SELECT DATE_FORMAT(a.attendance_date,'%Y-%m') AS period, ${ATTENDED} AS attended, ${COUNTABLE} AS countable,
                  SUM(a.status='Late') AS late, SUM(a.status='Absent') AS absent, SUM(a.status='Leave') AS on_leave, ROUND(AVG(NULLIF(a.work_minutes,0))/60,2) AS avg_hours
             ${J} WHERE ${whereSql} GROUP BY DATE_FORMAT(a.attendance_date,'%Y-%m') ORDER BY period`, params),
    query(`SELECT COALESCE(d.name,'Unassigned') AS department, COUNT(DISTINCT a.employee_id) AS employees, ${ATTENDED} AS attended, ${COUNTABLE} AS countable,
                  SUM(a.status='Late') AS late, SUM(a.status='Absent') AS absent, SUM(a.status='Leave') AS on_leave, ROUND(AVG(NULLIF(a.work_minutes,0))/60,2) AS avg_hours
             ${J} WHERE ${whereSql} GROUP BY d.name ORDER BY department`, params),
    query(`SELECT a.employee_id, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, COALESCE(d.name,'Unassigned') AS department,
                  COUNT(*) AS days, SUM(a.status='Present') AS present, SUM(a.status='Late') AS late, SUM(a.status='Absent') AS absent,
                  SUM(a.status='Half Day') AS half_day, SUM(a.status='Work From Home') AS wfh, SUM(a.status='Leave') AS on_leave,
                  ${ATTENDED} AS attended, ${COUNTABLE} AS countable, ROUND(SUM(a.work_minutes)/60,1) AS total_hours, ROUND(AVG(NULLIF(a.work_minutes,0))/60,2) AS avg_hours,
                  SUM(a.is_flagged) AS flagged
             ${J} WHERE ${whereSql} GROUP BY a.employee_id, e.employee_code, e.first_name, e.last_name, d.name ORDER BY full_name`, params),
    query(`SELECT a.attendance_date, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, COALESCE(d.name,'Unassigned') AS department,
                  s.name AS shift_name, s.start_time AS shift_start, a.check_in,
                  GREATEST(TIMESTAMPDIFF(MINUTE, CONCAT(a.attendance_date,' ',s.start_time), CONCAT(a.attendance_date,' ',a.check_in)), 0) AS minutes_late
             ${J} LEFT JOIN shifts s ON s.id = a.shift_id WHERE ${whereSql} AND a.status = 'Late' ORDER BY a.attendance_date DESC, minutes_late DESC LIMIT 500`, params),
    query(`SELECT lt.name AS leave_type, COUNT(*) AS requests, COALESCE(SUM(CASE WHEN l.status='Approved' THEN l.total_days END),0) AS approved_days
             FROM leave_requests l JOIN leave_types lt ON lt.id = l.leave_type_id JOIN employees e ON e.id = l.employee_id
            WHERE ${lWhere.join(' AND ')} GROUP BY lt.name ORDER BY lt.name`, lParams),
    query(`SELECT l.status, COUNT(*) AS count FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE ${lWhere.join(' AND ')} GROUP BY l.status`, lParams),
    query(`SELECT x.type, COUNT(*) AS total, SUM(x.status='Open') AS open, SUM(x.status='Resolved') AS resolved, SUM(x.status='Dismissed') AS dismissed
             FROM attendance_exceptions x JOIN employees e ON e.id = x.employee_id WHERE ${xWhere.join(' AND ')} GROUP BY x.type`, xParams),
  ]);
  const withPct = (r) => ({ ...r, attendance_percentage: pct(r.attended, r.countable) });
  return {
    range: { from, to },
    summary: { ...summary, attendance_percentage: pct(summary.attended, summary.countable) },
    daily: daily.map(withPct),
    weekly: weekly.map((w) => ({ ...withPct(w), period: w.week_start })),
    monthly: monthly.map(withPct),
    department: department.map(withPct),
    employee: employee.map(withPct),
    late,
    leave: { by_type: leaveByType, by_status: leaveByStatus },
    exceptions,
  };
}

export async function report(req, res) {
  const ctx = await context(req);
  res.json({ success: true, data: await datasets(ctx) });
}

export async function exportReport(req, res) {
  const ctx = await context(req);
  const type = ctx.q.type || 'employee';
  const d = await datasets(ctx);
  const P = { header: 'Attendance %', key: 'attendance_percentage', width: 13 };
  const defs = {
    daily: { rows: d.daily, columns: [{ header: 'Date', key: 'period' }, { header: 'Present', key: 'present' }, { header: 'Late', key: 'late' }, { header: 'WFH', key: 'wfh' }, { header: 'Half Day', key: 'half_day' }, { header: 'Absent', key: 'absent' }, { header: 'Leave', key: 'on_leave' }, P] },
    weekly: { rows: d.weekly, columns: [{ header: 'Week Starting', key: 'period' }, { header: 'Late', key: 'late' }, { header: 'Absent', key: 'absent' }, { header: 'Leave', key: 'on_leave' }, { header: 'Avg Hours', key: 'avg_hours' }, P] },
    monthly: { rows: d.monthly, columns: [{ header: 'Month', key: 'period' }, { header: 'Late', key: 'late' }, { header: 'Absent', key: 'absent' }, { header: 'Leave', key: 'on_leave' }, { header: 'Avg Hours', key: 'avg_hours' }, P] },
    department: { rows: d.department, columns: [{ header: 'Department', key: 'department', width: 24 }, { header: 'Employees', key: 'employees' }, { header: 'Late', key: 'late' }, { header: 'Absent', key: 'absent' }, { header: 'Leave', key: 'on_leave' }, { header: 'Avg Hours', key: 'avg_hours' }, P] },
    employee: { rows: d.employee, columns: [{ header: 'Employee ID', key: 'employee_code' }, { header: 'Name', key: 'full_name', width: 24 }, { header: 'Department', key: 'department', width: 20 }, { header: 'Days', key: 'days' }, { header: 'Present', key: 'present' }, { header: 'Late', key: 'late' }, { header: 'Absent', key: 'absent' }, { header: 'Half Day', key: 'half_day' }, { header: 'WFH', key: 'wfh' }, { header: 'Leave', key: 'on_leave' }, { header: 'Total Hours', key: 'total_hours' }, { header: 'Avg Hours', key: 'avg_hours' }, P] },
    late: { rows: d.late, columns: [{ header: 'Date', key: 'attendance_date' }, { header: 'Employee ID', key: 'employee_code' }, { header: 'Name', key: 'full_name', width: 24 }, { header: 'Department', key: 'department', width: 20 }, { header: 'Shift', key: 'shift_name' }, { header: 'Shift Start', key: 'shift_start' }, { header: 'Check In', key: 'check_in' }, { header: 'Minutes Late', key: 'minutes_late' }] },
    leave: { rows: d.leave.by_type, columns: [{ header: 'Leave Type', key: 'leave_type', width: 22 }, { header: 'Requests', key: 'requests' }, { header: 'Approved Days', key: 'approved_days' }] },
    exceptions: { rows: d.exceptions, columns: [{ header: 'Exception Type', key: 'type', width: 22 }, { header: 'Total', key: 'total' }, { header: 'Open', key: 'open' }, { header: 'Resolved', key: 'resolved' }, { header: 'Dismissed', key: 'dismissed' }] },
  };
  const def = defs[type];
  await sendExport(res, { format: ctx.q.format || 'csv', filename: `peoplesync-${type}-report-${ctx.from}-to-${ctx.to}`, sheetName: `${type} report`, ...def });
}

export { addDays };

/** ---------- Absence forecast: next working days, from 12 weeks of history ---------- */
export const forecastSchema = z.object({ department_id: optInt, days: z.coerce.number().int().min(1).max(30).default(10) });

export async function forecast(req, res) {
  const q = req.validatedQuery;
  const today = todayLocal();
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'e.id');
  const empWhere = [scope.sql, "e.status <> 'Inactive'"];
  const empParams = [...scope.params];
  if (q.department_id) { empWhere.push('e.department_id = ?'); empParams.push(q.department_id); }
  const emps = await query(
    `SELECT e.id, COALESCE(d.name, 'Unassigned') AS dept FROM employees e LEFT JOIN departments d ON d.id = e.department_id WHERE ${empWhere.join(' AND ')}`,
    empParams,
  );
  const deptOf = new Map(emps.map((e) => [e.id, e.dept]));
  const ids = emps.map((e) => e.id);
  const [records, leaves, holidayRows, [settings]] = await Promise.all([
    ids.length ? query('SELECT attendance_date, employee_id, status FROM attendance WHERE employee_id IN (?) AND attendance_date >= ? AND attendance_date < ?', [ids, addDays(today, -84), today]) : [],
    ids.length ? query(`SELECT employee_id, start_date, end_date FROM leave_requests WHERE status = 'Approved' AND employee_id IN (?) AND end_date > ?`, [ids, today]) : [],
    query(`SELECT event_date, title FROM events WHERE event_type = 'Holiday'`),
    query('SELECT working_days FROM company_settings WHERE id = 1'),
  ]);
  const headcount = {};
  emps.forEach((e) => { headcount[e.dept] = (headcount[e.dept] || 0) + 1; });
  const approvedLeave = {};
  leaves.forEach((l) => eachDate(l.start_date, l.end_date).forEach((d) => { (approvedLeave[d] ||= []).push({ employee_id: l.employee_id, dept: deptOf.get(l.employee_id) }); }));
  const data = buildForecast({
    today,
    records: records.map((r) => ({ date: r.attendance_date, employee_id: r.employee_id, status: r.status, dept: deptOf.get(r.employee_id) })),
    headcount, totalHeadcount: emps.length, approvedLeave,
    holidays: Object.fromEntries(holidayRows.map((h) => [h.event_date, h.title])),
    workingDays: String(settings?.working_days || '1,2,3,4,5').split(',').map(Number),
    isoWeekday, addDays, days: q.days,
  });
  res.json({ success: true, data });
}
