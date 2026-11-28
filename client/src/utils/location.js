import { haversineMeters } from '../shared/core.js';
import { isDemo } from '../api/client.js';

const SIM_KEY = 'peoplesync.demo.location';
/** Demo only: pretend to be somewhere, so geofencing can be tried from any city. */
export const SIM_OPTIONS = [
  { value: 'gps', label: 'My real GPS location' },
  { value: 'office', label: 'At my office (simulated)' },
  { value: 'near', label: '600 m from office (simulated)' },
  { value: 'far', label: '6 km away (simulated)' },
];
export function getSimulation() { if (!isDemo) return 'gps'; try { return sessionStorage.getItem(SIM_KEY) || 'office'; } catch { return 'office'; } }
export function setSimulation(v) { try { sessionStorage.setItem(SIM_KEY, v); } catch { /* ignore */ } }

function offset(office, metres, bearingDeg) {
  const b = (bearingDeg * Math.PI) / 180;
  const lat = office.latitude + (metres * Math.cos(b)) / 111320;
  const lng = office.longitude + (metres * Math.sin(b)) / (111320 * Math.cos((office.latitude * Math.PI) / 180));
  return { lat: +lat.toFixed(6), lng: +lng.toFixed(6), accuracy: 12, simulated: true };
}

/** Get the device location (or the demo simulation). Resolves { lat, lng, accuracy } or throws a friendly Error. */
export function getLocation(office) {
  const sim = getSimulation();
  if (isDemo && office && sim !== 'gps') {
    const metres = { office: 60, near: 600, far: 6200 }[sim];
    return Promise.resolve(offset(office, metres, 135));
  }
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) { reject(new Error('This browser does not support location.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracy: Math.round(p.coords.accuracy) }),
      (err) => reject(new Error(err.code === 1 ? 'Location permission was denied. Allow location for this site, or check in as Work from home.' : 'Could not get your location. Try again or check in as Work from home.')),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

export const distanceTo = (office, loc) => (office && loc ? haversineMeters(loc.lat, loc.lng, Number(office.latitude), Number(office.longitude)) : null);
export const fmtDistance = (m) => (m == null ? '—' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
