import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../api/auth.js';
import { apiErrorMessage } from '../api/client.js';
import { useToast } from './ToastContext.jsx';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { notify } = useToast();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const expireSession = () => {
      if (active) setUser(null);
    };
    window.addEventListener('resolveiq:session-expired', expireSession);
    authApi.currentUser()
      .then((currentUser) => { if (active) setUser(currentUser); })
      .catch((error) => {
        if (error.response?.status !== 401) notify(apiErrorMessage(error), 'error');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      window.removeEventListener('resolveiq:session-expired', expireSession);
    };
  }, [notify]);

  const login = useCallback(async (credentials) => {
    const nextUser = await authApi.login(credentials);
    setUser(nextUser);
    return nextUser;
  }, []);

  const demoLogin = useCallback(async () => {
    const nextUser = await authApi.demoLogin();
    setUser(nextUser);
    return nextUser;
  }, []);

  const register = useCallback(async (details) => {
    const nextUser = await authApi.register(details);
    setUser(nextUser);
    return nextUser;
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, demoLogin, register, logout }), [user, loading, login, demoLogin, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
