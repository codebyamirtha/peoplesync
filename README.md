# PeopleSync — Employee Attendance & Management System

A full-stack HRMS for HR administrators, managers and employees: employee records, daily attendance, leave, reports, and **AttendSure — Smart Attendance Intelligence**, which validates every attendance record against its shift.

> CPDMeD, Indian Institute of Science (IISc), Bengaluru: Full Stack Internship Assignment, Option A2, Assignment Code F1.

![Dashboard](docs/screenshots/01-admin-dashboard.png)

---

## Contents
0. [Advanced features](#advanced-features)
1. [Features](#features)
2. [AttendSure: Smart Attendance Intelligence](#attendsure--smart-attendance-intelligence)
3. [Tech stack & architecture](#tech-stack--architecture)
4. [Folder structure](#folder-structure)
5. [Database schema](#database-schema)
6. [Roles & permissions](#roles--permissions)
7. [Local setup](#local-setup)
8. [Environment variables](#environment-variables)
9. [Testing](#testing)
10. [Deployment (TiDB Cloud + Vercel)](#deployment)
11. [API reference](#api-reference)
12. [Demo accounts](#demo-accounts)

---

## Features

| Module | What it does |
|---|---|
| **Authentication** | Email + password login, bcrypt hashing, JWT sessions, protected routes and APIs, role-based access, login rate limiting, secure logout |
| **HR Dashboard** | Total employees, present / absent / on leave / late today, attendance rate, 30-day daily status chart, monthly overview, department distribution, recent activity (from the audit trail), upcoming birthdays / anniversaries / holidays, quick actions, AttendSure exception strip. All figures are computed live from MySQL |
| **Employee Dashboard** | Live clock with check-in / check-out (server time), monthly stats, recent attendance, open exceptions, pending corrections |
| **Employee Management** | Full CRUD with login account creation, profile photo upload (Cloudinary), search, department / designation / status filters, sortable columns, pagination, delete confirmation, detail page with 30-day summary and direct reports |
| **Attendance** | Daily marking sheet (Present, Absent, Late, Half Day, WFH, Leave) with check-in / check-out times, "mark all unmarked present", bulk save, automatic working-hours calculation. Duplicates are blocked by a `UNIQUE(employee_id, attendance_date)` key |
| **Attendance History** | Filter by date range, employee, department, status and AttendSure flag; search; sort; summary (records, attendance %, late, absent, average hours); **CSV & Excel export**; per-record audit trail |
| **Leave Management** | Apply (full or half day), balance per leave type, overlap and quota checks, weekend/holiday exclusion, manager or HR approval with comments, cancel pending requests, history, export. Approved leave is written into attendance automatically |
| **Reports & Analytics** | Daily / weekly / monthly / custom periods; department-wise, employee-wise, late-arrival, leave and AttendSure exception reports; interactive charts; every report downloadable as CSV or Excel |
| **Departments** | Department CRUD with head and headcount; designation CRUD with levels; in-use records are protected from deletion |
| **Settings** | Profile and photo, password change with a strength policy, company information and working days, shifts (AttendSure rules), events and holidays, user management (role, activate / deactivate, reset password), and an editable role-permission matrix |
| **UX** | Pure white enterprise UI (Inter font, navy accent), collapsible sidebar, global search (Ctrl K), notification centre, toasts, loading skeletons, empty and error states, confirmation dialogs, responsive layouts for desktop, tablet and mobile |

---

## AttendSure: Smart Attendance Intelligence

AttendSure is built into the Attendance module, not bolted on as a separate app. **Every attendance write in the system** (HR marking, bulk sheet, self check-in/out, approved leave, approved corrections) goes through a single service, `server/src/services/attendSure.js → saveAttendance()`, so the same rules apply everywhere.

| Requirement | Implementation |
|---|---|
| Validate against assigned shifts | `shifts` table (start, end, late grace, early-exit grace, half-day threshold). Each employee has a shift (or the default). `deriveRecord()` sets **Late** and **Half Day** automatically and computes worked minutes |
| Detect duplicates, late, early, missing check-out | `detectExceptions()` raises **Late Arrival**, **Early Departure**, **Short Hours** and **Missing Check-out** (past days, or today 2 h after shift end; a background sweep runs every 30 min). Duplicate check-ins / check-outs / HR entries are logged as **Duplicate Attempt** (with an occurrence count) even though the write is rejected |
| Auto-flag exceptions | `attendance_exceptions` table with severity (High / Medium / Low). `attendance.is_flagged` mirrors open exceptions. Exceptions auto-resolve when a record is fixed |
| Employee correction requests | `POST /api/attendsure/corrections`: date (≤ 30 days back), requested status and times, and a written explanation. The original values are snapshotted. One pending request per date |
| Manager / HR approval | Only the employee's **reporting manager** or **HR Admin** may review; **self-approval is blocked**. Rejection requires a reason. Approval applies the change through the validation engine, resolves that day's exceptions, and uses row locking to prevent double approval |
| Complete audit trail | `attendance_audit` stores every CREATE / UPDATE / DELETE / CHECK_IN / CHECK_OUT / LEAVE_SYNC / CORRECTION_APPROVED with **old values, new values (JSON), timestamp, who changed it, their role, IP, linked correction id and note**. There is no FK on `attendance_id`, so history survives deletion |
| Dashboard statistics | HR dashboard strip plus the AttendSure Overview: open by type and severity, 30-day trend chart, employees with the most exceptions, pending / approved / rejected corrections |
| Notifications | Submitting a correction notifies the reporting manager and HR admins. A decision notifies the employee. Shown in the top-bar bell |
| Secure storage | Everything lives in MySQL with foreign keys. Inputs are validated with zod and all queries are parameterised |
| No unauthorised edits | Employees have **no** attendance write permission. They can only check in/out (the time comes from the **server clock**, never the client) or file a correction request. HR/manager edits require a written reason that goes into the audit trail |

![AttendSure](docs/screenshots/07-attendsure-overview.png)
![Review](docs/screenshots/31-review-modal.png)

---

## Advanced features

| Feature | What it does | How it works |
|---|---|---|
| **Tamper-proof audit trail** | Proves no attendance record was silently edited | Each audit entry stores `prev_hash` and a SHA-256 `hash` of its canonical JSON. *Verify chain* recomputes every link and pinpoints the first broken entry. A demo button simulates tampering. |
| **Absence forecast** | Predicts absences for the next 10 working days | Weekday means over 12 weeks, pre-holiday factor, approved leave; a range band plus a backtest MAE over the last 15 days; per-team outlook. |
| **Live updates** | Dashboards, lists and notifications update instantly | Events are broadcast across tabs (BroadcastChannel in demo mode); pages refetch with a debounce. Role-filtered toasts and "+N just now" deltas on stat cards. |
| **Rain Mode** | Spots mass delays caused by external events | Flags a day when ≥30% of an office's shift (min. 4 people) is late and the share is ≥3× the 30-day median. HR excuses the incident in one click; outliers (median + 60 min) stay flagged. |
| **Interactive org chart** | Live reporting tree | Built from `reporting_manager_id`, with presence dots, expand/collapse, zoom and search-to-focus. |
| **Geofenced check-in** | Office check-ins only inside the office radius | Haversine distance against per-office geofences (Leaflet + OpenStreetMap map). Per-office policy: `block`, `flag` or `allow_wfh`; on-site and WFH modes; exceptions *Outside Geofence* / *Off-site Check-in*. |

These six features run in demo mode (Go Live, see `START-HERE.md`). The logic lives in a shared pure module (`client/src/shared/core.js`, mirrored in `server/src/shared/core.js`) so it can be wired into the Express API next.

## Tech stack & architecture

```
┌──────────────────────┐   HTTPS / JSON (JWT Bearer)   ┌────────────────────────┐   TLS   ┌──────────────────┐
│  React 18 + Vite     │ ────────────────────────────▶ │  Node.js + Express     │ ──────▶ │  MySQL 8 /       │
│  Tailwind CSS        │                               │  REST API              │         │  TiDB Cloud      │
│  Recharts, Axios     │ ◀──────────────────────────── │  zod · bcrypt · JWT    │         └──────────────────┘
│  (Vercel)            │                               │  helmet · rate-limit   │ ──────▶ Cloudinary (photos)
└──────────────────────┘                               │  (Vercel serverless)   │
                                                       └────────────────────────┘
```

- **Frontend:** React 18, Vite 5, Tailwind CSS 3, React Router 6, Recharts, Axios, lucide-react icons, react-hot-toast
- **Backend:** Node.js 18+, Express 4, mysql2 (pooled, parameterised), zod validation, bcryptjs, jsonwebtoken, helmet, CORS allow-list, express-rate-limit, compression, multer + Cloudinary, ExcelJS
- **Database:** MySQL 8 (TiDB Cloud compatible). 20 tables with primary and foreign keys, unique constraints and indexes
- **Tests:** 40 API integration tests (node:test + supertest)

---

## Folder structure

```
peoplesync/
├── database/
│   └── schema.sql                 # Full relational schema (17 tables)
├── server/                        # REST API
│   ├── scripts/setupDb.js         # Creates schema + realistic demo data
│   ├── src/
│   │   ├── config/                # env, MySQL pool, Cloudinary
│   │   ├── middleware/            # auth (JWT + RBAC + scoping), validation, uploads, errors
│   │   ├── services/attendSure.js # AttendSure validation engine + audit writer
│   │   ├── services/notifications.js
│   │   ├── controllers/           # auth, employees, attendance, attendsure, leaves, dashboard, reports, org, admin, search
│   │   ├── routes/
│   │   ├── utils/                 # dates (IST-aware), CSV/XLSX exporter, errors
│   │   ├── app.js
│   │   └── index.js
│   ├── tests/api.test.js
│   └── .env.example
├── client/                        # React SPA
│   ├── src/
│   │   ├── api/client.js          # Axios instance, auth header, downloads
│   │   ├── context/AuthContext.jsx
│   │   ├── components/            # layout (Sidebar, Topbar), ui kit, charts, CheckInCard, AuditTimeline, EmployeeFormModal
│   │   ├── pages/                 # Login, Dashboard, Employees, EmployeeDetail, Attendance, AttendanceHistory,
│   │   │                          # attendsure/AttendSure, Leave, Reports, Departments, settings/Settings
│   │   ├── hooks/ utils/
│   ├── vercel.json                # SPA rewrites
│   └── .env.example
├── docs/screenshots/
├── render.yaml                    # Render blueprint for the API
└── README.md
```

---

## Database schema

| Table | Purpose | Key constraints |
|---|---|---|
| `roles`, `permissions`, `role_permissions` | RBAC | unique role name / permission code; composite PK |
| `departments` | Departments with head | unique name & code; FK head → employees |
| `designations` | Job titles per department | unique (title, department); FK → departments |
| `shifts` | AttendSure shift rules | unique name; one default |
| `employees` | Employee master | unique code & email; FK → departments, designations, shifts, self (reporting manager) |
| `users` | Login accounts | unique email & employee; FK → employees (cascade), roles |
| `attendance` | Daily records | **unique (employee_id, attendance_date)**; FK → employees, users, shifts |
| `attendance_exceptions` | AttendSure flags | unique (employee, date, type); FK → attendance, employees, users |
| `attendance_corrections` | Correction requests | FK → employees, attendance, users (reviewer) |
| `attendance_audit` | Immutable change log (JSON before/after) | FK → employees, users, corrections |
| `leave_types`, `leave_requests` | Leave | FK → employees, leave_types, users |
| `events` | Holidays, meetings, trainings | FK → users |
| `notifications` | In-app notifications | FK → users |
| `company_settings` | Single-row company config | PK id = 1 |

**Attendance % formula:** `(Present + Late + WFH + 0.5 × Half Day) ÷ (all records except Leave) × 100`.

---

## Roles & permissions

| Capability | HR Admin | Manager | Employee |
|---|:-:|:-:|:-:|
| Org / team dashboard | ✅ all | ✅ team | — (personal dashboard) |
| View employees | ✅ all | ✅ direct reports | own profile |
| Add / edit / delete employees | ✅ | — | — |
| Mark / edit attendance | ✅ all | ✅ team | — (check-in/out only) |
| Approve corrections & leave | ✅ | ✅ team (never self) | — |
| AttendSure audit trail | ✅ | ✅ team | — |
| Reports & exports | ✅ | ✅ team | — |
| Departments, shifts, events, settings, users, roles | ✅ | — | — |

Manager and Employee permissions can be edited in **Settings → Roles & permissions**. Data scoping (all / team / self) is enforced on the server for every query.

---

## Local setup

> **Just want to see it running?** Open the folder in VS Code and click **Go Live**. The `live/` build runs in **demo mode**, with the whole backend emulated in the browser and data kept in localStorage. Nothing to install. See **[START-HERE.md](START-HERE.md)**.
>
> Demo mode uses the same API routes, AttendSure rules and response shapes as the real server (`client/src/demo/`). Setting `demo: false` in `live/config.js` (or deploying to Vercel) switches to the real Node.js + MySQL backend below.

### Quick start (one command)
```bash
# 1. Create the database in MySQL (MySQL Workbench or the mysql CLI)
#    CREATE DATABASE peoplesync;
# 2. Configure the API
cd server && cp .env.example .env    # Windows: copy .env.example .env  → edit DB_PASSWORD, JWT_SECRET
cd ..
# 3. Install everything + create tables + demo data
npm run setup
# 4. Start API (port 5000) and web app (port 5173) together
npm run dev
```
Open **http://localhost:5173**. Keep the terminal running. Closing it stops both servers.

### Step by step (two terminals)

```bash
# 1. Create a database
mysql -u root -p -e "CREATE DATABASE peoplesync CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 2. API
cd server
cp .env.example .env          # set DB_* and JWT_SECRET
npm install
npm run db:setup              # creates all tables + realistic demo data (32 employees, ~75 days of attendance)
npm run dev                   # http://localhost:5000  (health: /api/health)

# 3. Web app (new terminal)
cd client
npm install
npm run dev                   # http://localhost:5173  (Vite proxies /api → :5000)
```

To load only the schema without demo data: `mysql -u root -p peoplesync < database/schema.sql`. Then insert the `roles`, `permissions` and an admin user, or just run `npm run db:setup`.

> `db:setup` **drops and recreates** all PeopleSync tables. Don't run it against a database with real data.

### Troubleshooting

| Symptom | Fix |
|---|---|
| **Blank page or "Loading PeopleSync…" never finishes** | Press **F12 → Console**. The app now also shows the error on screen. Make sure you opened `http://localhost:5173` (not `index.html` from the folder and not port 5000), then hard-refresh with **Ctrl + Shift + R** |
| `npm run dev` fails with `SyntaxError` / `crypto.getRandomValues` / `Unexpected token` | Node.js is too old. Install Node 18 or 20 LTS from nodejs.org, delete `node_modules` folders, and run `npm run setup` again |
| Login page says **"Can't reach the PeopleSync API"** | The backend isn't running. Start it with `cd server && npm run dev` (or use `npm run dev` in the root folder) |
| Login page says **"The server can't reach the database"** | MySQL isn't running or `server/.env` has the wrong `DB_USER` / `DB_PASSWORD` / `DB_NAME`. Fix it, then run `npm run db:setup --prefix server` |
| `[config] Missing required environment variables` | `server/.env` doesn't exist. Copy it from `server/.env.example` |
| `ER_NOT_SUPPORTED_AUTH_MODE` on Windows MySQL | In MySQL run `ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY 'yourpassword';` |
| Port 5173 or 5000 already in use | Close the other terminal running PeopleSync, or change `PORT` in `server/.env` |

---

## Environment variables

**server/.env**

| Variable | Example | Notes |
|---|---|---|
| `PORT` | `5000` | Ignored on Vercel; Render sets it automatically |
| `NODE_ENV` | `production` | |
| `CLIENT_URL` | `https://peoplesync.vercel.app` | Comma-separated allow-list; wildcards allowed (`https://peoplesync-*.vercel.app`) |
| `APP_TIMEZONE` | `Asia/Kolkata` | Defines "today" for attendance |
| `DB_HOST` / `DB_PORT` | `gateway01.ap-southeast-1.prod.aws.tidbcloud.com` / `4000` | |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | `xxxx.root` / `…` / `peoplesync` | |
| `DB_SSL` | `true` | Required for TiDB Cloud |
| `JWT_SECRET` | 64+ random chars | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | `8h` | |
| `DEFAULT_EMPLOYEE_PASSWORD` | `Welcome@123` | Initial password for new employees |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | | If blank, photos are stored in `server/uploads` (dev only) |

**client/.env**

| Variable | Example |
|---|---|
| `VITE_API_URL` | `https://peoplesync-api.vercel.app` (leave empty locally) |

---

## Testing

```bash
cd server
npm test        # ⚠ re-seeds the configured database. Use a local/dev DB.
```

40 integration tests cover authentication and RBAC scoping, employee CRUD and validation, duplicate prevention, shift-based Late / Early Departure / Missing Check-out detection, self check-in/out and duplicate-attempt logging, the full correction workflow (submit → notify → wrong-approver blocked → approve → record updated → exceptions resolved → audit entry with approver), leave approval syncing to attendance, dashboards, reports, CSV/XLSX exports, departments, shifts, the role-permission matrix and scoped search.

**Manual test checklist**
1. Sign in as **Priya (Employee)** → Dashboard → **Check in**. Late after 9:45 AM is flagged by AttendSure → **Check out**.
2. AttendSure → Correction requests → **New correction request** for a past date with an explanation.
3. Sign in as **Rahul (Manager)** → bell icon shows the request → AttendSure → **Review → Approve & apply**.
4. Open Attendance History → audit icon on that day → see original → modified values, the approver and the timestamp.
5. Sign in as **Ananya (HR Admin)** → add an employee, mark attendance on the daily sheet, export Excel from Reports.

---

## Deployment

### 1. Database: TiDB Cloud Serverless (free, MySQL-compatible)
1. Sign up at <https://tidbcloud.com> → **Create Cluster → Serverless** (choose region *Mumbai* or *Singapore*).
2. **Connect** → *General* → generate a password. Note the **host**, **port 4000**, **user** (`xxxx.root`) and password.
3. In the SQL editor run: `CREATE DATABASE peoplesync;`
4. From your computer, load the schema and demo data:
   ```bash
   cd server
   # put the TiDB values in .env with DB_SSL=true and DB_PORT=4000
   npm run db:setup
   ```

### 2. API: Vercel (or Render)
**Vercel (serverless):**
1. Vercel → **Add New Project** → import the repo → **Root Directory: `server`**. `server/vercel.json` routes every request to `server/api/index.js`.
2. Environment variables: `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=peoplesync`, `DB_PORT=4000`, `DB_SSL=true`, `JWT_SECRET`, `NODE_ENV=production`, the Cloudinary keys, and `CLIENT_URL` (fill in after step 3).
3. Deploy, then open `https://<project>.vercel.app/api/health`. On an empty database the first request creates the tables and demo data (about 30 seconds); it never touches a database that already has tables. Set `AUTO_SETUP=false` to turn this off.
4. If the database was created by an older version, the API answers `503` with `"database":"outdated-schema"`. Run `npm run db:setup` (erases data), or set `ALLOW_SCHEMA_RESET=true` for one deploy, open `/api/health`, then remove the variable.

Live updates use polling (`GET /api/live/events` every 15 seconds), so they work on serverless hosts. The missing check-out sweep and Rain Mode detection run whenever AttendSure or attendance history is opened, so no background timer is needed.

**Render (always-on server):** Render → **New → Blueprint** → pick the repo (uses `render.yaml`), or **New → Web Service** with root directory `server`, build `npm ci --omit=dev`, start `npm start`. Set the same environment variables. Render's free tier sleeps after 15 minutes idle, so the first request can take about 50 seconds.

Either way the disk is temporary, which is why profile photos go to **Cloudinary** (free account at <https://cloudinary.com> → Dashboard → API keys).

### 3. Frontend: Vercel
1. Vercel → **Add New Project** → import the repo → **Root Directory: `client`** (framework auto-detected as Vite).
2. Environment variable: `VITE_API_URL = https://<api-project>.vercel.app`
3. Deploy. `vercel.json` rewrites all routes to `index.html` so deep links work.
4. Copy the web app's URL into the API's `CLIENT_URL` (e.g. `https://peoplesync.vercel.app,https://peoplesync-*.vercel.app`) and redeploy the API.

Your public URL is the Vercel domain. Sign in with the demo accounts below.

---

## API reference

All endpoints are prefixed with `/api` and return `{ success, data, ... }`. Every endpoint except login and health needs `Authorization: Bearer <token>`.

| Method & path | Access | Description |
|---|---|---|
| `POST /auth/login` | public | Email/password → JWT + user |
| `GET /auth/me` · `POST /auth/logout` | any | Current user with permissions · sign out |
| `GET/PUT /auth/profile` · `POST /auth/profile/photo` | any | Own profile, contact details, photo |
| `PUT /auth/password` | any | Change password (policy enforced) |
| `GET /dashboard` | admin, manager | Org/team stats, trends, departments, activity, events |
| `GET /dashboard/me` | any | Personal dashboard |
| `GET /employees` | admin, manager | List with `search, department_id, designation_id, status, sort, order, page, limit` |
| `GET /employees/options` | any | Departments, designations, managers, shifts, visible employees |
| `GET /employees/:id` | scoped | Detail + 30-day summary + direct reports |
| `POST /employees` · `PUT /employees/:id` · `DELETE /employees/:id` | admin | CRUD (creates/updates the login account) |
| `POST /employees/:id/photo` | admin | Upload photo (multipart `photo`, ≤ 2 MB) |
| `GET /attendance/me/today` | any | Today's record, shift, exceptions |
| `POST /attendance/check-in` · `POST /attendance/check-out` | employee | Self-service with server time |
| `GET /attendance/sheet?date=` | admin, manager | Daily marking sheet |
| `POST /attendance` | admin, manager | Mark one record (409 on duplicate) |
| `POST /attendance/bulk` | admin, manager | Save the sheet (upsert, audited) |
| `PUT /attendance/:id` | admin, manager | Edit (requires `reason`) |
| `DELETE /attendance/:id` | admin | Delete (audited) |
| `GET /attendance/history` · `GET /attendance/export?format=csv\|xlsx` | scoped | History with filters · export |
| `GET /attendance/:id/audit` | scoped | Audit trail for one record |
| `GET /attendsure/overview` | admin, manager | Exception stats, trend, top employees, corrections |
| `GET /attendsure/exceptions` · `PATCH /attendsure/exceptions/:id` | scoped · approver | List · resolve/dismiss with note |
| `POST /attendsure/scan` | approver | Run missing-check-out sweep now |
| `GET /attendsure/corrections?view=mine\|team` | any / approver | Correction requests |
| `POST /attendsure/corrections` | employee | Submit correction with explanation |
| `PATCH /attendsure/corrections/:id/review` | manager of employee, admin | Approve / reject (`decision`, `comment`) |
| `PATCH /attendsure/corrections/:id/cancel` | owner | Cancel a pending request |
| `GET /attendsure/audit` | admin, manager | Full audit trail with filters |
| `GET /leaves?view=mine\|team` (`&format=xlsx`) | any / approver | Leave requests (+ export) |
| `GET /leaves/types` · `GET /leaves/balance` | any | Leave types · balances |
| `POST /leaves` · `PATCH /leaves/:id/review` · `PATCH /leaves/:id/cancel` | employee · approver · owner | Apply · approve/reject · cancel |
| `GET /reports?from&to&department_id` | admin, manager | All report datasets |
| `GET /reports/export?type=daily\|weekly\|monthly\|department\|employee\|late\|leave\|exceptions&format=csv\|xlsx` | admin, manager | Download a report |
| `GET/POST/PUT/DELETE /departments`, `/designations`, `/shifts`, `/events` | read: any · write: admin | Organisation set-up |
| `GET/PUT /settings/company` | read: any · write: admin | Company settings |
| `GET /users` · `PATCH /users/:id` · `POST /users/:id/reset-password` | admin | User management |
| `GET /roles` · `PUT /roles/:id/permissions` | admin | Role-permission matrix |
| `GET /notifications` · `PATCH /notifications/:id/read` · `PATCH /notifications/read-all` | any | Notification centre |
| `GET /search?q=` | scoped | Global employee search |
| `GET /health` | public | API + database status |

---

## Demo accounts

| Role | Email | Password |
|---|---|---|
| HR Admin | `ananya.rao@peoplesync.in` | `Admin@123` |
| Manager (Engineering) | `rahul.verma@peoplesync.in` | `Manager@123` |
| Employee | `priya.nair@peoplesync.in` | `Employee@123` |
| Any other employee | `<first>.<last>@peoplesync.in` | `Welcome@123` |

The login page has one-click buttons that fill in these accounts.

---

### Screenshots

| | |
|---|---|
| ![Login](docs/screenshots/00-login.png) | ![Employees](docs/screenshots/02-employees.png) |
| ![Attendance](docs/screenshots/05-attendance.png) | ![Corrections](docs/screenshots/09-attendsure-corrections.png) |
| ![Audit](docs/screenshots/10-attendsure-audit.png) | ![Reports](docs/screenshots/12-reports.png) |
| ![Employee](docs/screenshots/21-employee-checked-in.png) | ![Mobile](docs/screenshots/40-mobile-dashboard.png) |
