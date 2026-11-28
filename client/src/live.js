/**
 * Live updates.
 *  - Real backend: Socket.IO connection (events are filtered by role on the server).
 *  - Demo mode (Go Live): events are shared between browser tabs with BroadcastChannel,
 *    so an employee checking in one tab instantly updates the HR dashboard in another.
 */
const listeners = new Set();
const statusListeners = new Set();
let status = { connected: false, mode: 'off' };
let socket = null;
let channel = null;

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

export async function startLive({ demo, token, apiOrigin }) {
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
  try {
    const { io } = await import('socket.io-client');
    socket = io(apiOrigin || window.location.origin, { auth: { token }, transports: ['websocket', 'polling'], reconnectionDelay: 2000 });
    socket.on('connect', () => setStatus({ connected: true, mode: 'socket' }));
    socket.on('disconnect', () => setStatus({ connected: false, mode: 'socket' }));
    socket.on('connect_error', () => setStatus({ connected: false, mode: 'socket' }));
    socket.on('live', (evt) => dispatch([evt], { remote: true, dataChanged: true }));
  } catch (e) {
    console.warn('[live] could not start', e);
    setStatus({ connected: false, mode: 'off' });
  }
}

export function stopLive() {
  if (socket) { socket.disconnect(); socket = null; }
  if (channel) { channel.close(); channel = null; }
  setStatus({ connected: false, mode: 'off' });
}
