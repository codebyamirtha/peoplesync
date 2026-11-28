import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2, Building2, Briefcase } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { PageHeader, Card, Button, IconButton, Modal, ConfirmDialog, Field, Input, Select, Textarea, TableWrap, Avatar, Badge, TableSkeleton, EmptyState, ErrorState, Tabs } from '../components/ui/index.js';

function DeptModal({ open, dept, employees, onClose, onDone }) {
  const [f, setF] = useState({}); const [e, setE] = useState({}); const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setF({ name: dept?.name || '', code: dept?.code || '', description: dept?.description || '', head_employee_id: dept?.head_employee_id || '' }); setE({}); } }, [open, dept]);
  const save = async () => {
    const er = {};
    if (f.name.trim().length < 2) er.name = 'Department name is required';
    if (!/^[A-Za-z0-9-]{2,12}$/.test(f.code)) er.code = '2–12 letters, numbers or dashes';
    setE(er); if (Object.keys(er).length) return;
    setSaving(true);
    try { const r = dept ? await api.put(`/departments/${dept.id}`, f) : await api.post('/departments', f); toast.success(r.data.message); onDone(); onClose(); } catch (err) { setE(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={dept ? 'Edit department' : 'New department'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} onClick={save}>{dept ? 'Save changes' : 'Create department'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" required error={e.name} className="sm:col-span-2"><Input value={f.name || ''} onChange={(x) => setF({ ...f, name: x.target.value })} error={e.name} /></Field>
        <Field label="Code" required error={e.code}><Input value={f.code || ''} onChange={(x) => setF({ ...f, code: x.target.value.toUpperCase() })} error={e.code} placeholder="ENG" /></Field>
        <Field label="Department head" className="sm:col-span-3"><Select value={f.head_employee_id || ''} onChange={(x) => setF({ ...f, head_employee_id: x.target.value })} placeholder="Not assigned">{employees?.map((m) => <option key={m.id} value={m.id}>{m.full_name} ({m.employee_code})</option>)}</Select></Field>
        <Field label="Description" className="sm:col-span-3"><Textarea value={f.description || ''} onChange={(x) => setF({ ...f, description: x.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function DesigModal({ open, desig, departments, onClose, onDone }) {
  const [f, setF] = useState({}); const [e, setE] = useState({}); const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setF({ title: desig?.title || '', department_id: desig?.department_id || '', level: desig?.level || 1 }); setE({}); } }, [open, desig]);
  const save = async () => {
    if (f.title.trim().length < 2) return setE({ title: 'Designation title is required' });
    setSaving(true);
    try { const r = desig ? await api.put(`/designations/${desig.id}`, f) : await api.post('/designations', f); toast.success(r.data.message); onDone(); onClose(); } catch (err) { setE(fieldErrors(err)); toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={desig ? 'Edit designation' : 'New designation'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} onClick={save}>Save</Button></>}>
      <div className="grid gap-4">
        <Field label="Title" required error={e.title}><Input value={f.title || ''} onChange={(x) => setF({ ...f, title: x.target.value })} error={e.title} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department"><Select value={f.department_id || ''} onChange={(x) => setF({ ...f, department_id: x.target.value })} placeholder="All departments">{departments?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
          <Field label="Level" hint="1 = entry, 6 = leadership"><Select value={f.level} onChange={(x) => setF({ ...f, level: Number(x.target.value) })}>{[1, 2, 3, 4, 5, 6].map((l) => <option key={l} value={l}>Level {l}</option>)}</Select></Field>
        </div>
      </div>
    </Modal>
  );
}

export default function Departments() {
  const [tab, setTab] = useState('departments');
  const depts = useApi('/departments');
  const desigs = useApi('/designations');
  const { data: options } = useApi('/employees/options');
  const [dm, setDm] = useState({ open: false }); const [gm, setGm] = useState({ open: false });
  const [del, setDel] = useState(null); const [deleting, setDeleting] = useState(false);
  const doDelete = async () => {
    setDeleting(true);
    try { const r = await api.delete(`/${del.kind}/${del.item.id}`); toast.success(r.data.message); setDel(null); depts.reload(); desigs.reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setDeleting(false); }
  };
  return (
    <>
      <PageHeader title="Departments" description="Organisation structure: departments, their heads and designations."
        actions={tab === 'departments' ? <Button icon={Plus} onClick={() => setDm({ open: true })}>New department</Button> : <Button icon={Plus} onClick={() => setGm({ open: true })}>New designation</Button>} />
      <Tabs className="mb-6" value={tab} onChange={setTab} tabs={[{ value: 'departments', label: 'Departments', icon: Building2, count: depts.data?.length }, { value: 'designations', label: 'Designations', icon: Briefcase, count: desigs.data?.length }]} />
      {tab === 'departments' && (depts.error ? <ErrorState message={depts.error} onRetry={depts.reload} /> : !depts.data ? <Card noPad><TableSkeleton /></Card> : !depts.data.length ? <Card><EmptyState icon={Building2} title="No departments" /></Card> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {depts.data.map((d) => (
            <div key={d.id} className="card flex flex-col p-5 transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div><div className="flex items-center gap-2"><h3 className="font-semibold">{d.name}</h3><Badge tone="navy">{d.code}</Badge></div><p className="mt-1 line-clamp-2 text-[13px] leading-5 text-slate-500">{d.description || 'No description'}</p></div>
                <div className="flex shrink-0"><IconButton icon={Pencil} label="Edit" onClick={() => setDm({ open: true, dept: d })} /><IconButton icon={Trash2} label="Delete" className="hover:bg-red-50 hover:text-red-600" onClick={() => setDel({ kind: 'departments', item: d, name: d.name })} /></div>
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2.5">{d.head_name ? <><Avatar name={d.head_name} src={d.head_image} size="sm" /><div><p className="text-sm font-medium text-slate-800">{d.head_name}</p><p className="text-[11px] text-slate-500">Department head</p></div></> : <p className="text-sm text-slate-400">No head assigned</p>}</div>
                <div className="text-right"><p className="text-lg font-semibold tabular-nums">{d.employee_count}</p><p className="text-[11px] text-slate-500">{d.designation_count} designations</p></div>
              </div>
            </div>
          ))}
        </div>
      ))}
      {tab === 'designations' && (
        <Card noPad>{desigs.error ? <ErrorState message={desigs.error} onRetry={desigs.reload} /> : !desigs.data ? <TableSkeleton /> : (
          <TableWrap>
            <thead><tr><th className="table-th">Designation</th><th className="table-th">Department</th><th className="table-th">Level</th><th className="table-th">Employees</th><th className="table-th text-right">Actions</th></tr></thead>
            <tbody>{desigs.data.map((g) => (
              <tr key={g.id} className="table-row"><td className="table-td font-medium text-slate-900">{g.title}</td><td className="table-td">{g.department_name || 'All'}</td><td className="table-td"><Badge tone="slate">L{g.level}</Badge></td><td className="table-td tabular-nums">{g.employee_count}</td>
                <td className="table-td"><div className="flex justify-end"><IconButton icon={Pencil} label="Edit" onClick={() => setGm({ open: true, desig: g })} /><IconButton icon={Trash2} label="Delete" className="hover:bg-red-50 hover:text-red-600" onClick={() => setDel({ kind: 'designations', item: g, name: g.title })} /></div></td></tr>
            ))}</tbody>
          </TableWrap>
        )}</Card>
      )}
      <DeptModal open={dm.open} dept={dm.dept} employees={options?.employees} onClose={() => setDm({ open: false })} onDone={depts.reload} />
      <DesigModal open={gm.open} desig={gm.desig} departments={options?.departments} onClose={() => setGm({ open: false })} onDone={desigs.reload} />
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={doDelete} loading={deleting} confirmLabel="Delete" title={`Delete ${del?.name}?`} message="This cannot be undone. Records still in use (for example, a department that has employees) can’t be deleted until they’re reassigned." />
    </>
  );
}
