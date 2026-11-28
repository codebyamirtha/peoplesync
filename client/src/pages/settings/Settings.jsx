import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { UserCircle2, KeyRound, Building, Clock, CalendarDays, Users, ShieldCheck, Camera, Plus, Pencil, Trash2, RotateCcw, Lock, Star, MapPin } from 'lucide-react';
import OfficesTab from './OfficesTab.jsx';
import { api, errorMessage, fieldErrors } from '../../api/client.js';
import { useApi } from '../../hooks/useApi.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PageHeader, Card, Button, IconButton, Field, Input, Select, Textarea, Toggle, Avatar, Badge, TableWrap, PersonCell, Modal, ConfirmDialog, PageLoader, ErrorState, EmptyState } from '../../components/ui/index.js';
import { fmtDate, fmtDateTime, fmtTime, timeAgo } from '../../utils/format.js';
import { ROLE_LABEL } from '../../utils/constants.js';

/* ---------------- Profile ---------------- */
function ProfileTab() {
  const { refresh } = useAuth();
  const { data, loading, reload } = useApi('/auth/profile', {}, { live: false });
  const [f, setF] = useState({ phone: '', address: '' });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => { if (data) setF({ phone: data.phone || '', address: data.address || '' }); }, [data]);
  if (loading && !data) return <PageLoader />;
  const save = async () => { setSaving(true); try { const r = await api.put('/auth/profile', f); toast.success(r.data.message); reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); } };
  const upload = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast.error('Image must be under 2 MB');
    const fd = new FormData(); fd.append('photo', file);
    setUploading(true);
    try { await api.post('/auth/profile/photo', fd); toast.success('Profile photo updated'); reload(); refresh(); } catch (err) { toast.error(errorMessage(err)); } finally { setUploading(false); e.target.value = ''; }
  };
  const name = data.full_name || `${data.first_name || ''} ${data.last_name || ''}`.trim();
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-1">
        <div className="flex flex-col items-center text-center">
          <Avatar name={name} src={data.profile_image_url} size="xl" />
          <h3 className="mt-3 text-base font-semibold">{name}</h3>
          <p className="text-sm text-slate-500">{data.designation_title || data.designation} · {data.department_name}</p>
          <Badge tone="navy" className="mt-2">{data.role_name}</Badge>
          {data.employee_code && <>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={upload} />
            <Button variant="secondary" size="sm" icon={Camera} className="mt-4" loading={uploading} onClick={() => fileRef.current?.click()}>Change photo</Button>
          </>}
        </div>
      </Card>
      <Card className="xl:col-span-2" title="Personal information" subtitle="HR maintains your employment details. You can update your contact information.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Employee ID"><Input value={data.employee_code || '—'} disabled /></Field>
          <Field label="Work email"><Input value={data.email || data.user_email || ''} disabled /></Field>
          <Field label="Reporting manager"><Input value={data.manager_name || '—'} disabled /></Field>
          <Field label="Joining date"><Input value={fmtDate(data.joining_date)} disabled /></Field>
          <Field label="Shift"><Input value={data.shift_name ? `${data.shift_name} (${fmtTime(data.shift_start)} – ${fmtTime(data.shift_end)})` : 'Default'} disabled /></Field>
          <Field label="Employment type"><Input value={data.employment_type || '—'} disabled /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Address"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        </div>
        {data.employee_code && <div className="mt-5 flex justify-end"><Button loading={saving} onClick={save}>Save changes</Button></div>}
      </Card>
    </div>
  );
}

/* ---------------- Password ---------------- */
function PasswordTab() {
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' });
  const [e, setE] = useState({});
  const [saving, setSaving] = useState(false);
  const rules = [[/.{8,}/, 'At least 8 characters'], [/[A-Z]/, 'An uppercase letter'], [/[a-z]/, 'A lowercase letter'], [/[0-9]/, 'A number']];
  const save = async () => {
    const er = {};
    if (!f.current_password) er.current_password = 'Required';
    if (!rules.every(([r]) => r.test(f.new_password))) er.new_password = 'Password does not meet the requirements';
    if (f.new_password !== f.confirm) er.confirm = 'Passwords do not match';
    setE(er); if (Object.keys(er).length) return;
    setSaving(true);
    try { const r = await api.put('/auth/password', { current_password: f.current_password, new_password: f.new_password }); toast.success(r.data.message); setF({ current_password: '', new_password: '', confirm: '' }); } catch (err) { setE(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  return (
    <Card className="max-w-2xl" title="Change password" subtitle="Use a strong password you don’t use elsewhere.">
      <div className="space-y-4">
        <Field label="Current password" error={e.current_password}><Input type="password" autoComplete="current-password" value={f.current_password} onChange={(x) => setF({ ...f, current_password: x.target.value })} error={e.current_password} /></Field>
        <Field label="New password" error={e.new_password}><Input type="password" autoComplete="new-password" value={f.new_password} onChange={(x) => setF({ ...f, new_password: x.target.value })} error={e.new_password} /></Field>
        <ul className="grid grid-cols-2 gap-1.5 text-xs">{rules.map(([r, l]) => <li key={l} className={clsx('flex items-center gap-1.5', r.test(f.new_password) ? 'text-emerald-700' : 'text-slate-500')}><span className={clsx('h-1.5 w-1.5 rounded-full', r.test(f.new_password) ? 'bg-emerald-500' : 'bg-slate-300')} />{l}</li>)}</ul>
        <Field label="Confirm new password" error={e.confirm}><Input type="password" autoComplete="new-password" value={f.confirm} onChange={(x) => setF({ ...f, confirm: x.target.value })} error={e.confirm} /></Field>
        <div className="flex justify-end"><Button icon={KeyRound} loading={saving} onClick={save}>Update password</Button></div>
      </div>
    </Card>
  );
}

/* ---------------- Company ---------------- */
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function CompanyTab() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useApi('/settings/company', {}, { live: false });
  const [f, setF] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !f) return <PageLoader />;
  const editable = can('settings.manage');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => { setSaving(true); try { const r = await api.put('/settings/company', f); toast.success(r.data.message); reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); } };
  return (
    <Card title="Company information" subtitle="Used across reports, exports and leave calculations.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" required><Input disabled={!editable} value={f.company_name || ''} onChange={set('company_name')} /></Field>
        <Field label="Legal name"><Input disabled={!editable} value={f.legal_name || ''} onChange={set('legal_name')} /></Field>
        <Field label="HR email"><Input disabled={!editable} value={f.email || ''} onChange={set('email')} /></Field>
        <Field label="Phone"><Input disabled={!editable} value={f.phone || ''} onChange={set('phone')} /></Field>
        <Field label="Website"><Input disabled={!editable} value={f.website || ''} onChange={set('website')} /></Field>
        <Field label="Timezone"><Select disabled={!editable} value={f.timezone} onChange={set('timezone')}><option>Asia/Kolkata</option><option>Asia/Dubai</option><option>Asia/Singapore</option><option>Europe/London</option><option>America/New_York</option></Select></Field>
        <Field label="Office address" className="sm:col-span-2"><Textarea disabled={!editable} value={f.address || ''} onChange={set('address')} /></Field>
        <Field label="Working days" className="sm:col-span-2" hint="Leave requests count only working days">
          <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => {
            const on = f.working_days.includes(i + 1);
            return <button key={d} type="button" disabled={!editable} onClick={() => setF({ ...f, working_days: on ? f.working_days.filter((x) => x !== i + 1) : [...f.working_days, i + 1] })} className={clsx('h-9 w-14 rounded-lg border text-sm font-medium transition-colors', on ? 'border-navy-700 bg-navy-800 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400')}>{d}</button>;
          })}</div>
        </Field>
      </div>
      {editable && <div className="mt-5 flex justify-end"><Button loading={saving} onClick={save}>Save settings</Button></div>}
    </Card>
  );
}

/* ---------------- Shifts (AttendSure rules) ---------------- */
function ShiftModal({ open, shift, onClose, onDone }) {
  const blank = { name: '', start_time: '09:30', end_time: '18:30', late_grace_minutes: 15, early_exit_grace_minutes: 15, half_day_minutes: 270, is_default: false };
  const [f, setF] = useState(blank); const [e, setE] = useState({}); const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setF(shift ? { ...shift, start_time: shift.start_time.slice(0, 5), end_time: shift.end_time.slice(0, 5), is_default: Boolean(shift.is_default) } : blank); setE({}); } }, [open, shift]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const er = {};
    if (f.name.trim().length < 2) er.name = 'Shift name is required';
    if (f.end_time <= f.start_time) er.end_time = 'Shift end must be after start';
    setE(er); if (Object.keys(er).length) return;
    setSaving(true);
    try { const r = shift ? await api.put(`/shifts/${shift.id}`, f) : await api.post('/shifts', f); toast.success(r.data.message); onDone(); onClose(); } catch (err) { setE(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  const n = (k) => (x) => setF({ ...f, [k]: Number(x.target.value) });
  return (
    <Modal open={open} onClose={onClose} title={shift ? 'Edit shift' : 'New shift'} description="AttendSure validates every check-in and check-out against these rules." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} onClick={save}>Save shift</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Shift name" required error={e.name} className="sm:col-span-2"><Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} error={e.name} /></Field>
        <Field label="Start time" required><Input type="time" value={f.start_time} onChange={(x) => setF({ ...f, start_time: x.target.value })} /></Field>
        <Field label="End time" required error={e.end_time}><Input type="time" value={f.end_time} onChange={(x) => setF({ ...f, end_time: x.target.value })} error={e.end_time} /></Field>
        <Field label="Late grace (min)" hint="Check-in after start + grace → Late"><Input type="number" min={0} max={120} value={f.late_grace_minutes} onChange={n('late_grace_minutes')} /></Field>
        <Field label="Early exit grace (min)" hint="Check-out before end − grace → flagged"><Input type="number" min={0} max={120} value={f.early_exit_grace_minutes} onChange={n('early_exit_grace_minutes')} /></Field>
        <Field label="Half-day threshold (min)" hint="Worked less than this → Half Day"><Input type="number" min={60} max={720} value={f.half_day_minutes} onChange={n('half_day_minutes')} /></Field>
        <div className="flex items-end pb-2"><Toggle checked={f.is_default} onChange={(v) => setF({ ...f, is_default: v })} label="Default shift" /></div>
      </div>
    </Modal>
  );
}

function ShiftsTab() {
  const { data, error, reload } = useApi('/shifts');
  const [m, setM] = useState({ open: false }); const [del, setDel] = useState(null);
  const doDelete = async () => { try { const r = await api.delete(`/shifts/${del.id}`); toast.success(r.data.message); setDel(null); reload(); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <Card noPad title="Shifts & AttendSure rules" subtitle="Assign shifts to employees from the employee form. Changes apply to future check-ins." action={<Button size="sm" icon={Plus} onClick={() => setM({ open: true })}>New shift</Button>}>
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <PageLoader /> : (
        <TableWrap>
          <thead><tr><th className="table-th">Shift</th><th className="table-th">Hours</th><th className="table-th">Late grace</th><th className="table-th">Early exit grace</th><th className="table-th">Half-day below</th><th className="table-th">Employees</th><th className="table-th text-right">Actions</th></tr></thead>
          <tbody>{data.map((s) => (
            <tr key={s.id} className="table-row">
              <td className="table-td font-medium text-slate-900"><span className="inline-flex items-center gap-2">{s.name}{s.is_default ? <Badge tone="navy"><Star className="h-3 w-3" />Default</Badge> : null}</span></td>
              <td className="table-td tabular-nums">{fmtTime(s.start_time)} – {fmtTime(s.end_time)}</td>
              <td className="table-td tabular-nums">{s.late_grace_minutes} min</td><td className="table-td tabular-nums">{s.early_exit_grace_minutes} min</td>
              <td className="table-td tabular-nums">{(s.half_day_minutes / 60).toFixed(1)} h</td><td className="table-td tabular-nums">{s.employee_count}</td>
              <td className="table-td"><div className="flex justify-end"><IconButton icon={Pencil} label="Edit" onClick={() => setM({ open: true, shift: s })} />{!s.is_default && <IconButton icon={Trash2} label="Delete" className="hover:bg-red-50 hover:text-red-600" onClick={() => setDel(s)} />}</div></td>
            </tr>
          ))}</tbody>
        </TableWrap>
      )}
      <ShiftModal open={m.open} shift={m.shift} onClose={() => setM({ open: false })} onDone={reload} />
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={doDelete} confirmLabel="Delete shift" title={`Delete ${del?.name} shift?`} message="Employees on this shift will move to the default shift." />
    </Card>
  );
}

/* ---------------- Events ---------------- */
function EventsTab() {
  const { data, error, reload } = useApi('/events');
  const [m, setM] = useState(null); const [f, setF] = useState({}); const [saving, setSaving] = useState(false); const [del, setDel] = useState(null);
  const open = (ev) => { setF(ev ? { ...ev } : { title: '', event_type: 'Meeting', event_date: '', description: '' }); setM(ev || {}); };
  const save = async () => {
    if (f.title.trim().length < 3 || !f.event_date) return toast.error('Title (min 3 characters) and date are required');
    setSaving(true);
    try { const r = m.id ? await api.put(`/events/${m.id}`, f) : await api.post('/events', f); toast.success(r.data.message); setM(null); reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  const doDelete = async () => { try { await api.delete(`/events/${del.id}`); toast.success('Event deleted'); setDel(null); reload(); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <Card noPad title="Company events & holidays" subtitle="Shown on dashboards. Holidays are excluded from leave calculations." action={<Button size="sm" icon={Plus} onClick={() => open(null)}>New event</Button>}>
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <PageLoader /> : !data.length ? <EmptyState icon={CalendarDays} title="No events" /> : (
        <TableWrap>
          <thead><tr><th className="table-th">Date</th><th className="table-th">Event</th><th className="table-th">Type</th><th className="table-th">Description</th><th className="table-th text-right">Actions</th></tr></thead>
          <tbody>{data.map((ev) => (
            <tr key={ev.id} className="table-row"><td className="table-td font-medium text-slate-900">{fmtDate(ev.event_date, { weekday: true })}</td><td className="table-td">{ev.title}</td><td className="table-td"><Badge tone={ev.event_type === 'Holiday' ? 'violet' : 'navy'}>{ev.event_type}</Badge></td><td className="table-td max-w-xs truncate text-slate-500">{ev.description}</td>
              <td className="table-td"><div className="flex justify-end"><IconButton icon={Pencil} label="Edit" onClick={() => open(ev)} /><IconButton icon={Trash2} label="Delete" className="hover:bg-red-50 hover:text-red-600" onClick={() => setDel(ev)} /></div></td></tr>
          ))}</tbody>
        </TableWrap>
      )}
      <Modal open={Boolean(m)} onClose={() => setM(null)} title={m?.id ? 'Edit event' : 'New event'} footer={<><Button variant="secondary" onClick={() => setM(null)}>Cancel</Button><Button loading={saving} onClick={save}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" required className="sm:col-span-2"><Input value={f.title || ''} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Date" required><Input type="date" value={f.event_date || ''} onChange={(e) => setF({ ...f, event_date: e.target.value })} /></Field>
          <Field label="Type"><Select value={f.event_type} onChange={(e) => setF({ ...f, event_type: e.target.value })}>{['Holiday', 'Meeting', 'Training', 'Celebration', 'Other'].map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        </div>
      </Modal>
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={doDelete} confirmLabel="Delete" title={`Delete “${del?.title}”?`} message="This event will be removed from all dashboards." />
    </Card>
  );
}

/* ---------------- Users ---------------- */
function UsersTab() {
  const { user: me } = useAuth();
  const { data, error, reload } = useApi('/users');
  const [reset, setReset] = useState(null); const [temp, setTemp] = useState(null);
  const update = async (u, body) => { try { const r = await api.patch(`/users/${u.id}`, body); toast.success(r.data.message); reload(); } catch (e) { toast.error(errorMessage(e)); } };
  const doReset = async () => { try { const r = await api.post(`/users/${reset.id}/reset-password`); setTemp({ email: reset.email, password: r.data.data.temporary_password }); setReset(null); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <Card noPad title="User accounts" subtitle="Accounts are created with each employee. Manage roles and access here.">
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <PageLoader /> : (
        <TableWrap>
          <thead><tr><th className="table-th">User</th><th className="table-th">Department</th><th className="table-th">Role</th><th className="table-th">Last sign-in</th><th className="table-th">Active</th><th className="table-th text-right">Password</th></tr></thead>
          <tbody>{data.map((u) => {
            const self = u.id === me.id;
            return (
              <tr key={u.id} className="table-row">
                <td className="table-td"><PersonCell name={u.full_name || u.email} sub={u.email} src={u.profile_image_url} /></td>
                <td className="table-td text-slate-600">{u.department_name || '—'}</td>
                <td className="table-td"><Select className="h-9 w-36" value={u.role} disabled={self} onChange={(e) => update(u, { role: e.target.value })}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></td>
                <td className="table-td text-xs text-slate-500">{u.last_login_at ? <span title={fmtDateTime(u.last_login_at)}>{timeAgo(u.last_login_at)}</span> : 'Never'}</td>
                <td className="table-td"><Toggle checked={Boolean(u.is_active)} disabled={self} onChange={(v) => update(u, { is_active: v })} /></td>
                <td className="table-td text-right"><Button size="xs" variant="secondary" icon={RotateCcw} onClick={() => setReset(u)}>Reset</Button></td>
              </tr>
            );
          })}</tbody>
        </TableWrap>
      )}
      <ConfirmDialog open={Boolean(reset)} onClose={() => setReset(null)} onConfirm={doReset} variant="primary" confirmLabel="Generate password" title="Reset password?" message={`A temporary password will be generated for ${reset?.email}. Share it with them securely.`} />
      <Modal open={Boolean(temp)} onClose={() => setTemp(null)} size="sm" title="Temporary password" footer={<Button onClick={() => { navigator.clipboard?.writeText(temp.password); toast.success('Copied'); }}>Copy password</Button>}>
        <p className="text-sm text-slate-600">New password for <b>{temp?.email}</b>:</p>
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-center font-mono text-lg font-semibold tracking-wider">{temp?.password}</p>
        <p className="mt-3 text-xs text-slate-500">Ask the user to change it after signing in.</p>
      </Modal>
    </Card>
  );
}

/* ---------------- Roles & permissions ---------------- */
function RolesTab() {
  const { data, error, reload } = useApi('/roles', {}, { live: false });
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(null);
  useEffect(() => { if (data) setDraft(Object.fromEntries(data.roles.map((r) => [r.id, new Set(r.permissions)]))); }, [data]);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <PageLoader />;
  const modules = [...new Set(data.permissions.map((p) => p.module))];
  const toggle = (roleId, code) => setDraft((d) => { const s = new Set(d[roleId]); s.has(code) ? s.delete(code) : s.add(code); return { ...d, [roleId]: s }; });
  const dirty = (r) => draft[r.id] && (draft[r.id].size !== r.permissions.length || r.permissions.some((p) => !draft[r.id].has(p)));
  const save = async (r) => { setSaving(r.id); try { const res = await api.put(`/roles/${r.id}/permissions`, { permissions: [...draft[r.id]] }); toast.success(res.data.message); reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(null); } };
  return (
    <Card noPad title="Roles & permissions" subtitle="Control what each role can see and do. HR Admin always has full access.">
      <TableWrap>
        <thead><tr><th className="table-th w-[40%]">Permission</th>{data.roles.map((r) => (
          <th key={r.id} className="table-th text-center"><p className="normal-case tracking-normal text-slate-800">{r.display_name}</p><p className="mt-0.5 font-normal normal-case tracking-normal text-slate-500">{r.users} users</p></th>
        ))}</tr></thead>
        <tbody>
          {modules.map((mod) => [
            <tr key={mod}><td colSpan={data.roles.length + 1} className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{mod}</td></tr>,
            ...data.permissions.filter((p) => p.module === mod).map((p) => (
              <tr key={p.code} className="table-row">
                <td className="table-td"><p className="font-medium text-slate-800">{p.description}</p><p className="font-mono text-[11px] text-slate-400">{p.code}</p></td>
                {data.roles.map((r) => (
                  <td key={r.id} className="table-td text-center">
                    {r.name === 'admin' ? <Lock className="mx-auto h-4 w-4 text-slate-300" aria-label="Always granted" /> : (
                      <input type="checkbox" className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-navy-700" checked={Boolean(draft[r.id]?.has(p.code))} onChange={() => toggle(r.id, p.code)} aria-label={`${r.display_name}: ${p.description}`} />
                    )}
                  </td>
                ))}
              </tr>
            )),
          ])}
          <tr><td className="px-4 py-3" />{data.roles.map((r) => <td key={r.id} className="px-4 py-3 text-center">{r.name !== 'admin' && <Button size="xs" disabled={!dirty(r)} loading={saving === r.id} onClick={() => save(r)}>Save</Button>}</td>)}</tr>
        </tbody>
      </TableWrap>
    </Card>
  );
}

export default function Settings() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { value: 'profile', label: 'My profile', icon: UserCircle2 },
    { value: 'password', label: 'Password', icon: KeyRound },
    can('settings.manage') && { value: 'company', label: 'Company', icon: Building },
    can('org.manage') && { value: 'offices', label: 'Offices & geofence', icon: MapPin },
    can('org.manage') && { value: 'shifts', label: 'Shifts', icon: Clock },
    can('org.manage') && { value: 'events', label: 'Events & holidays', icon: CalendarDays },
    can('users.manage') && { value: 'users', label: 'Users', icon: Users },
    can('roles.manage') && { value: 'roles', label: 'Roles & permissions', icon: ShieldCheck },
  ].filter(Boolean);
  const tab = tabs.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'profile';
  return (
    <>
      <PageHeader title="Settings" description="Manage your profile, security and organisation settings." />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {tabs.map((t) => (
            <button key={t.value} onClick={() => setParams({ tab: t.value }, { replace: true })}
              className={clsx('flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors', tab === t.value ? 'bg-navy-50 text-navy-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900')}>
              <t.icon className="h-4 w-4" />{t.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {tab === 'profile' && <ProfileTab />}
          {tab === 'password' && <PasswordTab />}
          {tab === 'company' && <CompanyTab />}
          {tab === 'offices' && <OfficesTab />}
          {tab === 'shifts' && <ShiftsTab />}
          {tab === 'events' && <EventsTab />}
          {tab === 'users' && <UsersTab />}
          {tab === 'roles' && <RolesTab />}
        </div>
      </div>
    </>
  );
}
