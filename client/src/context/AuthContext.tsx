import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, onUnauthorized, setToken } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import type { Session, User } from '../lib/types';

interface AuthState {
  user: User | null;
  /** True until the stored session has been verified with the API. */
  initializing: boolean;
  signIn: (session: Session) => void;
  signOut: () => Promise<void>;
  updateUser: (u: User) => void;
  sessionExpired: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [initializing, setInitializing] = useState(() => Boolean(getToken()));
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    if (!getToken()) return;
    let cancelled = false;
    api
      .get<{ user: User }>('/auth/me')
      .then((r) => !cancelled && setUser(r.user))
      .catch(() => {
        if (!cancelled) {
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => !cancelled && setInitializing(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // A 401 on any request (expired/revoked token) ends the session everywhere.
  useEffect(
    () =>
      onUnauthorized(() => {
        setToken(null);
        setUser(null);
        setSessionExpired(true);
        queryClient.clear();
      }),
    [],
  );

  const signIn = useCallback((s: Session) => {
    setToken(s.token);
    setSessionExpired(false);
    queryClient.clear();
    setUser(s.user);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout'); // FR-1.6 — server-side revocation
    } catch {
      /* token may already be invalid; still clear locally */
    }
    setToken(null);
    setUser(null);
    queryClient.clear();
  }, []);

  const value = useMemo(() => ({ user, initializing, signIn, signOut, updateUser: setUser, sessionExpired }), [user, initializing, signIn, signOut, sessionExpired]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useUser(): User {
  const { user } = useAuth();
  if (!user) throw new Error('useUser requires an authenticated route');
  return user;
}
