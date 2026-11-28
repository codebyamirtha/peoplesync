import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { UserPlus, Eye, Pencil, Trash2, Users, FilterX } from 'lucide-react';
import { api, errorMessage } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PageHeader, Card, Button, IconButton, SearchInput, Select, TableWrap, SortHeader, PersonCell, EmploymentBadge, Badge, Pagination, TableSkeleton, EmptyState, ErrorState, ConfirmDialog } from '../components/ui/index.js';
import EmployeeFormModal from '../components/EmployeeFormModal.jsx';
import { fmtDate } from '../utils/format.js';
import { EMPLOYMENT_STATUSES, ROLE_LABEL } from '../utils/constants.js';

export default function Employees() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ department_id: '', designation_id: '', status: '' });
  const [sort, setSort] = useState({ sort: 'employee_code', order: 'asc' });
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState({ open: false, employee: null });
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const q = useDebounce(search);
  const manage = can('employees.manage');

  const { data: options } = useApi('/employees/options');
  const { data, meta, loading, error, reload } = useApi('/employees', { search: q, ...filters, ...sort, page, limit: 10 });

  useEffect(() => { setPage(1); }, [q, filters, sort]);
  useEffect(() => { if (params.get('new') && manage) { setModal({ open: true, employee: null }); params.delete('new'); setParams(params, { replace: true }); } }, [params, setParams, manage]);

  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value, ...(k === 'department_id' ? { designation_id: '' } : {}) }));
  const onSort = (field, order) => setSort({ sort: field, order });
  const hasFilters = search || Object.values(filters).some(Boolean);
  const designations = (options?.designations || []).filter((d) => !filters.department_id || String(d.department_id) === filters.department_id);

  const doDelete = async () => {
    setDeleting(true);
    try {
      const r = await api.delete(`/employees/${toDelete.id}`);
      toast.success(r.data.message);
      setToDelete(null);
      reload();
    } catch (err) { toast.error(errorMessage(err)); } finally { setDeleting(false); }
  };

  return (
    <>
      <PageHeader title="Employees" description={`${meta.pagination?.total ?? '—'} employee records${can('employees.view_all') ? '' : ' in your team'}`}
        actions={manage && <Button icon={UserPlus} onClick={() => setModal({ open: true, employee: null })}>Add employee</Button>} />
      <Card noPad>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by name, email, ID or phone" className="lg:w-80" />
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <Select value={filters.department_id} onChange={setF('department_id')} placeholder="All departments">{options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
            <Select value={filters.designation_id} onChange={setF('designation_id')} placeholder="All designations">{designations.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select>
            <Select value={filters.status} onChange={setF('status')} placeholder="All statuses">{EMPLOYMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
          </div>
          {hasFilters && <Button variant="ghost" size="sm" icon={FilterX} onClick={() => { setSearch(''); setFilters({ department_id: '', designation_id: '', status: '' }); }}>Clear</Button>}
        </div>
        {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.length ? (
          <EmptyState icon={Users} title={hasFilters ? 'No employees match your filters' : 'No employees yet'} message={hasFilters ? 'Try a different search term or clear the filters.' : 'Add your first employee to get started.'}
            action={manage && !hasFilters && <Button icon={UserPlus} onClick={() => setModal({ open: true, employee: null })}>Add employee</Button>} />
        ) : (
          <>
            <TableWrap>
              <thead>
                <tr>
                  <SortHeader label="Employee" field="name" {...sort} onSort={onSort} />
                  <SortHeader label="ID" field="employee_code" {...sort} onSort={onSort} />
                  <SortHeader label="Department" field="department" {...sort} onSort={onSort} />
                  <SortHeader label="Designation" field="designation" {...sort} onSort={onSort} />
                  <th className="table-th">Manager</th>
                  <SortHeader label="Joined" field="joining_date" {...sort} onSort={onSort} />
                  <SortHeader label="Status" field="status" {...sort} onSort={onSort} />
                  <th className="table-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={loading ? 'opacity-60' : ''}>
                {data.map((e) => (
                  <tr key={e.id} className="table-row">
                    <td className="table-td"><PersonCell name={e.full_name} sub={e.email} src={e.profile_image_url} onClick={() => nav(`/employees/${e.id}`)} /></td>
                    <td className="table-td font-mono text-xs text-slate-600">{e.employee_code}</td>
                    <td className="table-td">{e.department_name || '—'}</td>
                    <td className="table-td"><div>{e.designation_title || '—'}</div>{e.role && e.role !== 'employee' && <Badge tone="navy" className="mt-1">{ROLE_LABEL[e.role]}</Badge>}</td>
                    <td className="table-td text-slate-600">{e.manager_name || '—'}</td>
                    <td className="table-td tabular-nums">{fmtDate(e.joining_date)}</td>
                    <td className="table-td"><EmploymentBadge status={e.status} /></td>
                    <td className="table-td">
                      <div className="flex justify-end gap-0.5">
                        <IconButton icon={Eye} label="View details" onClick={() => nav(`/employees/${e.id}`)} />
                        {manage && <IconButton icon={Pencil} label="Edit" onClick={() => setModal({ open: true, employee: e })} />}
                        {manage && <IconButton icon={Trash2} label="Delete" className="hover:bg-red-50 hover:text-red-600" onClick={() => setToDelete(e)} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Pagination {...meta.pagination} onPage={setPage} />
          </>
        )}
      </Card>
      <EmployeeFormModal open={modal.open} employee={modal.employee} options={options} onClose={() => setModal({ open: false, employee: null })} onSaved={reload} />
      <ConfirmDialog open={Boolean(toDelete)} onClose={() => setToDelete(null)} onConfirm={doDelete} loading={deleting} confirmLabel="Delete employee"
        title={`Delete ${toDelete?.full_name}?`} message={`This permanently removes ${toDelete?.employee_code}, their login account, attendance, leave and AttendSure records. This action cannot be undone.`} />
    </>
  );
}
