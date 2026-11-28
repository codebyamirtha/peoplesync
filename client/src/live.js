/**
 * Live updates.
 *  - Real backend: polls GET /api/live/events every few seconds (works on serverless
 *    hosts like Vercel, where a WebSocket can't stay open). The server returns only
 *    attendance changes the user may see, each exactly once.
 *  - Demo mode (Go Live): events are shared between browser tabs with BroadcastChannel,
 *    so an employee checking in one tab instantly updates the HR dashboard in another.
 */
const listeners = new Set();
const statusListeners = new Set();
let status = { connected: false, mode: 'off' };
let poller = null;
let channel = null;
const POLL_MS = 15000;

const setStatus = (s) => { status = { ...status, ...s }; statusListeners.forEach((fn) => fn(status)); };
export const getLiveStatus = () => status;
export function onLiveStatus(fn) { statusListeners.add(fn); fn(status); return () => statusListeners.delete(fn); }
export function onLive(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const dispatch = (events, meta = {}) => listeners.forEach((fn) => { try { fn(events, meta); } catch (e) { console.warn('[live] listener failed', e); } });

/** Demo mode: called by the in-browser API after each change. */
export function publishLocal(events, meta = {}) {
  dispatch(events, { ...meta, local: true });
  try { channel?.postMessage({ events, dataChanged: Boolean(meta.dataChanged) }); } catch { /* tab closing */ }
}

export async function startLive({ demo }) {
  stopLive();
  if (demo) {
    if (typeof BroadcastChannel === 'undefined') { setStatus({ connected: true, mode: 'demo' }); return; }
    channel = new BroadcastChannel('peoplesync-live');
    channel.onmessage = async (msg) => {
      if (msg.data?.dataChanged) {
        const { invalidate } = await import('./demo/store.js');
        invalidate(); // another tab changed the data: reload it before the next read
      }
      dispatch(msg.data?.events || [], { remote: true, dataChanged: msg.data?.dataChanged });
    };
    setStatus({ connected: true, mode: 'demo' });
    return;
  }
  // Real backend: poll for changes
  const { api } = await import('./api/client.js');
  let cursor;
  let stopped = false;
  let failures = 0;
  const tick = async () => {
    if (stopped) return;
    if (typeof document !== 'undefined' && document.hidden) { schedule(); return; } // pause in background tabs
    try {
      const r = await api.get('/live/events', { params: cursor === undefined ? {} : { after: cursor } });
      const { cursor: next, events } = r.data.data;
      if (cursor !== undefined && events.length) dispatch(events, { remote: true, dataChanged: true });
      cursor = next;
      failures = 0;
      setStatus({ connected: true, mode: 'poll' });
    } catch {
      failures += 1;
      if (failures >= 2) setStatus({ connected: false, mode: 'poll' });
    }
    schedule();
  };
  const schedule = () => { if (!stopped) poller.timer = setTimeout(tick, failures ? Math.min(POLL_MS * 2 ** failures, 120000) : POLL_MS); };
  const onVisible = () => { if (!document.hidden && poller) { clearTimeout(poller.timer); tick(); } };
  poller = { timer: null, stop: () => { stopped = true; clearTimeout(poller?.timer); document.removeEventListener('visibilitychange', onVisible); } };
  document.addEventListener('visibilitychange', onVisible);
  tick();
}

export function stopLive() {
  if (poller) { poller.stop(); poller = null; }
  if (channel) { channel.close(); channel = null; }
  setStatus({ connected: false, mode: 'off' });
}
