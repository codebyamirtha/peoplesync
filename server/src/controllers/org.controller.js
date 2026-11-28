import { z } from 'zod';
import { query, queryOne, withTransaction } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { normTime, timeToMinutes, todayLocal } from '../utils/dates.js';

const optId = z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().positive().nullable());
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use time format HH:MM');

/* ---------------- Departments ---------------- */
export const departmentSchema = z.object({
  name: z.string().trim().min(2, 'Department name is required').max(100),
  code: z.string().trim().toUpperCase().min(2, 'Code must be 2–12 characters').max(12).regex(/^[A-Z0-9-]+$/, 'Code may contain letters, numbers and dashes only'),
  description: z.string().trim().max(255).optional().nullable(),
  head_employee_id: optId.optional(),
});

export async function listDepartments(req, res) {
  const rows = await query(
    `SELECT d.*, CONCAT(h.first_name,' ',h.last_name) AS head_name, h.profile_image_url AS head_image,
            (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id AND e.status <> 'Inactive') AS employee_count,
            (SELECT COUNT(*) FROM designations g WHERE g.department_id = d.id) AS designation_count
       FROM departments d LEFT JOIN employees h ON h.id = d.head_employee_id ORDER BY d.name`,
  );
  res.json({ success: true, data: rows });
}

export async function createDepartment(req, res) {
  const b = req.body;
  const r = await query('INSERT INTO departments (name, code, description, head_employee_id) VALUES (?, ?, ?, ?)', [b.name, b.code, b.description || null, b.head_employee_id || null]);
  res.status(201).json({ success: true, message: 'Department created', data: await queryOne('SELECT * FROM departments WHERE id = ?', [r.insertId]) });
}

export async function updateDepartment(req, res) {
  const b = req.body;
  const r = await query('UPDATE departments SET name = ?, code = ?, description = ?, head_employee_id = ? WHERE id = ?', [b.name, b.code, b.description || null, b.head_employee_id || null, req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Department not found');
  res.json({ success: true, message: 'Department updated' });
}

export async function deleteDepartment(req, res) {
  const [{ c }] = await query(`SELECT COUNT(*) AS c FROM employees WHERE department_id = ?`, [req.params.id]);
  if (c) throw ApiError.conflict(`Cannot delete — ${c} employee(s) still belong to this department. Reassign them first.`);
  const r = await query('DELETE FROM departments WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Department not found');
  res.json({ success: true, message: 'Department deleted' });
}

/* ---------------- Designations ---------------- */
export const designationSchema = z.object({
  title: z.string().trim().min(2, 'Designation title is required').max(100),
  department_id: optId,
  level: z.coerce.number().int().min(1).max(6).default(1),
});

export async function listDesignations(req, res) {
  const rows = await query(
    `SELECT g.*, d.name AS department_name, (SELECT COUNT(*) FROM employees e WHERE e.designation_id = g.id) AS employee_count
       FROM designations g LEFT JOIN departments d ON d.id = g.department_id ORDER BY d.name, g.level DESC, g.title`,
  );
  res.json({ success: true, data: rows });
}
export async function createDesignation(req, res) {
  const b = req.body;
  const r = await query('INSERT INTO designations (title, department_id, level) VALUES (?, ?, ?)', [b.title, b.department_id, b.level]);
  res.status(201).json({ success: true, message: 'Designation created', data: { id: r.insertId, ...b } });
}
export async function updateDesignation(req, res) {
  const b = req.body;
  const r = await query('UPDATE designations SET title = ?, department_id = ?, level = ? WHERE id = ?', [b.title, b.department_id, b.level, req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Designation not found');
  res.json({ success: true, message: 'Designation updated' });
}
export async function deleteDesignation(req, res) {
  const [{ c }] = await query('SELECT COUNT(*) AS c FROM employees WHERE designation_id = ?', [req.params.id]);
  if (c) throw ApiError.conflict(`Cannot delete — ${c} employee(s) hold this designation`);
  const r = await query('DELETE FROM designations WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Designation not found');
  res.json({ success: true, message: 'Designation deleted' });
}

/* ---------------- Shifts (AttendSure) ---------------- */
export const shiftSchema = z.object({
  name: z.string().trim().min(2, 'Shift name is required').max(60),
  start_time: timeStr,
  end_time: timeStr,
  late_grace_minutes: z.coerce.number().int().min(0).max(120),
  early_exit_grace_minutes: z.coerce.number().int().min(0).max(120),
  half_day_minutes: z.coerce.number().int().min(60).max(720),
  is_default: z.boolean().optional().default(false),
}).refine((v) => timeToMinutes(v.end_time) > timeToMinutes(v.start_time), { message: 'Shift end must be after shift start', path: ['end_time'] });

export async function listShifts(req, res) {
  const rows = await query(`SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.shift_id = s.id) AS employee_count FROM shifts s ORDER BY s.is_default DESC, s.start_time`);
  res.json({ success: true, data: rows });
}
async function saveShift(id, b) {
  if (b.is_default) await query('UPDATE shifts SET is_default = 0');
  const vals = [b.name, normTime(b.start_time), normTime(b.end_time), b.late_grace_minutes, b.early_exit_grace_minutes, b.half_day_minutes, b.is_default ? 1 : 0];
  if (id) {
    const r = await query('UPDATE shifts SET name=?, start_time=?, end_time=?, late_grace_minutes=?, early_exit_grace_minutes=?, half_day_minutes=?, is_default=? WHERE id = ?', [...vals, id]);
    if (!r.affectedRows) throw ApiError.notFound('Shift not found');
    return id;
  }
  const r = await query('INSERT INTO shifts (name, start_time, end_time, late_grace_minutes, early_exit_grace_minutes, half_day_minutes, is_default) VALUES (?,?,?,?,?,?,?)', vals);
  return r.insertId;
}
export async function createShift(req, res) {
  const id = await saveShift(null, req.body);
  res.status(201).json({ success: true, message: 'Shift created', data: await queryOne('SELECT * FROM shifts WHERE id = ?', [id]) });
}
export async function updateShift(req, res) {
  await saveShift(Number(req.params.id), req.body);
  const [{ c }] = await query('SELECT COUNT(*) AS c FROM shifts WHERE is_default = 1');
  if (!c) await query('UPDATE shifts SET is_default = 1 WHERE id = ?', [req.params.id]);
  res.json({ success: true, message: 'Shift updated — new rules apply to future check-ins' });
}
export async function deleteShift(req, res) {
  const s = await queryOne('SELECT * FROM shifts WHERE id = ?', [req.params.id]);
  if (!s) throw ApiError.notFound('Shift not found');
  if (s.is_default) throw ApiError.conflict('The default shift cannot be deleted. Set another shift as default first.');
  await query('UPDATE employees SET shift_id = NULL WHERE shift_id = ?', [s.id]);
  await query('DELETE FROM shifts WHERE id = ?', [s.id]);
  res.json({ success: true, message: 'Shift deleted — affected employees moved to the default shift' });
}

/* ---------------- Events ---------------- */
export const eventSchema = z.object({
  title: z.string().trim().min(3, 'Event title is required').max(150),
  event_type: z.enum(['Holiday', 'Meeting', 'Training', 'Celebration', 'Other']),
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use date format YYYY-MM-DD'),
  description: z.string().trim().max(255).optional().nullable(),
});
export async function listEvents(req, res) {
  res.json({ success: true, data: await query(`SELECT * FROM events WHERE event_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY) ORDER BY event_date`) });
}
export async function createEvent(req, res) {
  const b = req.body;
  const r = await query('INSERT INTO events (title, event_type, event_date, description, created_by) VALUES (?,?,?,?,?)', [b.title, b.event_type, b.event_date, b.description || null, req.user.id]);
  res.status(201).json({ success: true, message: 'Event created', data: { id: r.insertId, ...b } });
}
export async function updateEvent(req, res) {
  const b = req.body;
  const r = await query('UPDATE events SET title=?, event_type=?, event_date=?, description=? WHERE id=?', [b.title, b.event_type, b.event_date, b.description || null, req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Event not found');
  res.json({ success: true, message: 'Event updated' });
}
export async function deleteEvent(req, res) {
  const r = await query('DELETE FROM events WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Event not found');
  res.json({ success: true, message: 'Event deleted' });
}

/** ---------- Office locations (geofence) ---------- */
export const officeSchema = z.object({
  name: z.string().trim().min(2, 'Office name is required').max(100),
  address: z.string().trim().max(255).optional().nullable().or(z.literal('').transform(() => null)),
  latitude: z.coerce.number({ message: 'Latitude must be between -90 and 90' }).min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
  longitude: z.coerce.number({ message: 'Longitude must be between -180 and 180' }).min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180'),
  radius_m: z.coerce.number().min(50, 'Radius must be between 50 m and 2000 m').max(2000, 'Radius must be between 50 m and 2000 m'),
  outside_policy: z.enum(['allow_wfh', 'block', 'flag'], { message: 'Choose what happens outside the zone' }),
  is_active: z.boolean().optional().default(true),
});

const OFFICE_SELECT = `
  SELECT o.*, COUNT(DISTINCT e.id) AS employee_count,
         COUNT(DISTINCT CASE WHEN a.geo_status = 'Inside' THEN a.id END) AS inside_today,
         COUNT(DISTINCT CASE WHEN a.geo_status IN ('Outside','Off-site') THEN a.id END) AS outside_today
    FROM office_locations o
LEFT JOIN employees e ON e.office_location_id = o.id
LEFT JOIN attendance a ON a.employee_id = e.id AND a.attendance_date = ?`;
const officeById = async (id) => queryOne(`${OFFICE_SELECT} WHERE o.id = ? GROUP BY o.id`, [todayLocal(), id]);
const officeRow = (b) => [b.name, b.address ?? null, +b.latitude.toFixed(6), +b.longitude.toFixed(6), Math.round(b.radius_m), b.outside_policy, b.is_active === false ? 0 : 1];

export async function listOffices(req, res) {
  res.json({ success: true, data: await query(`${OFFICE_SELECT} GROUP BY o.id ORDER BY o.name`, [todayLocal()]) });
}

export async function createOffice(req, res) {
  const dup = await queryOne('SELECT id FROM office_locations WHERE LOWER(name) = LOWER(?)', [req.body.name]);
  if (dup) throw ApiError.conflict('An office with this name already exists');
  const r = await query(
    'INSERT INTO office_locations (name, address, latitude, longitude, radius_m, outside_policy, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
    officeRow(req.body),
  );
  res.status(201).json({ success: true, message: 'Office created', data: await officeById(r.insertId) });
}

export async function updateOffice(req, res) {
  const id = Number(req.params.id);
  if (!(await queryOne('SELECT id FROM office_locations WHERE id = ?', [id]))) throw ApiError.notFound('Office not found');
  const dup = await queryOne('SELECT id FROM office_locations WHERE LOWER(name) = LOWER(?) AND id <> ?', [req.body.name, id]);
  if (dup) throw ApiError.conflict('An office with this name already exists');
  await withTransaction(async (conn) => {
    await conn.query('UPDATE office_locations SET name = ?, address = ?, latitude = ?, longitude = ?, radius_m = ?, outside_policy = ?, is_active = ? WHERE id = ?',
      [...officeRow(req.body), id]);
    await conn.query('UPDATE employees SET work_location = ? WHERE office_location_id = ?', [req.body.name, id]);
  });
  res.json({ success: true, message: 'Office saved. New check-ins use the updated zone.', data: await officeById(id) });
}

export async function deleteOffice(req, res) {
  const id = Number(req.params.id);
  if (!(await queryOne('SELECT id FROM office_locations WHERE id = ?', [id]))) throw ApiError.notFound('Office not found');
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM employees WHERE office_location_id = ?', [id]);
  if (n) throw ApiError.conflict(`Cannot delete. ${n} employee(s) are assigned to this office. Reassign them first.`);
  await query('DELETE FROM office_locations WHERE id = ?', [id]);
  res.json({ success: true, message: 'Office deleted' });
}
