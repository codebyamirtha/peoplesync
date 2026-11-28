import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query, queryOne } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwt.secret, { expiresIn: env.jwt.expiresIn });
}

/** Load full auth context (user, role, permissions, employee) for a user id. */
export async function loadAuthUser(userId) {
  const user = await queryOne(
    `SELECT u.id, u.email, u.is_active, u.employee_id, r.id AS role_id, r.name AS role, r.display_name AS role_name,
            e.first_name, e.last_name, e.employee_code, e.profile_image_url, e.department_id,
            d.name AS department_name, dg.title AS designation
       FROM users u
       JOIN roles r ON r.id = u.role_id
  LEFT JOIN employees e ON e.id = u.employee_id
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations dg ON dg.id = e.designation_id
      WHERE u.id = ?`,
    [userId],
  );
  if (!user) return null;
  const perms = await query(
    `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`,
    [user.role_id],
  );
  user.permissions = perms.map((p) => p.code);
  user.full_name = user.first_name ? `${user.first_name} ${user.last_name}` : 'System Administrator';
  return user;
}

/** Require a valid Bearer token. Attaches req.user. */
export async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw ApiError.unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, env.jwt.secret);
    } catch {
      throw ApiError.unauthorized('Session expired or invalid. Please sign in again.');
    }
    const user = await loadAuthUser(payload.sub);
    if (!user || !user.is_active) throw ApiError.unauthorized('Account is inactive or no longer exists');
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Require the user to hold at least one of the given permission codes. */
export const requirePermission = (...codes) => (req, res, next) => {
  if (req.user.role === 'admin' || codes.some((c) => req.user.permissions.includes(c))) return next();
  next(ApiError.forbidden());
};

export const hasPerm = (user, code) => user.role === 'admin' || user.permissions.includes(code);

/**
 * Scope helper: which employee ids may this user see?
 *  - 'all'  → admin / users with *.all permission
 *  - array  → manager: self + direct reports; employee: self only
 */
export async function visibleEmployeeIds(user) {
  if (user.role === 'admin' || user.permissions.includes('employees.view_all')) return 'all';
  if (!user.employee_id) return [];
  if (user.permissions.includes('employees.view_team')) {
    const team = await query('SELECT id FROM employees WHERE reporting_manager_id = ?', [user.employee_id]);
    return [user.employee_id, ...team.map((t) => t.id)];
  }
  return [user.employee_id];
}

/** Build a SQL fragment restricting `column` to the visible employee ids. */
export function scopeClause(ids, column = 'e.id') {
  if (ids === 'all') return { sql: '1=1', params: [] };
  if (!ids.length) return { sql: '1=0', params: [] };
  return { sql: `${column} IN (?)`, params: [ids] };
}

/** Can `user` act as approver for `employeeId` (manager of employee, or admin)? */
export async function canApproveFor(user, employeeId) {
  if (user.employee_id && Number(user.employee_id) === Number(employeeId)) return false; // never self-approve
  if (user.role === 'admin') return true;
  if (!user.employee_id) return false;
  const row = await queryOne('SELECT reporting_manager_id FROM employees WHERE id = ?', [employeeId]);
  return Boolean(row && Number(row.reporting_manager_id) === Number(user.employee_id));
}
