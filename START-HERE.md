# ▶ Run PeopleSync in VS Code with Go Live

**No commands, no installs, no database setup.** PeopleSync runs entirely in your browser in **demo mode**.

## Steps
1. Install the **Live Server** extension in VS Code (Extensions → search *Live Server* by Ritwick Dey → Install).
2. Unzip `PeopleSync.zip` and in VS Code choose **File → Open Folder… → `peoplesync`** (the folder that contains this file).
3. Click **Go Live** at the bottom-right of VS Code.
4. The browser opens the PeopleSync login page. Click **HR Admin**, **Manager** or **Employee**, then **Sign in**.

| Role | Email | Password |
|---|---|---|
| HR Admin | ananya.rao@peoplesync.in | Admin@123 |
| Manager | rahul.verma@peoplesync.in | Manager@123 |
| Employee | priya.nair@peoplesync.in | Employee@123 |

Everything works: dashboard, employees (add, edit, delete), attendance marking, check-in/out, AttendSure exceptions, corrections, approvals and audit trail, leave, reports with CSV/Excel download, departments and settings.

## ⭐ Try the 6 advanced features (2 minutes each)

| # | Feature | Where | How to show it |
|---|---|---|---|
| 1 | **Tamper-proof audit trail** | AttendSure → **Audit trail** | Every change is linked by a SHA-256 hash chain. Click **Verify chain** (green ✓). Click **Simulate tampering**: it secretly edits an old check-in time, and the verifier shows *chain broken at entry #…*. Click **Undo tampering** to restore. |
| 2 | **Absence forecast** | Reports → **Forecast** tab (also a strip on the HR dashboard) | Predicts the next 10 working days from 12 weeks of history, weekday patterns, holidays and approved leave. Shows the expected range, team outlook and backtest accuracy. |
| 3 | **Live updates** | Any page (look for the green **Live** badge) | Open **two browser tabs** on the Go Live address. Sign in as **HR Admin** in one and **Employee** in the other. Check in as the employee and the HR tab instantly shows a toast and a **▲ 1 just now** bump, without refreshing. |
| 4 | **Rain Mode** | Dashboard banner, or AttendSure → **Rain Mode** | Detects days when many people at one office were late together (rain, traffic, strike). Open the incident, pick a reason and **Excuse** it: the late marks are excused in one go, and real outliers stay flagged. |
| 5 | **Interactive org chart** | Sidebar → **Org Chart** | Built from reporting managers with live presence dots. Expand/collapse, zoom, and type a name in *Find a person…* to jump to them. |
| 6 | **Geofenced check-in** | Employee → Dashboard → **Check in** card; HR → Settings → **Offices & geofence** | The map shows the office radius and your position. Use the **Demo location** selector: *At office* allows office check-in; *Far away* blocks it and offers WFH / on-site instead. HR can move the office, change its radius and choose the rule (block, flag, or allow WFH). |

> Real GPS is used when you allow location access. In demo mode you can switch to a simulated location so it works on any laptop.

## Good to know
- **Your changes are saved in this browser** (localStorage). They stay after refresh and after closing VS Code.
- To start fresh, click **Reset demo data** in the blue bar at the top of the app.
- A different browser or computer starts with its own fresh demo data.
- If Go Live shows a file list instead of the login page, open the **`peoplesync`** folder itself in VS Code (not its parent folder), then click Go Live again.

## Using the real backend (optional, for the final submission)
Demo mode is for running and showing the app easily. The assignment's real setup (Node.js API + MySQL database + public URL) is also included:
> The 6 advanced features above run in demo mode (Go Live). The Node.js/MySQL backend covers all core modules (auth, employees, attendance, AttendSure, leave, reports, settings).

- **On your laptop:** install Node.js 18+ and MySQL 8, put your MySQL password in `server/.env`, then in VS Code **Run and Debug** run *“⚙ Setup database (first time only)”* and *“▶ Start PeopleSync API”* (F5). In `live/config.js` set `demo: false` and `apiUrl: 'http://localhost:5000'`, then click Go Live.
- **Online (public URL):** see the *Deployment* section of `README.md` (TiDB Cloud + Render + Vercel).
