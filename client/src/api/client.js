import axios from 'axios';

// API address: live/config.js (editable without rebuilding) → VITE_API_URL → same origin
const runtimeUrl = typeof window !== 'undefined' ? window.PEOPLESYNC_CONFIG?.apiUrl : '';
export const API_ORIGIN = (runtimeUrl || import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const baseURL = `${API_ORIGIN}/api`;
export const TOKEN_KEY = 'peoplesync.token';

export const api = axios.create({ baseURL, timeout: 30000 });

/**
 * DEMO MODE (live/config.js → demo: true): the whole backend runs inside the
 * browser and data is saved in localStorage. No Node.js or MySQL needed.
 */
const cfgDemo = typeof window !== 'undefined' ? window.PEOPLESYNC_CONFIG?.demo : undefined;
export const isDemo = typeof cfgDemo === 'boolean' ? cfgDemo : import.meta.env.VITE_DEMO === 'true';
if (isDemo) {
  api.defaults.adapter = async (config) => (await import('../demo/adapter.js')).default(config);
}
export async function resetDemoData() {
  const { resetDemo } = await import('../demo/store.js');
  resetDemo();
  clearToken();
}

/**
 * Where the sign-in token lives. Demo mode keeps it per browser tab (sessionStorage),
 * so you can sign in as HR in one tab and as an employee in another to see live updates.
 */
const tokenStorage = () => (isDemo ? window.sessionStorage : window.localStorage);
export function getToken() { try { return tokenStorage().getItem(TOKEN_KEY); } catch { return null; } }
export function setToken(t) { try { tokenStorage().setItem(TOKEN_KEY, t); } catch { /* storage blocked */ } }
export function clearToken() { try { tokenStorage().removeItem(TOKEN_KEY); } catch { /* storage blocked */ } }

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login')) {
      clearToken();
      window.dispatchEvent(new Event('peoplesync:unauthorized'));
    }
    return Promise.reject(err);
  },
);

/** Human-readable error message from an axios error. */
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ECONNABORTED') return 'The server took too long to respond.';
  if (err?.message === 'Network Error') return 'Cannot reach the server. Check your connection.';
  return fallback;
}

/** Field errors map from a 400 validation response. */
export function fieldErrors(err) {
  const list = err?.response?.data?.errors || [];
  return Object.fromEntries(list.map((e) => [e.field, e.message]));
}

/** Download a file (CSV/XLSX) from an authenticated endpoint. */
export async function downloadFile(url, params, fallbackName) {
  const res = await api.get(url, { params, responseType: 'blob' });
  const cd = res.headers['content-disposition'] || '';
  const name = /filename="?([^"]+)"?/.exec(cd)?.[1] || fallbackName;
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
