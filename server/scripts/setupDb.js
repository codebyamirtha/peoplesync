/**
 * PeopleSync database setup
 *   npm run db:setup      → create all tables (database/schema.sql) + seed realistic demo data
 *   npm run db:seed       → same (schema is re-applied so the seed is always clean)
 *
 * Works with local MySQL 8 and TiDB Cloud (set DB_SSL=true).
 * All attendance dates are generated relative to "today" so the dashboard is always live.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { env } from '../src/config/env.js';
import { deriveRecord, detectExceptions } from '../src/services/attendSure.js';
import { auditHash, GENESIS_HASH } from '../src/shared/core.js';
import { todayLocal, nowTimeLocal, addDays, isoWeekday, timeToMinutes, minutesToTime } from '../src/utils/dates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = path.resolve(__dirname, '../../database/schema.sql');

// Deterministic RNG so every setup produces the same demo company
let seed = 20261127;
const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => Math.floor(rand() * (b - a + 1)) + a;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const ROLES = [
  ['admin', 'HR Admin', 'Full access to every module, settings and approvals'],
  ['manager', 'Manager', 'Team attendance, approvals and reports for direct reports'],
  ['employee', 'Employee', 'Own profile, attendance, check-in/out, leave and corrections'],
];
const PERMISSIONS = [
  ['dashboard.view_org', 'Dashboard', 'View organisation / team dashboard'],
  ['employees.view_all', 'Employees', 'View all employee records'],
  ['employees.view_team', 'Employees', 'View direct reports'],
  ['employees.manage', 'Employees', 'Create, edit and delete employees'],
  ['attendance.mark', 'Attendance', 'Mark and edit attendance for visible employees'],
  ['attendance.delete', 'Attendance', 'Delete attendance records'],
  ['attendance.corrections.approve', 'AttendSure', 'Review exceptions and approve correction requests'],
  ['attendance.audit.view', 'AttendSure', 'View the attendance audit trail'],
  ['attendance.incidents.manage', 'AttendSure', 'Excuse or dismiss Rain Mode delay incidents'],
  ['leave.approve', 'Leave', 'Approve or reject leave requests'],
  ['reports.view', 'Reports', 'View and export reports'],
  ['org.manage', 'Organisation', 'Manage departments, designations, shifts and events'],
  ['settings.manage', 'Settings', 'Edit company settings'],
  ['users.manage', 'Administration', 'Manage user accounts'],
  ['roles.manage', 'Administration', 'Manage role permissions'],
];
const MANAGER_PERMS = ['dashboard.view_org', 'employees.view_team', 'attendance.mark', 'attendance.corrections.approve', 'attendance.audit.view', 'leave.approve', 'reports.view'];

const DEPARTMENTS = [
  ['Human Resources', 'HR', 'People operations, hiring, payroll coordination and employee relations'],
  ['Engineering', 'ENG', 'Product engineering, platform and quality assurance'],
  ['Product & Design', 'PRD', 'Product management, UX research and interface design'],
  ['Finance', 'FIN', 'Accounting, financial planning and compliance'],
  ['Sales & Marketing', 'SAL', 'Business development, brand and demand generation'],
  ['Operations', 'OPS', 'Facilities, IT administration and procurement'],
  ['Customer Success', 'CS', 'Onboarding, support and account management'],
];
const DESIGNATIONS = {
  HR: [['HR Director', 6], ['HR Business Partner', 4], ['Talent Acquisition Specialist', 2], ['HR Executive', 1]],
  ENG: [['Engineering Manager', 5], ['Senior Software Engineer', 4], ['Software Engineer', 2], ['QA Engineer', 2], ['DevOps Engineer', 3], ['Software Engineering Intern', 1]],
  PRD: [['Product Manager', 5], ['UI/UX Designer', 3], ['Product Analyst', 2]],
  FIN: [['Finance Manager', 5], ['Senior Accountant', 3], ['Accounts Executive', 1]],
  SAL: [['Sales Manager', 5], ['Business Development Executive', 2], ['Marketing Specialist', 3]],
  OPS: [['Operations Manager', 5], ['IT Administrator', 3], ['Facilities Executive', 1]],
  CS: [['Customer Success Manager', 5], ['Support Specialist', 2], ['Account Executive', 3]],
};
const SHIFTS = [
  ['General', '09:30:00', '18:30:00', 15, 15, 270, 1],
  ['Morning', '07:00:00', '16:00:00', 10, 15, 270, 0],
  ['Evening', '13:00:00', '22:00:00', 15, 15, 270, 0],
];

// [first, last, gender, dob, dept, designation, managerKey|null, joined, shift, role, status, type]
const PEOPLE = [
  ['Ananya', 'Rao', 'Female', '1984-03-14', 'HR', 'HR Director', null, '2016-06-01', 'General', 'admin', 'Active', 'Full-time'],
  ['Rahul', 'Verma', 'Male', '1987-08-22', 'ENG', 'Engineering Manager', 'Ananya', '2017-02-13', 'General', 'manager', 'Active', 'Full-time'],
  ['Meera', 'Iyer', 'Female', '1989-12-05', 'PRD', 'Product Manager', 'Ananya', '2018-07-09', 'General', 'manager', 'Active', 'Full-time'],
  ['Vikram', 'Singh', 'Male', '1985-05-30', 'FIN', 'Finance Manager', 'Ananya', '2017-11-20', 'General', 'manager', 'Active', 'Full-time'],
  ['Sneha', 'Kulkarni', 'Female', '1988-01-17', 'SAL', 'Sales Manager', 'Ananya', '2019-04-01', 'General', 'manager', 'Active', 'Full-time'],
  ['Arjun', 'Menon', 'Male', '1986-09-11', 'OPS', 'Operations Manager', 'Ananya', '2018-01-15', 'Morning', 'manager', 'Active', 'Full-time'],
  ['Kavya', 'Reddy', 'Female', '1990-06-25', 'CS', 'Customer Success Manager', 'Ananya', '2019-09-02', 'Evening', 'manager', 'Active', 'Full-time'],
  ['Priya', 'Nair', 'Female', '1997-11-29', 'ENG', 'Senior Software Engineer', 'Rahul', '2021-03-08', 'General', 'employee', 'Active', 'Full-time'],
  ['Aditya', 'Sharma', 'Male', '1996-02-14', 'ENG', 'Senior Software Engineer', 'Rahul', '2020-08-17', 'General', 'employee', 'Active', 'Full-time'],
  ['Rohan', 'Das', 'Male', '1998-07-03', 'ENG', 'Software Engineer', 'Rahul', '2022-06-20', 'General', 'employee', 'Active', 'Full-time'],
  ['Ishita', 'Banerjee', 'Female', '1999-04-19', 'ENG', 'Software Engineer', 'Rahul', '2023-01-09', 'General', 'employee', 'Active', 'Full-time'],
  ['Karthik', 'Subramanian', 'Male', '1995-12-08', 'ENG', 'DevOps Engineer', 'Rahul', '2021-10-04', 'Morning', 'employee', 'Active', 'Full-time'],
  ['Neha', 'Gupta', 'Female', '1997-03-27', 'ENG', 'QA Engineer', 'Rahul', '2022-02-14', 'General', 'employee', 'Active', 'Full-time'],
  ['Siddharth', 'Joshi', 'Male', '2002-10-12', 'ENG', 'Software Engineering Intern', 'Rahul', 'RECENT', 'General', 'employee', 'Probation', 'Intern'],
  ['Divya', 'Pillai', 'Female', '1996-08-16', 'PRD', 'UI/UX Designer', 'Meera', '2021-05-24', 'General', 'employee', 'Active', 'Full-time'],
  ['Aman', 'Khanna', 'Male', '1998-01-30', 'PRD', 'Product Analyst', 'Meera', '2023-07-03', 'General', 'employee', 'Active', 'Full-time'],
  ['Pooja', 'Hegde', 'Female', '1995-12-02', 'PRD', 'UI/UX Designer', 'Meera', '2020-11-16', 'General', 'employee', 'Active', 'Full-time'],
  ['Nikhil', 'Agarwal', 'Male', '1993-05-21', 'FIN', 'Senior Accountant', 'Vikram', '2019-06-10', 'General', 'employee', 'Active', 'Full-time'],
  ['Shruti', 'Desai', 'Female', '1999-09-09', 'FIN', 'Accounts Executive', 'Vikram', '2023-03-20', 'General', 'employee', 'Active', 'Full-time'],
  ['Harish', 'Kumar', 'Male', '1994-04-04', 'SAL', 'Business Development Executive', 'Sneha', '2021-08-02', 'General', 'employee', 'Active', 'Full-time'],
  ['Tanvi', 'Mehta', 'Female', '1997-12-12', 'SAL', 'Marketing Specialist', 'Sneha', '2022-04-11', 'General', 'employee', 'Active', 'Full-time'],
  ['Varun', 'Chopra', 'Male', '1996-06-18', 'SAL', 'Business Development Executive', 'Sneha', '2022-09-26', 'General', 'employee', 'On Notice', 'Full-time'],
  ['Lakshmi', 'Narayanan', 'Female', '1992-02-28', 'OPS', 'IT Administrator', 'Arjun', '2019-12-02', 'Morning', 'employee', 'Active', 'Full-time'],
  ['Manoj', 'Patil', 'Male', '1990-10-07', 'OPS', 'Facilities Executive', 'Arjun', '2020-01-20', 'Morning', 'employee', 'Active', 'Contract'],
  ['Riya', 'Sen', 'Female', '1998-05-15', 'CS', 'Support Specialist', 'Kavya', '2022-11-07', 'Evening', 'employee', 'Active', 'Full-time'],
  ['Farhan', 'Qureshi', 'Male', '1995-07-23', 'CS', 'Account Executive', 'Kavya', '2021-02-01', 'Evening', 'employee', 'Active', 'Full-time'],
  ['Gayathri', 'Krishnan', 'Female', '1997-01-06', 'CS', 'Support Specialist', 'Kavya', '2023-05-15', 'Evening', 'employee', 'Active', 'Part-time'],
  ['Deepak', 'Yadav', 'Male', '1994-11-13', 'HR', 'HR Business Partner', 'Ananya', '2020-06-15', 'General', 'employee', 'Active', 'Full-time'],
  ['Swati', 'Mishra', 'Female', '1999-03-03', 'HR', 'Talent Acquisition Specialist', 'Ananya', '2023-08-21', 'General', 'employee', 'Active', 'Full-time'],
  ['Abhishek', 'Bose', 'Male', '1996-09-25', 'ENG', 'Software Engineer', 'Rahul', '2024-01-08', 'General', 'employee', 'Active', 'Full-time'],
  ['Nandini', 'Shetty', 'Female', '1998-08-08', 'PRD', 'Product Analyst', 'Meera', '2024-02-19', 'General', 'employee', 'Active', 'Full-time'],
  ['Sanjay', 'Bhat', 'Male', '1991-04-29', 'FIN', 'Senior Accountant', 'Vikram', '2018-10-01', 'General', 'employee', 'Active', 'Full-time'],
];
const DEMO_PASSWORDS = { 'ananya.rao': 'Admin@123', 'rahul.verma': 'Manager@123', 'priya.nair': 'Employee@123' };
const emailOf = (f, l) => `${f}.${l}`.toLowerCase().replace(/[^a-z.]/g, '') + '@peoplesync.in';

/** Drop and recreate every table, then seed demo data. Destructive: only call on a database you mean to reset. */
export async function setupDatabase() {
  console.log(`→ Connecting to ${env.db.host}:${env.db.port}/${env.db.database} (ssl=${env.db.ssl})`);
  if (env.db.password === 'CHANGE_ME') {
    throw new Error('Open server/.env and set DB_PASSWORD to your MySQL password, save, then run this again.');
  }
  // Create the database if it doesn't exist yet (no manual SQL needed)
  const admin = await mysql.createConnection({
    host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password,
    ssl: env.db.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  });
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();
  const conn = await mysql.createConnection({
    host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, database: env.db.database,
    multipleStatements: true, dateStrings: true, ssl: env.db.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  });
  console.log('→ Applying schema…');
  await conn.query(fs.readFileSync(SCHEMA, 'utf8'));

  const today = todayLocal();
  const nowMin = timeToMinutes(nowTimeLocal());
  const insert = async (sql, rows) => { if (rows.length) for (let i = 0; i < rows.length; i += 500) await conn.query(sql, [rows.slice(i, i + 500)]); };

  console.log('→ Seeding roles, permissions, organisation…');
  await insert('INSERT INTO roles (id, name, display_name, description, is_system) VALUES ?', ROLES.map((r, i) => [i + 1, ...r, 1]));
  await insert('INSERT INTO permissions (id, code, module, description) VALUES ?', PERMISSIONS.map((p, i) => [i + 1, ...p]));
  const permId = (code) => PERMISSIONS.findIndex((p) => p[0] === code) + 1;
  await insert('INSERT INTO role_permissions (role_id, permission_id) VALUES ?', [
    ...PERMISSIONS.map((p) => [1, permId(p[0])]),
    ...MANAGER_PERMS.map((c) => [2, permId(c)]),
  ]);
  await conn.query(
    `INSERT INTO company_settings (id, company_name, legal_name, email, phone, website, address, timezone, working_days)
     VALUES (1, 'PeopleSync Technologies', 'PeopleSync Technologies Pvt. Ltd.', 'hr@peoplesync.in', '+91 80 4567 8900', 'www.peoplesync.in',
             '4th Floor, Prestige Tech Park, Outer Ring Road, Bengaluru, Karnataka 560103', 'Asia/Kolkata', '1,2,3,4,5')`,
  );
  await insert('INSERT INTO departments (id, name, code, description) VALUES ?', DEPARTMENTS.map((d, i) => [i + 1, ...d]));
  const deptId = (code) => DEPARTMENTS.findIndex((d) => d[1] === code) + 1;
  const desigRows = []; const desigId = {};
  Object.entries(DESIGNATIONS).forEach(([code, list]) => list.forEach(([title, level]) => {
    const id = desigRows.length + 1; desigRows.push([id, title, deptId(code), level]); desigId[`${code}:${title}`] = id;
  }));
  await insert('INSERT INTO designations (id, title, department_id, level) VALUES ?', desigRows);
  await insert('INSERT INTO shifts (id, name, start_time, end_time, late_grace_minutes, early_exit_grace_minutes, half_day_minutes, is_default) VALUES ?', SHIFTS.map((s, i) => [i + 1, ...s]));
  const shiftRow = (name) => { const s = SHIFTS.find((x) => x[0] === name); return { id: SHIFTS.indexOf(s) + 1, name: s[0], start_time: s[1], end_time: s[2], late_grace_minutes: s[3], early_exit_grace_minutes: s[4], half_day_minutes: s[5] }; };

  // Office locations: geofence for self check-in, and the unit Rain Mode watches
  const OFFICES = [
    [1, 'Bengaluru HQ', 'Prestige Tech Park, Outer Ring Road, Marathahalli', 12.9352, 77.6970, 200, 'allow_wfh'],
    [2, 'Chennai Office', 'Tidel Park, Taramani', 12.9893, 80.2484, 150, 'allow_wfh'],
  ];
  await insert('INSERT INTO office_locations (id, name, address, latitude, longitude, radius_m, outside_policy) VALUES ?', OFFICES);
  const officeFor = (dept) => (dept === 'CS' ? 2 : 1);

  console.log('→ Seeding employees and user accounts…');
  const idOf = {};
  PEOPLE.forEach((p, i) => { idOf[p[0]] = i + 1; });
  const empRows = PEOPLE.map((p, i) => {
    const [first, last, gender, dob, dept, title, mgr, joined, shift, , status, type] = p;
    return [i + 1, `PS-${String(i + 1).padStart(4, '0')}`, first, last, emailOf(first, last), `+91 9${between(100000000, 999999999)}`, gender, dob,
      deptId(dept), desigId[`${dept}:${title}`], null, shiftRow(shift).id, joined === 'RECENT' ? addDays(today, -40) : joined, type, status,
      OFFICES[officeFor(dept) - 1][1], officeFor(dept), `${between(10, 400)}, ${pick(['HSR Layout', 'Koramangala', 'Indiranagar', 'Whitefield', 'Jayanagar', 'Electronic City'])}, Bengaluru`];
  });
  await insert(`INSERT INTO employees (id, employee_code, first_name, last_name, email, phone, gender, date_of_birth, department_id, designation_id,
                reporting_manager_id, shift_id, joining_date, employment_type, status, work_location, office_location_id, address) VALUES ?`, empRows);
  for (const p of PEOPLE) if (p[6]) await conn.query('UPDATE employees SET reporting_manager_id = ? WHERE id = ?', [idOf[p[6]], idOf[p[0]]]);
  for (const p of PEOPLE.slice(0, 7)) await conn.query('UPDATE departments SET head_employee_id = ? WHERE code = ?', [idOf[p[0]], p[4]]);

  const defaultHash = await bcrypt.hash(env.defaultEmployeePassword, 10);
  const userRows = [];
  for (const [i, p] of PEOPLE.entries()) {
    const key = `${p[0]}.${p[1]}`.toLowerCase();
    const hash = DEMO_PASSWORDS[key] ? await bcrypt.hash(DEMO_PASSWORDS[key], 10) : defaultHash;
    userRows.push([i + 1, i + 1, emailOf(p[0], p[1]), hash, ROLES.findIndex((r) => r[0] === p[9]) + 1]);
  }
  await insert('INSERT INTO users (id, employee_id, email, password_hash, role_id) VALUES ?', userRows);
  const userOf = (empId) => empId; // ids align 1:1 in seed

  await insert('INSERT INTO leave_types (id, name, code, annual_quota, is_paid) VALUES ?', [
    [1, 'Casual Leave', 'CL', 12, 1], [2, 'Sick Leave', 'SL', 10, 1], [3, 'Earned Leave', 'EL', 15, 1], [4, 'Work From Home Request', 'WFH', 0, 1], [5, 'Leave Without Pay', 'LWP', 0, 0],
  ]);

  // ---------- Leave requests (approved past ones block attendance days) ----------
  console.log('→ Seeding leave requests…');
  const workday = (d) => isoWeekday(d) <= 5;
  const nextWork = (d, dir = 1) => { let x = d; while (!workday(x)) x = addDays(x, dir); return x; };
  const leaveRows = []; const leaveDays = new Map(); // empId → Set(dates)
  const addLeave = (emp, type, start, len, status, reason, comment = null) => {
    const s = nextWork(start); const dates = []; let d = s;
    while (dates.length < len) { if (workday(d)) dates.push(d); d = addDays(d, 1); }
    const reviewer = status === 'Pending' ? null : userOf(PEOPLE[emp - 1][6] ? idOf[PEOPLE[emp - 1][6]] : 1);
    leaveRows.push([leaveRows.length + 1, emp, type, s, dates[dates.length - 1], len, reason, status, reviewer, status === 'Pending' ? null : `${addDays(s, -3)} 11:20:00`, comment, `${addDays(s, -5)} 10:05:00`]);
    if (status === 'Approved') { if (!leaveDays.has(emp)) leaveDays.set(emp, new Set()); dates.forEach((x) => leaveDays.get(emp).add(x)); }
  };
  addLeave(idOf.Aditya, 3, addDays(today, -52), 3, 'Approved', 'Family function in Lucknow', 'Approved — enjoy the time with family');
  addLeave(idOf.Neha, 2, addDays(today, -34), 2, 'Approved', 'Viral fever, doctor advised rest', 'Get well soon');
  addLeave(idOf.Tanvi, 1, addDays(today, -20), 1, 'Approved', 'Personal errand — bank and documentation', null);
  addLeave(idOf.Farhan, 3, addDays(today, -15), 4, 'Approved', 'Annual vacation to Kashmir', 'Approved. Please hand over open tickets to Riya.');
  addLeave(idOf.Nikhil, 2, addDays(today, -9), 1, 'Approved', 'Dental procedure', null);
  addLeave(idOf.Divya, 1, today, 1, 'Approved', 'Attending sister\'s graduation ceremony', 'Approved');
  addLeave(idOf.Manoj, 2, addDays(today, -1), 2, 'Approved', 'Back pain — physiotherapy sessions', null);
  addLeave(idOf.Rohan, 1, addDays(today, -26), 2, 'Rejected', 'Weekend trip extension', 'Sprint release week — please reschedule');
  addLeave(idOf.Priya, 3, addDays(today, 12), 3, 'Pending', 'Planned trip home to Kochi for a family event');
  addLeave(idOf.Ishita, 1, addDays(today, 6), 1, 'Pending', 'Passport appointment at PSK');
  addLeave(idOf.Harish, 3, addDays(today, 20), 5, 'Pending', 'Wedding in the family — travelling to Jaipur');
  addLeave(idOf.Shruti, 2, addDays(today, 2), 1, 'Pending', 'Scheduled medical check-up');
  addLeave(idOf.Riya, 1, addDays(today, 9), 2, 'Pending', 'Moving to a new apartment');
  await insert(`INSERT INTO leave_requests (id, employee_id, leave_type_id, start_date, end_date, total_days, reason, status, reviewed_by, reviewed_at, review_comment, created_at) VALUES ?`, leaveRows);

  // ---------- Attendance (last ~75 days) ----------
  console.log('→ Generating attendance history…');
  const attRows = []; const excRows = []; const auditRows = [];
  const keepUnmarkedToday = new Set([idOf.Priya, idOf.Abhishek, idOf.Gayathri]);
  // A heavy-rain morning in Bengaluru, 4 working days ago: Rain Mode detects it as one delay incident
  const rainDay = nextWork(addDays(today, -4), -1);
  // A GPS fix somewhere inside the employee's office zone
  const jitter = (officeId) => {
    const [, , , lat, lng, radius] = OFFICES[officeId - 1];
    const ang = rand() * Math.PI * 2; const dist = rand() * radius * 0.8;
    return { lat: +(lat + (dist * Math.cos(ang)) / 111320).toFixed(6), lng: +(lng + (dist * Math.sin(ang)) / (111320 * Math.cos((lat * Math.PI) / 180))).toFixed(6), dist: Math.round(dist) };
  };
  for (const [i, p] of PEOPLE.entries()) {
    const empId = i + 1;
    const shift = shiftRow(p[8]);
    const joined = empRows[i][12];
    const reliability = p[9] === 'manager' || p[9] === 'admin' ? 0.92 : 0.8 + rand() * 0.15;
    for (let back = 75; back >= 0; back -= 1) {
      const date = addDays(today, -back);
      if (!workday(date) || date < joined) continue;
      const start = timeToMinutes(shift.start_time); const end = timeToMinutes(shift.end_time);
      let status; let ci = null; let co = null; let remarks = null;
      if (leaveDays.get(empId)?.has(date)) {
        status = 'Leave'; remarks = 'Approved leave';
      } else if (back === 0) {
        if (keepUnmarkedToday.has(empId) || nowMin < start + 20 || rand() < 0.12) continue;
        const r = rand();
        ci = minutesToTime(Math.min(nowMin - 5, start + (r < 0.15 ? between(20, 55) : between(-25, 12))));
        status = rand() < 0.1 ? 'Work From Home' : 'Present';
        if (nowMin > end + 10 && rand() < 0.7) co = minutesToTime(Math.min(nowMin - 2, end + between(-10, 45)));
      } else {
        const r = rand();
        const monday = isoWeekday(date) === 1; // Mondays see more absences (the forecast learns this)
        const rain = date === rainDay && officeFor(p[4]) === 1 && shift.name === 'General';
        const rainOutlier = rain && empId === idOf.Rohan;
        if (!rainOutlier && r < (monday ? 0.1 : 0.025)) { status = 'Absent'; remarks = pick(['Unplanned absence', 'No intimation', 'Informed — personal emergency']); } else {
          status = rainOutlier ? 'Present' : r < (monday ? 0.16 : 0.03) + (1 - reliability) * 0.5 ? 'Late' : r < 0.14 ? 'Work From Home' : 'Present';
          let lateBy = status === 'Late' ? between(18, 80) : between(-25, 12);
          if (rain && status !== 'Work From Home') {
            if (rainOutlier) lateBy = 135; // one person far beyond the group stays flagged
            else if (rand() < 0.68) lateBy = between(32, 64);
          }
          ci = minutesToTime(start + lateBy);
          const roll = rand();
          if (roll < 0.012 && back < 30) co = null; // forgot to check out → Missing Check-out
          else if (roll < 0.04) co = minutesToTime(start + lateBy + between(200, 260)); // half day
          else if (roll < 0.1) co = minutesToTime(end - between(30, 75)); // early departure
          else co = minutesToTime(end + between(-12, 50));
          if (status === 'Late') status = 'Present'; // let AttendSure derive Late from the shift
        }
      }
      const rec = deriveRecord({ status, check_in: ci, check_out: co }, shift);
      const id = attRows.length + 1;
      const self = back < 45 && rec.check_in && rand() < 0.7;
      const geo = self && rec.status !== 'Work From Home' ? jitter(officeFor(p[4])) : null;
      const geoStatus = rec.status === 'Work From Home' ? 'WFH' : geo ? 'Inside' : null;
      attRows.push([id, empId, date, rec.status, rec.check_in, rec.check_out, rec.work_minutes, shift.id, 0, self ? 'Self' : 'HR', remarks, self ? userOf(empId) : 1, `${date} ${rec.check_in || '10:00:00'}`,
        geo?.lat ?? null, geo?.lng ?? null, geo?.dist ?? null, geoStatus]);
      const snap = { status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes, remarks, source: self ? 'Self' : 'HR', geo_status: geoStatus, distance_m: geo?.dist ?? null };
      auditRows.push([id, empId, date, status === 'Leave' ? 'LEAVE_SYNC' : self ? (rec.check_out ? 'CHECK_OUT' : 'CHECK_IN') : 'CREATE', null, JSON.stringify(snap), self ? userOf(empId) : 1, null, status === 'Leave' ? 'Synced from approved leave' : null, '10.0.0.12', `${date} ${rec.check_out || rec.check_in || '10:00:00'}`]);
      const ex = detectExceptions({ ...rec, attendance_date: date }, shift);
      for (const x of ex) {
        const old = back > 21;
        const st = old ? (rand() < 0.75 ? 'Resolved' : 'Dismissed') : 'Open';
        excRows.push([id, empId, date, x.type, x.severity, x.details, 1, st, st === 'Open' ? null : userOf(PEOPLE[i][6] ? idOf[PEOPLE[i][6]] : 1),
          st === 'Open' ? null : `${addDays(date, 2)} 12:00:00`, st === 'Open' ? null : st === 'Resolved' ? 'Reviewed with employee — acknowledged' : 'Client visit, pre-approved by manager', `${date} 23:00:00`]);
        if (st === 'Open') attRows[attRows.length - 1][8] = 1;
      }
    }
  }
  await insert(`INSERT INTO attendance (id, employee_id, attendance_date, status, check_in, check_out, work_minutes, shift_id, is_flagged, source, remarks, marked_by, created_at,
                check_in_lat, check_in_lng, check_in_distance_m, geo_status) VALUES ?`, attRows);
  await insert(`INSERT INTO attendance_exceptions (attendance_id, employee_id, exception_date, type, severity, details, occurrences, status, resolved_by, resolved_at, resolution_note, created_at) VALUES ?`, excRows);

  // A couple of duplicate check-in attempts for realism
  const dupDates = [addDays(today, -3), addDays(today, -6)].map((d) => nextWork(d, -1));
  for (const [emp, d] of [[idOf.Rohan, dupDates[0]], [idOf.Harish, dupDates[1]]]) {
    const att = attRows.find((a) => a[1] === emp && a[2] === d);
    if (att) {
      await conn.query(`INSERT INTO attendance_exceptions (attendance_id, employee_id, exception_date, type, severity, details, occurrences) VALUES (?, ?, ?, 'Duplicate Attempt', 'Low', 'Repeated check-in attempt', 2)
                        ON DUPLICATE KEY UPDATE occurrences = occurrences + 1`, [att[0], emp, d]);
      await conn.query('UPDATE attendance SET is_flagged = 1 WHERE id = ?', [att[0]]);
    }
  }

  // ---------- AttendSure correction requests ----------
  console.log('→ Seeding AttendSure correction requests…');
  const isStaff = (x) => PEOPLE[x[1] - 1][9] === 'employee';
  const openEx = excRows.filter((x) => x[7] === 'Open' && x[3] !== 'Short Hours' && isStaff(x) && x[1] !== idOf.Priya);
  const used = new Set(); let corrId = 0;
  const reasons = {
    'Missing Check-out': 'I left for a client meeting directly from office and forgot to check out on the portal. Badge logs show exit at 18:35.',
    'Late Arrival': 'Heavy waterlogging on Outer Ring Road after the rain — informed my manager on Teams at 9:20.',
    'Early Departure': 'Left early for a scheduled hospital appointment; manager approved on Slack and I covered the hours remotely in the evening.',
  };
  for (const x of openEx) {
    if (corrId >= 6 || used.has(x[1])) continue;
    const att = attRows.find((a) => a[0] === x[0]);
    const shift = shiftRow(PEOPLE[x[1] - 1][8]);
    used.add(x[1]); corrId += 1;
    await conn.query(
      `INSERT INTO attendance_corrections (id, employee_id, attendance_id, correction_date, original_status, original_check_in, original_check_out,
         requested_status, requested_check_in, requested_check_out, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', ?, ?, ?, ?)`,
      [corrId, x[1], att[0], x[2], att[3], att[4], att[5], x[3] === 'Late Arrival' ? shift.start_time : att[4],
        minutesToTime(timeToMinutes(shift.end_time) + 5), reasons[x[3]] || 'Biometric device was offline; requesting correction as per actual timings.', `${addDays(x[2], 1)} 09:45:00`],
    );
  }
  // Historic approved / rejected corrections with audit entries
  const resolved = excRows.filter((x) => x[7] === 'Resolved' && x[3] === 'Early Departure' && isStaff(x)).slice(0, 2);
  const lateResolved = excRows.filter((x) => x[7] === 'Resolved' && x[3] === 'Late Arrival' && isStaff(x)).slice(0, 2);
  for (const [k, x] of [...resolved, ...lateResolved].entries()) {
    const att = attRows.find((a) => a[0] === x[0]);
    const shift = shiftRow(PEOPLE[x[1] - 1][8]);
    const approve = k % 2 === 0; corrId += 1;
    const reqIn = att[4] || shift.start_time; const reqOut = minutesToTime(timeToMinutes(shift.end_time) + 10);
    const reviewer = PEOPLE[x[1] - 1][6] ? idOf[PEOPLE[x[1] - 1][6]] : 1;
    await conn.query(
      `INSERT INTO attendance_corrections (id, employee_id, attendance_id, correction_date, original_status, original_check_in, original_check_out, requested_status,
         requested_check_in, requested_check_out, reason, status, reviewed_by, reviewed_at, review_comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [corrId, x[1], att[0], x[2], att[3], att[4], att[5], reqIn, reqOut, 'Forgot to check out — was in the quarterly planning workshop until evening.',
        approve ? 'Approved' : 'Rejected', reviewer, `${addDays(x[2], 2)} 11:30:00`, approve ? 'Verified with access-card logs' : 'Access logs show exit at 16:10 — please re-check', `${addDays(x[2], 1)} 10:00:00`],
    );
    if (approve) {
      const rec = deriveRecord({ status: 'Present', check_in: reqIn, check_out: reqOut }, shift);
      await conn.query('UPDATE attendance SET status = ?, check_in = ?, check_out = ?, work_minutes = ?, remarks = ? WHERE id = ?', [rec.status, rec.check_in, rec.check_out, rec.work_minutes, `Corrected via request #${corrId}`, att[0]]);
      auditRows.push([att[0], x[1], x[2], 'CORRECTION_APPROVED', JSON.stringify({ status: att[3], check_in: att[4], check_out: att[5], work_minutes: att[6] }),
        JSON.stringify({ status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes }), reviewer, corrId, 'Verified with access-card logs', '10.0.0.21', `${addDays(x[2], 2)} 11:30:00`]);
      await conn.query(`UPDATE attendance_exceptions SET resolution_note = ? WHERE attendance_id = ?`, [`Resolved by approved correction #${corrId}`, att[0]]);
    }
  }

  // ---------- Tamper-evident audit: chain every entry with SHA-256, oldest first ----------
  console.log('→ Sealing the audit trail (SHA-256 hash chain)…');
  auditRows.sort((a, b) => (a[10] < b[10] ? -1 : a[10] > b[10] ? 1 : 0));
  let prevHash = GENESIS_HASH;
  const chained = auditRows.map((r, i) => {
    const [attendance_id, employee_id, attendance_date, action, old_values, new_values, changed_by, correction_id, note, , created_at] = r;
    const hash = auditHash(prevHash, { attendance_id, employee_id, attendance_date, action, old_values, new_values, changed_by, correction_id, note, created_at });
    const row = [...r, i + 1, prevHash, hash];
    prevHash = hash;
    return row;
  });
  await insert(`INSERT INTO attendance_audit (attendance_id, employee_id, attendance_date, action, old_values, new_values, changed_by, correction_id, note, ip_address, created_at,
                chain_seq, prev_hash, hash) VALUES ?`, chained);
  await conn.query('INSERT INTO audit_chain_head (id, seq, hash) VALUES (1, ?, ?)', [chained.length, prevHash]);

  // ---------- Events & notifications ----------
  console.log('→ Seeding events and notifications…');
  const year = Number(today.slice(0, 4));
  const holidays = [['Christmas', '12-25'], ['New Year\'s Day', '01-01'], ['Makar Sankranti / Pongal', '01-14'], ['Republic Day', '01-26'], ['Holi', '03-04'], ['Independence Day', '08-15'], ['Gandhi Jayanti', '10-02'], ['Diwali', '11-08']]
    .map(([t, md]) => { const d = `${year}-${md}`; return [t, d < today ? `${year + 1}-${md}` : d]; });
  const evRows = [
    ...holidays.map(([t, d]) => [t, 'Holiday', d, 'Company holiday — office closed', 1]),
    ['Quarterly Town Hall', 'Meeting', addDays(today, 4), 'CEO address and Q3 business review — Auditorium, 4:00 PM', 1],
    ['POSH Awareness Training', 'Training', addDays(today, 9), 'Mandatory annual training for all employees', 1],
    ['Year-End Celebration', 'Celebration', addDays(today, 22), 'Team dinner and awards night', 1],
    ['Security & Data Privacy Workshop', 'Training', addDays(today, 15), 'For Engineering and Operations teams', 1],
  ];
  await insert('INSERT INTO events (title, event_type, event_date, description, created_by) VALUES ?', evRows);

  const [pendingCorr] = await conn.query(`SELECT c.id, c.employee_id, c.correction_date, e.first_name, e.last_name, e.reporting_manager_id FROM attendance_corrections c JOIN employees e ON e.id = c.employee_id WHERE c.status = 'Pending'`);
  const notifRows = [];
  for (const c of pendingCorr) {
    for (const u of new Set([1, c.reporting_manager_id].filter(Boolean))) notifRows.push([u, 'Attendance correction pending', `${c.first_name} ${c.last_name} requested a correction for ${c.correction_date}`, '/attendsure?tab=corrections', 0]);
  }
  const [pendingLeaves] = await conn.query(`SELECT l.total_days, e.first_name, e.last_name, e.reporting_manager_id, lt.name FROM leave_requests l JOIN employees e ON e.id = l.employee_id JOIN leave_types lt ON lt.id = l.leave_type_id WHERE l.status = 'Pending'`);
  for (const l of pendingLeaves) for (const u of new Set([1, l.reporting_manager_id].filter(Boolean))) notifRows.push([u, 'New leave request', `${l.first_name} ${l.last_name} applied for ${l.total_days} day(s) of ${l.name}`, '/leave?view=team', 0]);
  notifRows.push([idOf.Priya, 'Welcome to PeopleSync', 'Check in from your dashboard each morning. Use AttendSure to request corrections.', '/', 0]);
  await insert('INSERT INTO notifications (user_id, title, message, link, is_read) VALUES ?', notifRows);

  const [[counts]] = await conn.query(`SELECT (SELECT COUNT(*) FROM employees) AS employees, (SELECT COUNT(*) FROM attendance) AS attendance,
     (SELECT COUNT(*) FROM attendance_exceptions) AS exceptions, (SELECT COUNT(*) FROM attendance_corrections) AS corrections,
     (SELECT COUNT(*) FROM leave_requests) AS leaves, (SELECT COUNT(*) FROM attendance_audit) AS audit`);
  await conn.end();
  console.log('\n✔ Database ready:', counts);
  console.log('\n  Demo logins');
  console.log('  HR Admin : ananya.rao@peoplesync.in  / Admin@123');
  console.log('  Manager  : rahul.verma@peoplesync.in / Manager@123');
  console.log('  Employee : priya.nair@peoplesync.in  / Employee@123');
  console.log(`  Others   : <first>.<last>@peoplesync.in / ${env.defaultEmployeePassword}\n`);
}

// Run as a CLI (`npm run db:setup`), but not when imported by the API's first-run bootstrap
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  setupDatabase().catch((e) => { console.error('✖ Setup failed:', e.message); process.exit(1); });
}
