import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, queryOne, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { visibleEmployeeIds, scopeClause } from '../middleware/auth.js';
import { storeImage, removeImage } from '../config/cloudinary.js';
import { todayLocal } from '../utils/dates.js';

const optionalId = z.preprocess((v) => (v === '' || v === null || v === undefined ? null : Number(v)), z.number().int().positive().nullable());
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use date format YYYY-MM-DD');

export const employeeSchema = z.object({
  first_name: z.string().trim().min(2, 'First name must be at least 2 characters').max(60),
  last_name: z.string().trim().min(1, 'Last name is required').max(60),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  phone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number').optional().nullable().or(z.literal('')),
  gender: z.enum(['Male', 'Female', 'Other']).optional().nullable().or(z.literal('')),
  date_of_birth: dateStr.optional().nullable().or(z.literal('')),
  department_id: optionalId,
  designation_id: optionalId,
  reporting_manager_id: optionalId,
  shift_id: optionalId,
  office_location_id: optionalId.optional().default(null),
  joining_date: dateStr,
  employment_type: z.enum(['Full-time', 'Part-time', 'Contract', 'Intern']).default('Full-time'),
  status: z.enum(['Active', 'Probation', 'On Notice', 'Inactive']).default('Active'),
  work_location: z.string().trim().max(100).optional().nullable(),
  address: z.string().trim().max(255).optional().nullable(),
  profile_image_url: z.string().trim().url('Profile image must be a valid URL').max(500).optional().nullable().or(z.literal('')),
  role: z.enum(['admin', 'manager', 'employee']).default('employee'),
  password: z.string().min(8, 'Password must be at least 8 characters').optional().or(z.literal('')),
});

export const listSchema = z.object({
  search: z.string().trim().optional(),
  department_id: optionalId.optional(),
  designation_id: optionalId.optional(),
  status: z.string().optional(),
  sort: z.enum(['name', 'employee_code', 'joining_date', 'department', 'designation', 'status']).default('employee_code'),
  order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(10),
});

const SORT_COLUMNS = {
  name: 'e.first_name', employee_code: 'e.employee_code', joining_date: 'e.joining_date',
  department: 'd.name', designation: 'dg.title', status: 'e.status',
};

const BASE_SELECT = `
  SELECT e.id, e.employee_code, e.first_name, e.last_name, CONCAT(e.first_name, ' ', e.last_name) AS full_name,
         e.email, e.phone, e.gender, e.date_of_birth, e.department_id, d.name AS department_name,
         e.designation_id, dg.title AS designation_title, e.reporting_manager_id,
         CONCAT(m.first_name, ' ', m.last_name) AS manager_name, e.shift_id, s.name AS shift_name,
         e.office_location_id, o.name AS office_name,
         e.joining_date, e.employment_type, e.status, e.work_location, e.address, e.profile_image_url,
         e.created_at, e.updated_at, r.name AS role, u.is_active AS account_active
    FROM employees e
LEFT JOIN departments d ON d.id = e.department_id
LEFT JOIN designations dg ON dg.id = e.designation_id
LEFT JOIN employees m ON m.id = e.reporting_manager_id
LEFT JOIN shifts s ON s.id = e.shift_id
LEFT JOIN office_locations o ON o.id = e.office_location_id
LEFT JOIN users u ON u.employee_id = e.id
LEFT JOIN roles r ON r.id = u.role_id`;

const clean = (v) => (v === '' || v === undefined ? null : v);

export async function listEmployees(req, res) {
  const q = req.validatedQuery;
  const scope = scopeClause(await visibleEmployeeIds(req.user));
  const where = [scope.sql];
  const params = [...scope.params];
  if (q.search) {
    where.push(`(CONCAT(e.first_name, ' ', e.last_name) LIKE ? OR e.email LIKE ? OR e.employee_code LIKE ? OR e.phone LIKE ?)`);
    const like = `%${q.search}%`;
    params.push(like, like, like, like);
  }
  if (q.department_id) { where.push('e.department_id = ?'); params.push(q.department_id); }
  if (q.designation_id) { where.push('e.designation_id = ?'); params.push(q.designation_id); }
  if (q.status) { where.push('e.status = ?'); params.push(q.status); }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const [{ total }] = await query(
    `SELECT COUNT(*) AS total FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations dg ON dg.id = e.designation_id ${whereSql}`,
    params,
  );
  const rows = await query(
    `${BASE_SELECT} ${whereSql} ORDER BY ${SORT_COLUMNS[q.sort]} ${q.order === 'desc' ? 'DESC' : 'ASC'}, e.id ASC LIMIT ? OFFSET ?`,
    [...params, q.limit, (q.page - 1) * q.limit],
  );
  res.json({ success: true, data: rows, pagination: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) || 1 } });
}

export async function getEmployee(req, res) {
  const id = Number(req.params.id);
  const ids = await visibleEmployeeIds(req.user);
  if (ids !== 'all' && !ids.includes(id)) throw ApiError.forbidden('You can only view your own team');
  const emp = await queryOne(`${BASE_SELECT} WHERE e.id = ?`, [id]);
  if (!emp) throw ApiError.notFound('Employee not found');
  const [summary] = await query(
    `SELECT COUNT(*) AS total_days,
            SUM(status = 'Present') AS present, SUM(status = 'Late') AS late, SUM(status = 'Absent') AS absent,
            SUM(status = 'Half Day') AS half_day, SUM(status = 'Work From Home') AS wfh, SUM(status = 'Leave') AS on_leave,
            ROUND(AVG(NULLIF(work_minutes, 0)) / 60, 2) AS avg_hours
       FROM attendance WHERE employee_id = ? AND attendance_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`,
    [id],
  );
  const recent = await query(
    `SELECT id, attendance_date, status, check_in, check_out, work_minutes, is_flagged FROM attendance
      WHERE employee_id = ? ORDER BY attendance_date DESC LIMIT 10`,
    [id],
  );
  const reports = await query(`SELECT id, CONCAT(first_name, ' ', last_name) AS full_name, employee_code FROM employees WHERE reporting_manager_id = ?`, [id]);
  res.json({ success: true, data: { ...emp, attendance_summary: summary, recent_attendance: recent, direct_reports: reports } });
}

async function nextEmployeeCode(conn) {
  const [[row]] = await conn.query(`SELECT MAX(CAST(SUBSTRING(employee_code, 4) AS UNSIGNED)) AS n FROM employees WHERE employee_code LIKE 'PS-%'`);
  return `PS-${String((row.n || 0) + 1).padStart(4, '0')}`;
}

async function assertRefs(b, selfId = null) {
  if (b.designation_id && b.department_id) {
    const d = await queryOne('SELECT department_id FROM designations WHERE id = ?', [b.designation_id]);
    if (!d) throw ApiError.badRequest('Selected designation does not exist');
    if (d.department_id && d.department_id !== b.department_id) throw ApiError.badRequest('Designation does not belong to the selected department');
  }
  if (b.office_location_id) {
    const o = await queryOne('SELECT name FROM office_locations WHERE id = ?', [b.office_location_id]);
    if (!o) throw ApiError.badRequest('Selected office does not exist');
    b.work_location = o.name; // the office is the work location
  }
  if (b.reporting_manager_id) {
    if (selfId && b.reporting_manager_id === selfId) throw ApiError.badRequest('An employee cannot report to themselves');
    const m = await queryOne('SELECT id FROM employees WHERE id = ?', [b.reporting_manager_id]);
    if (!m) throw ApiError.badRequest('Selected reporting manager does not exist');
  }
}

export async function createEmployee(req, res) {
  const b = req.body;
  await assertRefs(b);
  const exists = await queryOne('SELECT id FROM users WHERE email = ? UNION SELECT id FROM employees WHERE email = ?', [b.email, b.email]);
  if (exists) throw ApiError.conflict('An employee or user with this email already exists');
  const result = await withTransaction(async (conn) => {
    const code = await nextEmployeeCode(conn);
    const [r] = await conn.query(
      `INSERT INTO employees (employee_code, first_name, last_name, email, phone, gender, date_of_birth, department_id, designation_id,
                              reporting_manager_id, shift_id, office_location_id, joining_date, employment_type, status, work_location, address, profile_image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, b.first_name, b.last_name, b.email, clean(b.phone), clean(b.gender), clean(b.date_of_birth), b.department_id, b.designation_id,
        b.reporting_manager_id, b.shift_id, b.office_location_id, b.joining_date, b.employment_type, b.status, clean(b.work_location), clean(b.address), clean(b.profile_image_url)],
    );
    const [[role]] = await conn.query('SELECT id FROM roles WHERE name = ?', [b.role]);
    const tempPassword = b.password || env.defaultEmployeePassword;
    await conn.query('INSERT INTO users (employee_id, email, password_hash, role_id) VALUES (?, ?, ?, ?)', [r.insertId, b.email, await bcrypt.hash(tempPassword, 10), role.id]);
    return { id: r.insertId, code, tempPassword };
  });
  const emp = await queryOne(`${BASE_SELECT} WHERE e.id = ?`, [result.id]);
  res.status(201).json({
    success: true,
    message: `Employee ${result.code} created. Login: ${b.email} / ${b.password ? '(password you set)' : result.tempPassword}`,
    data: emp,
  });
}

export async function updateEmployee(req, res) {
  const id = Number(req.params.id);
  const b = req.body;
  const current = await queryOne('SELECT id FROM employees WHERE id = ?', [id]);
  if (!current) throw ApiError.notFound('Employee not found');
  await assertRefs(b, id);
  const dup = await queryOne('SELECT id FROM employees WHERE email = ? AND id <> ?', [b.email, id]);
  if (dup) throw ApiError.conflict('Another employee already uses this email');
  const dupUser = await queryOne('SELECT id FROM users WHERE email = ? AND (employee_id IS NULL OR employee_id <> ?)', [b.email, id]);
  if (dupUser) throw ApiError.conflict('Another user account already uses this email');
  await withTransaction(async (conn) => {
    await conn.query(
      `UPDATE employees SET first_name=?, last_name=?, email=?, phone=?, gender=?, date_of_birth=?, department_id=?, designation_id=?,
              reporting_manager_id=?, shift_id=?, office_location_id=?, joining_date=?, employment_type=?, status=?, work_location=?, address=?,
              profile_image_url = COALESCE(?, profile_image_url)
        WHERE id = ?`,
      [b.first_name, b.last_name, b.email, clean(b.phone), clean(b.gender), clean(b.date_of_birth), b.department_id, b.designation_id,
        b.reporting_manager_id, b.shift_id, b.office_location_id, b.joining_date, b.employment_type, b.status, clean(b.work_location), clean(b.address),
        clean(b.profile_image_url), id],
    );
    const [[role]] = await conn.query('SELECT id FROM roles WHERE name = ?', [b.role]);
    await conn.query('UPDATE users SET email = ?, role_id = ?, is_active = ? WHERE employee_id = ?', [b.email, role.id, b.status === 'Inactive' ? 0 : 1, id]);
  });
  const emp = await queryOne(`${BASE_SELECT} WHERE e.id = ?`, [id]);
  res.json({ success: true, message: 'Employee updated successfully', data: emp });
}

export async function deleteEmployee(req, res) {
  const id = Number(req.params.id);
  if (req.user.employee_id === id) throw ApiError.badRequest('You cannot delete your own employee record');
  const emp = await queryOne('SELECT id, employee_code, profile_image_id FROM employees WHERE id = ?', [id]);
  if (!emp) throw ApiError.notFound('Employee not found');
  await withTransaction(async (conn) => {
    await conn.query('UPDATE employees SET reporting_manager_id = NULL WHERE reporting_manager_id = ?', [id]);
    await conn.query('UPDATE departments SET head_employee_id = NULL WHERE head_employee_id = ?', [id]);
    await conn.query('DELETE FROM employees WHERE id = ?', [id]);
  });
  await removeImage(emp.profile_image_id);
  res.json({ success: true, message: `Employee ${emp.employee_code} deleted` });
}

export async function uploadPhoto(req, res) {
  const id = Number(req.params.id);
  if (!req.file) throw ApiError.badRequest('Please choose an image to upload');
  const emp = await queryOne('SELECT profile_image_id FROM employees WHERE id = ?', [id]);
  if (!emp) throw ApiError.notFound('Employee not found');
  const img = await storeImage(req.file.buffer, req.file.mimetype, req);
  await query('UPDATE employees SET profile_image_url = ?, profile_image_id = ? WHERE id = ?', [img.url, img.id, id]);
  await removeImage(emp.profile_image_id);
  res.json({ success: true, message: 'Photo uploaded', data: { profile_image_url: img.url } });
}

/** Dropdown data for employee forms & filters. */
export async function employeeOptions(req, res) {
  const scope = scopeClause(await visibleEmployeeIds(req.user));
  const [departments, designations, managers, shifts, offices, employees] = await Promise.all([
    query('SELECT id, name, code FROM departments ORDER BY name'),
    query('SELECT id, title, department_id FROM designations ORDER BY title'),
    query(`SELECT e.id, CONCAT(e.first_name, ' ', e.last_name) AS full_name, e.employee_code
             FROM employees e JOIN users u ON u.employee_id = e.id JOIN roles r ON r.id = u.role_id
            WHERE r.name IN ('admin', 'manager') AND e.status <> 'Inactive' ORDER BY e.first_name`),
    query('SELECT id, name, start_time, end_time, is_default FROM shifts ORDER BY is_default DESC, name'),
    query('SELECT id, name FROM office_locations ORDER BY name'),
    query(`SELECT e.id, CONCAT(e.first_name, ' ', e.last_name) AS full_name, e.employee_code FROM employees e WHERE ${scope.sql} ORDER BY e.first_name`, scope.params),
  ]);
  res.json({ success: true, data: { departments, designations, managers, shifts, offices, employees } });
}

/** Org chart: every active employee with today's presence. */
export async function orgChart(req, res) {
  const rows = await query(
    `SELECT e.id, e.employee_code, CONCAT(e.first_name, ' ', e.last_name) AS full_name, dg.title AS designation_title, d.name AS department_name,
            e.reporting_manager_id, e.profile_image_url, o.name AS office_name, a.status AS att_status, a.check_in
       FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations dg ON dg.id = e.designation_id
  LEFT JOIN office_locations o ON o.id = e.office_location_id
  LEFT JOIN attendance a ON a.employee_id = e.id AND a.attendance_date = ?
      WHERE e.status <> 'Inactive'`,
    [todayLocal()],
  );
  const presenceOf = (s) => (!s ? 'not_in' : { Leave: 'leave', Absent: 'absent', 'Work From Home': 'wfh', Late: 'late' }[s] || 'in');
  res.json({ success: true, data: rows.map(({ att_status: st, ...r }) => ({ ...r, presence: presenceOf(st), check_in: r.check_in || null })) });
}
