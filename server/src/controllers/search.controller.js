import { query } from '../config/db.js';
import { visibleEmployeeIds, scopeClause } from '../middleware/auth.js';

export async function globalSearch(req, res) {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ success: true, data: { employees: [] } });
  const scope = scopeClause(await visibleEmployeeIds(req.user));
  const like = `%${q}%`;
  const employees = await query(
    `SELECT e.id, e.employee_code, CONCAT(e.first_name,' ',e.last_name) AS full_name, e.email, e.profile_image_url, d.name AS department_name, dg.title AS designation_title
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations dg ON dg.id = e.designation_id
      WHERE ${scope.sql} AND (CONCAT(e.first_name,' ',e.last_name) LIKE ? OR e.email LIKE ? OR e.employee_code LIKE ?)
      ORDER BY e.first_name LIMIT 8`,
    [...scope.params, like, like, like],
  );
  res.json({ success: true, data: { employees } });
}
