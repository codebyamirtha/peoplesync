import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import AppLayout from './components/layout/AppLayout.jsx';
import { PageLoader } from './components/ui/index.js';
import Login from './pages/Login.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Employees = lazy(() => import('./pages/Employees.jsx'));
const EmployeeDetail = lazy(() => import('./pages/EmployeeDetail.jsx'));
const Attendance = lazy(() => import('./pages/Attendance.jsx'));
const AttendanceHistory = lazy(() => import('./pages/AttendanceHistory.jsx'));
const AttendSure = lazy(() => import('./pages/attendsure/AttendSure.jsx'));
const Leave = lazy(() => import('./pages/Leave.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Departments = lazy(() => import('./pages/Departments.jsx'));
const Settings = lazy(() => import('./pages/settings/Settings.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));
const OrgChart = lazy(() => import('./pages/OrgChart.jsx'));

function Protected({ children, perm }) {
  const { user, ready, can } = useAuth();
  const loc = useLocation();
  if (!ready) return <div className="flex h-screen items-center justify-center"><PageLoader label="Loading PeopleSync…" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (perm && !can(...[].concat(perm))) return <NotFound forbidden />;
  return children;
}

export default function App() {
  const { user, ready } = useAuth();
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={ready && user ? <Navigate to="/" replace /> : <Login />} />
        <Route element={<Protected><AppLayout /></Protected>}>
          <Route index element={<Dashboard />} />
          <Route path="employees" element={<Protected perm={['employees.view_all', 'employees.view_team']}><Employees /></Protected>} />
          <Route path="employees/:id" element={<EmployeeDetail />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="attendance/history" element={<AttendanceHistory />} />
          <Route path="attendsure" element={<AttendSure />} />
          <Route path="leave" element={<Leave />} />
          <Route path="org-chart" element={<OrgChart />} />
          <Route path="reports" element={<Protected perm="reports.view"><Reports /></Protected>} />
          <Route path="departments" element={<Protected perm="org.manage"><Departments /></Protected>} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
