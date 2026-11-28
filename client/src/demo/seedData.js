/* Demo company master data — mirrors server/scripts/setupDb.js */
export const ROLES = [
  ['admin', 'HR Admin', 'Full access to every module, settings and approvals'],
  ['manager', 'Manager', 'Team attendance, approvals and reports for direct reports'],
  ['employee', 'Employee', 'Own profile, attendance, check-in/out, leave and corrections'],
];
export const PERMISSIONS = [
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
export const MANAGER_PERMS = ['dashboard.view_org', 'employees.view_team', 'attendance.mark', 'attendance.corrections.approve', 'attendance.audit.view', 'leave.approve', 'reports.view'];

export const DEPARTMENTS = [
  ['Human Resources', 'HR', 'People operations, hiring, payroll coordination and employee relations'],
  ['Engineering', 'ENG', 'Product engineering, platform and quality assurance'],
  ['Product & Design', 'PRD', 'Product management, UX research and interface design'],
  ['Finance', 'FIN', 'Accounting, financial planning and compliance'],
  ['Sales & Marketing', 'SAL', 'Business development, brand and demand generation'],
  ['Operations', 'OPS', 'Facilities, IT administration and procurement'],
  ['Customer Success', 'CS', 'Onboarding, support and account management'],
];
export const DESIGNATIONS = {
  HR: [['HR Director', 6], ['HR Business Partner', 4], ['Talent Acquisition Specialist', 2], ['HR Executive', 1]],
  ENG: [['Engineering Manager', 5], ['Senior Software Engineer', 4], ['Software Engineer', 2], ['QA Engineer', 2], ['DevOps Engineer', 3], ['Software Engineering Intern', 1]],
  PRD: [['Product Manager', 5], ['UI/UX Designer', 3], ['Product Analyst', 2]],
  FIN: [['Finance Manager', 5], ['Senior Accountant', 3], ['Accounts Executive', 1]],
  SAL: [['Sales Manager', 5], ['Business Development Executive', 2], ['Marketing Specialist', 3]],
  OPS: [['Operations Manager', 5], ['IT Administrator', 3], ['Facilities Executive', 1]],
  CS: [['Customer Success Manager', 5], ['Support Specialist', 2], ['Account Executive', 3]],
};
export const SHIFTS = [
  ['General', '09:30:00', '18:30:00', 15, 15, 270, 1],
  ['Morning', '07:00:00', '16:00:00', 10, 15, 270, 0],
  ['Evening', '13:00:00', '22:00:00', 15, 15, 270, 0],
];

// [first, last, gender, dob, dept, designation, managerKey|null, joined, shift, role, status, type]
export const PEOPLE = [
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
export const DEMO_PASSWORDS = { 'ananya.rao': 'Admin@123', 'rahul.verma': 'Manager@123', 'priya.nair': 'Employee@123' };
export const emailOf = (f, l) => `${f}.${l}`.toLowerCase().replace(/[^a-z.]/g, '') + '@peoplesync.in';
