/** Attendance status semantics — palette validated for CVD separation (dataviz validator). */
export const STATUS_META = {
  Present: { color: '#008a17', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', dot: 'bg-emerald-600' },
  'Work From Home': { color: '#257de0', badge: 'bg-blue-50 text-blue-700 ring-blue-600/20', dot: 'bg-blue-600' },
  'Half Day': { color: '#00b894', badge: 'bg-teal-50 text-teal-700 ring-teal-600/20', dot: 'bg-teal-500' },
  Late: { color: '#f2a600', badge: 'bg-amber-50 text-amber-800 ring-amber-600/25', dot: 'bg-amber-500' },
  Absent: { color: '#ec4647', badge: 'bg-red-50 text-red-700 ring-red-600/20', dot: 'bg-red-500' },
  Leave: { color: '#6a4ce2', badge: 'bg-violet-50 text-violet-700 ring-violet-600/20', dot: 'bg-violet-600' },
};
export const ATTENDANCE_STATUSES = Object.keys(STATUS_META);
export const CHART_SERIES = [
  { key: 'present', label: 'Present', color: STATUS_META.Present.color },
  { key: 'wfh', label: 'WFH', color: STATUS_META['Work From Home'].color },
  { key: 'half_day', label: 'Half Day', color: STATUS_META['Half Day'].color },
  { key: 'late', label: 'Late', color: STATUS_META.Late.color },
  { key: 'absent', label: 'Absent', color: STATUS_META.Absent.color },
  { key: 'on_leave', label: 'Leave', color: STATUS_META.Leave.color },
];
export const NAVY = '#2b4567';
export const CATEGORICAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const EXCEPTION_TYPES = ['Late Arrival', 'Early Departure', 'Missing Check-out', 'Duplicate Attempt', 'Short Hours', 'Off-site Check-in', 'Outside Geofence'];
export const EMPLOYMENT_STATUSES = ['Active', 'Probation', 'On Notice', 'Inactive'];
export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'];
export const ROLE_LABEL = { admin: 'HR Admin', manager: 'Manager', employee: 'Employee' };
