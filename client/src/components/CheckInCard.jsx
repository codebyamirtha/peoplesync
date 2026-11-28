import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { LogIn, LogOut, Home, Clock, ShieldAlert, FilePenLine, MapPin, Crosshair, Briefcase, Loader2, Navigation } from 'lucide-react';
import { api, errorMessage, isDemo } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { Button, Skeleton, StatusBadge, Badge, Modal, Field, Textarea, Select } from './ui/index.js';
import OfficeMap from './OfficeMap.jsx';
import { fmtDate, fmtTime, fmtHours } from '../utils/format.js';
import { getLocation, distanceTo, fmtDistance, SIM_OPTIONS, getSimulation, setSimulation } from '../utils/location.js';

/**
 * Ticking clock in company time. Check-ins are stamped with the server's clock
 * (company timezone), so the clock follows `serverTime` ("HH:MM:SS"), not the
 * device's own timezone or a device clock that is off.
 */
function LiveClock({ serverTime }) {
  const offset = useMemo(() => {
    if (!serverTime) return 0;
    const [h, m, sec] = serverTime.split(':').map(Number);
    const d = new Date();
    let diff = (h * 3600 + m * 60 + sec) - (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
    if (diff > 43200) diff -= 86400; else if (diff < -43200) diff += 86400; // across midnight
    return diff * 1000;
  }, [serverTime]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return <span className="tabular-nums">{new Date(now + offset).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>;
}

/** Location status: inside / outside the office geofence. */
function GeoPanel({ office, loc, checking, error, onCheck }) {
  if (!office) return null;
  const dist = distanceTo(office, loc);
  const inside = dist != null && dist <= office.radius_m;
  if (error) {
    return (
      <div className="mt-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div className="text-[13px] text-amber-900">{error}</div>
      </div>
    );
  }
  if (!loc) {
    return (
      <div className="mt-4 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-3">
        <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
        <div className="flex-1 text-[13px] text-slate-600">Office check-in is allowed within <b>{office.radius_m} m</b> of {office.name}.</div>
        <Button size="xs" variant="secondary" icon={checking ? Loader2 : Crosshair} disabled={checking} onClick={onCheck}>{checking ? 'Locating…' : 'Check location'}</Button>
      </div>
    );
  }
  return (
    <div className={`mt-4 flex items-center gap-3 rounded-lg border px-3.5 py-3 ${inside ? 'border-emerald-200 bg-emerald-50/70' : 'border-amber-200 bg-amber-50/70'}`}>
      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${inside ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}><MapPin className="h-4 w-4" /></div>
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] font-semibold ${inside ? 'text-emerald-800' : 'text-amber-900'}`}>{inside ? `You're at ${office.name}` : `You're ${fmtDistance(dist)} from ${office.name}`}</p>
        <p className={`text-xs ${inside ? 'text-emerald-700' : 'text-amber-800'}`}>{inside ? `${fmtDistance(dist)} from office · inside the ${office.radius_m} m zone` : `Office check-in needs you within ${office.radius_m} m`}{loc.accuracy ? ` · accuracy ±${loc.accuracy} m` : ''}{loc.simulated ? ' · simulated' : ''}</p>
      </div>
      <button type="button" onClick={onCheck} title="Refresh location" aria-label="Refresh location" className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"><Crosshair className="h-4 w-4" /></button>
    </div>
  );
}

/** Self-service check-in / check-out with geofencing. Times come from the server clock. */
export default function CheckInCard({ onChange, showMap = true }) {
  const { data, loading, reload } = useApi('/attendance/me/today');
  const [busy, setBusy] = useState(null);
  const [loc, setLoc] = useState(null);
  const [locErr, setLocErr] = useState('');
  const [checking, setChecking] = useState(false);
  const [sim, setSim] = useState(getSimulation());
  const [onsite, setOnsite] = useState(null); // { note, error }
  const office = data?.office;

  const locate = async () => {
    setChecking(true); setLocErr('');
    try { const l = await getLocation(office); setLoc(l); return l; } catch (e) { setLoc(null); setLocErr(e.message); return null; } finally { setChecking(false); }
  };
  useEffect(() => { if (office && isDemo) locate(); }, [office?.id, sim]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <div className="card p-5"><Skeleton className="h-5 w-40" /><Skeleton className="mt-4 h-10 w-full" /></div>;
  if (!data?.shift) return null;
  const { record, shift, exceptions = [] } = data;

  const post = async (kind, body) => {
    setBusy(body?.mode || kind);
    try {
      const r = await api.post(`/attendance/${kind}`, body);
      toast.success(r.data.message);
      if (r.data.exceptions?.length) toast(`AttendSure flagged: ${r.data.exceptions.map((x) => x.type).join(', ')}`, { icon: '⚠️' });
      setOnsite(null);
      await reload(); onChange?.();
      return true;
    } catch (err) {
      const code = err.response?.data?.code;
      if (code === 'GEO_OUTSIDE' || code === 'GEO_REQUIRED') { setLocErr(''); toast.error(errorMessage(err), { duration: 6000 }); } else toast.error(errorMessage(err));
      await reload();
      return false;
    } finally { setBusy(null); }
  };

  const checkInOffice = async () => {
    const l = office ? (await locate()) : null;
    if (office && !l) { toast.error('We need your location to check you in at the office.'); return; }
    await post('check-in', { mode: 'Office', location: l });
  };
  const checkInWfh = async () => { let l = null; if (office) { try { l = await getLocation(office); } catch { l = null; } } await post('check-in', { mode: 'WFH', location: l }); };
  const submitOnsite = async () => {
    if (!onsite?.note || onsite.note.trim().length < 3) { setOnsite({ ...onsite, error: 'Say where you are working, e.g. “Infosys client site, Electronic City”' }); return; }
    const l = await locate();
    if (!l) return;
    await post('check-in', { mode: 'OnSite', location: l, onsite_note: onsite.note });
  };

  const dist = distanceTo(office, loc);
  const inside = office && dist != null && dist <= office.radius_m;
  const open = exceptions.filter((x) => x.status === 'Open');

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium text-slate-500">My attendance · {fmtDate(data.date, { weekday: true })}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900"><LiveClock serverTime={data?.server_time} /></p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><Clock className="h-3.5 w-3.5" />{shift.name} shift · {fmtTime(shift.start_time)} – {fmtTime(shift.end_time)} · {shift.late_grace_minutes} min grace</p>
        </div>
        {record && <StatusBadge status={record.status} />}
      </div>

      {!record?.check_in && record?.status !== 'Leave' && <GeoPanel office={office} loc={loc} checking={checking} error={locErr} onCheck={locate} />}
      {record?.check_in && record.geo_status && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" />Checked in {record.geo_status === 'Inside' ? `inside the office zone (${fmtDistance(record.check_in_distance_m)} from office)` : record.geo_status === 'WFH' ? 'as work from home' : record.geo_status === 'Off-site' ? `on-site, ${fmtDistance(record.check_in_distance_m)} away (sent for review)` : `outside the zone (${fmtDistance(record.check_in_distance_m)} away)`}</p>
      )}
      {showMap && office && loc && !record?.check_in && <OfficeMap office={office} you={loc} height={170} className="mt-3" />}

      <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-slate-100 bg-slate-50/60 p-3 text-center">
        <div><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Check in</p><p className="mt-1 font-semibold tabular-nums text-slate-900">{fmtTime(record?.check_in)}</p></div>
        <div><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Check out</p><p className="mt-1 font-semibold tabular-nums text-slate-900">{fmtTime(record?.check_out)}</p></div>
        <div><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Worked</p><p className="mt-1 font-semibold tabular-nums text-slate-900">{fmtHours(record?.work_minutes)}</p></div>
      </div>

      {open.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 text-amber-600" /><span className="font-medium">AttendSure:</span>
          {open.map((x) => <Badge key={x.type} tone="amber">{x.type}</Badge>)}
          <Link to="/attendsure?tab=corrections&new=1" className="ml-auto inline-flex items-center gap-1 font-medium text-navy-700 hover:underline"><FilePenLine className="h-3.5 w-3.5" />Request correction</Link>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {record?.status === 'Leave' ? (
          <p className="text-sm text-slate-500">You’re on approved leave today.</p>
        ) : !record?.check_in ? (
          <>
            <Button icon={LogIn} loading={busy === 'Office'} disabled={Boolean(busy) || (office && loc && !inside)} onClick={checkInOffice} className="flex-1 sm:flex-none">
              {office && loc && !inside ? 'Outside office zone' : 'Check in at office'}
            </Button>
            <Button variant={office && loc && !inside ? 'primary' : 'secondary'} icon={Home} loading={busy === 'WFH'} disabled={Boolean(busy)} onClick={checkInWfh} className="flex-1 sm:flex-none">Work from home</Button>
            {office && loc && !inside && <Button variant="secondary" icon={Briefcase} disabled={Boolean(busy)} onClick={() => setOnsite({ note: '' })} className="w-full">On a client site? Request on-site check-in</Button>}
          </>
        ) : !record.check_out ? (
          <Button variant="danger-outline" icon={LogOut} loading={busy === 'check-out'} onClick={() => post('check-out')}>Check out</Button>
        ) : (
          <p className="text-sm text-slate-500">You’ve completed today’s attendance. Something wrong? <Link to="/attendsure?tab=corrections&new=1" className="link">Request a correction</Link></p>
        )}
      </div>

      {isDemo && office && !record?.check_in && record?.status !== 'Leave' && (
        <div className="mt-4 flex items-center gap-2 border-t border-dashed border-slate-200 pt-3">
          <Navigation className="h-3.5 w-3.5 text-violet-600" />
          <span className="text-xs font-medium text-violet-700">Demo location</span>
          <Select className="h-8 flex-1 text-xs" value={sim} onChange={(e) => { setSimulation(e.target.value); setSim(e.target.value); setLoc(null); setLocErr(''); }}>
            {SIM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </div>
      )}

      <Modal open={Boolean(onsite)} onClose={() => setOnsite(null)} title="Request on-site check-in" description={`You're ${fmtDistance(dist)} from ${office?.name}. Your manager will review this check-in in AttendSure.`}
        footer={<><Button variant="secondary" onClick={() => setOnsite(null)}>Cancel</Button><Button icon={Briefcase} loading={busy === 'OnSite'} onClick={submitOnsite}>Check in on-site</Button></>}>
        <Field label="Where are you working?" required error={onsite?.error} hint="Your location and distance are recorded with the check-in">
          <Textarea value={onsite?.note || ''} onChange={(e) => setOnsite({ note: e.target.value })} placeholder="e.g. Client workshop at Infosys, Electronic City" error={onsite?.error} />
        </Field>
      </Modal>
    </div>
  );
}
