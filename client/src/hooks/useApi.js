import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client.js';
import { onLive } from '../live.js';

/**
 * Fetch `url` with `params`; re-fetches when params change.
 * Returns { data, meta, loading, error, reload, setData }.
 */
export function useApi(url, params = {}, { enabled = true, live = true } = {}) {
  const [state, setState] = useState({ data: null, meta: {}, loading: Boolean(enabled), error: null });
  const key = JSON.stringify(params);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!enabled || !url) return;
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await api.get(url, { params: JSON.parse(key) });
      if (id !== seq.current) return;
      const { data, success, ...meta } = res.data;
      setState({ data, meta, loading: false, error: null });
    } catch (err) {
      if (id !== seq.current) return;
      setState((s) => ({ ...s, loading: false, error: errorMessage(err) }));
    }
  }, [url, key, enabled]);

  useEffect(() => { load(); }, [load]);
  // Live updates: quietly re-fetch when data changes anywhere (debounced)
  useEffect(() => {
    if (!live || !enabled || !url) return undefined;
    let t;
    const off = onLive((events, meta) => { if (meta.dataChanged) { clearTimeout(t); t = setTimeout(load, 350); } });
    return () => { off(); clearTimeout(t); };
  }, [load, live, enabled, url]);
  const setData = (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn }));
  return { ...state, reload: load, setData };
}

export function useDebounce(value, delay = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), delay); return () => clearTimeout(t); }, [value, delay]);
  return v;
}
