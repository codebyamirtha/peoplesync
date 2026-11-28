import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, CalendarCheck2, BarChart3, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api, errorMessage, isDemo } from '../api/client.js';
import { Button, Field, Input } from '../components/ui/index.js';
import Logo from '../components/layout/Logo.jsx';

const DEMO = [
  { role: 'HR Admin', email: 'ananya.rao@peoplesync.in', password: 'Admin@123' },
  { role: 'Manager', email: 'rahul.verma@peoplesync.in', password: 'Manager@123' },
  { role: 'Employee', email: 'priya.nair@peoplesync.in', password: 'Employee@123' },
];

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [apiDown, setApiDown] = useState(false);

  useEffect(() => {
    api.get('/health', { timeout: 8000 })
      .then((r) => setApiDown(r.data?.database !== 'connected' ? 'db' : false))
      .catch((err) => setApiDown(err.response?.status === 503 ? 'db' : 'api'));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!/^\S+@\S+\.\S+$/.test(form.email)) errs.email = 'Enter a valid work email';
    if (!form.password) errs.password = 'Password is required';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setLoading(true);
    try {
      const u = await login(form.email.trim(), form.password);
      toast.success(`Welcome back, ${u.first_name || u.full_name}`);
      nav(loc.state?.from || '/', { replace: true });
    } catch (err) {
      setErrors({ form: errorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12 lg:px-16">
        <Logo />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-[26px] font-semibold tracking-tight">Sign in to your workspace</h1>
          <p className="mt-2 text-sm text-slate-500">Use your company email to access PeopleSync.</p>
          {isDemo && (
            <div className="mt-6 rounded-lg border border-navy-200 bg-navy-50 px-3.5 py-3 text-[13px] leading-5 text-navy-900">
              <b>Demo mode.</b> Everything runs in your browser. No server or database setup needed. Pick a demo account below.
            </div>
          )}
          {apiDown && !isDemo && (
            <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] leading-5 text-amber-900" role="status">
              {apiDown === 'db'
                ? <><b>The server can’t reach the database.</b> Check the DB_* values in <code>server/.env</code> and that MySQL is running, then run <code>npm run db:setup</code>.</>
                : <><b>Can’t reach the PeopleSync API.</b> {import.meta.env.DEV || import.meta.env.VITE_ROUTER === 'hash' ? <>Start the backend first. In VS Code press <b>F5</b> (Run → “▶ Start PeopleSync API”), then refresh this page.</> : 'The server may be waking up. Wait about a minute and refresh.'}</>}
            </div>
          )}
          <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
            {errors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700" role="alert">{errors.form}</div>}
            <Field label="Work email" error={errors.email}>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input type="email" autoComplete="email" className="pl-9" placeholder="name@company.com" value={form.email} error={errors.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
            </Field>
            <Field label="Password" error={errors.password}>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input type={show ? 'text' : 'password'} autoComplete="current-password" className="pl-9 pr-10" placeholder="••••••••" value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={loading}>Sign in</Button>
          </form>
          <div className="mt-8 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Demo accounts</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {DEMO.map((d) => (
                <button key={d.role} type="button" onClick={() => { setForm({ email: d.email, password: d.password }); setErrors({}); }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-navy-300 hover:text-navy-800">{d.role}</button>
              ))}
            </div>
          </div>
        </div>
        <p className="text-xs text-slate-400">© {new Date().getFullYear()} PeopleSync Technologies. All rights reserved.</p>
      </div>
      <div className="relative hidden border-l border-slate-200 bg-slate-50 lg:flex lg:flex-col lg:justify-center lg:px-16 xl:px-24">
        <div className="max-w-lg">
          <p className="text-xs font-semibold uppercase tracking-wider text-navy-500">Human Resource Management</p>
          <h2 className="mt-3 text-[32px] font-semibold leading-tight tracking-tight text-navy-900">Attendance you can trust.<br />People operations that just work.</h2>
          <p className="mt-4 text-[15px] leading-7 text-slate-600">Manage your workforce, track daily attendance and approve requests from one secure, role-based platform.</p>
          <div className="mt-10 grid gap-3">
            {[
              [ShieldCheck, 'AttendSure intelligence', 'Every check-in validated against shifts, with exceptions, corrections and a full audit trail.'],
              [CalendarCheck2, 'Attendance & leave', 'Self check-in, HR marking, leave approvals and history in one place.'],
              [BarChart3, 'Live workforce analytics', 'Daily, weekly and monthly reports with CSV and Excel export.'],
              [Users, 'Role-based access', 'HR Admin, Manager and Employee workspaces with scoped permissions.'],
            ].map(([Icon, t, d]) => (
              <div key={t} className="flex gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-card">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700"><Icon className="h-5 w-5" strokeWidth={1.8} /></div>
                <div><p className="text-sm font-semibold text-slate-900">{t}</p><p className="mt-0.5 text-[13px] leading-5 text-slate-500">{d}</p></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
