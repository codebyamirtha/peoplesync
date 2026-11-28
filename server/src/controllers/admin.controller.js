import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { z } from 'zod';
import { query, queryOne, withTransaction } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

/* ---------------- Company settings ---------------- */
export const settingsSchema = z.object({
  company_name: z.string().trim().min(2, 'Company name is required').max(150),
  legal_name: z.string().trim().max(200).optional().nullable(),
  email: z.string().trim().email('Enter a valid email').optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(30).optional().nullable(),
  website: z.string().trim().max(150).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  timezone: z.string().trim().max(60).default('Asia/Kolkata'),
  working_days: z.array(z.coerce.number().int().min(1).max(7)).min(1, 'Select at least one working day'),
});

export async function getSettings(req, res) {
  const s = await queryOne('SELECT * FROM company_settings WHERE id = 1');
  res.json({ success: true, data: { ...s, working_days: (s?.working_days || '1,2,3,4,5').split(',').map(Number) } });
}
export async function updateSettings(req, res) {
  const b = req.body;
  await query(
    `INSERT INTO company_settings (id, company_name, legal_name, email, phone, website, address, timezone, working_days) VALUES (1,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE company_name=VALUES(company_name), legal_name=VALUES(legal_name), email=VALUES(email), phone=VALUES(phone),
       website=VALUES(website), address=VALUES(address), timezone=VALUES(timezone), working_days=VALUES(working_days)`,
    [b.company_name, b.legal_name || null, b.email || null, b.phone || null, b.website || null, b.address || null, b.timezone, [...new Set(b.working_days)].sort().join(',')],
  );
  res.json({ success: true, message: 'Company settings saved' });
}

/* ---------------- Users ---------------- */
export const userUpdateSchema = z.object({
  role: z.enum(['admin', 'manager', 'employee']).optional(),
  is_active: z.boolean().optional(),
});

export async function listUsers(req, res) {
  const rows = await query(
    `SELECT u.id, u.email, u.is_active, u.last_login_at, u.created_at, r.name AS role, r.display_name AS role_name,
            e.id AS employee_id, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.profile_image_url, d.name AS department_name
       FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN employees e ON e.id = u.employee_id LEFT JOIN departments d ON d.id = e.department_id
   ORDER BY FIELD(r.name,'admin','manager','employee'), e.first_name`,
  );
  res.json({ success: true, data: rows });
}

export async function updateUser(req, res) {
  const id = Number(req.params.id);
  if (id === req.user.id) throw ApiError.badRequest('You cannot change your own role or status');
  const u = await queryOne('SELECT id FROM users WHERE id = ?', [id]);
  if (!u) throw ApiError.notFound('User not found');
  if (req.body.role) {
    const role = await queryOne('SELECT id FROM roles WHERE name = ?', [req.body.role]);
    await query('UPDATE users SET role_id = ? WHERE id = ?', [role.id, id]);
  }
  if (typeof req.body.is_active === 'boolean') await query('UPDATE users SET is_active = ? WHERE id = ?', [req.body.is_active ? 1 : 0, id]);
  res.json({ success: true, message: 'User updated' });
}

export async function resetPassword(req, res) {
  const u = await queryOne('SELECT id, email FROM users WHERE id = ?', [req.params.id]);
  if (!u) throw ApiError.notFound('User not found');
  const temp = `Ps@${crypto.randomInt(100000, 999999)}`;
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(temp, 10), u.id]);
  res.json({ success: true, message: `Temporary password for ${u.email}: ${temp}`, data: { temporary_password: temp } });
}

/* ---------------- Roles & permissions ---------------- */
export const rolePermSchema = z.object({ permissions: z.array(z.string().min(1)).max(100) });

export async function listRoles(req, res) {
  const [roles, perms, links, counts] = await Promise.all([
    query('SELECT * FROM roles ORDER BY id'),
    query('SELECT * FROM permissions ORDER BY module, id'),
    query('SELECT rp.role_id, p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id'),
    query('SELECT role_id, COUNT(*) AS users FROM users GROUP BY role_id'),
  ]);
  const data = roles.map((r) => ({
    ...r,
    users: Number(counts.find((c) => c.role_id === r.id)?.users || 0),
    permissions: links.filter((l) => l.role_id === r.id).map((l) => l.code),
  }));
  res.json({ success: true, data: { roles: data, permissions: perms } });
}

export async function updateRolePermissions(req, res) {
  const role = await queryOne('SELECT * FROM roles WHERE id = ?', [req.params.id]);
  if (!role) throw ApiError.notFound('Role not found');
  if (role.name === 'admin') throw ApiError.badRequest('The HR Admin role always has full access and cannot be edited');
  const perms = req.body.permissions.length ? await query('SELECT id, code FROM permissions WHERE code IN (?)', [req.body.permissions]) : [];
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM role_permissions WHERE role_id = ?', [role.id]);
    if (perms.length) await conn.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ?', [perms.map((p) => [role.id, p.id])]);
  });
  res.json({ success: true, message: `Permissions updated for ${role.display_name}` });
}

/* ---------------- Notifications & search ---------------- */
export async function listNotifications(req, res) {
  const rows = await query('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30', [req.user.id]);
  const [{ unread }] = await query('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id]);
  res.json({ success: true, data: rows, unread: Number(unread) });
}
export async function markNotificationRead(req, res) {
  await query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  res.json({ success: true });
}
export async function markAllRead(req, res) {
  await query('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user.id]);
  res.json({ success: true, message: 'All notifications marked as read' });
}
