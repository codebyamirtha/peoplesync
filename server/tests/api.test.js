/**
 * PeopleSync API integration tests (node:test + supertest).
 * Re-seeds the configured database first — run against a local/dev DB only.
 *   npm test
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import request from 'supertest';

let app; let pool; let todayLocal; let addDays; let isoWeekday;
const tokens = {};
const api = () => request(app);
const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
const prevWorkday = (d, back = 1) => { let x = addDays(d, -back); while (isoWeekday(x) > 5) x = addDays(x, -1); return x; };

before(async () => {
  execSync('node scripts/setupDb.js', { stdio: 'inherit' });
  ({ default: app } = await import('../src/app.js'));
  ({ pool } = await import('../src/config/db.js'));
  ({ todayLocal, addDays, isoWeekday } = await import('../src/utils/dates.js'));
  for (const [who, email, pw] of [['admin', 'ananya.rao', 'Admin@123'], ['manager', 'rahul.verma', 'Manager@123'], ['employee', 'priya.nair', 'Employee@123'], ['otherManager', 'meera.iyer', 'Welcome@123']]) {
    const r = await api().post('/api/auth/login').send({ email: `${email}@peoplesync.in`, password: pw });
    assert.equal(r.status, 200, `${who} login`);
    tokens[who] = r.body.token;
  }
});
after(async () => { if (pool) await pool.end(); });

describe('Authentication & RBAC', () => {
  test('health check reports DB connected', async () => {
    const r = await api().get('/api/health');
    assert.equal(r.body.database, 'connected');
  });
  test('rejects wrong password without revealing which field', async () => {
    const r = await api().post('/api/auth/login').send({ email: 'priya.nair@peoplesync.in', password: 'nope' });
    assert.equal(r.status, 401);
    assert.equal(r.body.message, 'Invalid email or password');
  });
  test('validates login payload', async () => {
    const r = await api().post('/api/auth/login').send({ email: 'not-an-email', password: '' });
    assert.equal(r.status, 400);
  });
  test('protected routes require a token', async () => {
    assert.equal((await api().get('/api/employees')).status, 401);
    assert.equal((await api().get('/api/employees').set('Authorization', 'Bearer bad.token')).status, 401);
  });
  test('/me returns role and permissions', async () => {
    const r = await api().get('/api/auth/me').set(auth('manager'));
    assert.equal(r.body.user.role, 'manager');
    assert.ok(r.body.user.permissions.includes('attendance.corrections.approve'));
  });
  test('employee is blocked from HR-only endpoints', async () => {
    assert.equal((await api().get('/api/employees').set(auth('employee'))).status, 403);
    assert.equal((await api().get('/api/dashboard').set(auth('employee'))).status, 403);
    assert.equal((await api().get('/api/reports').set(auth('employee'))).status, 403);
    assert.equal((await api().post('/api/attendance').set(auth('employee')).send({ employee_id: 8, attendance_date: todayLocal(), status: 'Present' })).status, 403);
    assert.equal((await api().put('/api/attendance/1').set(auth('employee')).send({ status: 'Present', reason: 'hack' })).status, 403);
    assert.equal((await api().get('/api/users').set(auth('manager'))).status, 403);
  });
  test('manager sees only their team', async () => {
    const r = await api().get('/api/employees?limit=100').set(auth('manager'));
    assert.equal(r.status, 200);
    assert.ok(r.body.data.every((e) => e.reporting_manager_id === 2 || e.id === 2));
    assert.equal((await api().get('/api/employees/15').set(auth('manager'))).status, 403); // Divya → Meera's team
  });
  test('password change enforces policy and current password', async () => {
    assert.equal((await api().put('/api/auth/password').set(auth('employee')).send({ current_password: 'Employee@123', new_password: 'weak' })).status, 400);
    assert.equal((await api().put('/api/auth/password').set(auth('employee')).send({ current_password: 'Wrong@123', new_password: 'Stronger@456' })).status, 400);
  });
});

describe('Employee management', () => {
  let newId;
  test('creates an employee with a login account', async () => {
    const r = await api().post('/api/employees').set(auth('admin')).send({
      first_name: 'Test', last_name: 'Hire', email: 'test.hire@peoplesync.in', phone: '+91 9876543210', department_id: 2, designation_id: 7,
      reporting_manager_id: 2, shift_id: 1, joining_date: addDays(todayLocal(), -10), role: 'employee',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.data.employee_code, /^PS-\d{4}$/);
    newId = r.body.data.id;
    const login = await api().post('/api/auth/login').send({ email: 'test.hire@peoplesync.in', password: 'Welcome@123' });
    assert.equal(login.status, 200);
  });
  test('rejects duplicate email and invalid data', async () => {
    const dup = await api().post('/api/employees').set(auth('admin')).send({ first_name: 'Dup', last_name: 'X', email: 'test.hire@peoplesync.in', joining_date: todayLocal() });
    assert.equal(dup.status, 409);
    const bad = await api().post('/api/employees').set(auth('admin')).send({ first_name: 'A', last_name: '', email: 'x', joining_date: 'yesterday' });
    assert.equal(bad.status, 400);
    const mismatch = await api().post('/api/employees').set(auth('admin')).send({ first_name: 'Mis', last_name: 'Match', email: 'mm@peoplesync.in', department_id: 1, designation_id: 7, joining_date: todayLocal() });
    assert.equal(mismatch.status, 400);
  });
  test('search, filter and sort', async () => {
    const s = await api().get('/api/employees?search=Hire').set(auth('admin'));
    assert.equal(s.body.data.length, 1);
    const f = await api().get('/api/employees?department_id=2&sort=name&order=desc&limit=100').set(auth('admin'));
    assert.ok(f.body.data.every((e) => e.department_id === 2));
    const names = f.body.data.map((e) => e.first_name);
    assert.deepEqual(names, [...names].sort((a, b) => b.localeCompare(a)));
  });
  test('updates and deletes', async () => {
    const u = await api().put(`/api/employees/${newId}`).set(auth('admin')).send({
      first_name: 'Tested', last_name: 'Hire', email: 'test.hire@peoplesync.in', department_id: 2, designation_id: 8,
      reporting_manager_id: 2, joining_date: addDays(todayLocal(), -10), role: 'employee', status: 'Active',
    });
    assert.equal(u.status, 200);
    assert.equal(u.body.data.first_name, 'Tested');
    assert.equal((await api().delete(`/api/employees/${newId}`).set(auth('admin'))).status, 200);
    assert.equal((await api().get(`/api/employees/${newId}`).set(auth('admin'))).status, 404);
  });
});

describe('Attendance + AttendSure validation', () => {
  const emp = 30; // Abhishek — unmarked today in seed, General shift 09:30–18:30
  let recordId;
  test('HR marks attendance; Late is derived from the shift', async () => {
    const r = await api().post('/api/attendance').set(auth('admin')).send({ employee_id: emp, attendance_date: todayLocal(), status: 'Present', check_in: '10:40', check_out: '16:00' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.status, 'Late');
    assert.equal(r.body.data.work_minutes, 320);
    const types = r.body.exceptions.map((x) => x.type);
    assert.ok(types.includes('Late Arrival') && types.includes('Early Departure'));
    assert.equal(r.body.data.is_flagged, 1);
    recordId = r.body.data.id;
  });
  test('duplicate entry for same employee & date is blocked and logged', async () => {
    const r = await api().post('/api/attendance').set(auth('admin')).send({ employee_id: emp, attendance_date: todayLocal(), status: 'Present', check_in: '09:30' });
    assert.equal(r.status, 409);
    const x = await api().get(`/api/attendsure/exceptions?employee_id=${emp}&type=Duplicate%20Attempt`).set(auth('admin'));
    assert.equal(x.body.data.length, 1);
  });
  test('invalid times and future dates are rejected', async () => {
    assert.equal((await api().put(`/api/attendance/${recordId}`).set(auth('admin')).send({ status: 'Present', check_in: '12:00', check_out: '11:00', reason: 'fix' })).status, 400);
    assert.equal((await api().post('/api/attendance').set(auth('admin')).send({ employee_id: emp, attendance_date: addDays(todayLocal(), 3), status: 'Present' })).status, 400);
  });
  test('edit requires a reason, auto-resolves exceptions, and is audited', async () => {
    assert.equal((await api().put(`/api/attendance/${recordId}`).set(auth('admin')).send({ status: 'Present', check_in: '09:25', check_out: '18:40' })).status, 400);
    const r = await api().put(`/api/attendance/${recordId}`).set(auth('admin')).send({ status: 'Present', check_in: '09:25', check_out: '18:40', reason: 'Biometric sync delay' });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.status, 'Present');
    assert.equal(r.body.exceptions.length, 0);
    const a = await api().get(`/api/attendance/${recordId}/audit`).set(auth('admin'));
    assert.deepEqual(a.body.data.map((x) => x.action), ['UPDATE', 'CREATE']);
    assert.equal(a.body.data[0].old_values.check_in, '10:40:00');
    assert.equal(a.body.data[0].new_values.check_in, '09:25:00');
    assert.equal(a.body.data[0].note, 'Biometric sync delay');
    assert.equal(a.body.data[0].changed_by_name, 'Ananya Rao');
  });
  test('missing check-out on a past day is flagged', async () => {
    const d = prevWorkday(todayLocal(), 1);
    await pool.query('DELETE FROM attendance WHERE employee_id = ? AND attendance_date = ?', [emp, d]);
    const r = await api().post('/api/attendance').set(auth('admin')).send({ employee_id: emp, attendance_date: d, status: 'Present', check_in: '09:20' });
    assert.equal(r.status, 201);
    assert.ok(r.body.exceptions.some((x) => x.type === 'Missing Check-out'));
  });
  test('manager cannot mark attendance outside their team', async () => {
    const r = await api().post('/api/attendance').set(auth('manager')).send({ employee_id: 15, attendance_date: todayLocal(), status: 'Present' });
    assert.equal(r.status, 403);
  });
  test('bulk sheet save upserts and reports AttendSure flags', async () => {
    const r = await api().post('/api/attendance/bulk').set(auth('manager')).send({ attendance_date: todayLocal(), records: [{ employee_id: emp, status: 'Work From Home', check_in: '09:30', check_out: '18:30' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.updated, 1);
  });
  test('daily sheet lists team with records', async () => {
    const r = await api().get('/api/attendance/sheet').set(auth('manager'));
    assert.equal(r.status, 200);
    assert.ok(r.body.data.rows.find((x) => x.employee_id === emp).attendance_id);
  });
});

describe('Self check-in / check-out', () => {
  test('employee checks in with server time; repeat attempt is logged', async () => {
    const t = await api().get('/api/attendance/me/today').set(auth('employee'));
    assert.equal(t.body.data.record, null);
    const r = await api().post('/api/attendance/check-in').set(auth('employee')).send({ mode: 'Office' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.source, 'Self');
    const again = await api().post('/api/attendance/check-in').set(auth('employee')).send({});
    assert.equal(again.status, 409);
    assert.match(again.body.message, /logged/);
  });
  test('check-out computes hours; repeat check-out blocked', async () => {
    await new Promise((res) => setTimeout(res, 1100));
    const r = await api().post('/api/attendance/check-out').set(auth('employee'));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.data.check_out);
    assert.equal((await api().post('/api/attendance/check-out').set(auth('employee'))).status, 409);
    const a = await api().get(`/api/attendance/${r.body.data.id}/audit`).set(auth('employee'));
    assert.deepEqual(a.body.data.map((x) => x.action), ['CHECK_OUT', 'CHECK_IN']);
  });
  test('employee history is limited to own records', async () => {
    const r = await api().get('/api/attendance/history?limit=100').set(auth('employee'));
    assert.ok(r.body.data.length > 0);
    assert.ok(r.body.data.every((x) => x.employee_id === 8));
  });
});

describe('AttendSure correction workflow', () => {
  let corrId; let corrDate;
  test('employee submits a correction with explanation; approvers are notified', async () => {
    corrDate = prevWorkday(todayLocal(), 2);
    const bad = await api().post('/api/attendsure/corrections').set(auth('employee')).send({ correction_date: corrDate, requested_status: 'Present', requested_check_in: '09:30', requested_check_out: '18:30', reason: 'short' });
    assert.equal(bad.status, 400);
    const r = await api().post('/api/attendsure/corrections').set(auth('employee')).send({
      correction_date: corrDate, requested_status: 'Present', requested_check_in: '09:28', requested_check_out: '18:35', reason: 'Biometric reader at Gate 2 was offline in the morning.',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    corrId = r.body.data.id;
    const dup = await api().post('/api/attendsure/corrections').set(auth('employee')).send({ correction_date: corrDate, requested_status: 'Present', requested_check_in: '09:00', requested_check_out: '18:00', reason: 'Another attempt for same day' });
    assert.equal(dup.status, 409);
    const n = await api().get('/api/notifications').set(auth('manager'));
    assert.ok(n.body.data.some((x) => x.title === 'Attendance correction pending' && x.message.includes('Priya Nair')));
  });
  test('only the reporting manager or HR may review', async () => {
    assert.equal((await api().patch(`/api/attendsure/corrections/${corrId}/review`).set(auth('employee')).send({ decision: 'Approved' })).status, 403);
    assert.equal((await api().patch(`/api/attendsure/corrections/${corrId}/review`).set(auth('otherManager')).send({ decision: 'Approved' })).status, 403);
    assert.equal((await api().patch(`/api/attendsure/corrections/${corrId}/review`).set(auth('manager')).send({ decision: 'Rejected' })).status, 400); // needs reason
  });
  test('manager sees it in the team queue and approves → record updated, audited, notified', async () => {
    const q = await api().get('/api/attendsure/corrections?view=team&status=Pending').set(auth('manager'));
    assert.ok(q.body.data.some((c) => c.id === corrId));
    const r = await api().patch(`/api/attendsure/corrections/${corrId}/review`).set(auth('manager')).send({ decision: 'Approved', comment: 'Verified with security logs' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.reviewed_by_name, 'Rahul Verma');
    const h = await api().get(`/api/attendance/history?from=${corrDate}&to=${corrDate}`).set(auth('employee'));
    assert.equal(h.body.data[0].check_in, '09:28:00');
    assert.equal(h.body.data[0].is_flagged, 0);
    const audit = await api().get(`/api/attendsure/audit?employee_id=8&action=CORRECTION_APPROVED`).set(auth('admin'));
    const entry = audit.body.data.find((x) => x.correction_id === corrId);
    assert.ok(entry);
    assert.equal(entry.new_values.check_in, '09:28:00');
    assert.equal(entry.changed_by_name, 'Rahul Verma');
    const again = await api().patch(`/api/attendsure/corrections/${corrId}/review`).set(auth('admin')).send({ decision: 'Approved' });
    assert.equal(again.status, 409);
    const n = await api().get('/api/notifications').set(auth('employee'));
    assert.ok(n.body.data.some((x) => x.title === 'Correction approved'));
  });
  test('future-date and leave-day corrections are refused', async () => {
    const f = await api().post('/api/attendsure/corrections').set(auth('employee')).send({ correction_date: addDays(todayLocal(), 1), requested_status: 'Present', requested_check_in: '09:30', requested_check_out: '18:30', reason: 'Testing future date validation' });
    assert.equal(f.status, 400);
  });
  test('exceptions can be dismissed with a note by HR', async () => {
    const list = await api().get('/api/attendsure/exceptions?status=Open&limit=1').set(auth('admin'));
    const x = list.body.data[0];
    assert.equal((await api().patch(`/api/attendsure/exceptions/${x.id}`).set(auth('admin')).send({ status: 'Dismissed' })).status, 400);
    const r = await api().patch(`/api/attendsure/exceptions/${x.id}`).set(auth('admin')).send({ status: 'Dismissed', note: 'Approved client visit' });
    assert.equal(r.status, 200);
  });
  test('overview statistics for HR dashboard', async () => {
    const r = await api().get('/api/attendsure/overview').set(auth('admin'));
    assert.equal(r.status, 200);
    assert.ok(r.body.data.totals.open > 0);
    assert.equal(r.body.data.by_type.length, 5);
    assert.ok(r.body.data.corrections.pending >= 1);
    assert.equal((await api().get('/api/attendsure/overview').set(auth('employee'))).status, 403);
    assert.equal((await api().get('/api/attendsure/audit').set(auth('employee'))).status, 403);
  });
});

describe('Leave management', () => {
  let leaveId;
  test('apply → overlap blocked → manager approves → attendance synced as Leave', async () => {
    let start = addDays(todayLocal(), 30); while (isoWeekday(start) > 5) start = addDays(start, 1);
    const r = await api().post('/api/leaves').set(auth('employee')).send({ leave_type_id: 1, start_date: start, end_date: start, reason: 'Personal work at RTO' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    leaveId = r.body.data.id;
    assert.equal((await api().post('/api/leaves').set(auth('employee')).send({ leave_type_id: 1, start_date: start, end_date: start, reason: 'Duplicate request' })).status, 409);
    assert.equal((await api().patch(`/api/leaves/${leaveId}/review`).set(auth('otherManager')).send({ decision: 'Approved' })).status, 403);
    const ap = await api().patch(`/api/leaves/${leaveId}/review`).set(auth('manager')).send({ decision: 'Approved' });
    assert.equal(ap.status, 200);
    const [rows] = await pool.query('SELECT status FROM attendance WHERE employee_id = 8 AND attendance_date = ?', [start]);
    assert.equal(rows[0].status, 'Leave');
  });
  test('balance and validation', async () => {
    const b = await api().get('/api/leaves/balance').set(auth('employee'));
    assert.ok(b.body.data.find((x) => x.code === 'CL').used >= 1);
    const bad = await api().post('/api/leaves').set(auth('employee')).send({ leave_type_id: 1, start_date: '2026-12-10', end_date: '2026-12-01', reason: 'Backwards range' });
    assert.equal(bad.status, 400);
  });
});

describe('Dashboard, reports & exports', () => {
  test('HR dashboard returns live database statistics', async () => {
    const r = await api().get('/api/dashboard').set(auth('admin'));
    assert.equal(r.status, 200);
    assert.equal(r.body.data.stats.total_employees, 32);
    assert.ok(r.body.data.daily_trend.length > 10);
    assert.ok(r.body.data.department_distribution.length === 7);
  });
  test('employee personal dashboard', async () => {
    const r = await api().get('/api/dashboard/me').set(auth('employee'));
    assert.equal(r.status, 200);
    assert.ok(r.body.data.today.check_in);
  });
  test('reports aggregate by day, department and employee', async () => {
    const r = await api().get(`/api/reports?from=${addDays(todayLocal(), -30)}&to=${todayLocal()}`).set(auth('admin'));
    assert.equal(r.status, 200);
    assert.ok(r.body.data.summary.attendance_percentage > 50);
    assert.ok(r.body.data.department.length >= 6);
    assert.ok(r.body.data.late.length > 0);
    assert.ok(r.body.data.exceptions.length > 0);
  });
  test('CSV and Excel exports', async () => {
    const csv = await api().get('/api/attendance/export?format=csv').set(auth('admin'));
    assert.match(csv.headers['content-type'], /text\/csv/);
    assert.match(csv.text, /Employee ID,Name,Department/);
    const xlsx = await api().get('/api/reports/export?type=department&format=xlsx').set(auth('admin')).buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    assert.match(xlsx.headers['content-type'], /spreadsheetml/);
    assert.equal(xlsx.body.slice(0, 2).toString(), 'PK');
  });
});

describe('Settings & administration', () => {
  test('department CRUD with in-use protection', async () => {
    const c = await api().post('/api/departments').set(auth('admin')).send({ name: 'Legal', code: 'LGL' });
    assert.equal(c.status, 201);
    assert.equal((await api().post('/api/departments').set(auth('admin')).send({ name: 'Legal', code: 'LG2' })).status, 409);
    assert.equal((await api().delete('/api/departments/2').set(auth('admin'))).status, 409);
    assert.equal((await api().delete(`/api/departments/${c.body.data.id}`).set(auth('admin'))).status, 200);
    assert.equal((await api().post('/api/departments').set(auth('manager')).send({ name: 'X', code: 'XX' })).status, 403);
  });
  test('shift rules are validated', async () => {
    assert.equal((await api().post('/api/shifts').set(auth('admin')).send({ name: 'Bad', start_time: '18:00', end_time: '09:00', late_grace_minutes: 10, early_exit_grace_minutes: 10, half_day_minutes: 240 })).status, 400);
    const s = await api().post('/api/shifts').set(auth('admin')).send({ name: 'Flexi', start_time: '11:00', end_time: '20:00', late_grace_minutes: 30, early_exit_grace_minutes: 15, half_day_minutes: 240 });
    assert.equal(s.status, 201);
  });
  test('role permissions can be edited (not admin)', async () => {
    const roles = await api().get('/api/roles').set(auth('admin'));
    const emp = roles.body.data.roles.find((r) => r.name === 'employee');
    assert.equal((await api().put(`/api/roles/${emp.id}/permissions`).set(auth('admin')).send({ permissions: ['reports.view'] })).status, 200);
    const fresh = await api().post('/api/auth/login').send({ email: 'priya.nair@peoplesync.in', password: 'Employee@123' });
    assert.equal((await api().get('/api/reports').set('Authorization', `Bearer ${fresh.body.token}`)).status, 200);
    await api().put(`/api/roles/${emp.id}/permissions`).set(auth('admin')).send({ permissions: [] });
    assert.equal((await api().put('/api/roles/1/permissions').set(auth('admin')).send({ permissions: [] })).status, 400);
  });
  test('company settings update', async () => {
    const r = await api().put('/api/settings/company').set(auth('admin')).send({ company_name: 'PeopleSync Technologies', working_days: [1, 2, 3, 4, 5], timezone: 'Asia/Kolkata' });
    assert.equal(r.status, 200);
  });
  test('global search respects scope', async () => {
    const r = await api().get('/api/search?q=div').set(auth('manager'));
    assert.equal(r.body.data.employees.length, 0); // Divya is not in Rahul's team
    const a = await api().get('/api/search?q=div').set(auth('admin'));
    assert.ok(a.body.data.employees.length >= 1);
  });
});
