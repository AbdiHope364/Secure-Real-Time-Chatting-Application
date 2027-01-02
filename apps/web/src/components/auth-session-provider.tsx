'use client';

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { apiFetch } from '../lib/api';

export type UserRole = 'USER' | 'MODERATOR' | 'ADMIN';

export type Session = {
  sessionId: string;
  userId: string;
  username: string;
  role?: UserRole;
  expiresAt: string;
};

type SessionContextValue = {
  session: Session | null;
  loading: boolean;
  refreshSession: () => Promise<Session | null>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);
const publicPaths = new Set([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/cancel-account-deletion',
  '/privacy-policy',
]);

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const sessionCheckStarted = useRef(false);

  const refreshSession = useCallback(async () => {
    sessionCheckStarted.current = true;
    setLoading(true);
    try {
      const response = await apiFetch('/api/auth/session');
      if (!response.ok) {
        setSession(null);
        return null;
      }

      const payload = (await response.json()) as { session?: Session };
      if (!payload.session) {
        setSession(null);
        return null;
      }

      setSession(payload.session);
      return payload.session;
    } catch {
      setSession(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (publicPaths.has(pathname)) {
      setLoading(false);
      return;
    }
    if (sessionCheckStarted.current) return;
    void refreshSession();
  }, [pathname, refreshSession]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setSession(null);
      setLoading(false);
    }
  }, []);

  const value = useMemo(
    () => ({ session, loading, refreshSession, logout }),
    [loading, logout, refreshSession, session],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useAuthSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useAuthSession must be used within AuthSessionProvider');
  return context;
}
