/**
 * PeopleSync DEMO MODE — browser implementation of every REST endpoint the
 * web app uses. Response shapes match server/src/controllers exactly, so the
 * UI works the same with or without the Node.js backend.
 */
import { getDb, insert, byId, todayLocal, nowTimeLocal, nowDT, addDays, isoWeekday, eachDate, startOfMonth, normTime, timeToMinutes } from './store.js';
import { DemoError, saveAttendance, writeAudit, getShift, logDuplicateAttempt, sweepMissingCheckouts, refreshFlag, emit, employeeEventInfo, detectIncidents, upsertException } from './engine.js';
import { haversineMeters, verifyChain, buildForecast, auditHash } from '../shared/core.js';

const E = (s, m, d) => new DemoError(s, m, d);
const n = (v) => Number(v || 0);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const pctOf = (a, c) => (c ? Math.round((a / c) * 1000) / 10 : 0);
const like = (s, q) => String(s || '').toLowerCase().includes(String(q).toLowerCase());
const intOr = (v) => (v === '' || v == null ? null : Number(v));
const EXCEPTION_TYPES = ['Late Arrival', 'Early Departure', 'Missing Check-out', 'Duplicate Attempt', 'Short Hours', 'Off-site Check-in', 'Outside Geofence'];

/* ------------------------------------------------------------------ views */
const fullName = (e) => (e ? `${e.first_name} ${e.last_name}` : null);
function empView(e) {
  const db = getDb();
  const d = byId('departments', e.department_id); const g = byId('designations', e.designation_id);
  const m = byId('employees', e.reporting_manager_id); const s = byId('shifts', e.shift_id);
  const u = db.users.find((x) => x.employee_id === e.id); const role = u && byId('roles', u.role_id);
  const o = byId('office_locations', e.office_location_id);
  return { ...e, office_name: o?.name || null, full_name: fullName(e), department_name: d?.name || null, designation_title: g?.title || null, manager_name: fullName(m), shift_name: s?.name || null, role: role?.name || null, account_active: u?.is_active ?? null };
}
function authUser(userId) {
  const db = getDb();
  const u = byId('users', userId); if (!u) return null;
  const role = byId('roles', u.role_id); const e = byId('employees', u.employee_id);
  const permissions = db.role_permissions.filter((rp) => rp.role_id === role.id).map((rp) => byId('permissions', rp.permission_id)?.code).filter(Boolean);
  return {
    id: u.id, email: u.email, is_active: u.is_active, employee_id: u.employee_id, role_id: role.id, role: role.name, role_name: role.display_name, permissions,
    first_name: e?.first_name, last_name: e?.last_name, employee_code: e?.employee_code, profile_image_url: e?.profile_image_url, department_id: e?.department_id,
    department_name: byId('departments', e?.department_id)?.name, designation: byId('designations', e?.designation_id)?.title, full_name: e ? fullName(e) : 'System Administrator',
  };
}
const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role, role_name: u.role_name, permissions: u.permissions, employee_id: u.employee_id, employee_code: u.employee_code,
  full_name: u.full_name, first_name: u.first_name, last_name: u.last_name, designation: u.designation, department_name: u.department_name, profile_image_url: u.profile_image_url });
const hasPerm = (u, c) => u.role === 'admin' || u.permissions.includes(c);
function need(u, ...codes) { if (!(u.role === 'admin' || codes.some((c) => u.permissions.includes(c)))) throw E(403, 'You do not have permission to perform this action'); }
function visibleIds(u) {
  if (u.role === 'admin' || u.permissions.includes('employees.view_all')) return 'all';
  if (!u.employee_id) return [];
  if (u.permissions.includes('employees.view_team')) return [u.employee_id, ...getDb().employees.filter((e) => e.reporting_manager_id === u.employee_id).map((e) => e.id)];
  return [u.employee_id];
}
const inScope = (ids, id) => ids === 'all' || ids.includes(Number(id));
const reviewable = (u) => { const ids = visibleIds(u); return ids === 'all' ? 'all' : ids.filter((i) => i !== u.employee_id); };
function canApproveFor(u, empId) {
  if (u.employee_id && Number(u.employee_id) === Number(empId)) return false;
  if (u.role === 'admin') return true;
  return Boolean(u.employee_id && byId('employees', empId)?.reporting_manager_id === u.employee_id);
}
function paginate(rows, q, def = 15) {
  const page = Math.max(1, Number(q.page) || 1); const limit = Math.min(500, Math.max(1, Number(q.limit) || def));
  return { data: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, pages: Math.ceil(rows.length / limit) || 1 } };
}
const cmp = (a, b) => (a == null ? -1 : b == null ? 1 : a < b ? -1 : a > b ? 1 : 0);
function notify(userIds, title, message, link) {
  [...new Set(userIds.filter(Boolean).map(Number))].forEach((user_id) => {
    insert('notifications', { user_id, title, message, link, is_read: 0 });
    emit('notification', { user_id, title, message, link });
  });
}
function approverUserIds(empId, exclude) {
  const db = getDb(); const e = byId('employees', empId);
  return db.users.filter((u) => u.is_active && (byId('roles', u.role_id).name === 'admin' || u.employee_id === e?.reporting_manager_id)).map((u) => u.id).filter((id) => id !== exclude);
}
const userIdForEmployee = (empId) => getDb().users.find((u) => u.employee_id === Number(empId))?.id || null;
const userName = (uid) => { const u = byId('users', uid); const e = u && byId('employees', u.employee_id); return e ? fullName(e) : uid ? 'System Administrator' : null; };

/* ------------------------------------------------------------------ exports */
const csvCell = (v) => { if (v == null) return ''; const s = /^[=+\-@]/.test(String(v)) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
async function exportFile({ format = 'csv', filename, sheetName = 'Report', columns, rows }) {
  if (format === 'xlsx') {
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook(); wb.creator = 'PeopleSync';
    const ws = wb.addWorksheet(sheetName.slice(0, 31));
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 18 }));
    rows.forEach((r) => ws.addRow(Object.fromEntries(columns.map((c) => [c.key, r[c.key]]))));
    const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    const buf = await wb.xlsx.writeBuffer();
    return { blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename: `${filename}.xlsx` };
  }
  const lines = [columns.map((c) => csvCell(c.header)).join(',')].concat(rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(',')));
  return { blob: new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' }), filename: `${filename}.csv` };
}

/* ------------------------------------------------------------------ attendance helpers */
const ATT_STATS = (list) => {
  const c = (s) => list.filter((a) => a.status === s).length;
  const worked = list.filter((a) => a.work_minutes > 0);
  const attended = c('Present') + c('Late') + c('Work From Home') + c('Half Day') * 0.5;
  const countable = list.filter((a) => a.status !== 'Leave').length;
  return { records: list.length, days: list.length, present: c('Present'), late: c('Late'), absent: c('Absent'), half_day: c('Half Day'), wfh: c('Work From Home'), on_leave: c('Leave'),
    attended, countable, attendance_percentage: pctOf(attended, countable), total_hours: r1(list.reduce((s, a) => s + a.work_minutes, 0) / 60),
    avg_hours: worked.length ? r2(worked.reduce((s, a) => s + a.work_minutes, 0) / worked.length / 60) : null, flagged: list.filter((a) => a.is_flagged).length,
    employees: new Set(list.map((a) => a.employee_id)).size };
};
function historyRow(a) {
  const e = byId('employees', a.employee_id);
  return { id: a.id, employee_id: a.employee_id, employee_code: e?.employee_code, full_name: fullName(e), profile_image_url: e?.profile_image_url,
    department_name: byId('departments', e?.department_id)?.name, designation_title: byId('designations', e?.designation_id)?.title, attendance_date: a.attendance_date,
    status: a.status, check_in: a.check_in, check_out: a.check_out, work_minutes: a.work_minutes, work_hours: r2(a.work_minutes / 60), source: a.source,
    remarks: a.remarks, is_flagged: a.is_flagged, shift_name: byId('shifts', a.shift_id)?.name,
    geo_status: a.geo_status, check_in_distance_m: a.check_in_distance_m, excused_incident_id: a.excused_incident_id };
}
function filterHistory(u, q) {
  const ids = visibleIds(u);
  return getDb().attendance.filter((a) => {
    if (!inScope(ids, a.employee_id)) return false;
    if (q.from && a.attendance_date < q.from) return false;
    if (q.to && a.attendance_date > q.to) return false;
    if (q.employee_id && a.employee_id !== Number(q.employee_id)) return false;
    const e = byId('employees', a.employee_id);
    if (q.department_id && e?.department_id !== Number(q.department_id)) return false;
    if (q.status && a.status !== q.status) return false;
    if (q.flagged !== undefined && q.flagged !== '' && a.is_flagged !== Number(q.flagged)) return false;
    if (q.search && !(like(fullName(e), q.search) || like(e?.employee_code, q.search))) return false;
    return true;
  });
}
const workingDays = () => (getDb().company_settings.working_days || '1,2,3,4,5').split(',').map(Number);
function leaveDates(from, to) {
  const db = getDb(); const days = workingDays();
  const hol = new Set(db.events.filter((e) => e.event_type === 'Holiday').map((e) => e.event_date));
  return eachDate(from, to).filter((d) => days.includes(isoWeekday(d)) && !hol.has(d));
}

/* ------------------------------------------------------------------ upcoming events */
function upcomingEvents(days = 30) {
  const db = getDb(); const today = todayLocal(); const until = addDays(today, days); const year = Number(today.slice(0, 4));
  const next = (md) => { const d = `${year}-${md}`; return d < today ? `${year + 1}-${md}` : d; };
  const list = [];
  db.employees.filter((e) => e.status !== 'Inactive').forEach((p) => {
    if (p.date_of_birth) { const d = next(p.date_of_birth.slice(5)); if (d <= until) list.push({ type: 'Birthday', date: d, title: `${fullName(p)}'s Birthday`, employee_id: p.id, profile_image_url: p.profile_image_url }); }
    const d2 = next(p.joining_date.slice(5)); const yrs = Number(d2.slice(0, 4)) - Number(p.joining_date.slice(0, 4));
    if (yrs > 0 && d2 <= until) list.push({ type: 'Work Anniversary', date: d2, title: `${fullName(p)} — ${yrs} year${yrs > 1 ? 's' : ''} at the company`, employee_id: p.id, profile_image_url: p.profile_image_url });
  });
  db.events.filter((e) => e.event_date >= today && e.event_date <= until).forEach((e) => list.push({ id: e.id, title: e.title, type: e.event_type, date: e.event_date, description: e.description }));
  return list.sort((a, b) => cmp(a.date, b.date)).slice(0, 8);
}

/* ================================================================== ROUTES */
export const routes = [];
const route = (method, path, fn, { auth = true } = {}) => {
  const keys = []; const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, fn, auth });
};

/* ---------- health & auth ---------- */
route('get', '/health', () => ({ success: true, status: 'ok', database: 'connected', mode: 'demo', time: new Date().toISOString() }), { auth: false });
route('post', '/auth/login', ({ body }) => {
  const db = getDb();
  const email = String(body.email || '').trim().toLowerCase();
  const row = db.users.find((u) => u.email === email);
  if (!row || row.password !== body.password) throw E(401, 'Invalid email or password');
  if (!row.is_active) throw E(403, 'Your account has been deactivated. Contact HR.');
  row.last_login_at = nowDT();
  const user = authUser(row.id);
  return { success: true, token: `demo.${row.id}.${Date.now()}`, user: publicUser(user) };
}, { auth: false });
route('get', '/auth/me', ({ user }) => ({ success: true, user: publicUser(user) }));
route('post', '/auth/logout', () => ({ success: true, message: 'Signed out successfully' }));
route('put', '/auth/password', ({ user, body }) => {
  const u = byId('users', user.id);
  if (u.password !== body.current_password) throw E(400, 'Current password is incorrect');
  if (!/.{8,}/.test(body.new_password) || !/[A-Z]/.test(body.new_password) || !/[a-z]/.test(body.new_password) || !/[0-9]/.test(body.new_password)) throw E(400, 'New password must be 8+ characters with upper, lower case and a number');
  if (body.current_password === body.new_password) throw E(400, 'New password must be different from the current password');
  u.password = body.new_password;
  return { success: true, message: 'Password updated successfully' };
});
route('get', '/auth/profile', ({ user }) => {
  const e = byId('employees', user.employee_id);
  if (!e) return { success: true, data: publicUser(user) };
  const v = empView(e); const s = byId('shifts', e.shift_id);
  return { success: true, data: { ...v, shift_start: s?.start_time, shift_end: s?.end_time, role_name: user.role_name, user_email: user.email } };
});
route('put', '/auth/profile', ({ user, body }) => {
  const e = byId('employees', user.employee_id); if (!e) throw E(400, 'This account has no employee profile');
  if (body.phone != null) e.phone = body.phone; if (body.address != null) e.address = body.address;
  return { success: true, message: 'Profile updated' };
});
route('post', '/auth/profile/photo', async ({ user, body }) => {
  const e = byId('employees', user.employee_id); if (!e) throw E(400, 'This account has no employee profile');
  e.profile_image_url = await photoFromForm(body);
  return { success: true, message: 'Profile photo updated', data: { profile_image_url: e.profile_image_url } };
});
async function photoFromForm(fd) {
  const file = fd?.get?.('photo'); if (!file) throw E(400, 'Please choose an image to upload');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw E(400, 'Only JPG, PNG or WEBP images are allowed');
  if (file.size > 2 * 1024 * 1024) throw E(400, 'File is too large (max 2 MB)');
  // Downscale to 200px so it fits in browser storage
  const bmp = await createImageBitmap(file);
  const size = 200; const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d'); const sc = Math.max(size / bmp.width, size / bmp.height);
  ctx.drawImage(bmp, (size - bmp.width * sc) / 2, (size - bmp.height * sc) / 2, bmp.width * sc, bmp.height * sc);
  return c.toDataURL('image/jpeg', 0.82);
}

/* ---------- dashboard ---------- */
route('get', '/dashboard', ({ user }) => {
  need(user, 'dashboard.view_org');
  sweepMissingCheckouts();
  detectIncidents();
  const db = getDb(); const today = todayLocal(); const ids = visibleIds(user);
  const emps = db.employees.filter((e) => inScope(ids, e.id) && e.status !== 'Inactive');
  const att = db.attendance.filter((a) => inScope(ids, a.employee_id));
  const t = att.filter((a) => a.attendance_date === today); const c = (s) => t.filter((a) => a.status === s).length;
  const present = c('Present') + c('Late') + c('Work From Home') + c('Half Day');
  const onLeaveRange = new Set(db.leave_requests.filter((l) => inScope(ids, l.employee_id) && l.status === 'Approved' && l.start_date <= today && l.end_date >= today).map((l) => l.employee_id)).size;
  const onLeave = Math.max(c('Leave'), onLeaveRange);
  const expected = Math.max(emps.length - onLeave, 0);
  const from30 = addDays(today, -29);
  const daily = eachDate(from30, today).map((d) => { const l = att.filter((a) => a.attendance_date === d); return l.length ? { date: d, ...pick(ATT_STATS(l)) } : null; }).filter(Boolean);
  const months = [...new Set(att.map((a) => a.attendance_date.slice(0, 7)))].sort().slice(-6);
  const rev = reviewable(user);
  const recent = [...db.attendance_audit].filter((a) => inScope(ids, a.employee_id)).sort((a, b) => cmp(b.created_at, a.created_at) || b.id - a.id).slice(0, 8)
    .map((a) => { const e = byId('employees', a.employee_id); return { id: a.id, action: a.action, attendance_date: a.attendance_date, created_at: a.created_at, new_values: a.new_values, note: a.note, employee_id: e.id, full_name: fullName(e), profile_image_url: e.profile_image_url }; });
  const deptCount = {};
  emps.forEach((e) => { const k = byId('departments', e.department_id)?.name || 'Unassigned'; deptCount[k] = (deptCount[k] || 0) + 1; });
  return {
    success: true,
    data: {
      date: today,
      stats: {
        total_employees: emps.length, active: emps.filter((e) => e.status === 'Active').length, probation: emps.filter((e) => e.status === 'Probation').length,
        new_this_month: emps.filter((e) => e.joining_date >= startOfMonth(today)).length, present_today: present, absent_today: c('Absent'),
        not_marked: Math.max(emps.length - t.length, 0), on_leave: onLeave, late_arrivals: c('Late'), work_from_home: c('Work From Home'), half_day: c('Half Day'),
        checked_in_now: t.filter((a) => a.check_in && !a.check_out).length, attendance_percentage: expected ? Math.round((present / expected) * 1000) / 10 : 0,
        pending_leaves: db.leave_requests.filter((l) => l.status === 'Pending' && inScope(rev, l.employee_id)).length,
      },
      daily_trend: daily,
      monthly_overview: months.map((m) => { const s = ATT_STATS(att.filter((a) => a.attendance_date.startsWith(m))); return { month: m, attendance_percentage: s.attendance_percentage, late: s.late, absent: s.absent, on_leave: s.on_leave }; }),
      department_distribution: Object.entries(deptCount).map(([department, employees]) => ({ department, employees })).sort((a, b) => b.employees - a.employees),
      recent_activities: recent,
      upcoming_events: upcomingEvents(),
      active_incident: [...db.delay_incidents].filter((i) => i.status === 'Detected').sort((a, b) => cmp(b.incident_date, a.incident_date))[0] || null,
    },
  };
});
const pick = (s) => ({ present: s.present, late: s.late, wfh: s.wfh, half_day: s.half_day, absent: s.absent, on_leave: s.on_leave });
route('get', '/dashboard/me', ({ user }) => {
  const db = getDb(); const today = todayLocal(); const id = user.employee_id;
  if (!id) return { success: true, data: { upcoming_events: upcomingEvents() } };
  const month = db.attendance.filter((a) => a.employee_id === id && a.attendance_date >= startOfMonth(today));
  const s = ATT_STATS(month);
  const leaves = db.leave_requests.filter((l) => l.employee_id === id);
  return {
    success: true,
    data: {
      date: today,
      today: db.attendance.find((a) => a.employee_id === id && a.attendance_date === today) || null,
      month: { ...s, hours: s.total_hours },
      recent_attendance: db.attendance.filter((a) => a.employee_id === id).sort((a, b) => cmp(b.attendance_date, a.attendance_date)).slice(0, 7),
      leave: { pending: leaves.filter((l) => l.status === 'Pending').length, days_taken: leaves.filter((l) => l.status === 'Approved' && l.start_date.startsWith(today.slice(0, 4))).reduce((x, l) => x + n(l.total_days), 0) },
      attendsure: { pending_corrections: db.attendance_corrections.filter((c) => c.employee_id === id && c.status === 'Pending').length, open_exceptions: db.attendance_exceptions.filter((x) => x.employee_id === id && x.status === 'Open').length },
      upcoming_events: upcomingEvents(),
    },
  };
});

/* ---------- employees ---------- */
route('get', '/employees/options', ({ user }) => {
  const db = getDb(); const ids = visibleIds(user);
  const name = (e) => ({ id: e.id, full_name: fullName(e), employee_code: e.employee_code });
  return {
    success: true,
    data: {
      departments: [...db.departments].sort((a, b) => cmp(a.name, b.name)).map(({ id, name: nm, code }) => ({ id, name: nm, code })),
      designations: [...db.designations].sort((a, b) => cmp(a.title, b.title)),
      managers: db.employees.filter((e) => e.status !== 'Inactive' && ['admin', 'manager'].includes(byId('roles', db.users.find((u) => u.employee_id === e.id)?.role_id)?.name)).map(name).sort((a, b) => cmp(a.full_name, b.full_name)),
      shifts: [...db.shifts].sort((a, b) => b.is_default - a.is_default || cmp(a.name, b.name)),
      offices: db.office_locations.map(({ id, name: nm }) => ({ id, name: nm })),
      employees: db.employees.filter((e) => inScope(ids, e.id)).map(name).sort((a, b) => cmp(a.full_name, b.full_name)),
    },
  };
});
route('get', '/employees', ({ user, query: q }) => {
  need(user, 'employees.view_all', 'employees.view_team');
  const ids = visibleIds(user);
  let rows = getDb().employees.filter((e) => inScope(ids, e.id)).map(empView).filter((e) => {
    if (q.search && !['full_name', 'email', 'employee_code', 'phone'].some((k) => like(e[k], q.search))) return false;
    if (q.department_id && e.department_id !== Number(q.department_id)) return false;
    if (q.designation_id && e.designation_id !== Number(q.designation_id)) return false;
    if (q.status && e.status !== q.status) return false;
    return true;
  });
  const key = { name: 'first_name', employee_code: 'employee_code', joining_date: 'joining_date', department: 'department_name', designation: 'designation_title', status: 'status' }[q.sort || 'employee_code'] || 'employee_code';
  rows = rows.sort((a, b) => cmp(a[key], b[key]) * (q.order === 'desc' ? -1 : 1) || a.id - b.id);
  return { success: true, ...paginate(rows, q, 10) };
});
route('get', '/employees/:id', ({ user, params }) => {
  const db = getDb(); const id = Number(params.id);
  if (!inScope(visibleIds(user), id)) throw E(403, 'You can only view your own team');
  const e = byId('employees', id); if (!e) throw E(404, 'Employee not found');
  const last30 = db.attendance.filter((a) => a.employee_id === id && a.attendance_date >= addDays(todayLocal(), -30));
  const s = ATT_STATS(last30);
  return {
    success: true,
    data: {
      ...empView(e),
      attendance_summary: { total_days: s.records, present: s.present, late: s.late, absent: s.absent, half_day: s.half_day, wfh: s.wfh, on_leave: s.on_leave, avg_hours: s.avg_hours },
      recent_attendance: db.attendance.filter((a) => a.employee_id === id).sort((a, b) => cmp(b.attendance_date, a.attendance_date)).slice(0, 10),
      direct_reports: db.employees.filter((x) => x.reporting_manager_id === id).map((x) => ({ id: x.id, full_name: fullName(x), employee_code: x.employee_code })),
    },
  };
});
function validateEmployee(b, selfId) {
  const db = getDb();
  if (!b.first_name || b.first_name.trim().length < 2) throw E(400, 'First name must be at least 2 characters');
  if (!b.last_name) throw E(400, 'Last name is required');
  if (!/^\S+@\S+\.\S+$/.test(b.email || '')) throw E(400, 'Enter a valid email address');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.joining_date || '')) throw E(400, 'Use date format YYYY-MM-DD');
  const email = b.email.trim().toLowerCase();
  if (db.employees.some((e) => e.email === email && e.id !== selfId) || db.users.some((u) => u.email === email && u.employee_id !== selfId)) throw E(409, 'An employee or user with this email already exists');
  const dept = intOr(b.department_id); const desig = intOr(b.designation_id); const mgr = intOr(b.reporting_manager_id);
  if (desig && dept && byId('designations', desig)?.department_id && byId('designations', desig).department_id !== dept) throw E(400, 'Designation does not belong to the selected department');
  if (mgr && selfId && mgr === selfId) throw E(400, 'An employee cannot report to themselves');
  return {
    first_name: b.first_name.trim(), last_name: b.last_name.trim(), email, phone: b.phone || null, gender: b.gender || null, date_of_birth: b.date_of_birth || null,
    department_id: dept, designation_id: desig, reporting_manager_id: mgr, shift_id: intOr(b.shift_id), joining_date: b.joining_date,
    office_location_id: intOr(b.office_location_id), ...(intOr(b.office_location_id) ? { work_location: byId('office_locations', b.office_location_id)?.name } : {}),
    employment_type: b.employment_type || 'Full-time', status: b.status || 'Active', work_location: b.work_location || null, address: b.address || null,
  };
}
route('post', '/employees', ({ user, body }) => {
  need(user, 'employees.manage');
  const db = getDb(); const data = validateEmployee(body);
  const max = db.employees.reduce((m, e) => Math.max(m, Number(e.employee_code.slice(3)) || 0), 0);
  const e = insert('employees', { ...data, employee_code: `PS-${String(max + 1).padStart(4, '0')}`, profile_image_url: body.profile_image_url || null });
  const role = db.roles.find((r) => r.name === (body.role || 'employee'));
  const pw = body.password || 'Welcome@123';
  insert('users', { employee_id: e.id, email: e.email, password: pw, role_id: role.id, is_active: 1, last_login_at: null });
  return { status: 201, body: { success: true, message: `Employee ${e.employee_code} created. Login: ${e.email} / ${body.password ? '(password you set)' : pw}`, data: empView(e) } };
});
route('put', '/employees/:id', ({ user, body, params }) => {
  need(user, 'employees.manage');
  const db = getDb(); const e = byId('employees', params.id); if (!e) throw E(404, 'Employee not found');
  Object.assign(e, validateEmployee(body, e.id), { updated_at: nowDT() });
  if (body.profile_image_url) e.profile_image_url = body.profile_image_url;
  const u = db.users.find((x) => x.employee_id === e.id);
  if (u) Object.assign(u, { email: e.email, role_id: db.roles.find((r) => r.name === (body.role || 'employee')).id, is_active: e.status === 'Inactive' ? 0 : 1 });
  return { success: true, message: 'Employee updated successfully', data: empView(e) };
});
route('delete', '/employees/:id', ({ user, params }) => {
  need(user, 'employees.manage');
  const db = getDb(); const id = Number(params.id);
  if (user.employee_id === id) throw E(400, 'You cannot delete your own employee record');
  const e = byId('employees', id); if (!e) throw E(404, 'Employee not found');
  db.employees.forEach((x) => { if (x.reporting_manager_id === id) x.reporting_manager_id = null; });
  db.departments.forEach((x) => { if (x.head_employee_id === id) x.head_employee_id = null; });
  const uid = userIdForEmployee(id);
  // The audit trail is immutable (hash-chained), so it is kept even when an employee is deleted
  ['attendance', 'attendance_exceptions', 'attendance_corrections', 'leave_requests'].forEach((t) => { db[t] = db[t].filter((r) => r.employee_id !== id); });
  db.notifications = db.notifications.filter((x) => x.user_id !== uid);
  db.users = db.users.filter((u) => u.employee_id !== id);
  db.employees = db.employees.filter((x) => x.id !== id);
  return { success: true, message: `Employee ${e.employee_code} deleted` };
});
route('post', '/employees/:id/photo', async ({ user, params, body }) => {
  need(user, 'employees.manage');
  const e = byId('employees', params.id); if (!e) throw E(404, 'Employee not found');
  e.profile_image_url = await photoFromForm(body);
  return { success: true, message: 'Photo uploaded', data: { profile_image_url: e.profile_image_url } };
});

/* ---------- geofence ---------- */
const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
/**
 * Validate a self check-in location against the employee's office.
 * mode: Office (must be inside the zone) | WFH (no zone needed) | OnSite (outside, sent for review)
 */
function geofenceCheck(empId, body) {
  const emp = byId('employees', empId);
  const office = byId('office_locations', emp?.office_location_id);
  const loc = body.location && Number.isFinite(Number(body.location.lat)) ? { lat: Number(body.location.lat), lng: Number(body.location.lng), accuracy: Number(body.location.accuracy) || null } : null;
  const mode = body.mode || 'Office';
  if (!office || !office.is_active) return { office, geo: loc ? { lat: loc.lat, lng: loc.lng, distance: null, status: mode === 'WFH' ? 'WFH' : null } : (mode === 'WFH' ? { status: 'WFH' } : undefined), result: { checked: false } };
  const distance = loc ? haversineMeters(loc.lat, loc.lng, office.latitude, office.longitude) : null;
  const inside = distance != null && distance <= office.radius_m;
  const result = { checked: true, office: office.name, distance_m: distance, radius_m: office.radius_m, inside };
  if (mode === 'WFH') return { office, geo: { lat: loc?.lat ?? null, lng: loc?.lng ?? null, distance, status: 'WFH' }, result };
  if (mode === 'OnSite') {
    if (!loc) throw E(400, 'Location is required for an on-site check-in. Allow location access and try again.');
    if (!body.onsite_note || String(body.onsite_note).trim().length < 3) throw E(400, 'Please say where you are working (e.g. client name and site)');
    return { office, geo: { lat: loc.lat, lng: loc.lng, distance, status: 'Off-site' }, result,
      exception: { type: 'Off-site Check-in', severity: 'Low', details: `Checked in ${fmtDist(distance)} from ${office.name}: ${String(body.onsite_note).trim().slice(0, 120)}`, reopen: true } };
  }
  if (!loc) throw Object.assign(E(400, `Location access is needed to check in at ${office.name}. Allow location in your browser, or check in as Work from home.`), { code: 'GEO_REQUIRED' });
  if (inside) return { office, geo: { lat: loc.lat, lng: loc.lng, distance, status: 'Inside' }, result };
  if (office.outside_policy === 'flag') {
    return { office, geo: { lat: loc.lat, lng: loc.lng, distance, status: 'Outside' }, result,
      exception: { type: 'Outside Geofence', severity: 'Medium', details: `Office check-in from ${fmtDist(distance)} away (allowed ${office.radius_m} m)`, reopen: true } };
  }
  throw Object.assign(E(403, office.outside_policy === 'block'
    ? `You're ${fmtDist(distance)} from ${office.name}. Office check-in is only allowed within ${office.radius_m} m.`
    : `You're ${fmtDist(distance)} from ${office.name}. Office check-in needs you within ${office.radius_m} m. Check in as Work from home, or request an on-site exception.`), { code: 'GEO_OUTSIDE' });
}

/* ---------- attendance ---------- */
route('get', '/attendance/me/today', ({ user }) => {
  const date = todayLocal();
  if (!user.employee_id) return { success: true, data: { record: null, shift: null, date } };
  const db = getDb();
  const emp = byId('employees', user.employee_id);
  return { success: true, data: { date, office: byId('office_locations', emp?.office_location_id), record: db.attendance.find((a) => a.employee_id === user.employee_id && a.attendance_date === date) || null, shift: getShift(user.employee_id),
    exceptions: db.attendance_exceptions.filter((x) => x.employee_id === user.employee_id && x.exception_date === date), server_time: nowTimeLocal() } };
});
route('post', '/attendance/check-in', ({ user, body }) => {
  const empId = user.employee_id; if (!empId) throw E(400, 'Only employees can check in');
  const date = todayLocal(); const now = nowTimeLocal();
  const ex = getDb().attendance.find((a) => a.employee_id === empId && a.attendance_date === date);
  if (ex?.status === 'Leave') throw E(409, 'You are on approved leave today');
  if (ex?.check_in) { logDuplicateAttempt({ employeeId: empId, date, attendanceId: ex.id, details: `Repeated check-in attempt at ${now.slice(0, 5)}` }); throw Object.assign(E(409, `You already checked in today at ${ex.check_in.slice(0, 5)}. This attempt has been logged.`), { commit: true }); }
  const g = geofenceCheck(empId, body);
  const r = saveAttendance({ employeeId: empId, date, status: body.mode === 'WFH' ? 'Work From Home' : 'Present', checkIn: now, source: 'Self', action: 'CHECK_IN', userId: user.id,
    geo: g.geo, remarks: body.mode === 'OnSite' ? `On-site: ${String(body.onsite_note || '').trim().slice(0, 200)}` : null });
  if (g.exception) {
    upsertException(r.record, g.exception); refreshFlag(empId, date);
    if (body.mode === 'OnSite') notify(approverUserIds(empId, user.id), 'Off-site check-in to review', `${user.full_name} checked in from ${g.geo.distance >= 1000 ? `${(g.geo.distance / 1000).toFixed(1)} km` : `${g.geo.distance} m`} away: ${String(body.onsite_note || '').slice(0, 80)}`, '/attendsure?tab=exceptions');
  }
  const place = g.geo?.status === 'Inside' ? ` at ${g.office.name}` : body.mode === 'WFH' ? ' (work from home)' : body.mode === 'OnSite' ? ' (on-site, sent for review)' : '';
  return { status: 201, body: { success: true, message: r.record.status === 'Late' ? `Checked in${place} at ${now.slice(0, 5)}. Marked Late against your ${r.shift.name} shift` : `Checked in${place} at ${now.slice(0, 5)}`, data: r.record, exceptions: r.exceptions, geofence: g.result } };
});
route('post', '/attendance/check-out', ({ user }) => {
  const empId = user.employee_id; if (!empId) throw E(400, 'Only employees can check out');
  const date = todayLocal(); const now = nowTimeLocal();
  const ex = getDb().attendance.find((a) => a.employee_id === empId && a.attendance_date === date);
  if (!ex?.check_in) throw E(400, 'You have not checked in today');
  if (ex.check_out) { logDuplicateAttempt({ employeeId: empId, date, attendanceId: ex.id, details: `Repeated check-out attempt at ${now.slice(0, 5)}` }); throw Object.assign(E(409, `You already checked out today at ${ex.check_out.slice(0, 5)}. This attempt has been logged.`), { commit: true }); }
  if (now <= ex.check_in) throw E(400, 'Please wait a moment after checking in before checking out');
  const r = saveAttendance({ employeeId: empId, date, status: ex.status === 'Late' ? 'Present' : ex.status, checkIn: ex.check_in, checkOut: now, remarks: ex.remarks, source: 'Self', mode: 'update', action: 'CHECK_OUT', userId: user.id });
  return { success: true, message: `Checked out at ${now.slice(0, 5)} — ${(r.record.work_minutes / 60).toFixed(2)} hours logged`, data: r.record, exceptions: r.exceptions };
});
route('get', '/attendance/sheet', ({ user, query: q }) => {
  need(user, 'attendance.mark');
  const db = getDb(); const date = q.date || todayLocal(); const ids = visibleIds(user);
  const def = db.shifts.find((s) => s.is_default);
  const rows = db.employees.filter((e) => inScope(ids, e.id) && e.status !== 'Inactive' && e.joining_date <= date)
    .filter((e) => (!q.department_id || e.department_id === Number(q.department_id)) && (!q.search || like(fullName(e), q.search) || like(e.employee_code, q.search)))
    .sort((a, b) => cmp(a.first_name, b.first_name))
    .map((e) => {
      const a = db.attendance.find((x) => x.employee_id === e.id && x.attendance_date === date); const s = byId('shifts', e.shift_id) || def;
      return { employee_id: e.id, employee_code: e.employee_code, full_name: fullName(e), profile_image_url: e.profile_image_url, department_name: byId('departments', e.department_id)?.name,
        designation_title: byId('designations', e.designation_id)?.title, shift_name: s.name, shift_start: s.start_time, shift_end: s.end_time,
        attendance_id: a?.id || null, status: a?.status || null, check_in: a?.check_in || null, check_out: a?.check_out || null, work_minutes: a?.work_minutes || 0, source: a?.source, remarks: a?.remarks, is_flagged: a?.is_flagged || 0 };
    });
  const summary = Object.fromEntries(['Present', 'Absent', 'Late', 'Half Day', 'Work From Home', 'Leave'].map((s) => [s, rows.filter((r) => r.status === s).length]));
  summary.Unmarked = rows.filter((r) => !r.status).length;
  return { success: true, data: { date, rows, summary } };
});
route('post', '/attendance', ({ user, body: b }) => {
  need(user, 'attendance.mark');
  if (b.attendance_date > todayLocal()) throw E(400, 'Attendance cannot be recorded for a future date');
  if (!inScope(visibleIds(user), b.employee_id)) throw E(403, 'This employee is outside your team');
  try {
    const r = saveAttendance({ employeeId: b.employee_id, date: b.attendance_date, status: b.status, checkIn: b.check_in, checkOut: b.check_out, remarks: b.remarks, mode: 'create', userId: user.id });
    return { status: 201, body: { success: true, message: 'Attendance recorded', data: r.record, exceptions: r.exceptions } };
  } catch (err) {
    if (err.status === 409) { logDuplicateAttempt({ employeeId: Number(b.employee_id), date: b.attendance_date, attendanceId: err.details?.attendance_id, details: 'Duplicate attendance entry attempted by HR/Manager' }); err.commit = true; }
    throw err;
  }
});
route('post', '/attendance/bulk', ({ user, body: b }) => {
  need(user, 'attendance.mark');
  if (b.attendance_date > todayLocal()) throw E(400, 'Attendance cannot be recorded for a future date');
  const ids = visibleIds(user);
  if (b.records.some((r) => !inScope(ids, r.employee_id))) throw E(403, 'Some employees are outside your team');
  const db = getDb(); let created = 0; let updated = 0; let flagged = 0;
  b.records.forEach((r) => { if (r.check_in && r.check_out && normTime(r.check_out) <= normTime(r.check_in)) throw E(400, 'Check-out time must be later than check-in time'); });
  b.records.forEach((r) => {
    const exists = db.attendance.some((a) => a.employee_id === Number(r.employee_id) && a.attendance_date === b.attendance_date);
    const out = saveAttendance({ employeeId: r.employee_id, date: b.attendance_date, status: r.status, checkIn: r.check_in, checkOut: r.check_out, remarks: r.remarks, userId: user.id, note: 'Saved from daily attendance sheet' });
    if (exists) updated += 1; else created += 1;
    if (out.exceptions.length) flagged += 1;
  });
  return { success: true, message: `Attendance saved — ${created} new, ${updated} updated${flagged ? `, ${flagged} flagged by AttendSure` : ''}`, data: { created, updated, flagged } };
});
route('put', '/attendance/:id', ({ user, params, body: b }) => {
  need(user, 'attendance.mark');
  const row = byId('attendance', params.id); if (!row) throw E(404, 'Attendance record not found');
  if (!inScope(visibleIds(user), row.employee_id)) throw E(403, 'This employee is outside your team');
  if (!b.reason || b.reason.trim().length < 3) throw E(400, 'Please give a reason for this change (min 3 characters)');
  const r = saveAttendance({ employeeId: row.employee_id, date: row.attendance_date, status: b.status, checkIn: b.check_in, checkOut: b.check_out, remarks: b.remarks ?? row.remarks, mode: 'update', userId: user.id, note: b.reason });
  return { success: true, message: 'Attendance updated', data: r.record, exceptions: r.exceptions };
});
route('delete', '/attendance/:id', ({ user, params }) => {
  need(user, 'attendance.delete');
  const db = getDb(); const row = byId('attendance', params.id); if (!row) throw E(404, 'Attendance record not found');
  writeAudit({ attendanceId: row.id, employeeId: row.employee_id, date: row.attendance_date, action: 'DELETE', oldValues: { status: row.status, check_in: row.check_in, check_out: row.check_out, work_minutes: row.work_minutes, remarks: row.remarks, source: row.source }, newValues: null, userId: user.id, note: 'Record deleted by administrator' });
  db.attendance_exceptions.forEach((x) => { if (x.employee_id === row.employee_id && x.exception_date === row.attendance_date && x.status === 'Open') Object.assign(x, { status: 'Dismissed', resolution_note: 'Attendance record deleted', resolved_by: user.id, resolved_at: nowDT() }); });
  db.attendance = db.attendance.filter((a) => a.id !== row.id);
  return { success: true, message: 'Attendance record deleted' };
});
const HISTORY_SORT = { date: 'attendance_date', name: 'full_name', status: 'status', hours: 'work_minutes' };
route('get', '/attendance/history', ({ user, query: q }) => {
  sweepMissingCheckouts();
  const list = filterHistory(user, q); const s = ATT_STATS(list);
  const key = HISTORY_SORT[q.sort || 'date'] || 'attendance_date';
  const rows = list.map(historyRow).sort((a, b) => cmp(a[key], b[key]) * (q.order === 'asc' ? 1 : -1) || b.id - a.id);
  const page = paginate(rows, q, 15);
  return { success: true, ...page, summary: { total: s.records, attended: s.attended, countable: s.countable, late: s.late, absent: s.absent, flagged: s.flagged, total_hours: s.total_hours, avg_hours: s.avg_hours, attendance_percentage: s.attendance_percentage } };
});
route('get', '/attendance/export', async ({ user, query: q }) => {
  const rows = filterHistory(user, q).map(historyRow).sort((a, b) => cmp(b.attendance_date, a.attendance_date) || cmp(a.full_name, b.full_name));
  rows.forEach((r) => { r.flag = r.is_flagged ? 'Flagged' : ''; });
  return { file: await exportFile({ format: q.format, filename: `peoplesync-attendance-${q.from || 'all'}-to-${q.to || todayLocal()}`, sheetName: 'Attendance', rows,
    columns: [['Date', 'attendance_date', 12], ['Employee ID', 'employee_code', 12], ['Name', 'full_name', 24], ['Department', 'department_name', 20], ['Designation', 'designation_title', 24], ['Shift', 'shift_name', 12],
      ['Status', 'status', 15], ['Check In', 'check_in', 10], ['Check Out', 'check_out', 10], ['Hours', 'work_hours', 8], ['Source', 'source', 8], ['AttendSure', 'flag', 11], ['Remarks', 'remarks', 30]].map(([header, key, width]) => ({ header, key, width })) }) };
});
route('get', '/attendance/:id/audit', ({ user, params }) => {
  const row = byId('attendance', params.id); if (!row) throw E(404, 'Attendance record not found');
  if (!inScope(visibleIds(user), row.employee_id)) throw E(403, 'This employee is outside your team');
  return { success: true, data: getDb().attendance_audit.filter((a) => a.attendance_id === row.id).sort((a, b) => cmp(b.created_at, a.created_at) || b.id - a.id).map(auditView) };
});
function auditView(a) {
  const e = byId('employees', a.employee_id); const u = byId('users', a.changed_by);
  return { ...a, employee_code: e?.employee_code || '—', full_name: e ? fullName(e) : 'Deleted employee', profile_image_url: e?.profile_image_url, changed_by_name: userName(a.changed_by) || 'System', changed_by_role: u ? byId('roles', u.role_id)?.display_name : null };
}

/* ---------- AttendSure ---------- */
route('get', '/attendsure/overview', ({ user }) => {
  need(user, 'attendance.corrections.approve');
  sweepMissingCheckouts();
  detectIncidents();
  const db = getDb(); const ids = visibleIds(user); const today = todayLocal(); const from = addDays(today, -29);
  const all = db.attendance_exceptions.filter((x) => inScope(ids, x.employee_id));
  const open = all.filter((x) => x.status === 'Open'); const recent = all.filter((x) => x.exception_date >= from);
  const trend = [...new Set(recent.map((x) => x.exception_date))].sort().map((d) => {
    const l = recent.filter((x) => x.exception_date === d);
    return { date: d, total: l.length, late: l.filter((x) => x.type === 'Late Arrival').length, early: l.filter((x) => x.type === 'Early Departure').length,
      missing: l.filter((x) => x.type === 'Missing Check-out').length, other: l.filter((x) => ['Duplicate Attempt', 'Short Hours'].includes(x.type)).length };
  });
  const counts = {}; recent.forEach((x) => { counts[x.employee_id] = (counts[x.employee_id] || 0) + 1; });
  const corr = db.attendance_corrections.filter((c) => inScope(ids, c.employee_id));
  return {
    success: true,
    data: {
      totals: { open: recent.filter((x) => x.status === 'Open').length, resolved: recent.filter((x) => x.status === 'Resolved').length, dismissed: recent.filter((x) => x.status === 'Dismissed').length, today: recent.filter((x) => x.exception_date === today).length, last_30_days: recent.length },
      by_type: EXCEPTION_TYPES.map((type) => ({ type, count: open.filter((x) => x.type === type).length })),
      by_severity: { High: open.filter((x) => x.severity === 'High').length, Medium: open.filter((x) => x.severity === 'Medium').length, Low: open.filter((x) => x.severity === 'Low').length },
      trend,
      top_employees: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, count]) => { const e = byId('employees', id); return { employee_id: e.id, full_name: fullName(e), employee_code: e.employee_code, profile_image_url: e.profile_image_url, department_name: byId('departments', e.department_id)?.name, count }; }),
      incidents: { detected: db.delay_incidents.filter((i) => i.status === 'Detected').length, latest: [...db.delay_incidents].filter((i) => i.status === 'Detected').sort((a, b) => cmp(b.incident_date, a.incident_date))[0] || null },
      corrections: { pending: corr.filter((c) => c.status === 'Pending').length, approved_30d: corr.filter((c) => c.status === 'Approved' && c.reviewed_at >= from).length, rejected_30d: corr.filter((c) => c.status === 'Rejected' && c.reviewed_at >= from).length },
    },
  };
});
route('get', '/attendsure/exceptions', ({ user, query: q }) => {
  const db = getDb(); const ids = visibleIds(user);
  const rows = db.attendance_exceptions.filter((x) => {
    if (!inScope(ids, x.employee_id)) return false;
    const e = byId('employees', x.employee_id);
    if (q.status && x.status !== q.status) return false; if (q.type && x.type !== q.type) return false; if (q.severity && x.severity !== q.severity) return false;
    if (q.from && x.exception_date < q.from) return false; if (q.to && x.exception_date > q.to) return false;
    if (q.employee_id && x.employee_id !== Number(q.employee_id)) return false; if (q.department_id && e?.department_id !== Number(q.department_id)) return false;
    if (q.search && !(like(fullName(e), q.search) || like(e?.employee_code, q.search))) return false;
    return true;
  }).sort((a, b) => (b.status === 'Open') - (a.status === 'Open') || cmp(b.exception_date, a.exception_date) || ['High', 'Medium', 'Low'].indexOf(a.severity) - ['High', 'Medium', 'Low'].indexOf(b.severity) || b.id - a.id)
    .map((x) => {
      const e = byId('employees', x.employee_id); const a = byId('attendance', x.attendance_id);
      const pc = db.attendance_corrections.find((c) => c.employee_id === x.employee_id && c.correction_date === x.exception_date && c.status === 'Pending');
      return { ...x, employee_code: e?.employee_code, full_name: fullName(e), profile_image_url: e?.profile_image_url, department_name: byId('departments', e?.department_id)?.name,
        attendance_status: a?.status || null, check_in: a?.check_in, check_out: a?.check_out, work_minutes: a?.work_minutes, resolved_by_name: x.resolved_by ? userName(x.resolved_by) : null, pending_correction_id: pc?.id || null };
    });
  return { success: true, ...paginate(rows, q, 15) };
});
route('patch', '/attendsure/exceptions/:id', ({ user, params, body }) => {
  need(user, 'attendance.corrections.approve');
  const x = byId('attendance_exceptions', params.id); if (!x) throw E(404, 'Exception not found');
  if (!canApproveFor(user, x.employee_id)) throw E(403, "Only the employee's manager or HR can resolve this exception");
  if (x.status !== 'Open') throw E(409, `This exception is already ${x.status.toLowerCase()}`);
  if (!body.note || body.note.trim().length < 3) throw E(400, 'Please add a short note (min 3 characters)');
  Object.assign(x, { status: body.status, resolution_note: body.note, resolved_by: user.id, resolved_at: nowDT() });
  refreshFlag(x.employee_id, x.exception_date);
  emit('exception', { ...employeeEventInfo(x.employee_id), action: body.status.toUpperCase(), types: [x.type], date: x.exception_date, actor_user_id: user.id });
  return { success: true, message: `Exception marked as ${body.status.toLowerCase()}` };
});
route('post', '/attendsure/scan', ({ user }) => {
  need(user, 'attendance.corrections.approve');
  const flagged = sweepMissingCheckouts(true);
  const incidents = detectIncidents(14);
  const parts = [flagged && `${flagged} missing check-out(s) flagged`, incidents && `${incidents} delay incident(s) detected`].filter(Boolean);
  return { success: true, message: parts.length ? `AttendSure scan complete: ${parts.join(', ')}` : 'AttendSure scan complete. No new exceptions.', data: { flagged, incidents } };
});
function corrView(c) {
  const db = getDb(); const e = byId('employees', c.employee_id); const ru = byId('users', c.reviewed_by);
  const open = db.attendance_exceptions.filter((x) => x.employee_id === c.employee_id && x.exception_date === c.correction_date && x.status === 'Open').map((x) => x.type);
  return { ...c, employee_code: e?.employee_code, full_name: fullName(e), profile_image_url: e?.profile_image_url, department_name: byId('departments', e?.department_id)?.name,
    reviewed_by_name: c.reviewed_by ? userName(c.reviewed_by) : null, reviewed_by_role: ru ? byId('roles', ru.role_id)?.display_name : null, open_exceptions: open.length ? open.join(', ') : null };
}
route('get', '/attendsure/corrections', ({ user, query: q }) => {
  const db = getDb(); let scope;
  if (q.view === 'team') { need(user, 'attendance.corrections.approve'); scope = reviewable(user); } else scope = user.employee_id ? [user.employee_id] : [];
  const rows = db.attendance_corrections.filter((c) => inScope(scope, c.employee_id) && (!q.status || c.status === q.status))
    .map(corrView).filter((c) => !q.search || like(c.full_name, q.search) || like(c.employee_code, q.search))
    .sort((a, b) => (b.status === 'Pending') - (a.status === 'Pending') || cmp(b.created_at, a.created_at) || b.id - a.id);
  return { success: true, ...paginate(rows, q, 15) };
});
route('post', '/attendsure/corrections', ({ user, body: b }) => {
  const empId = user.employee_id; if (!empId) throw E(400, 'Only employees can request corrections');
  const db = getDb(); const today = todayLocal();
  if (b.correction_date > today) throw E(400, 'You cannot request a correction for a future date');
  if (b.correction_date < addDays(today, -30)) throw E(400, 'Corrections can only be requested within 30 days');
  if (!b.requested_check_in || !b.requested_check_out) throw E(400, 'Check-in and check-out times are required');
  if (normTime(b.requested_check_out) <= normTime(b.requested_check_in)) throw E(400, 'Requested check-out must be later than check-in');
  if (!b.reason || b.reason.trim().length < 10) throw E(400, 'Please explain the correction (min 10 characters)');
  if (b.correction_date < byId('employees', empId).joining_date) throw E(400, 'Date is before your joining date');
  if (db.attendance_corrections.some((c) => c.employee_id === empId && c.correction_date === b.correction_date && c.status === 'Pending')) throw E(409, 'You already have a pending correction request for this date');
  const orig = db.attendance.find((a) => a.employee_id === empId && a.attendance_date === b.correction_date);
  if (orig?.status === 'Leave') throw E(400, 'This date is covered by approved leave — cancel the leave instead');
  const c = insert('attendance_corrections', { employee_id: empId, attendance_id: orig?.id || null, correction_date: b.correction_date, original_status: orig?.status || null,
    original_check_in: orig?.check_in || null, original_check_out: orig?.check_out || null, requested_status: b.requested_status, requested_check_in: normTime(b.requested_check_in),
    requested_check_out: normTime(b.requested_check_out), reason: b.reason.trim(), status: 'Pending', reviewed_by: null, reviewed_at: null, review_comment: null });
  notify(approverUserIds(empId, user.id), 'Attendance correction pending', `${user.full_name} requested a correction for ${b.correction_date}`, '/attendsure?tab=corrections');
  emit('correction', { ...employeeEventInfo(empId), action: 'SUBMITTED', date: b.correction_date, actor_user_id: user.id });
  return { status: 201, body: { success: true, message: 'Correction request submitted for approval', data: corrView(c) } };
});
route('patch', '/attendsure/corrections/:id/review', ({ user, params, body }) => {
  need(user, 'attendance.corrections.approve');
  const db = getDb(); const c = byId('attendance_corrections', params.id); if (!c) throw E(404, 'Correction request not found');
  if (c.employee_id === user.employee_id) throw E(403, 'You cannot review your own correction request');
  if (!canApproveFor(user, c.employee_id)) throw E(403, "Only the employee's reporting manager or HR can review this request");
  if (c.status !== 'Pending') throw E(409, `This request has already been ${c.status.toLowerCase()}`);
  if (body.decision === 'Rejected' && (!body.comment || body.comment.trim().length < 3)) throw E(400, 'Please give a reason when rejecting');
  Object.assign(c, { status: body.decision, reviewed_by: user.id, reviewed_at: nowDT(), review_comment: body.comment || null });
  if (body.decision === 'Approved') {
    const saved = saveAttendance({ employeeId: c.employee_id, date: c.correction_date, status: c.requested_status, checkIn: c.requested_check_in, checkOut: c.requested_check_out,
      remarks: `Corrected via request #${c.id}`, action: 'CORRECTION_APPROVED', userId: user.id, correctionId: c.id, note: body.comment || c.reason.slice(0, 255) });
    c.attendance_id = saved.record.id;
    db.attendance_exceptions.forEach((x) => { if (x.employee_id === c.employee_id && x.exception_date === c.correction_date && x.status === 'Open') Object.assign(x, { status: 'Resolved', resolved_by: user.id, resolved_at: nowDT(), resolution_note: `Resolved by approved correction #${c.id}` }); });
    refreshFlag(c.employee_id, c.correction_date);
  }
  emit('correction', { ...employeeEventInfo(c.employee_id), action: body.decision.toUpperCase(), date: c.correction_date, actor_user_id: user.id, reviewer: user.full_name });
  notify([userIdForEmployee(c.employee_id)], `Correction ${body.decision.toLowerCase()}`, `Your attendance correction for ${c.correction_date} was ${body.decision.toLowerCase()} by ${user.full_name}${body.comment ? `: “${body.comment}”` : ''}`, '/attendsure?tab=corrections');
  return { success: true, message: `Correction request ${body.decision.toLowerCase()}`, data: corrView(c) };
});
route('patch', '/attendsure/corrections/:id/cancel', ({ user, params }) => {
  const c = byId('attendance_corrections', params.id); if (!c) throw E(404, 'Correction request not found');
  if (c.employee_id !== user.employee_id) throw E(403, 'You can only cancel your own requests');
  if (c.status !== 'Pending') throw E(409, 'Only pending requests can be cancelled');
  c.status = 'Cancelled';
  return { success: true, message: 'Correction request cancelled' };
});
route('get', '/attendsure/audit', ({ user, query: q }) => {
  need(user, 'attendance.audit.view');
  const ids = visibleIds(user);
  const rows = getDb().attendance_audit.filter((a) => {
    if (!inScope(ids, a.employee_id)) return false;
    if (q.employee_id && a.employee_id !== Number(q.employee_id)) return false; if (q.action && a.action !== q.action) return false;
    if (q.from && a.attendance_date < q.from) return false; if (q.to && a.attendance_date > q.to) return false;
    const e = byId('employees', a.employee_id);
    if (q.department_id && e?.department_id !== Number(q.department_id)) return false;
    if (q.search && !(like(fullName(e), q.search) || like(e?.employee_code, q.search))) return false;
    return true;
  }).sort((a, b) => cmp(b.created_at, a.created_at) || b.id - a.id).map(auditView);
  return { success: true, ...paginate(rows, q, 20) };
});

/* ---------- leave ---------- */
function leaveView(l) {
  const e = byId('employees', l.employee_id); const lt = byId('leave_types', l.leave_type_id);
  return { ...l, leave_type: lt?.name, leave_code: lt?.code, employee_code: e?.employee_code, full_name: fullName(e), profile_image_url: e?.profile_image_url,
    department_name: byId('departments', e?.department_id)?.name, reviewed_by_name: l.reviewed_by ? userName(l.reviewed_by) : null };
}
function leaveList(user, q) {
  let scope;
  if (q.view === 'team') { need(user, 'leave.approve'); scope = reviewable(user); } else scope = user.employee_id ? [user.employee_id] : [];
  return getDb().leave_requests.filter((l) => {
    if (!inScope(scope, l.employee_id)) return false;
    if (q.status && l.status !== q.status) return false; if (q.leave_type_id && l.leave_type_id !== Number(q.leave_type_id)) return false;
    if (q.department_id && byId('employees', l.employee_id)?.department_id !== Number(q.department_id)) return false;
    if (q.from && l.end_date < q.from) return false; if (q.to && l.start_date > q.to) return false;
    return true;
  }).map(leaveView).filter((l) => !q.search || like(l.full_name, q.search) || like(l.employee_code, q.search));
}
route('get', '/leaves/types', () => ({ success: true, data: getDb().leave_types }));
route('get', '/leaves/balance', ({ user, query: q }) => {
  const empId = q.employee_id ? Number(q.employee_id) : user.employee_id;
  if (!empId) return { success: true, data: [] };
  if (!inScope(visibleIds(user), empId)) throw E(403, 'You do not have permission to perform this action');
  const year = todayLocal().slice(0, 4); const db = getDb();
  return { success: true, data: db.leave_types.map((lt) => {
    const mine = db.leave_requests.filter((l) => l.employee_id === empId && l.leave_type_id === lt.id && l.start_date.startsWith(year));
    const used = mine.filter((l) => l.status === 'Approved').reduce((s, l) => s + n(l.total_days), 0);
    const pending = mine.filter((l) => l.status === 'Pending').reduce((s, l) => s + n(l.total_days), 0);
    return { ...lt, used, pending, remaining: Math.max(0, lt.annual_quota - used) };
  }) };
});
route('get', '/leaves', async ({ user, query: q }) => {
  const rows = leaveList(user, q);
  if (q.format) {
    return { file: await exportFile({ format: q.format, filename: `peoplesync-leave-report-${todayLocal()}`, sheetName: 'Leave', rows: rows.sort((a, b) => cmp(b.start_date, a.start_date)),
      columns: [['Employee ID', 'employee_code'], ['Name', 'full_name', 24], ['Department', 'department_name', 20], ['Leave Type', 'leave_type'], ['From', 'start_date'], ['To', 'end_date'], ['Days', 'total_days', 8],
        ['Status', 'status'], ['Reason', 'reason', 40], ['Reviewed By', 'reviewed_by_name', 22], ['Comment', 'review_comment', 30]].map(([header, key, width]) => ({ header, key, width })) }) };
  }
  const sorted = rows.sort((a, b) => (b.status === 'Pending') - (a.status === 'Pending') || cmp(b.created_at, a.created_at) || b.id - a.id);
  const c = (s) => rows.filter((l) => l.status === s).length;
  return { success: true, ...paginate(sorted, q, 15), counts: { total: rows.length, pending: c('Pending'), approved: c('Approved'), rejected: c('Rejected') } };
});
route('post', '/leaves', ({ user, body: b }) => {
  const empId = user.employee_id; if (!empId) throw E(400, 'Only employees can apply for leave');
  const db = getDb();
  if (!b.start_date || !b.end_date || b.end_date < b.start_date) throw E(400, 'End date cannot be before start date');
  if (b.start_date < addDays(todayLocal(), -30)) throw E(400, 'Leave cannot be backdated by more than 30 days');
  if (!b.reason || b.reason.trim().length < 5) throw E(400, 'Please describe the reason (min 5 characters)');
  const type = byId('leave_types', b.leave_type_id); if (!type) throw E(400, 'Invalid leave type');
  const dates = leaveDates(b.start_date, b.end_date); if (!dates.length) throw E(400, 'The selected range has no working days');
  const total = b.half_day ? 0.5 : dates.length;
  const overlap = db.leave_requests.find((l) => l.employee_id === empId && ['Pending', 'Approved'].includes(l.status) && l.start_date <= b.end_date && l.end_date >= b.start_date);
  if (overlap) throw E(409, `Overlaps with an existing request (${overlap.start_date} → ${overlap.end_date})`);
  if (type.annual_quota > 0) {
    const used = db.leave_requests.filter((l) => l.employee_id === empId && l.leave_type_id === type.id && ['Pending', 'Approved'].includes(l.status) && l.start_date.startsWith(b.start_date.slice(0, 4))).reduce((s, l) => s + n(l.total_days), 0);
    if (used + total > type.annual_quota) throw E(400, `Insufficient ${type.name} balance — ${type.annual_quota - used} day(s) remaining`);
  }
  const l = insert('leave_requests', { employee_id: empId, leave_type_id: type.id, start_date: b.start_date, end_date: b.end_date, total_days: total, reason: b.reason.trim(), status: 'Pending', reviewed_by: null, reviewed_at: null, review_comment: null });
  notify(approverUserIds(empId, user.id), 'New leave request', `${user.full_name} applied for ${total} day(s) of ${type.name}`, '/leave?view=team');
  emit('leave', { ...employeeEventInfo(empId), action: 'SUBMITTED', days: total, leave_type: type.name, actor_user_id: user.id });
  return { status: 201, body: { success: true, message: 'Leave request submitted', data: leaveView(l) } };
});
route('patch', '/leaves/:id/review', ({ user, params, body }) => {
  need(user, 'leave.approve');
  const l = byId('leave_requests', params.id); if (!l) throw E(404, 'Leave request not found');
  if (!canApproveFor(user, l.employee_id)) throw E(403, 'Only the reporting manager or HR can review this request');
  if (l.status !== 'Pending') throw E(409, `This request is already ${l.status.toLowerCase()}`);
  if (body.decision === 'Rejected' && (!body.comment || body.comment.trim().length < 3)) throw E(400, 'Please give a reason when rejecting');
  Object.assign(l, { status: body.decision, reviewed_by: user.id, reviewed_at: nowDT(), review_comment: body.comment || null });
  if (body.decision === 'Approved') {
    leaveDates(l.start_date, l.end_date).forEach((d) => saveAttendance({ employeeId: l.employee_id, date: d, status: n(l.total_days) === 0.5 ? 'Half Day' : 'Leave', remarks: `Approved leave #${l.id}`, action: 'LEAVE_SYNC', userId: user.id, note: `Approved leave #${l.id}` }));
  }
  emit('leave', { ...employeeEventInfo(l.employee_id), action: body.decision.toUpperCase(), actor_user_id: user.id, reviewer: user.full_name });
  notify([userIdForEmployee(l.employee_id)], `Leave ${body.decision.toLowerCase()}`, `Your leave from ${l.start_date} to ${l.end_date} was ${body.decision.toLowerCase()} by ${user.full_name}`, '/leave');
  return { success: true, message: `Leave request ${body.decision.toLowerCase()}`, data: leaveView(l) };
});
route('patch', '/leaves/:id/cancel', ({ user, params }) => {
  const l = byId('leave_requests', params.id); if (!l) throw E(404, 'Leave request not found');
  if (l.employee_id !== user.employee_id) throw E(403, 'You can only cancel your own requests');
  if (l.status !== 'Pending') throw E(409, 'Only pending requests can be cancelled');
  l.status = 'Cancelled';
  return { success: true, message: 'Leave request cancelled' };
});

/* ---------- reports ---------- */
function isoWeekKey(d) {
  const dt = new Date(`${d}T00:00:00Z`); const day = dt.getUTCDay() || 7; dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const y = dt.getUTCFullYear(); const wk = Math.ceil(((dt - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7); return `${y}-${String(wk).padStart(2, '0')}`;
}
function reportData(user, q) {
  const db = getDb(); const to = q.to || todayLocal(); const from = q.from || startOfMonth(to);
  if (from > to) throw E(400, '"From" date must be before "To" date');
  const ids = visibleIds(user);
  const deptOf = (id) => byId('employees', id)?.department_id;
  const att = db.attendance.filter((a) => inScope(ids, a.employee_id) && a.attendance_date >= from && a.attendance_date <= to
    && (!q.department_id || deptOf(a.employee_id) === Number(q.department_id)) && (!q.employee_id || a.employee_id === Number(q.employee_id)));
  const group = (keyFn) => { const m = new Map(); att.forEach((a) => { const k = keyFn(a); if (!m.has(k)) m.set(k, []); m.get(k).push(a); }); return m; };
  const daily = [...group((a) => a.attendance_date)].sort((a, b) => cmp(a[0], b[0])).map(([period, l]) => ({ period, ...ATT_STATS(l) }));
  const weekly = [...group((a) => isoWeekKey(a.attendance_date))].sort((a, b) => cmp(a[0], b[0])).map(([, l]) => ({ period: l.map((a) => a.attendance_date).sort()[0], ...ATT_STATS(l) }));
  const monthly = [...group((a) => a.attendance_date.slice(0, 7))].sort((a, b) => cmp(a[0], b[0])).map(([period, l]) => ({ period, ...ATT_STATS(l) }));
  const department = [...group((a) => byId('departments', deptOf(a.employee_id))?.name || 'Unassigned')].sort((a, b) => cmp(a[0], b[0])).map(([dname, l]) => ({ department: dname, ...ATT_STATS(l) }));
  const employee = [...group((a) => a.employee_id)].map(([id, l]) => { const e = byId('employees', id); return { employee_id: id, employee_code: e.employee_code, full_name: fullName(e), department: byId('departments', e.department_id)?.name || 'Unassigned', ...ATT_STATS(l) }; }).sort((a, b) => cmp(a.full_name, b.full_name));
  const late = att.filter((a) => a.status === 'Late').map((a) => {
    const e = byId('employees', a.employee_id); const s = byId('shifts', a.shift_id);
    return { attendance_date: a.attendance_date, employee_code: e.employee_code, full_name: fullName(e), department: byId('departments', e.department_id)?.name || 'Unassigned', shift_name: s?.name, shift_start: s?.start_time, check_in: a.check_in, minutes_late: Math.max(0, timeToMinutes(a.check_in) - timeToMinutes(s?.start_time)) };
  }).sort((a, b) => cmp(b.attendance_date, a.attendance_date) || b.minutes_late - a.minutes_late).slice(0, 500);
  const lv = db.leave_requests.filter((l) => inScope(ids, l.employee_id) && l.start_date <= to && l.end_date >= from && (!q.department_id || deptOf(l.employee_id) === Number(q.department_id)) && (!q.employee_id || l.employee_id === Number(q.employee_id)));
  const byType = db.leave_types.map((t) => { const l = lv.filter((x) => x.leave_type_id === t.id); return { leave_type: t.name, requests: l.length, approved_days: l.filter((x) => x.status === 'Approved').reduce((s, x) => s + n(x.total_days), 0) }; }).filter((x) => x.requests);
  const byStatus = ['Pending', 'Approved', 'Rejected', 'Cancelled'].map((status) => ({ status, count: lv.filter((x) => x.status === status).length })).filter((x) => x.count);
  const ex = db.attendance_exceptions.filter((x) => inScope(ids, x.employee_id) && x.exception_date >= from && x.exception_date <= to && (!q.department_id || deptOf(x.employee_id) === Number(q.department_id)) && (!q.employee_id || x.employee_id === Number(q.employee_id)));
  const exceptions = EXCEPTION_TYPES.map((type) => { const l = ex.filter((x) => x.type === type); return { type, total: l.length, open: l.filter((x) => x.status === 'Open').length, resolved: l.filter((x) => x.status === 'Resolved').length, dismissed: l.filter((x) => x.status === 'Dismissed').length }; }).filter((x) => x.total);
  return { range: { from, to }, summary: ATT_STATS(att), daily, weekly, monthly, department, employee, late, leave: { by_type: byType, by_status: byStatus }, exceptions };
}
route('get', '/reports', ({ user, query }) => { need(user, 'reports.view'); return { success: true, data: reportData(user, query) }; });
route('get', '/reports/export', async ({ user, query: q }) => {
  need(user, 'reports.view');
  const d = reportData(user, q); const type = q.type || 'employee';
  const C = (arr) => arr.map(([header, key, width]) => ({ header, key, width }));
  const P = ['Attendance %', 'attendance_percentage', 13];
  const defs = {
    daily: { rows: d.daily, columns: C([['Date', 'period'], ['Present', 'present'], ['Late', 'late'], ['WFH', 'wfh'], ['Half Day', 'half_day'], ['Absent', 'absent'], ['Leave', 'on_leave'], P]) },
    weekly: { rows: d.weekly, columns: C([['Week Starting', 'period'], ['Late', 'late'], ['Absent', 'absent'], ['Leave', 'on_leave'], ['Avg Hours', 'avg_hours'], P]) },
    monthly: { rows: d.monthly, columns: C([['Month', 'period'], ['Late', 'late'], ['Absent', 'absent'], ['Leave', 'on_leave'], ['Avg Hours', 'avg_hours'], P]) },
    department: { rows: d.department, columns: C([['Department', 'department', 24], ['Employees', 'employees'], ['Late', 'late'], ['Absent', 'absent'], ['Leave', 'on_leave'], ['Avg Hours', 'avg_hours'], P]) },
    employee: { rows: d.employee, columns: C([['Employee ID', 'employee_code'], ['Name', 'full_name', 24], ['Department', 'department', 20], ['Days', 'days'], ['Present', 'present'], ['Late', 'late'], ['Absent', 'absent'], ['Half Day', 'half_day'], ['WFH', 'wfh'], ['Leave', 'on_leave'], ['Total Hours', 'total_hours'], ['Avg Hours', 'avg_hours'], P]) },
    late: { rows: d.late, columns: C([['Date', 'attendance_date'], ['Employee ID', 'employee_code'], ['Name', 'full_name', 24], ['Department', 'department', 20], ['Shift', 'shift_name'], ['Shift Start', 'shift_start'], ['Check In', 'check_in'], ['Minutes Late', 'minutes_late']]) },
    leave: { rows: d.leave.by_type, columns: C([['Leave Type', 'leave_type', 22], ['Requests', 'requests'], ['Approved Days', 'approved_days']]) },
    exceptions: { rows: d.exceptions, columns: C([['Exception Type', 'type', 22], ['Total', 'total'], ['Open', 'open'], ['Resolved', 'resolved'], ['Dismissed', 'dismissed']]) },
  };
  return { file: await exportFile({ format: q.format, filename: `peoplesync-${type}-report-${d.range.from}-to-${d.range.to}`, sheetName: `${type} report`, ...defs[type] }) };
});

/* ---------- organisation CRUD ---------- */
function crud(table, path, { list, validate, label, beforeDelete }) {
  route('get', path, ({ user }) => ({ success: true, data: list(user) }));
  route('post', path, ({ user, body }) => { need(user, 'org.manage'); const row = insert(table, validate(body)); return { status: 201, body: { success: true, message: `${label} created`, data: row } }; });
  route('put', `${path}/:id`, ({ user, body, params }) => { need(user, 'org.manage'); const row = byId(table, params.id); if (!row) throw E(404, `${label} not found`); Object.assign(row, validate(body, row.id), { updated_at: nowDT() }); return { success: true, message: `${label} updated` }; });
  route('delete', `${path}/:id`, ({ user, params }) => { need(user, 'org.manage'); const row = byId(table, params.id); if (!row) throw E(404, `${label} not found`); beforeDelete?.(row); getDb()[table] = getDb()[table].filter((r) => r.id !== row.id); return { success: true, message: `${label} deleted` }; });
}
crud('departments', '/departments', {
  label: 'Department',
  list: () => { const db = getDb(); return [...db.departments].sort((a, b) => cmp(a.name, b.name)).map((d) => { const h = byId('employees', d.head_employee_id); return { ...d, head_name: fullName(h), head_image: h?.profile_image_url, employee_count: db.employees.filter((e) => e.department_id === d.id && e.status !== 'Inactive').length, designation_count: db.designations.filter((g) => g.department_id === d.id).length }; }); },
  validate: (b, self) => {
    const name = String(b.name || '').trim(); const code = String(b.code || '').trim().toUpperCase();
    if (name.length < 2) throw E(400, 'Department name is required'); if (!/^[A-Z0-9-]{2,12}$/.test(code)) throw E(400, 'Code must be 2–12 letters, numbers or dashes');
    if (getDb().departments.some((d) => d.id !== self && (d.name.toLowerCase() === name.toLowerCase() || d.code === code))) throw E(409, 'A record with the same unique value already exists');
    return { name, code, description: b.description || null, head_employee_id: intOr(b.head_employee_id) };
  },
  beforeDelete: (d) => { const c = getDb().employees.filter((e) => e.department_id === d.id).length; if (c) throw E(409, `Cannot delete — ${c} employee(s) still belong to this department. Reassign them first.`); getDb().designations.forEach((g) => { if (g.department_id === d.id) g.department_id = null; }); },
});
crud('designations', '/designations', {
  label: 'Designation',
  list: () => { const db = getDb(); return db.designations.map((g) => ({ ...g, department_name: byId('departments', g.department_id)?.name || null, employee_count: db.employees.filter((e) => e.designation_id === g.id).length })).sort((a, b) => cmp(a.department_name, b.department_name) || b.level - a.level || cmp(a.title, b.title)); },
  validate: (b) => { const title = String(b.title || '').trim(); if (title.length < 2) throw E(400, 'Designation title is required'); return { title, department_id: intOr(b.department_id), level: Number(b.level) || 1 }; },
  beforeDelete: (g) => { const c = getDb().employees.filter((e) => e.designation_id === g.id).length; if (c) throw E(409, `Cannot delete — ${c} employee(s) hold this designation`); },
});
crud('shifts', '/shifts', {
  label: 'Shift',
  list: () => { const db = getDb(); return [...db.shifts].sort((a, b) => b.is_default - a.is_default || cmp(a.start_time, b.start_time)).map((s) => ({ ...s, employee_count: db.employees.filter((e) => e.shift_id === s.id).length })); },
  validate: (b, self) => {
    const st = normTime(b.start_time); const en = normTime(b.end_time);
    if (!b.name || b.name.trim().length < 2) throw E(400, 'Shift name is required'); if (!st || !en || en <= st) throw E(400, 'Shift end must be after shift start');
    if (b.is_default) getDb().shifts.forEach((s) => { s.is_default = 0; });
    const out = { name: b.name.trim(), start_time: st, end_time: en, late_grace_minutes: Number(b.late_grace_minutes), early_exit_grace_minutes: Number(b.early_exit_grace_minutes), half_day_minutes: Number(b.half_day_minutes), is_default: b.is_default ? 1 : 0 };
    if (self && !b.is_default && !getDb().shifts.some((s) => s.id !== self && s.is_default)) out.is_default = 1;
    return out;
  },
  beforeDelete: (s) => { if (s.is_default) throw E(409, 'The default shift cannot be deleted. Set another shift as default first.'); getDb().employees.forEach((e) => { if (e.shift_id === s.id) e.shift_id = null; }); },
});
crud('events', '/events', {
  label: 'Event',
  list: () => getDb().events.filter((e) => e.event_date >= addDays(todayLocal(), -90)).sort((a, b) => cmp(a.event_date, b.event_date)),
  validate: (b) => { if (!b.title || b.title.trim().length < 3 || !b.event_date) throw E(400, 'Event title (min 3 characters) and date are required'); return { title: b.title.trim(), event_type: b.event_type || 'Other', event_date: b.event_date, description: b.description || null, created_by: 1 }; },
});

/* ---------- settings, users, roles ---------- */
route('get', '/settings/company', () => { const s = getDb().company_settings; return { success: true, data: { ...s, working_days: s.working_days.split(',').map(Number) } }; });
route('put', '/settings/company', ({ user, body: b }) => {
  need(user, 'settings.manage');
  if (!b.company_name || b.company_name.trim().length < 2) throw E(400, 'Company name is required');
  if (!b.working_days?.length) throw E(400, 'Select at least one working day');
  Object.assign(getDb().company_settings, { company_name: b.company_name, legal_name: b.legal_name || null, email: b.email || null, phone: b.phone || null, website: b.website || null, address: b.address || null, timezone: b.timezone || 'Asia/Kolkata', working_days: [...new Set(b.working_days)].sort().join(',') });
  return { success: true, message: 'Company settings saved' };
});
route('get', '/users', ({ user }) => {
  need(user, 'users.manage');
  const db = getDb(); const order = { admin: 0, manager: 1, employee: 2 };
  return { success: true, data: db.users.map((u) => { const r = byId('roles', u.role_id); const e = byId('employees', u.employee_id); return { id: u.id, email: u.email, is_active: u.is_active, last_login_at: u.last_login_at, created_at: u.created_at, role: r.name, role_name: r.display_name, employee_id: e?.id, employee_code: e?.employee_code, full_name: fullName(e), profile_image_url: e?.profile_image_url, department_name: byId('departments', e?.department_id)?.name }; })
    .sort((a, b) => order[a.role] - order[b.role] || cmp(a.full_name, b.full_name)) };
});
route('patch', '/users/:id', ({ user, params, body }) => {
  need(user, 'users.manage');
  const u = byId('users', params.id); if (!u) throw E(404, 'User not found');
  if (u.id === user.id) throw E(400, 'You cannot change your own role or status');
  if (body.role) u.role_id = getDb().roles.find((r) => r.name === body.role).id;
  if (typeof body.is_active === 'boolean') u.is_active = body.is_active ? 1 : 0;
  return { success: true, message: 'User updated' };
});
route('post', '/users/:id/reset-password', ({ user, params }) => {
  need(user, 'users.manage');
  const u = byId('users', params.id); if (!u) throw E(404, 'User not found');
  const temp = `Ps@${Math.floor(100000 + Math.random() * 900000)}`; u.password = temp;
  return { success: true, message: `Temporary password for ${u.email}: ${temp}`, data: { temporary_password: temp } };
});
route('get', '/roles', ({ user }) => {
  need(user, 'roles.manage');
  const db = getDb();
  return { success: true, data: {
    roles: db.roles.map((r) => ({ ...r, users: db.users.filter((u) => u.role_id === r.id).length, permissions: db.role_permissions.filter((rp) => rp.role_id === r.id).map((rp) => byId('permissions', rp.permission_id)?.code) })),
    permissions: [...db.permissions].sort((a, b) => cmp(a.module, b.module) || a.id - b.id),
  } };
});
route('put', '/roles/:id/permissions', ({ user, params, body }) => {
  need(user, 'roles.manage');
  const db = getDb(); const role = byId('roles', params.id); if (!role) throw E(404, 'Role not found');
  if (role.name === 'admin') throw E(400, 'The HR Admin role always has full access and cannot be edited');
  db.role_permissions = db.role_permissions.filter((rp) => rp.role_id !== role.id)
    .concat(db.permissions.filter((p) => (body.permissions || []).includes(p.code)).map((p) => ({ role_id: role.id, permission_id: p.id })));
  return { success: true, message: `Permissions updated for ${role.display_name}` };
});

/* ---------- notifications & search ---------- */
route('get', '/notifications', ({ user }) => {
  const mine = getDb().notifications.filter((x) => x.user_id === user.id).sort((a, b) => cmp(b.created_at, a.created_at) || b.id - a.id);
  return { success: true, data: mine.slice(0, 30), unread: mine.filter((x) => !x.is_read).length };
});
route('patch', '/notifications/read-all', ({ user }) => { getDb().notifications.forEach((x) => { if (x.user_id === user.id) x.is_read = 1; }); return { success: true, message: 'All notifications marked as read' }; });
route('patch', '/notifications/:id/read', ({ user, params }) => { const x = byId('notifications', params.id); if (x && x.user_id === user.id) x.is_read = 1; return { success: true }; });
route('get', '/search', ({ user, query }) => {
  const q = String(query.q || '').trim(); if (q.length < 2) return { success: true, data: { employees: [] } };
  const ids = visibleIds(user);
  return { success: true, data: { employees: getDb().employees.filter((e) => inScope(ids, e.id) && (like(fullName(e), q) || like(e.email, q) || like(e.employee_code, q)))
    .sort((a, b) => cmp(a.first_name, b.first_name)).slice(0, 8).map((e) => ({ id: e.id, employee_code: e.employee_code, full_name: fullName(e), email: e.email, profile_image_url: e.profile_image_url, department_name: byId('departments', e.department_id)?.name, designation_title: byId('designations', e.designation_id)?.title })) } };
});

/* ---------- Tamper-proof audit trail ---------- */
route('get', '/attendsure/audit/verify', ({ user }) => {
  need(user, 'attendance.audit.view');
  const db = getDb();
  const entries = [...db.attendance_audit].sort((a, b) => a.id - b.id);
  const res = verifyChain(entries);
  const broken = res.brokenAt ? entries.find((e) => e.id === res.brokenAt) : null;
  return { success: true, data: {
    ...res, verified_at: nowDT(), fingerprint: res.valid ? res.lastHash : null, first_id: entries[0]?.id || null, last_id: entries.at(-1)?.id || null,
    broken_entry: broken ? auditView(broken) : null, simulation_active: Boolean(db.tamper_sim), demo: true,
  } };
});
route('post', '/attendsure/audit/simulate-tamper', ({ user }) => {
  if (user.role !== 'admin') throw E(403, 'Only HR Admin can run the tampering simulation');
  const db = getDb();
  if (db.tamper_sim) throw E(409, 'A tampering simulation is already active. Undo it first.');
  const cutoff = addDays(todayLocal(), -7);
  const target = [...db.attendance_audit].reverse().find((a) => ['CHECK_IN', 'CHECK_OUT', 'CREATE'].includes(a.action) && a.attendance_date < cutoff
    && a.new_values?.check_in && a.new_values.check_in > '09:30:00' && byId('attendance', a.attendance_id));
  if (!target) throw E(404, 'No suitable audit entry found to tamper with');
  const att = byId('attendance', target.attendance_id);
  const original = { audit_new_values: JSON.parse(JSON.stringify(target.new_values)), attendance: { check_in: att.check_in, status: att.status } };
  // A "sneaky" direct database edit: change history to look on-time, WITHOUT updating the fingerprint
  const earlier = '09:05:00';
  target.new_values = { ...target.new_values, check_in: earlier, status: 'Present' };
  Object.assign(att, { check_in: earlier, status: 'Present' });
  db.tamper_sim = { audit_id: target.id, attendance_id: att.id, original };
  const e = byId('employees', target.employee_id);
  return { success: true, message: `Simulated a hidden database edit: ${fullName(e)}'s check-in on ${target.attendance_date} was changed to 9:05 AM. Now run Verify integrity.`, data: { audit_id: target.id } };
});
route('post', '/attendsure/audit/undo-tamper', ({ user }) => {
  if (user.role !== 'admin') throw E(403, 'Only HR Admin can undo the simulation');
  const db = getDb();
  if (!db.tamper_sim) throw E(409, 'No tampering simulation is active');
  const { audit_id, attendance_id, original } = db.tamper_sim;
  const a = byId('attendance_audit', audit_id); if (a) a.new_values = original.audit_new_values;
  const att = byId('attendance', attendance_id); if (att) Object.assign(att, original.attendance);
  db.tamper_sim = null;
  return { success: true, message: 'Simulation undone. The original values were restored.' };
});

/* ---------- Rain Mode: delay incidents ---------- */
function incidentView(i) {
  const covered = (i.covered || []).map((c) => {
    const e = byId('employees', c.employee_id);
    return { ...c, full_name: fullName(e) || 'Deleted employee', employee_code: e?.employee_code, profile_image_url: e?.profile_image_url, department_name: byId('departments', e?.department_id)?.name };
  }).sort((a, b) => b.late_by - a.late_by);
  return { ...i, covered, reviewed_by_name: i.reviewed_by ? userName(i.reviewed_by) : null };
}
route('get', '/attendsure/incidents', ({ user, query: q }) => {
  need(user, 'attendance.corrections.approve');
  detectIncidents();
  const rows = getDb().delay_incidents.filter((i) => !q.status || i.status === q.status).sort((a, b) => (b.status === 'Detected') - (a.status === 'Detected') || cmp(b.incident_date, a.incident_date)).map(incidentView);
  return { success: true, data: rows };
});
const INCIDENT_REASONS = ['Heavy rain / waterlogging', 'Metro disruption', 'Traffic / road block', 'Strike / bandh', 'Other'];
route('post', '/attendsure/incidents/:id/excuse', ({ user, params, body }) => {
  need(user, 'attendance.incidents.manage');
  const db = getDb(); const inc = byId('delay_incidents', params.id); if (!inc) throw E(404, 'Incident not found');
  if (inc.status !== 'Detected') throw E(409, `This incident is already ${inc.status.toLowerCase()}`);
  if (!INCIDENT_REASONS.includes(body.reason)) throw E(400, 'Choose a reason for the delay');
  if (body.reason === 'Other' && (!body.note || body.note.trim().length < 3)) throw E(400, 'Please describe the reason');
  const label = body.reason === 'Other' ? body.note.trim() : body.reason;
  let excused = 0;
  inc.covered.filter((c) => !c.outlier).forEach((c) => {
    const a = byId('attendance', c.attendance_id); if (!a) return;
    saveAttendance({ employeeId: a.employee_id, date: a.attendance_date, status: a.status === 'Late' ? 'Present' : a.status, checkIn: a.check_in, checkOut: a.check_out,
      remarks: `Late excused: ${label} (incident #${inc.id})`, source: a.source, action: 'UPDATE', userId: user.id, note: `Delay incident #${inc.id}: ${label}`, excusedIncidentId: inc.id });
    excused += 1;
    notify([userIdForEmployee(a.employee_id)], 'Late arrival excused', `Your late arrival on ${a.attendance_date} was excused: ${label}`, '/attendance/history');
  });
  Object.assign(inc, { status: 'Excused', reason: body.reason, note: body.note || null, reviewed_by: user.id, reviewed_at: nowDT() });
  emit('incident', { action: 'EXCUSED', incident_id: inc.id, location: inc.location_name, date: inc.incident_date, count: excused, reason: label, actor_user_id: user.id, admins_only: true });
  const outliers = inc.covered.filter((c) => c.outlier).length;
  return { success: true, message: `${excused} late arrival${excused === 1 ? '' : 's'} excused as one incident (${label})${outliers ? `. ${outliers} still flagged for being far later than the group` : ''}.`, data: incidentView(inc) };
});
route('post', '/attendsure/incidents/:id/dismiss', ({ user, params, body }) => {
  need(user, 'attendance.incidents.manage');
  const inc = byId('delay_incidents', params.id); if (!inc) throw E(404, 'Incident not found');
  if (inc.status !== 'Detected') throw E(409, `This incident is already ${inc.status.toLowerCase()}`);
  Object.assign(inc, { status: 'Dismissed', note: body.note || 'Reviewed individually', reviewed_by: user.id, reviewed_at: nowDT() });
  return { success: true, message: 'Incident dismissed. Late arrivals stay flagged for individual review.', data: incidentView(inc) };
});

/* ---------- Absence forecast ---------- */
route('get', '/reports/forecast', ({ user, query: q }) => {
  need(user, 'reports.view');
  const db = getDb(); const ids = visibleIds(user); const today = todayLocal();
  const deptName = (id) => byId('departments', id)?.name || 'Unassigned';
  const emps = db.employees.filter((e) => inScope(ids, e.id) && e.status !== 'Inactive' && (!q.department_id || e.department_id === Number(q.department_id)));
  const empSet = new Set(emps.map((e) => e.id));
  const from = addDays(today, -84);
  const records = db.attendance.filter((a) => empSet.has(a.employee_id) && a.attendance_date >= from && a.attendance_date < today)
    .map((a) => ({ date: a.attendance_date, employee_id: a.employee_id, status: a.status, dept: deptName(byId('employees', a.employee_id).department_id) }));
  const headcount = {}; emps.forEach((e) => { const k = deptName(e.department_id); headcount[k] = (headcount[k] || 0) + 1; });
  const approvedLeave = {};
  db.leave_requests.filter((l) => l.status === 'Approved' && empSet.has(l.employee_id) && l.end_date > today).forEach((l) => {
    eachDate(l.start_date, l.end_date).forEach((d) => { (approvedLeave[d] ||= []).push({ employee_id: l.employee_id, dept: deptName(byId('employees', l.employee_id).department_id) }); });
  });
  const holidays = Object.fromEntries(db.events.filter((e) => e.event_type === 'Holiday').map((e) => [e.event_date, e.title]));
  const data = buildForecast({ today, records, headcount, totalHeadcount: emps.length, approvedLeave, holidays, workingDays: workingDays(), isoWeekday, addDays, days: Number(q.days) || 10 });
  return { success: true, data };
});

/* ---------- Org chart ---------- */
route('get', '/employees/org-chart', () => {
  const db = getDb(); const today = todayLocal();
  const data = db.employees.filter((e) => e.status !== 'Inactive').map((e) => {
    const a = db.attendance.find((x) => x.employee_id === e.id && x.attendance_date === today);
    const presence = !a ? 'not_in' : a.status === 'Leave' ? 'leave' : a.status === 'Absent' ? 'absent' : a.status === 'Work From Home' ? 'wfh' : a.status === 'Late' ? 'late' : 'in';
    return { id: e.id, employee_code: e.employee_code, full_name: fullName(e), designation_title: byId('designations', e.designation_id)?.title, department_name: byId('departments', e.department_id)?.name,
      reporting_manager_id: e.reporting_manager_id, profile_image_url: e.profile_image_url, office_name: byId('office_locations', e.office_location_id)?.name, presence, check_in: a?.check_in || null };
  });
  return { success: true, data };
});

/* ---------- Office locations (geofence) ---------- */
function officeView(o) {
  const db = getDb(); const today = todayLocal();
  const emps = db.employees.filter((e) => e.office_location_id === o.id);
  const ids = new Set(emps.map((e) => e.id));
  const todays = db.attendance.filter((a) => a.attendance_date === today && ids.has(a.employee_id));
  return { ...o, employee_count: emps.length, inside_today: todays.filter((a) => a.geo_status === 'Inside').length, outside_today: todays.filter((a) => ['Outside', 'Off-site'].includes(a.geo_status)).length };
}
function validateOffice(b, self) {
  const name = String(b.name || '').trim();
  const lat = Number(b.latitude); const lng = Number(b.longitude); const radius = Number(b.radius_m);
  if (name.length < 2) throw E(400, 'Office name is required');
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw E(400, 'Latitude must be between -90 and 90');
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw E(400, 'Longitude must be between -180 and 180');
  if (!Number.isFinite(radius) || radius < 50 || radius > 2000) throw E(400, 'Radius must be between 50 m and 2000 m');
  if (!['allow_wfh', 'block', 'flag'].includes(b.outside_policy)) throw E(400, 'Choose what happens outside the zone');
  if (getDb().office_locations.some((o) => o.id !== self && o.name.toLowerCase() === name.toLowerCase())) throw E(409, 'An office with this name already exists');
  return { name, address: b.address || null, latitude: +lat.toFixed(6), longitude: +lng.toFixed(6), radius_m: Math.round(radius), outside_policy: b.outside_policy, is_active: b.is_active === false ? 0 : 1 };
}
route('get', '/offices', () => ({ success: true, data: getDb().office_locations.map(officeView) }));
route('post', '/offices', ({ user, body }) => { need(user, 'org.manage'); const o = insert('office_locations', validateOffice(body)); return { status: 201, body: { success: true, message: 'Office created', data: officeView(o) } }; });
route('put', '/offices/:id', ({ user, params, body }) => {
  need(user, 'org.manage');
  const o = byId('office_locations', params.id); if (!o) throw E(404, 'Office not found');
  Object.assign(o, validateOffice(body, o.id), { updated_at: nowDT() });
  getDb().employees.forEach((e) => { if (e.office_location_id === o.id) e.work_location = o.name; });
  return { success: true, message: 'Office saved. New check-ins use the updated zone.', data: officeView(o) };
});
route('delete', '/offices/:id', ({ user, params }) => {
  need(user, 'org.manage');
  const db = getDb(); const o = byId('office_locations', params.id); if (!o) throw E(404, 'Office not found');
  const c = db.employees.filter((e) => e.office_location_id === o.id).length;
  if (c) throw E(409, `Cannot delete. ${c} employee(s) are assigned to this office. Reassign them first.`);
  db.office_locations = db.office_locations.filter((x) => x.id !== o.id);
  return { success: true, message: 'Office deleted' };
});

export { authUser };
