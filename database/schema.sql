-- =====================================================================
--  PeopleSync — Employee Attendance & Management System
--  Database schema (MySQL 8.x / TiDB Cloud compatible)
--  Run:  mysql -u <user> -p <database> < database/schema.sql
--  Or:   cd server && npm run db:setup   (creates schema + demo data)
-- =====================================================================

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS attendance_audit;
DROP TABLE IF EXISTS attendance_corrections;
DROP TABLE IF EXISTS attendance_exceptions;
DROP TABLE IF EXISTS shifts;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS leave_requests;
DROP TABLE IF EXISTS leave_types;
DROP TABLE IF EXISTS attendance;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS employees;
DROP TABLE IF EXISTS designations;
DROP TABLE IF EXISTS departments;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS permissions;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS company_settings;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- Roles & permissions (RBAC)
-- ---------------------------------------------------------------------
CREATE TABLE roles (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(40)  NOT NULL,          -- admin | manager | employee
  display_name  VARCHAR(80)  NOT NULL,
  description   VARCHAR(255) NULL,
  is_system     TINYINT(1)   NOT NULL DEFAULT 0,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permissions (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(60)  NOT NULL,           -- e.g. employees.manage
  module       VARCHAR(40)  NOT NULL,
  description  VARCHAR(255) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  role_id       INT UNSIGNED NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Organisation structure
-- ---------------------------------------------------------------------
CREATE TABLE departments (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name              VARCHAR(100) NOT NULL,
  code              VARCHAR(12)  NOT NULL,
  description       VARCHAR(255) NULL,
  head_employee_id  INT UNSIGNED NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_departments_name (name),
  UNIQUE KEY uq_departments_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE designations (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title          VARCHAR(100) NOT NULL,
  department_id  INT UNSIGNED NULL,
  level          TINYINT UNSIGNED NOT NULL DEFAULT 1,   -- 1 = entry … 6 = leadership
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_designation_title_dept (title, department_id),
  KEY idx_designation_dept (department_id),
  CONSTRAINT fk_designation_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- AttendSure: work shifts — every check-in/out is validated against
-- the employee's assigned shift.
-- ---------------------------------------------------------------------
CREATE TABLE shifts (
  id                       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name                     VARCHAR(60) NOT NULL,
  start_time               TIME NOT NULL,
  end_time                 TIME NOT NULL,
  late_grace_minutes       SMALLINT UNSIGNED NOT NULL DEFAULT 15,
  early_exit_grace_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 15,
  half_day_minutes         SMALLINT UNSIGNED NOT NULL DEFAULT 270,  -- worked < this → Half Day
  is_default               TINYINT(1) NOT NULL DEFAULT 0,
  created_at               DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at               DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shifts_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Employees
-- ---------------------------------------------------------------------
CREATE TABLE employees (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_code         VARCHAR(20)  NOT NULL,                 -- PS-0001
  first_name            VARCHAR(60)  NOT NULL,
  last_name             VARCHAR(60)  NOT NULL,
  email                 VARCHAR(150) NOT NULL,
  phone                 VARCHAR(20)  NULL,
  gender                ENUM('Male','Female','Other') NULL,
  date_of_birth         DATE NULL,
  department_id         INT UNSIGNED NULL,
  designation_id        INT UNSIGNED NULL,
  reporting_manager_id  INT UNSIGNED NULL,
  shift_id              INT UNSIGNED NULL,
  joining_date          DATE NOT NULL,
  employment_type       ENUM('Full-time','Part-time','Contract','Intern') NOT NULL DEFAULT 'Full-time',
  status                ENUM('Active','Probation','On Notice','Inactive') NOT NULL DEFAULT 'Active',
  work_location         VARCHAR(100) NULL,
  address               VARCHAR(255) NULL,
  profile_image_url     VARCHAR(500) NULL,
  profile_image_id      VARCHAR(200) NULL,                     -- Cloudinary public_id
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employees_code (employee_code),
  UNIQUE KEY uq_employees_email (email),
  KEY idx_employees_dept (department_id),
  KEY idx_employees_desig (designation_id),
  KEY idx_employees_manager (reporting_manager_id),
  KEY idx_employees_status (status),
  KEY idx_employees_shift (shift_id),
  CONSTRAINT fk_emp_shift   FOREIGN KEY (shift_id)             REFERENCES shifts(id)       ON DELETE SET NULL,
  CONSTRAINT fk_emp_dept    FOREIGN KEY (department_id)        REFERENCES departments(id)  ON DELETE SET NULL,
  CONSTRAINT fk_emp_desig   FOREIGN KEY (designation_id)       REFERENCES designations(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_manager FOREIGN KEY (reporting_manager_id) REFERENCES employees(id)    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE departments
  ADD CONSTRAINT fk_dept_head FOREIGN KEY (head_employee_id) REFERENCES employees(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- Login accounts (one per employee; admin may have no employee row)
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_id    INT UNSIGNED NULL,
  email          VARCHAR(150) NOT NULL,
  password_hash  VARCHAR(100) NOT NULL,
  role_id        INT UNSIGNED NOT NULL,
  is_active      TINYINT(1)   NOT NULL DEFAULT 1,
  last_login_at  DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_employee (employee_id),
  KEY idx_users_role (role_id),
  CONSTRAINT fk_user_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_user_role     FOREIGN KEY (role_id)     REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Attendance — one row per employee per day (duplicate-proof)
-- ---------------------------------------------------------------------
CREATE TABLE attendance (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_id      INT UNSIGNED NOT NULL,
  attendance_date  DATE NOT NULL,
  status           ENUM('Present','Absent','Late','Half Day','Work From Home','Leave') NOT NULL,
  check_in         TIME NULL,
  check_out        TIME NULL,
  work_minutes     INT UNSIGNED NOT NULL DEFAULT 0,
  shift_id         INT UNSIGNED NULL,
  is_flagged       TINYINT(1) NOT NULL DEFAULT 0,        -- AttendSure: has open exceptions
  source           ENUM('Self','HR') NOT NULL DEFAULT 'HR',
  remarks          VARCHAR(255) NULL,
  marked_by        INT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_emp_date (employee_id, attendance_date),
  KEY idx_attendance_date (attendance_date),
  KEY idx_attendance_status (status),
  CONSTRAINT fk_att_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_marked_by FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_att_shift FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- AttendSure: exceptions automatically raised by the validation engine
-- (one row per employee + date + type; repeats increase `occurrences`)
-- ---------------------------------------------------------------------
CREATE TABLE attendance_exceptions (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  attendance_id    INT UNSIGNED NULL,
  employee_id      INT UNSIGNED NOT NULL,
  exception_date   DATE NOT NULL,
  type             ENUM('Late Arrival','Early Departure','Missing Check-out','Duplicate Attempt','Short Hours') NOT NULL,
  severity         ENUM('Low','Medium','High') NOT NULL DEFAULT 'Medium',
  details          VARCHAR(255) NOT NULL,
  occurrences      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  status           ENUM('Open','Resolved','Dismissed') NOT NULL DEFAULT 'Open',
  resolved_by      INT UNSIGNED NULL,
  resolved_at      DATETIME NULL,
  resolution_note  VARCHAR(255) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_exception_emp_date_type (employee_id, exception_date, type),
  KEY idx_exception_status (status),
  KEY idx_exception_date (exception_date),
  CONSTRAINT fk_exc_attendance FOREIGN KEY (attendance_id) REFERENCES attendance(id) ON DELETE SET NULL,
  CONSTRAINT fk_exc_employee   FOREIGN KEY (employee_id)   REFERENCES employees(id)  ON DELETE CASCADE,
  CONSTRAINT fk_exc_resolver   FOREIGN KEY (resolved_by)   REFERENCES users(id)      ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- AttendSure: correction requests raised by employees
-- (original_* captures the record as it was when the request was filed)
-- ---------------------------------------------------------------------
CREATE TABLE attendance_corrections (
  id                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_id          INT UNSIGNED NOT NULL,
  attendance_id        INT UNSIGNED NULL,
  correction_date      DATE NOT NULL,
  original_status      VARCHAR(20) NULL,
  original_check_in    TIME NULL,
  original_check_out   TIME NULL,
  requested_status     ENUM('Present','Late','Half Day','Work From Home') NOT NULL,
  requested_check_in   TIME NOT NULL,
  requested_check_out  TIME NOT NULL,
  reason               VARCHAR(500) NOT NULL,
  status               ENUM('Pending','Approved','Rejected','Cancelled') NOT NULL DEFAULT 'Pending',
  reviewed_by          INT UNSIGNED NULL,
  reviewed_at          DATETIME NULL,
  review_comment       VARCHAR(255) NULL,
  created_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_corr_employee (employee_id),
  KEY idx_corr_status (status),
  KEY idx_corr_date (correction_date),
  CONSTRAINT fk_corr_employee   FOREIGN KEY (employee_id)   REFERENCES employees(id)  ON DELETE CASCADE,
  CONSTRAINT fk_corr_attendance FOREIGN KEY (attendance_id) REFERENCES attendance(id) ON DELETE SET NULL,
  CONSTRAINT fk_corr_reviewer   FOREIGN KEY (reviewed_by)   REFERENCES users(id)      ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- AttendSure: immutable audit trail — every create / update / delete /
-- approved correction on an attendance record, with before & after values.
-- No FK on attendance_id so history survives record deletion.
-- ---------------------------------------------------------------------
CREATE TABLE attendance_audit (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  attendance_id    INT UNSIGNED NULL,
  employee_id      INT UNSIGNED NOT NULL,
  attendance_date  DATE NOT NULL,
  action           ENUM('CREATE','UPDATE','DELETE','CHECK_IN','CHECK_OUT','CORRECTION_APPROVED','LEAVE_SYNC','AUTO_FLAG') NOT NULL,
  old_values       JSON NULL,
  new_values       JSON NULL,
  changed_by       INT UNSIGNED NULL,
  correction_id    INT UNSIGNED NULL,
  note             VARCHAR(255) NULL,
  ip_address       VARCHAR(45) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_attendance (attendance_id),
  KEY idx_audit_employee_date (employee_id, attendance_date),
  KEY idx_audit_created (created_at),
  CONSTRAINT fk_audit_employee   FOREIGN KEY (employee_id)   REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_user       FOREIGN KEY (changed_by)    REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_audit_correction FOREIGN KEY (correction_id) REFERENCES attendance_corrections(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Leave management
-- ---------------------------------------------------------------------
CREATE TABLE leave_types (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(60) NOT NULL,
  code          VARCHAR(10) NOT NULL,
  annual_quota  DECIMAL(4,1) NOT NULL DEFAULT 0,
  is_paid       TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_leave_types_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE leave_requests (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  employee_id     INT UNSIGNED NOT NULL,
  leave_type_id   INT UNSIGNED NOT NULL,
  start_date      DATE NOT NULL,
  end_date        DATE NOT NULL,
  total_days      DECIMAL(4,1) NOT NULL,
  reason          VARCHAR(500) NOT NULL,
  status          ENUM('Pending','Approved','Rejected','Cancelled') NOT NULL DEFAULT 'Pending',
  reviewed_by     INT UNSIGNED NULL,
  reviewed_at     DATETIME NULL,
  review_comment  VARCHAR(255) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_leave_employee (employee_id),
  KEY idx_leave_status (status),
  KEY idx_leave_dates (start_date, end_date),
  CONSTRAINT fk_leave_employee FOREIGN KEY (employee_id)   REFERENCES employees(id)   ON DELETE CASCADE,
  CONSTRAINT fk_leave_type     FOREIGN KEY (leave_type_id) REFERENCES leave_types(id),
  CONSTRAINT fk_leave_reviewer FOREIGN KEY (reviewed_by)   REFERENCES users(id)       ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Company events (holidays, meetings, trainings). Birthdays and work
-- anniversaries are derived from employees.date_of_birth / joining_date.
-- ---------------------------------------------------------------------
CREATE TABLE events (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title        VARCHAR(150) NOT NULL,
  event_type   ENUM('Holiday','Meeting','Training','Celebration','Other') NOT NULL DEFAULT 'Other',
  event_date   DATE NOT NULL,
  description  VARCHAR(255) NULL,
  created_by   INT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_events_date (event_date),
  CONSTRAINT fk_event_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- In-app notifications (top-bar bell)
-- ---------------------------------------------------------------------
CREATE TABLE notifications (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  title       VARCHAR(150) NOT NULL,
  message     VARCHAR(255) NOT NULL,
  link        VARCHAR(150) NULL,
  is_read     TINYINT(1) NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user (user_id, is_read),
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Company settings (single row, id = 1)
-- ---------------------------------------------------------------------
CREATE TABLE company_settings (
  id                      TINYINT UNSIGNED NOT NULL,
  company_name            VARCHAR(150) NOT NULL,
  legal_name              VARCHAR(200) NULL,
  email                   VARCHAR(150) NULL,
  phone                   VARCHAR(30)  NULL,
  website                 VARCHAR(150) NULL,
  address                 VARCHAR(300) NULL,
  timezone                VARCHAR(60)  NOT NULL DEFAULT 'Asia/Kolkata',
  working_days            VARCHAR(30) NOT NULL DEFAULT '1,2,3,4,5', -- ISO weekday numbers
  updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
