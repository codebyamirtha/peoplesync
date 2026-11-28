import { query, queryOne } from '../config/db.js';
import { visibleEmployeeIds, scopeClause } from '../middleware/auth.js';
import { todayLocal, addDays, startOfMonth } from '../utils/dates.js';

const n = (v) => Number(v || 0);

async function upcomingEvents(days = 30) {
  const today = todayLocal();
  const until = addDays(today, days);
  // Birthdays & work anniversaries: compare month-day, handling year wrap
  const people = await query(
    `SELECT id, CONCAT(first_name,' ',last_name) AS full_name, profile_image_url, date_of_birth, joining_date FROM employees WHERE status <> 'Inactive'`,
  );
  const year = Number(today.slice(0, 4));
  const nextOccurrence = (md) => {
    let d = `${year}-${md}`;
    if (md === '02-29' && !(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))) d = `${year}-02-28`;
    return d < today ? `${year + 1}-${md}` : d;
  };
  const list = [];
  for (const p of people) {
    if (p.date_of_birth) {
      const d = nextOccurrence(p.date_of_birth.slice(5));
      if (d <= until) list.push({ type: 'Birthday', date: d, title: `${p.full_name}'s Birthday`, employee_id: p.id, profile_image_url: p.profile_image_url });
    }
    const d2 = nextOccurrence(p.joining_date.slice(5));
    const yrs = Number(d2.slice(0, 4)) - Number(p.joining_date.slice(0, 4));
    if (yrs > 0 && d2 <= until) list.push({ type: 'Work Anniversary', date: d2, title: `${p.full_name} — ${yrs} year${yrs > 1 ? 's' : ''} at the company`, employee_id: p.id, profile_image_url: p.profile_image_url });
  }
  const events = await query('SELECT id, title, event_type AS type, event_date AS date, description FROM events WHERE event_date BETWEEN ? AND ? ORDER BY event_date', [today, until]);
  return [...list, ...events].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 8);
}

export async function orgDashboard(req, res) {
  const today = todayLocal();
  const ids = await visibleEmployeeIds(req.user);
  const scope = scopeClause(ids);
  const aScope = scopeClause(ids, 'a.employee_id');
  const from30 = addDays(today, -29);
  const from6m = `${addDays(startOfMonth(today), -150).slice(0, 7)}-01`;

  const [[headcount], [todayStats], daily, monthly, departments, recent, [pendingLeaves], [onLeaveRange]] = await Promise.all([
    query(`SELECT COUNT(*) AS total, SUM(e.status = 'Active') AS active, SUM(e.status = 'Probation') AS probation,
                  SUM(e.joining_date >= ?) AS new_this_month
             FROM employees e WHERE ${scope.sql} AND e.status <> 'Inactive'`, [startOfMonth(today), ...scope.params]),
    query(`SELECT SUM(a.status = 'Present') AS present, SUM(a.status = 'Late') AS late, SUM(a.status = 'Absent') AS absent,
                  SUM(a.status = 'Half Day') AS half_day, SUM(a.status = 'Work From Home') AS wfh, SUM(a.status = 'Leave') AS on_leave,
                  SUM(a.check_in IS NOT NULL AND a.check_out IS NULL) AS checked_in_now, COUNT(*) AS marked
             FROM attendance a WHERE ${aScope.sql} AND a.attendance_date = ?`, [...aScope.params, today]),
    query(`SELECT a.attendance_date AS date, SUM(a.status = 'Present') AS present, SUM(a.status = 'Late') AS late,
                  SUM(a.status = 'Work From Home') AS wfh, SUM(a.status = 'Half Day') AS half_day,
                  SUM(a.status = 'Absent') AS absent, SUM(a.status = 'Leave') AS on_leave
             FROM attendance a WHERE ${aScope.sql} AND a.attendance_date BETWEEN ? AND ? GROUP BY a.attendance_date ORDER BY a.attendance_date`,
    [...aScope.params, from30, today]),
    query(`SELECT DATE_FORMAT(a.attendance_date, '%Y-%m') AS month,
                  SUM(a.status IN ('Present','Late','Work From Home')) + SUM(a.status = 'Half Day') * 0.5 AS attended,
                  SUM(a.status <> 'Leave') AS countable, SUM(a.status = 'Late') AS late, SUM(a.status = 'Absent') AS absent, SUM(a.status = 'Leave') AS on_leave
             FROM attendance a WHERE ${aScope.sql} AND a.attendance_date >= ? GROUP BY DATE_FORMAT(a.attendance_date, '%Y-%m') ORDER BY month`,
    [...aScope.params, from6m]),
    query(`SELECT COALESCE(d.name, 'Unassigned') AS department, COUNT(*) AS employees
             FROM employees e LEFT JOIN departments d ON d.id = e.department_id
            WHERE ${scope.sql} AND e.status <> 'Inactive' GROUP BY d.name ORDER BY employees DESC`, scope.params),
    query(`SELECT au.id, au.action, au.attendance_date, au.created_at, au.new_values, au.note, e.id AS employee_id,
                  CONCAT(e.first_name,' ',e.last_name) AS full_name, e.profile_image_url
             FROM attendance_audit au JOIN employees e ON e.id = au.employee_id
            WHERE ${scopeClause(ids, 'au.employee_id').sql} ORDER BY au.created_at DESC, au.id DESC LIMIT 8`, scopeClause(ids, 'au.employee_id').params),
    query(`SELECT COUNT(*) AS c FROM leave_requests l WHERE ${scopeClause(ids === 'all' ? 'all' : ids.filter((i) => i !== req.user.employee_id), 'l.employee_id').sql} AND l.status = 'Pending'`,
      scopeClause(ids === 'all' ? 'all' : ids.filter((i) => i !== req.user.employee_id), 'l.employee_id').params),
    query(`SELECT COUNT(DISTINCT l.employee_id) AS c FROM leave_requests l WHERE ${scopeClause(ids, 'l.employee_id').sql}
              AND l.status = 'Approved' AND ? BETWEEN l.start_date AND l.end_date`, [...scopeClause(ids, 'l.employee_id').params, today]),
  ]);

  const total = n(headcount.total);
  const presentToday = n(todayStats.present) + n(todayStats.late) + n(todayStats.wfh) + n(todayStats.half_day);
  const onLeave = Math.max(n(todayStats.on_leave), n(onLeaveRange.c));
  const expected = Math.max(total - onLeave, 0);
  recent.forEach((r) => { if (typeof r.new_values === 'string') { try { r.new_values = JSON.parse(r.new_values); } catch { /* noop */ } } });

  res.json({
    success: true,
    data: {
      date: today,
      stats: {
        total_employees: total,
        active: n(headcount.active),
        probation: n(headcount.probation),
        new_this_month: n(headcount.new_this_month),
        present_today: presentToday,
        absent_today: n(todayStats.absent),
        not_marked: Math.max(total - n(todayStats.marked), 0),
        on_leave: onLeave,
        late_arrivals: n(todayStats.late),
        work_from_home: n(todayStats.wfh),
        half_day: n(todayStats.half_day),
        checked_in_now: n(todayStats.checked_in_now),
        attendance_percentage: expected ? Math.round((presentToday / expected) * 1000) / 10 : 0,
        pending_leaves: n(pendingLeaves.c),
      },
      daily_trend: daily.map((d) => ({ date: d.date, present: n(d.present), late: n(d.late), wfh: n(d.wfh), half_day: n(d.half_day), absent: n(d.absent), on_leave: n(d.on_leave) })),
      monthly_overview: monthly.map((m) => ({
        month: m.month, attendance_percentage: n(m.countable) ? Math.round((n(m.attended) / n(m.countable)) * 1000) / 10 : 0,
        late: n(m.late), absent: n(m.absent), on_leave: n(m.on_leave),
      })),
      department_distribution: departments.map((d) => ({ department: d.department, employees: n(d.employees) })),
      recent_activities: recent,
      upcoming_events: await upcomingEvents(),
    },
  });
}

export async function myDashboard(req, res) {
  const today = todayLocal();
  const id = req.user.employee_id;
  if (!id) return res.json({ success: true, data: { upcoming_events: await upcomingEvents() } });
  const month = startOfMonth(today);
  const [[m], recent, [leaveCounts], [corr], [exc], todayRec] = await Promise.all([
    query(`SELECT COUNT(*) AS days, SUM(status = 'Present') AS present, SUM(status = 'Late') AS late, SUM(status = 'Absent') AS absent,
                  SUM(status = 'Half Day') AS half_day, SUM(status = 'Work From Home') AS wfh, SUM(status = 'Leave') AS on_leave,
                  SUM(status IN ('Present','Late','Work From Home')) + SUM(status = 'Half Day') * 0.5 AS attended, SUM(status <> 'Leave') AS countable,
                  ROUND(SUM(work_minutes) / 60, 1) AS hours, ROUND(AVG(NULLIF(work_minutes,0)) / 60, 2) AS avg_hours
             FROM attendance WHERE employee_id = ? AND attendance_date >= ?`, [id, month]),
    query(`SELECT id, attendance_date, status, check_in, check_out, work_minutes, is_flagged FROM attendance WHERE employee_id = ?
            ORDER BY attendance_date DESC LIMIT 7`, [id]),
    query(`SELECT SUM(status = 'Pending') AS pending, SUM(status = 'Approved' AND YEAR(start_date) = ?) AS approved_days_count,
                  COALESCE(SUM(CASE WHEN status = 'Approved' AND YEAR(start_date) = ? THEN total_days END), 0) AS days_taken
             FROM leave_requests WHERE employee_id = ?`, [today.slice(0, 4), today.slice(0, 4), id]),
    query(`SELECT SUM(status = 'Pending') AS pending FROM attendance_corrections WHERE employee_id = ?`, [id]),
    query(`SELECT SUM(status = 'Open') AS open FROM attendance_exceptions WHERE employee_id = ?`, [id]),
    queryOne('SELECT * FROM attendance WHERE employee_id = ? AND attendance_date = ?', [id, today]),
  ]);
  res.json({
    success: true,
    data: {
      date: today,
      today: todayRec,
      month: { ...m, attendance_percentage: n(m.countable) ? Math.round((n(m.attended) / n(m.countable)) * 1000) / 10 : 0 },
      recent_attendance: recent,
      leave: { pending: n(leaveCounts.pending), days_taken: n(leaveCounts.days_taken) },
      attendsure: { pending_corrections: n(corr.pending), open_exceptions: n(exc.open) },
      upcoming_events: await upcomingEvents(),
    },
  });
}
