'use client';

import type { AuthUser, LoginInput, LoginResponse } from '@school/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, onSessionChange, refreshSession, setAccessToken } from './api';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: Status;
  user: AuthUser | null;
  login: (input: LoginInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** Marks the session as ended locally (e.g. after a password change). */
  clear: () => void;
  can: (...permissions: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  const apply = useCallback(
    (session: LoginResponse | null) => {
      setAccessToken(session?.accessToken ?? null);
      setUser(session?.user ?? null);
      setStatus(session ? 'authenticated' : 'anonymous');
      if (!session) queryClient.clear();
    },
    [queryClient],
  );

  useEffect(() => {
    onSessionChange(apply);
    void refreshSession().then(apply);
  }, [apply]);

  // Renew the access token shortly before it expires so users are not interrupted.
  useEffect(() => {
    if (status !== 'authenticated') return;
    const timer = setInterval(() => void refreshSession().then(apply), 12 * 60 * 1000);
    return () => clearInterval(timer);
  }, [status, apply]);

  const login = useCallback(
    async (input: LoginInput) => {
      const session = await api<LoginResponse>('/auth/login', { method: 'POST', body: input, noRetry: true });
      apply(session);
      return session.user;
    },
    [apply],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', noRetry: true });
    } finally {
      apply(null);
    }
  }, [apply]);

  const can = useCallback(
    (...permissions: string[]) => {
      if (!user) return false;
      if (user.isSuperAdmin) return true;
      return permissions.every((p) => user.permissions.includes(p));
    },
    [user],
  );

  const value = useMemo(
    () => ({ status, user, login, logout, clear: () => apply(null), can }),
    [status, user, login, logout, apply, can],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
