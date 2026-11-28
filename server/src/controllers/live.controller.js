/**
 * Live updates by polling (works on serverless hosts, where WebSockets can't stay open).
 * The audit chain's sequence number is a gap-free, strictly increasing cursor,
 * so every attendance change since the client's last poll is returned exactly once.
 */
import { z } from 'zod';
import { query } from '../config/db.js';
import { visibleEmployeeIds, scopeClause } from '../middleware/auth.js';

export const liveSchema = z.object({ after: z.coerce.number().int().min(0).optional() });

const parse = (v) => { if (typeof v !== 'string') return v ?? null; try { return JSON.parse(v); } catch { return null; } };

export async function liveEvents(req, res) {
  const [{ head }] = await query('SELECT COALESCE(MAX(seq), 0) AS head FROM audit_chain_head');
  const after = req.validatedQuery.after;
  // First poll (or a client far behind): just hand back the cursor
  if (after === undefined || after >= head || head - after > 500) return res.json({ success: true, data: { cursor: Number(head), events: [] } });
  const scope = scopeClause(await visibleEmployeeIds(req.user), 'au.employee_id');
  const rows = await query(
    `SELECT au.chain_seq, au.employee_id, au.attendance_date, au.action, au.new_values, au.changed_by, au.created_at,
            CONCAT(e.first_name, ' ', e.last_name) AS employee_name, e.reporting_manager_id AS manager_id, e.department_id
       FROM attendance_audit au LEFT JOIN employees e ON e.id = au.employee_id
      WHERE au.chain_seq > ? AND au.chain_seq <= ? AND ${scope.sql}
   ORDER BY au.chain_seq`,
    [after, head, ...scope.params],
  );
  const events = rows.map((r) => {
    const nv = parse(r.new_values) || {};
    return {
      type: 'attendance', action: r.action, at: r.created_at, date: r.attendance_date, status: nv.status ?? null,
      time: r.action === 'CHECK_OUT' ? nv.check_out : nv.check_in, employee_id: r.employee_id, employee_name: r.employee_name || 'Employee',
      manager_id: r.manager_id ?? null, department_id: r.department_id ?? null, actor_user_id: r.changed_by ?? null,
    };
  });
  res.json({ success: true, data: { cursor: Number(head), events } });
}
