import { DEFAULT_TUTOR_MODEL } from '@cissp/shared';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type AuthStatus, type TutorStatus } from '../lib/api';

interface AppContextValue {
  auth: AuthStatus | null;
  tutor: TutorStatus;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  refreshAuth: () => Promise<void>;
  refreshTutor: () => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [tutor, setTutor] = useState<TutorStatus>({
    enabled: false,
    source: 'none',
    keyHint: null,
    model: DEFAULT_TUTOR_MODEL,
    modelSource: 'default',
  });
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('cissp-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('cissp-theme', theme);

    const iconEl = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconEl) {
      iconEl.href = theme === 'light' ? '/icon-light.svg' : '/icon-dark.svg';
    }
    const themeColorEl = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColorEl) {
      themeColorEl.content = theme === 'light' ? '#f8fafc' : '#0f172a';
    }
  }, [theme]);

  const refreshTutor = useCallback(async () => {
    try {
      const t = await api.tutorStatus();
      setTutor(t);
    } catch {
      setTutor({
        enabled: false,
        source: 'none',
        keyHint: null,
        model: DEFAULT_TUTOR_MODEL,
        modelSource: 'default',
      });
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await api.authStatus();
      setAuth(status);
      if (!status.authEnabled || status.authenticated) {
        await refreshTutor();
      }
    } catch {
      setAuth({ authEnabled: true, needsSetup: false, authenticated: false });
    }
  }, [refreshTutor]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const logout = useCallback(async () => {
    await api.authLogout();
    await refreshAuth();
  }, [refreshAuth]);

  return (
    <AppContext.Provider value={{ auth, tutor, theme, toggleTheme, refreshAuth, refreshTutor, logout }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used inside AuthProvider');
  return ctx;
}
