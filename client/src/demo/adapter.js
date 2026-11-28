/**
 * Axios adapter for DEMO MODE: answers API calls in the browser using
 * ./handlers.js instead of sending them to the Node.js server.
 * Writes are transactional: if a handler fails, changes are rolled back.
 */
import { AxiosError } from 'axios';
import { getDb, persist, resetDemo } from './store.js';
import { drainEvents, clearEvents } from './engine.js';
import { publishLocal } from '../live.js';
import { routes, authUser } from './handlers.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function respond(config, status, data, headers = {}) {
  return { data, status, statusText: String(status), headers, config, request: {} };
}

export default async function demoAdapter(config) {
  await wait(120 + Math.random() * 120); // feel like a real network call (shows loading states)
  const method = (config.method || 'get').toLowerCase();
  const path = (config.url || '').split('?')[0].replace(/^\/api/, '');
  const query = { ...(config.params || {}) };
  Object.keys(query).forEach((k) => { if (query[k] === undefined || query[k] === null) delete query[k]; });
  let body = config.data;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* keep raw */ } }
  body = body ?? {};

  const fail = (status, message, code) => Promise.reject(new AxiosError(message, String(status), config, {}, respond(config, status, { success: false, message, ...(code ? { code } : {}) })));

  let match = null;
  // Exact paths win over parameterised ones (e.g. /employees/org-chart vs /employees/:id)
  for (const r of [...routes].sort((a, b) => a.keys.length - b.keys.length)) {
    if (r.method !== method) continue;
    const m = r.re.exec(path);
    if (m) { match = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) }; break; }
  }
  if (!match) return fail(404, `Route not found: ${method.toUpperCase()} ${path}`);

  const db = getDb();
  let user = null;
  if (match.r.auth) {
    const h = config.headers?.get?.('Authorization') || config.headers?.Authorization || '';
    const id = /^Bearer demo\.(\d+)\./.exec(h)?.[1];
    user = id ? authUser(Number(id)) : null;
    if (!user || !user.is_active) return fail(401, 'Session expired or invalid. Please sign in again.');
  }

  const mutating = method !== 'get';
  const snapshot = mutating ? JSON.stringify(db) : null;
  clearEvents();
  try {
    const out = await match.r.fn({ user, params: match.params, query, body });
    const events = drainEvents();
    if (mutating || events.length) persist(true);
    if (events.length || mutating) publishLocal(events, { dataChanged: mutating || events.length > 0 });
    if (out?.file) {
      return respond(config, 200, out.file.blob, { 'content-disposition': `attachment; filename="${out.file.filename}"`, 'content-type': out.file.blob.type });
    }
    if (out?.status && out?.body) return respond(config, out.status, out.body);
    return respond(config, 200, out);
  } catch (err) {
    const events = drainEvents();
    if (mutating) {
      if (err.commit) { persist(true); publishLocal(events, { dataChanged: true }); } else { Object.keys(db).forEach((k) => delete db[k]); Object.assign(db, JSON.parse(snapshot)); }
    }
    if (err.status) return fail(err.status, err.message, err.code);
    console.error('[demo] handler error', err);
    return fail(500, err.message || 'Something went wrong in demo mode');
  }
}

export { resetDemo };
