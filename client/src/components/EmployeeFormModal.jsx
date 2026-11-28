import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../api/client.js';
import { Modal, Button, Field, Input, Select, Avatar } from './ui/index.js';
import { EMPLOYMENT_STATUSES, EMPLOYMENT_TYPES } from '../utils/constants.js';
import { todayStr } from '../utils/format.js';

const EMPTY = {
  first_name: '', last_name: '', email: '', phone: '', gender: '', date_of_birth: '', department_id: '', designation_id: '',
  reporting_manager_id: '', shift_id: '', joining_date: todayStr(), employment_type: 'Full-time', status: 'Active',
  office_location_id: '', work_location: 'Bengaluru HQ', address: '', role: 'employee', password: '',
};

function validate(f) {
  const e = {};
  if (f.first_name.trim().length < 2) e.first_name = 'First name must be at least 2 characters';
  if (!f.last_name.trim()) e.last_name = 'Last name is required';
  if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Enter a valid email address';
  if (f.phone && !/^[0-9+\-\s]{7,20}$/.test(f.phone)) e.phone = 'Enter a valid phone number';
  if (!f.joining_date) e.joining_date = 'Joining date is required';
  if (!f.department_id) e.department_id = 'Select a department';
  if (!f.designation_id) e.designation_id = 'Select a designation';
  if (f.password && f.password.length < 8) e.password = 'Minimum 8 characters';
  return e;
}

export default function EmployeeFormModal({ open, onClose, employee, options, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState(null);
  const fileRef = useRef(null);
  const editing = Boolean(employee);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setPhoto(null);
    setForm(employee ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, employee[k] ?? ''])) : EMPTY);
  }, [open, employee]);

  const set = (k) => (e) => {
    const v = e.target.value;
    setForm((f) => ({ ...f, [k]: v, ...(k === 'department_id' ? { designation_id: '' } : {}) }));
    setErrors((er) => ({ ...er, [k]: undefined }));
  };
  const designations = (options?.designations || []).filter((d) => !form.department_id || String(d.department_id) === String(form.department_id));
  const managers = (options?.managers || []).filter((m) => m.id !== employee?.id);

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return toast.error('Use a JPG, PNG or WEBP image');
    if (file.size > 2 * 1024 * 1024) return toast.error('Image must be under 2 MB');
    setPhoto({ file, preview: URL.createObjectURL(file) });
  };

  const submit = async (e) => {
    e.preventDefault();
    const errs = validate(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const payload = { ...form };
      if (editing) delete payload.password;
      const res = editing ? await api.put(`/employees/${employee.id}`, payload) : await api.post('/employees', payload);
      const saved = res.data.data;
      if (photo) {
        const fd = new FormData(); fd.append('photo', photo.file);
        try { await api.post(`/employees/${saved.id}/photo`, fd); } catch (err) { toast.error(`Saved, but photo upload failed: ${errorMessage(err)}`); }
      }
      toast.success(res.data.message, { duration: editing ? 3500 : 7000 });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="xl" title={editing ? `Edit ${employee.full_name}` : 'Add new employee'} description={editing ? `${employee.employee_code} · changes are saved to the employee record and login account` : 'A login account is created automatically with the role you choose.'}
      footer={<><Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button><Button type="submit" form="employee-form" loading={saving}>{editing ? 'Save changes' : 'Create employee'}</Button></>}>
      <form id="employee-form" onSubmit={submit} noValidate className="space-y-6">
        <div className="flex items-center gap-4">
          <Avatar name={`${form.first_name} ${form.last_name}`.trim() || 'New Employee'} src={photo?.preview || employee?.profile_image_url} size="xl" />
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickPhoto} />
            <Button variant="secondary" size="sm" icon={Camera} onClick={() => fileRef.current?.click()}>{photo || employee?.profile_image_url ? 'Change photo' : 'Upload photo'}</Button>
            <p className="mt-1.5 text-xs text-slate-500">JPG, PNG or WEBP · up to 2 MB</p>
          </div>
        </div>
        <section>
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Personal details</h4>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="First name" required error={errors.first_name}><Input value={form.first_name} onChange={set('first_name')} error={errors.first_name} /></Field>
            <Field label="Last name" required error={errors.last_name}><Input value={form.last_name} onChange={set('last_name')} error={errors.last_name} /></Field>
            <Field label="Work email" required error={errors.email}><Input type="email" value={form.email} onChange={set('email')} error={errors.email} placeholder="name@peoplesync.in" /></Field>
            <Field label="Phone" error={errors.phone}><Input value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="+91 98765 43210" /></Field>
            <Field label="Gender"><Select value={form.gender} onChange={set('gender')} placeholder="Select"><option>Male</option><option>Female</option><option>Other</option></Select></Field>
            <Field label="Date of birth" error={errors.date_of_birth}><Input type="date" max={todayStr()} value={form.date_of_birth} onChange={set('date_of_birth')} /></Field>
          </div>
        </section>
        <section>
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Employment</h4>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Department" required error={errors.department_id}><Select value={form.department_id} onChange={set('department_id')} error={errors.department_id} placeholder="Select department">{options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Designation" required error={errors.designation_id}><Select value={form.designation_id} onChange={set('designation_id')} error={errors.designation_id} placeholder={form.department_id ? 'Select designation' : 'Choose a department first'} disabled={!form.department_id}>{designations.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select></Field>
            <Field label="Reporting manager"><Select value={form.reporting_manager_id} onChange={set('reporting_manager_id')} placeholder="None">{managers.map((m) => <option key={m.id} value={m.id}>{m.full_name} ({m.employee_code})</option>)}</Select></Field>
            <Field label="Joining date" required error={errors.joining_date}><Input type="date" value={form.joining_date} onChange={set('joining_date')} error={errors.joining_date} /></Field>
            <Field label="Employment type"><Select value={form.employment_type} onChange={set('employment_type')}>{EMPLOYMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Employment status"><Select value={form.status} onChange={set('status')}>{EMPLOYMENT_STATUSES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Shift" hint="Used by AttendSure to validate check-ins"><Select value={form.shift_id} onChange={set('shift_id')} placeholder="Default shift">{options?.shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>)}</Select></Field>
            <Field label="Office (geofence)" hint="Office check-ins are validated against this location"><Select value={form.office_location_id} onChange={set('office_location_id')} placeholder="Remote / no office">{(options?.offices || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
            <Field label="System role"><Select value={form.role} onChange={set('role')}><option value="employee">Employee</option><option value="manager">Manager</option><option value="admin">HR Admin</option></Select></Field>
          </div>
        </section>
        <section className="grid gap-4 sm:grid-cols-2">
          <Field label="Address"><Input value={form.address} onChange={set('address')} placeholder="Street, area, city" /></Field>
          {!editing && <Field label="Initial password" error={errors.password} hint="Leave blank to use the default: Welcome@123"><Input type="text" value={form.password} onChange={set('password')} error={errors.password} placeholder="Optional" /></Field>}
        </section>
      </form>
    </Modal>
  );
}
