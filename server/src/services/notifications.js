import { query } from '../config/db.js';

/** Insert one notification per user id (deduplicated, falsy ids ignored). */
export async function notify(userIds, { title, message, link = null }, conn = null) {
  const ids = [...new Set(userIds.filter(Boolean).map(Number))];
  if (!ids.length) return;
  const rows = ids.map((id) => [id, title, message, link]);
  const sql = 'INSERT INTO notifications (user_id, title, message, link) VALUES ?';
  if (conn) await conn.query(sql, [rows]);
  else await query(sql, [rows]);
}

/** User ids that should review requests from `employeeId`: their manager + all admins. */
export async function approverUserIds(employeeId, excludeUserId = null, conn = null) {
  const sql = `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
                WHERE u.is_active = 1 AND (r.name = 'admin'
                   OR u.employee_id = (SELECT reporting_manager_id FROM employees WHERE id = ?))`;
  const rows = conn ? (await conn.query(sql, [employeeId]))[0] : await query(sql, [employeeId]);
  return rows.map((r) => r.id).filter((id) => id !== excludeUserId);
}

export async function userIdForEmployee(employeeId, conn = null) {
  const sql = 'SELECT id FROM users WHERE employee_id = ?';
  const rows = conn ? (await conn.query(sql, [employeeId]))[0] : await query(sql, [employeeId]);
  return rows[0]?.id || null;
}
