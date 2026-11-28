import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Crosshair, Trash2, MapPin, Save } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../api/client.js';
import { useApi } from '../../hooks/useApi.js';
import { Card, Button, Field, Input, Badge, PageLoader, ErrorState, ConfirmDialog } from '../../components/ui/index.js';
import OfficeMap from '../../components/OfficeMap.jsx';
import { getLocation } from '../../utils/location.js';

const POLICIES = [
  { value: 'allow_wfh', title: 'Allow WFH or an on-site request', hint: 'Office check-in is blocked; the employee can check in as WFH or request on-site approval', recommended: true },
  { value: 'block', title: 'Block check-in completely', hint: 'No office check-in outside the zone' },
  { value: 'flag', title: 'Allow, but flag in AttendSure', hint: 'Check-in is accepted and an “Outside Geofence” exception is raised' },
];
const BLANK = { name: '', address: '', latitude: 12.9716, longitude: 77.5946, radius_m: 200, outside_policy: 'allow_wfh' };

/** Settings → Offices & geofence */
export default function OfficesTab() {
  const { data, error, reload } = useApi('/offices', {}, { live: false });
  const [sel, setSel] = useState(null); // office id or 'new'
  const [f, setF] = useState(BLANK);
  const [errs, setErrs] = useState({});
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [del, setDel] = useState(null);

  useEffect(() => { if (data && sel === null && data[0]) { setSel(data[0].id); setF(data[0]); } }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <PageLoader />;
  const pick = (o) => { setSel(o === 'new' ? 'new' : o.id); setF(o === 'new' ? BLANK : o); setErrs({}); };
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const useMine = async () => {
    setLocating(true);
    try { const l = await getLocation(null); setF((x) => ({ ...x, latitude: l.lat, longitude: l.lng })); toast.success(`Location set (accuracy ±${l.accuracy} m)`); } catch (e) { toast.error(e.message); } finally { setLocating(false); }
  };
  const save = async () => {
    const er = {};
    if (!f.name || f.name.trim().length < 2) er.name = 'Office name is required';
    if (!(Number(f.latitude) >= -90 && Number(f.latitude) <= 90)) er.latitude = 'Between -90 and 90';
    if (!(Number(f.longitude) >= -180 && Number(f.longitude) <= 180)) er.longitude = 'Between -180 and 180';
    setErrs(er); if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const body = { ...f, latitude: Number(f.latitude), longitude: Number(f.longitude), radius_m: Number(f.radius_m) };
      const r = sel === 'new' ? await api.post('/offices', body) : await api.put(`/offices/${sel}`, body);
      toast.success(r.data.message); await reload(); setSel(r.data.data.id); setF(r.data.data);
    } catch (e) { setErrs(fieldErrors(e)); toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  const remove = async () => { try { const r = await api.delete(`/offices/${del.id}`); toast.success(r.data.message); setDel(null); setSel(null); await reload(); } catch (e) { toast.error(errorMessage(e)); } };

  return (
    <div className="space-y-6">
      <Card noPad title="Offices & geofence" subtitle="Employees can only check in “at office” inside their office’s zone. Every check-in stores its distance for the audit trail."
        action={<Button size="sm" icon={Plus} onClick={() => pick('new')}>Add office</Button>}>
        <div className="divide-y divide-slate-100">
          {data.map((o) => (
            <button key={o.id} type="button" onClick={() => pick(o)} className={`flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors ${sel === o.id ? 'bg-navy-50/60' : 'hover:bg-slate-50'}`}>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy-700"><MapPin className="h-4 w-4" /></div>
              <div className="min-w-0 flex-1"><p className="font-semibold text-slate-900">{o.name}</p><p className="truncate text-xs text-slate-500">{o.address || `${o.latitude}, ${o.longitude}`}</p></div>
              <span className="text-sm tabular-nums text-slate-600">{o.radius_m} m</span>
              <span className="w-24 text-sm tabular-nums text-slate-600">{o.employee_count} employees</span>
              <Badge tone="green">{o.inside_today} in zone today</Badge>
            </button>
          ))}
        </div>
      </Card>
      {sel !== null && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card title={sel === 'new' ? 'New office' : `Edit ${f.name}`}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Office name" required error={errs.name} className="sm:col-span-2"><Input value={f.name} onChange={set('name')} error={errs.name} /></Field>
              <Field label="Address" className="sm:col-span-2"><Input value={f.address || ''} onChange={set('address')} /></Field>
              <Field label="Latitude" required error={errs.latitude}><Input type="number" step="0.000001" value={f.latitude} onChange={set('latitude')} error={errs.latitude} /></Field>
              <Field label="Longitude" required error={errs.longitude}><Input type="number" step="0.000001" value={f.longitude} onChange={set('longitude')} error={errs.longitude} /></Field>
              <Field label={`Allowed radius: ${f.radius_m} m`} hint="Laptop locations can be off by 50–500 m; 200 m or more is recommended" className="sm:col-span-2">
                <input type="range" min="50" max="1000" step="10" value={f.radius_m} onChange={set('radius_m')} className="w-full accent-navy-700" />
              </Field>
              <div className="sm:col-span-2">
                <p className="label">When an employee is outside the zone</p>
                <div className="space-y-2">
                  {POLICIES.map((p) => (
                    <label key={p.value} className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 ${f.outside_policy === p.value ? 'border-navy-700 bg-navy-50/50' : 'border-slate-200 hover:border-slate-300'}`}>
                      <input type="radio" name="policy" className="mt-1 accent-navy-700" checked={f.outside_policy === p.value} onChange={() => setF((x) => ({ ...x, outside_policy: p.value }))} />
                      <span><span className="flex items-center gap-2 text-sm font-medium text-slate-800">{p.title}{p.recommended && <Badge tone="navy">Recommended</Badge>}</span><span className="block text-xs text-slate-500">{p.hint}</span></span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {sel !== 'new' && <Button variant="danger-outline" icon={Trash2} onClick={() => setDel(f)}>Delete</Button>}
              <Button variant="secondary" icon={Crosshair} loading={locating} onClick={useMine}>Use my current location</Button>
              <Button icon={Save} loading={saving} onClick={save}>Save office</Button>
            </div>
          </Card>
          <Card title="Zone preview" subtitle="Click the map to move the office">
            <OfficeMap office={{ ...f, latitude: Number(f.latitude), longitude: Number(f.longitude), radius_m: Number(f.radius_m) }} onPick={(lat, lng) => setF((x) => ({ ...x, latitude: lat, longitude: lng }))} height={420} />
          </Card>
        </div>
      )}
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={remove} confirmLabel="Delete office" title={`Delete ${del?.name}?`} message="Offices with assigned employees can’t be deleted. Reassign them first." />
    </div>
  );
}
