import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, queryOne } from '../config/db.js';
import { signToken, loadAuthUser } from '../middleware/auth.js';
import { ApiError } from '../utils/ApiError.js';
import { storeImage, removeImage } from '../config/cloudinary.js';

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const passwordSchema = z.object({
  current_password: z.string().min(1, 'Current password is required'),
  new_password: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .regex(/[A-Z]/, 'New password needs an uppercase letter')
    .regex(/[a-z]/, 'New password needs a lowercase letter')
    .regex(/[0-9]/, 'New password needs a number'),
});

export const profileSchema = z.object({
  phone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number').optional().or(z.literal('')),
  address: z.string().trim().max(255).optional().or(z.literal('')),
});

const publicUser = (u) => ({
  id: u.id, email: u.email, role: u.role, role_name: u.role_name, permissions: u.permissions,
  employee_id: u.employee_id, employee_code: u.employee_code, full_name: u.full_name,
  first_name: u.first_name, last_name: u.last_name, designation: u.designation,
  department_name: u.department_name, profile_image_url: u.profile_image_url,
});

export async function login(req, res) {
  const { email, password } = req.body;
  const row = await queryOne('SELECT id, password_hash, is_active FROM users WHERE email = ?', [email]);
  // Same message for unknown email and wrong password to avoid user enumeration
  if (!row || !(await bcrypt.compare(password, row.password_hash))) throw ApiError.unauthorized('Invalid email or password');
  if (!row.is_active) throw ApiError.forbidden('Your account has been deactivated. Contact HR.');
  await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [row.id]);
  const user = await loadAuthUser(row.id);
  res.json({ success: true, token: signToken(user), user: publicUser(user) });
}

export async function me(req, res) {
  res.json({ success: true, user: publicUser(req.user) });
}

export async function logout(req, res) {
  // JWTs are stateless; the client discards the token. Endpoint kept for audit/extension.
  res.json({ success: true, message: 'Signed out successfully' });
}

export async function changePassword(req, res) {
  const row = await queryOne('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(req.body.current_password, row.password_hash))) throw ApiError.badRequest('Current password is incorrect');
  if (req.body.current_password === req.body.new_password) throw ApiError.badRequest('New password must be different from the current password');
  const hash = await bcrypt.hash(req.body.new_password, 10);
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
  res.json({ success: true, message: 'Password updated successfully' });
}

export async function myProfile(req, res) {
  if (!req.user.employee_id) return res.json({ success: true, data: { ...publicUser(req.user) } });
  const data = await queryOne(
    `SELECT e.*, d.name AS department_name, dg.title AS designation_title, s.name AS shift_name,
            s.start_time AS shift_start, s.end_time AS shift_end,
            CONCAT(m.first_name, ' ', m.last_name) AS manager_name
       FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations dg ON dg.id = e.designation_id
  LEFT JOIN shifts s ON s.id = e.shift_id
  LEFT JOIN employees m ON m.id = e.reporting_manager_id
      WHERE e.id = ?`,
    [req.user.employee_id],
  );
  res.json({ success: true, data: { ...data, role_name: req.user.role_name, user_email: req.user.email } });
}

export async function updateMyProfile(req, res) {
  if (!req.user.employee_id) throw ApiError.badRequest('This account has no employee profile');
  const { phone, address } = req.body;
  await query('UPDATE employees SET phone = COALESCE(?, phone), address = COALESCE(?, address) WHERE id = ?', [phone ?? null, address ?? null, req.user.employee_id]);
  res.json({ success: true, message: 'Profile updated' });
}

export async function updateMyPhoto(req, res) {
  if (!req.user.employee_id) throw ApiError.badRequest('This account has no employee profile');
  if (!req.file) throw ApiError.badRequest('Please choose an image to upload');
  const prev = await queryOne('SELECT profile_image_id FROM employees WHERE id = ?', [req.user.employee_id]);
  const img = await storeImage(req.file.buffer, req.file.mimetype, req);
  await query('UPDATE employees SET profile_image_url = ?, profile_image_id = ? WHERE id = ?', [img.url, img.id, req.user.employee_id]);
  await removeImage(prev?.profile_image_id);
  res.json({ success: true, message: 'Profile photo updated', data: { profile_image_url: img.url } });
}
