import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Office geofence map (Leaflet + OpenStreetMap tiles).
 * - office: { latitude, longitude, radius_m, name }
 * - you: optional { lat, lng } of the employee
 * - onPick: optional (lat, lng) => void; click the map to move the office (admin)
 * Falls back to a simple drawn map when tiles can't load (offline).
 */
export default function OfficeMap({ office, you, onPick, height = 260, className = '' }) {
  const el = useRef(null);
  const map = useRef(null);
  const layers = useRef(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!el.current || map.current) return undefined;
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map.current);
    let errors = 0;
    tiles.on('tileerror', () => { errors += 1; if (errors > 3) setOffline(true); });
    tiles.on('tileload', () => setOffline(false));
    layers.current = L.layerGroup().addTo(map.current);
    return () => {
      // Stop any zoom/pan in flight first: removing a map mid-animation throws (_leaflet_pos)
      map.current?.stop();
      map.current?.off();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current) return undefined;
    const handler = (e) => onPick?.(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6));
    if (onPick) map.current.on('click', handler);
    return () => map.current?.off('click', handler);
  }, [onPick]);

  useEffect(() => {
    if (!map.current || !office) return;
    const g = layers.current;
    g.clearLayers();
    const center = [Number(office.latitude), Number(office.longitude)];
    if (!map.current._loaded) map.current.setView(center, 16);
    L.circle(center, { radius: Number(office.radius_m), color: '#1f3554', weight: 2, dashArray: '6 6', fillColor: '#1f3554', fillOpacity: 0.1 }).addTo(g);
    L.circleMarker(center, { radius: 7, color: '#fff', weight: 3, fillColor: '#1f3554', fillOpacity: 1 }).bindTooltip(office.name || 'Office', { permanent: true, direction: 'top', offset: [0, -8], className: 'ps-tip' }).addTo(g);
    const bounds = L.latLng(center).toBounds(Number(office.radius_m) * 2); // works before the map has a view
    if (you && Number.isFinite(you.lat)) {
      const p = [you.lat, you.lng];
      L.circleMarker(p, { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).bindTooltip('You', { permanent: true, direction: 'bottom', offset: [0, 8], className: 'ps-tip ps-tip-you' }).addTo(g);
      L.polyline([center, p], { color: '#f59e0b', weight: 2, dashArray: '5 6' }).addTo(g);
      bounds.extend(p);
    }
    map.current.fitBounds(bounds.pad(0.35), { maxZoom: 17, animate: false });
  }, [office?.latitude, office?.longitude, office?.radius_m, office?.name, you?.lat, you?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`relative overflow-hidden rounded-lg border border-slate-200 ${className}`} style={{ height }}>
      <div ref={el} className="h-full w-full" />
      {offline && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-50/90 text-center text-xs text-slate-500">
          <div>
            <svg viewBox="0 0 120 70" className="mx-auto mb-2 h-16 w-28"><rect width="120" height="70" rx="6" fill="#f1f5f9" /><path d="M0 22H120M0 50H120M38 0V70M86 0V70" stroke="#fff" strokeWidth="5" /><circle cx="60" cy="36" r="20" fill="rgba(31,53,84,.12)" stroke="#1f3554" strokeDasharray="4 3" /><circle cx="60" cy="36" r="4" fill="#1f3554" /></svg>
            Map tiles need an internet connection.<br />The geofence still works using GPS distance.
          </div>
        </div>
      )}
      {onPick && <div className="pointer-events-none absolute bottom-2 left-2 z-[400] rounded-md bg-white/95 px-2 py-1 text-[11px] text-slate-600 shadow">Click the map to set the office location</div>}
    </div>
  );
}
