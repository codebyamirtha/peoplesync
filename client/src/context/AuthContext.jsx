import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, clearToken, isDemo, API_ORIGIN } from '../api/client.js';
import { startLive, stopLive } from '../live.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    if (!getToken()) { setUser(null); setReady(true); return; }
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.user);
    } catch {
      clearToken();
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('peoplesync:unauthorized', onUnauthorized);
    return () => window.removeEventListener('peoplesync:unauthorized', onUnauthorized);
  }, [refresh]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try { await api.post('/auth/logout'); } catch { /* token may already be invalid */ }
    clearToken();
    setUser(null);
  };

  // Live updates run while someone is signed in
  useEffect(() => {
    if (user) startLive({ demo: isDemo, token: getToken(), apiOrigin: API_ORIGIN });
    else stopLive();
    return undefined;
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => {
    const can = (...codes) => Boolean(user && (user.role === 'admin' || codes.some((c) => user.permissions?.includes(c))));
    return { user, ready, login, logout, refresh, can, isAdmin: user?.role === 'admin' };
  }, [user, ready, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
