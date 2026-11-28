/**
 * PeopleSync DEMO MODE — in-browser data store.
 * Holds every table the MySQL schema has, persisted to localStorage, and
 * seeds the same realistic demo company as server/scripts/setupDb.js.
 * Used only when demo mode is on (live/config.js → demo: true).
 */
import { ROLES, PERMISSIONS, MANAGER_PERMS, DEPARTMENTS, DESIGNATIONS, SHIFTS, PEOPLE, DEMO_PASSWORDS, emailOf } from './seedData.js';
import { deriveRecord, detectExceptions, auditHash, GENESIS_HASH } from '../shared/core.js';

const KEY = 'peoplesync.demo.db.v2';
const pad = (n) => String(n).padStart(2, '0');

/* ---------------- time helpers (browser local time = company time) ---------------- */
export function todayLocal() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function nowTimeLocal() { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }
export const nowDT = () => `${todayLocal()} ${nowTimeLocal()}`;
export function addDays(dateStr, days) { const d = new Date(`${dateStr}T00:00:00`); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function isoWeekday(dateStr) { const g = new Date(`${dateStr}T00:00:00`).getDay(); return g === 0 ? 7 : g; }
export function timeToMinutes(t) { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return h * 60 + m; }
export const minutesToTime = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}:00`;
export const normTime = (t) => (t ? (String(t).length === 5 ? `${t}:00` : String(t)) : null);
export const startOfMonth = (d) => `${d.slice(0, 7)}-01`;
export function eachDate(from, to) { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }

/* ---------------- store ---------------- */
const TABLES = ['roles', 'permissions', 'role_permissions', 'departments', 'designations', 'shifts', 'employees', 'users', 'attendance',
  'attendance_exceptions', 'attendance_corrections', 'attendance_audit', 'leave_types', 'leave_requests', 'events', 'notifications',
  'office_locations', 'delay_incidents'];

/** Office locations used for geofencing and Rain Mode. */
export const OFFICES = [
  { id: 1, name: 'Bengaluru HQ', address: 'Prestige Tech Park, Outer Ring Road, Marathahalli', latitude: 12.9352, longitude: 77.6970, radius_m: 200, outside_policy: 'allow_wfh', is_active: 1 },
  { id: 2, name: 'Chennai Office', address: 'Tidel Park, Taramani', latitude: 12.9893, longitude: 80.2484, radius_m: 150, outside_policy: 'allow_wfh', is_active: 1 },
];

let db = null;
let saveTimer = null;

export function getDb() {
  if (db) return db;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      db = JSON.parse(raw);
      if (db.version === 2 && db.seededOn) return db;
    }
  } catch { /* corrupt or unavailable — reseed */ }
  db = seed();
  persist(true);
  return db;
}

export function persist(now = false) {
  if (!db) return;
  clearTimeout(saveTimer);
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.warn('[demo] could not save', e); } };
  if (now) write(); else saveTimer = setTimeout(write, 150);
}

export function resetDemo() { localStorage.removeItem(KEY); db = null; getDb(); }

/** Another browser tab changed the data: drop the cached copy so the next read loads it fresh. */
export function invalidate() { clearTimeout(saveTimer); db = null; }

export function nextId(table) { db.seq[table] = (db.seq[table] || 0) + 1; return db.seq[table]; }
export function insert(table, row) { const r = { id: nextId(table), created_at: nowDT(), updated_at: nowDT(), ...row }; db[table].push(r); return r; }
export const byId = (table, id) => db[table].find((r) => r.id === Number(id)) || null;

/* ---------------- seed ---------------- */
function seed() {
  let s = 20261127;
  const rand = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const between = (a, b) => Math.floor(rand() * (b - a + 1)) + a;
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const d = { version: 2, seededOn: todayLocal(), seq: {}, audit_head: GENESIS_HASH, tamper_sim: null };
  TABLES.forEach((t) => { d[t] = []; });
  db = d;
  const today = todayLocal();
  const nowMin = timeToMinutes(nowTimeLocal());
  const ts = nowDT();

  ROLES.forEach((r, i) => d.roles.push({ id: i + 1, name: r[0], display_name: r[1], description: r[2], is_system: 1 }));
  PERMISSIONS.forEach((p, i) => d.permissions.push({ id: i + 1, code: p[0], module: p[1], description: p[2] }));
  const permId = (c) => PERMISSIONS.findIndex((p) => p[0] === c) + 1;
  PERMISSIONS.forEach((p) => d.role_permissions.push({ role_id: 1, permission_id: permId(p[0]) }));
  MANAGER_PERMS.forEach((c) => d.role_permissions.push({ role_id: 2, permission_id: permId(c) }));
  d.company_settings = {
    id: 1, company_name: 'PeopleSync Technologies', legal_name: 'PeopleSync Technologies Pvt. Ltd.', email: 'hr@peoplesync.in', phone: '+91 80 4567 8900',
    website: 'www.peoplesync.in', address: '4th Floor, Prestige Tech Park, Outer Ring Road, Bengaluru, Karnataka 560103', timezone: 'Asia/Kolkata', working_days: '1,2,3,4,5',
  };
  DEPARTMENTS.forEach((x, i) => d.departments.push({ id: i + 1, name: x[0], code: x[1], description: x[2], head_employee_id: null, created_at: ts }));
  const deptId = (code) => DEPARTMENTS.findIndex((x) => x[1] === code) + 1;
  const desigId = {};
  Object.entries(DESIGNATIONS).forEach(([code, list]) => list.forEach(([title, level]) => {
    const id = d.designations.length + 1; d.designations.push({ id, title, department_id: deptId(code), level }); desigId[`${code}:${title}`] = id;
  }));
  OFFICES.forEach((o) => d.office_locations.push({ ...o, created_at: ts }));
  SHIFTS.forEach((x, i) => d.shifts.push({ id: i + 1, name: x[0], start_time: x[1], end_time: x[2], late_grace_minutes: x[3], early_exit_grace_minutes: x[4], half_day_minutes: x[5], is_default: x[6] }));
  const shiftOf = (name) => d.shifts.find((x) => x.name === name);

  const idOf = {};
  PEOPLE.forEach((p, i) => { idOf[p[0]] = i + 1; });
  PEOPLE.forEach((p, i) => {
    const [first, last, gender, dob, dept, title, , joined, shift, , status, type] = p;
    d.employees.push({
      id: i + 1, employee_code: `PS-${pad4(i + 1)}`, first_name: first, last_name: last, email: emailOf(first, last), phone: `+91 9${between(100000000, 999999999)}`,
      gender, date_of_birth: dob, department_id: deptId(dept), designation_id: desigId[`${dept}:${title}`], reporting_manager_id: null, shift_id: shiftOf(shift).id,
      joining_date: joined === 'RECENT' ? addDays(today, -40) : joined, employment_type: type, status,
      office_location_id: dept === 'CS' ? 2 : 1, work_location: dept === 'CS' ? 'Chennai Office' : 'Bengaluru HQ',
      address: `${between(10, 400)}, ${pick(['HSR Layout', 'Koramangala', 'Indiranagar', 'Whitefield', 'Jayanagar', 'Electronic City'])}, Bengaluru`,
      profile_image_url: null, created_at: ts, updated_at: ts,
    });
  });
  PEOPLE.forEach((p) => { if (p[6]) d.employees[idOf[p[0]] - 1].reporting_manager_id = idOf[p[6]]; });
  PEOPLE.slice(0, 7).forEach((p) => { d.departments[deptId(p[4]) - 1].head_employee_id = idOf[p[0]]; });
  PEOPLE.forEach((p, i) => {
    const key = `${p[0]}.${p[1]}`.toLowerCase();
    d.users.push({ id: i + 1, employee_id: i + 1, email: emailOf(p[0], p[1]), password: DEMO_PASSWORDS[key] || 'Welcome@123', role_id: ROLES.findIndex((r) => r[0] === p[9]) + 1, is_active: 1, last_login_at: null, created_at: ts });
  });
  [[1, 'Casual Leave', 'CL', 12, 1], [2, 'Sick Leave', 'SL', 10, 1], [3, 'Earned Leave', 'EL', 15, 1], [4, 'Work From Home Request', 'WFH', 0, 1], [5, 'Leave Without Pay', 'LWP', 0, 0]]
    .forEach(([id, name, code, q, paid]) => d.leave_types.push({ id, name, code, annual_quota: q, is_paid: paid }));

  // ---------- leave ----------
  const workday = (x) => isoWeekday(x) <= 5;
  const nextWork = (x, dir = 1) => { let y = x; while (!workday(y)) y = addDays(y, dir); return y; };
  const leaveDays = new Map();
  const addLeave = (emp, type, start, len, status, reason, comment = null) => {
    const st = nextWork(start); const dates = []; let x = st;
    while (dates.length < len) { if (workday(x)) dates.push(x); x = addDays(x, 1); }
    const mgr = PEOPLE[emp - 1][6] ? idOf[PEOPLE[emp - 1][6]] : 1;
    d.leave_requests.push({ id: d.leave_requests.length + 1, employee_id: emp, leave_type_id: type, start_date: st, end_date: dates[dates.length - 1], total_days: len, reason, status,
      reviewed_by: status === 'Pending' ? null : mgr, reviewed_at: status === 'Pending' ? null : `${addDays(st, -3)} 11:20:00`, review_comment: comment, created_at: `${addDays(st, -5)} 10:05:00` });
    if (status === 'Approved') { if (!leaveDays.has(emp)) leaveDays.set(emp, new Set()); dates.forEach((y) => leaveDays.get(emp).add(y)); }
  };
  addLeave(idOf.Aditya, 3, addDays(today, -52), 3, 'Approved', 'Family function in Lucknow', 'Approved — enjoy the time with family');
  addLeave(idOf.Neha, 2, addDays(today, -34), 2, 'Approved', 'Viral fever, doctor advised rest', 'Get well soon');
  addLeave(idOf.Tanvi, 1, addDays(today, -20), 1, 'Approved', 'Personal errand — bank and documentation');
  addLeave(idOf.Farhan, 3, addDays(today, -15), 4, 'Approved', 'Annual vacation to Kashmir', 'Approved. Please hand over open tickets to Riya.');
  addLeave(idOf.Nikhil, 2, addDays(today, -9), 1, 'Approved', 'Dental procedure');
  addLeave(idOf.Divya, 1, today, 1, 'Approved', "Attending sister's graduation ceremony", 'Approved');
  addLeave(idOf.Manoj, 2, addDays(today, -1), 2, 'Approved', 'Back pain — physiotherapy sessions');
  addLeave(idOf.Rohan, 1, addDays(today, -26), 2, 'Rejected', 'Weekend trip extension', 'Sprint release week — please reschedule');
  addLeave(idOf.Priya, 3, addDays(today, 12), 3, 'Pending', 'Planned trip home to Kochi for a family event');
  addLeave(idOf.Ishita, 1, addDays(today, 6), 1, 'Pending', 'Passport appointment at PSK');
  addLeave(idOf.Harish, 3, addDays(today, 20), 5, 'Pending', 'Wedding in the family — travelling to Jaipur');
  addLeave(idOf.Shruti, 2, addDays(today, 2), 1, 'Pending', 'Scheduled medical check-up');
  addLeave(idOf.Riya, 1, addDays(today, 9), 2, 'Pending', 'Moving to a new apartment');

  // ---------- attendance (last ~60 days) ----------
  const keepUnmarked = new Set([idOf.Priya, idOf.Abhishek, idOf.Gayathri]);
  // A heavy-rain morning in Bengaluru, 4 working days ago (for Rain Mode)
  const rainDay = nextWork(addDays(today, -4), -1);
  d.rain_day = rainDay;
  const jitter = (office) => {
    const o = d.office_locations.find((x) => x.id === office);
    const ang = rand() * Math.PI * 2; const dist = rand() * o.radius_m * 0.8;
    return { lat: +(o.latitude + (dist * Math.cos(ang)) / 111320).toFixed(6), lng: +(o.longitude + (dist * Math.sin(ang)) / (111320 * Math.cos((o.latitude * Math.PI) / 180))).toFixed(6), dist: Math.round(dist) };
  };
  PEOPLE.forEach((p, i) => {
    const empId = i + 1;
    const shift = shiftOf(p[8]);
    const joined = d.employees[i].joining_date;
    const mgrUser = p[6] ? idOf[p[6]] : 1;
    const reliability = p[9] !== 'employee' ? 0.92 : 0.8 + rand() * 0.15;
    for (let back = 60; back >= 0; back -= 1) {
      const date = addDays(today, -back);
      if (!workday(date) || date < joined) continue;
      const start = timeToMinutes(shift.start_time); const end = timeToMinutes(shift.end_time);
      let status; let ci = null; let co = null; let remarks = null;
      if (leaveDays.get(empId)?.has(date)) { status = 'Leave'; remarks = 'Approved leave'; } else if (back === 0) {
        if (keepUnmarked.has(empId) || nowMin < start + 20 || rand() < 0.12) continue;
        ci = minutesToTime(Math.min(nowMin - 5, start + (rand() < 0.15 ? between(20, 55) : between(-25, 12))));
        status = rand() < 0.1 ? 'Work From Home' : 'Present';
        if (nowMin > end + 10 && rand() < 0.7) co = minutesToTime(Math.min(nowMin - 2, end + between(-10, 45)));
      } else {
        const r = rand();
        const monday = isoWeekday(date) === 1;
        const rain = date === rainDay && d.employees[i].office_location_id === 1 && shift.name === 'General';
        const rainOutlier = rain && empId === idOf.Rohan;
        if (!rainOutlier && r < (monday ? 0.1 : 0.025)) { status = 'Absent'; remarks = pick(['Unplanned absence', 'No intimation', 'Informed — personal emergency']); } else {
          status = rainOutlier ? 'Present' : r < (monday ? 0.16 : 0.03) + (1 - reliability) * 0.5 ? 'Late' : r < 0.14 ? 'Work From Home' : 'Present';
          let lateBy = status === 'Late' ? between(18, 80) : between(-25, 12);
          if (rain && status !== 'Work From Home') {
            if (empId === idOf.Rohan) lateBy = 135; // one person far beyond the group stays flagged
            else if (rand() < 0.68) lateBy = between(32, 64);
          }
          ci = minutesToTime(start + lateBy);
          const roll = rand();
          if (roll < 0.012 && back < 30) co = null;
          else if (roll < 0.04) co = minutesToTime(start + lateBy + between(200, 260));
          else if (roll < 0.1) co = minutesToTime(end - between(30, 75));
          else co = minutesToTime(end + between(-12, 50));
          if (status === 'Late') status = 'Present';
        }
      }
      const rec = deriveRecord({ status, check_in: ci, check_out: co }, shift);
      const self = back < 45 && rec.check_in && rand() < 0.7;
      const id = d.attendance.length + 1;
      const onsite = rec.check_in && rec.status !== 'Work From Home';
      const geo = onsite && self ? jitter(d.employees[i].office_location_id) : null;
      const att = { id, employee_id: empId, attendance_date: date, status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes,
        shift_id: shift.id, is_flagged: 0, source: self ? 'Self' : 'HR', remarks, marked_by: self ? empId : 1, created_at: `${date} ${rec.check_in || '10:00:00'}`, updated_at: ts,
        check_in_lat: geo?.lat ?? null, check_in_lng: geo?.lng ?? null, check_in_distance_m: geo?.dist ?? null,
        geo_status: rec.status === 'Work From Home' ? 'WFH' : geo ? 'Inside' : null, excused_incident_id: null };
      d.attendance.push(att);
      const snap = { status: rec.status, check_in: rec.check_in, check_out: rec.check_out, work_minutes: rec.work_minutes, remarks, source: att.source, geo_status: att.geo_status, distance_m: att.check_in_distance_m };
      d.attendance_audit.push({ id: d.attendance_audit.length + 1, attendance_id: id, employee_id: empId, attendance_date: date,
        action: status === 'Leave' ? 'LEAVE_SYNC' : self ? (rec.check_out ? 'CHECK_OUT' : 'CHECK_IN') : 'CREATE', old_values: null, new_values: snap,
        changed_by: self ? empId : 1, correction_id: null, note: status === 'Leave' ? 'Synced from approved leave' : null, ip_address: '10.0.0.12',
        created_at: `${date} ${rec.check_out || rec.check_in || '10:00:00'}` });
      detectExceptions({ ...rec, attendance_date: date }, shift, { today, now: nowTimeLocal() }).forEach((x) => {
        const old = back > 21;
        const st = old ? (rand() < 0.75 ? 'Resolved' : 'Dismissed') : 'Open';
        d.attendance_exceptions.push({ id: d.attendance_exceptions.length + 1, attendance_id: id, employee_id: empId, exception_date: date, type: x.type, severity: x.severity,
          details: x.details, occurrences: 1, status: st, resolved_by: st === 'Open' ? null : mgrUser, resolved_at: st === 'Open' ? null : `${addDays(date, 2)} 12:00:00`,
          resolution_note: st === 'Open' ? null : st === 'Resolved' ? 'Reviewed with employee — acknowledged' : 'Client visit, pre-approved by manager', created_at: `${date} 23:00:00`, updated_at: ts });
        if (st === 'Open') att.is_flagged = 1;
      });
    }
  });
  // duplicate attempts
  [[idOf.Rohan, nextWork(addDays(today, -3), -1)], [idOf.Harish, nextWork(addDays(today, -6), -1)]].forEach(([emp, date]) => {
    const att = d.attendance.find((a) => a.employee_id === emp && a.attendance_date === date);
    if (!att) return;
    d.attendance_exceptions.push({ id: d.attendance_exceptions.length + 1, attendance_id: att.id, employee_id: emp, exception_date: date, type: 'Duplicate Attempt', severity: 'Low',
      details: 'Repeated check-in attempt', occurrences: 2, status: 'Open', resolved_by: null, resolved_at: null, resolution_note: null, created_at: `${date} 09:50:00`, updated_at: ts });
    att.is_flagged = 1;
  });

  // ---------- correction requests ----------
  const isStaff = (empId) => PEOPLE[empId - 1][9] === 'employee';
  const reasons = {
    'Missing Check-out': 'I left for a client meeting directly from office and forgot to check out on the portal. Badge logs show exit at 18:35.',
    'Late Arrival': 'Heavy waterlogging on Outer Ring Road after the rain — informed my manager on Teams at 9:20.',
    'Early Departure': 'Left early for a scheduled hospital appointment; manager approved on Slack and I covered the hours remotely in the evening.',
  };
  const used = new Set();
  d.attendance_exceptions.filter((x) => x.status === 'Open' && x.type !== 'Short Hours' && x.type !== 'Duplicate Attempt' && isStaff(x.employee_id) && x.employee_id !== idOf.Priya)
    .forEach((x) => {
      if (d.attendance_corrections.length >= 6 || used.has(x.employee_id)) return;
      used.add(x.employee_id);
      const att = d.attendance.find((a) => a.id === x.attendance_id);
      const shift = shiftOf(PEOPLE[x.employee_id - 1][8]);
      d.attendance_corrections.push({ id: d.attendance_corrections.length + 1, employee_id: x.employee_id, attendance_id: att.id, correction_date: x.exception_date,
        original_status: att.status, original_check_in: att.check_in, original_check_out: att.check_out, requested_status: 'Present',
        requested_check_in: x.type === 'Late Arrival' ? shift.start_time : att.check_in, requested_check_out: minutesToTime(timeToMinutes(shift.end_time) + 5),
        reason: reasons[x.type], status: 'Pending', reviewed_by: null, reviewed_at: null, review_comment: null, created_at: `${addDays(x.exception_date, 1)} 09:45:00`, updated_at: ts });
    });

  // ---------- events ----------
  const year = Number(today.slice(0, 4));
  [['Christmas', '12-25'], ["New Year's Day", '01-01'], ['Makar Sankranti / Pongal', '01-14'], ['Republic Day', '01-26'], ['Holi', '03-04'], ['Independence Day', '08-15'], ['Gandhi Jayanti', '10-02'], ['Diwali', '11-08']]
    .forEach(([t, md]) => { const x = `${year}-${md}`; d.events.push({ id: d.events.length + 1, title: t, event_type: 'Holiday', event_date: x < today ? `${year + 1}-${md}` : x, description: 'Company holiday — office closed', created_by: 1, created_at: ts }); });
  [['Quarterly Town Hall', 'Meeting', 4, 'CEO address and Q3 business review — Auditorium, 4:00 PM'], ['POSH Awareness Training', 'Training', 9, 'Mandatory annual training for all employees'],
    ['Year-End Celebration', 'Celebration', 22, 'Team dinner and awards night'], ['Security & Data Privacy Workshop', 'Training', 15, 'For Engineering and Operations teams']]
    .forEach(([t, ty, off, desc]) => d.events.push({ id: d.events.length + 1, title: t, event_type: ty, event_date: addDays(today, off), description: desc, created_by: 1, created_at: ts }));

  // ---------- notifications ----------
  const notif = (user_id, title, message, link) => d.notifications.push({ id: d.notifications.length + 1, user_id, title, message, link, is_read: 0, created_at: ts });
  d.attendance_corrections.forEach((c) => {
    const e = d.employees[c.employee_id - 1];
    new Set([1, e.reporting_manager_id].filter(Boolean)).forEach((u) => notif(u, 'Attendance correction pending', `${e.first_name} ${e.last_name} requested a correction for ${c.correction_date}`, '/attendsure?tab=corrections'));
  });
  d.leave_requests.filter((l) => l.status === 'Pending').forEach((l) => {
    const e = d.employees[l.employee_id - 1];
    const lt = d.leave_types.find((t) => t.id === l.leave_type_id);
    new Set([1, e.reporting_manager_id].filter(Boolean)).forEach((u) => notif(u, 'New leave request', `${e.first_name} ${e.last_name} applied for ${l.total_days} day(s) of ${lt.name}`, '/leave?view=team'));
  });
  notif(idOf.Priya, 'Welcome to PeopleSync', 'Check in from your dashboard each morning. Use AttendSure to request corrections.', '/');

  // Tamper-proof audit: chain every seeded audit entry with SHA-256
  d.attendance_audit.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id));
  let prev = GENESIS_HASH;
  d.attendance_audit.forEach((a, idx) => { a.id = idx + 1; a.prev_hash = prev; a.hash = auditHash(prev, a); prev = a.hash; });
  d.audit_head = prev;
  TABLES.forEach((t) => { d.seq[t] = d[t].reduce((m, r) => Math.max(m, r.id || 0), 0); });
  return d;
}
const pad4 = (n) => String(n).padStart(4, '0');
