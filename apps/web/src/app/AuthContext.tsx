import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { ApplicationSummary, UserSummary } from '@version-platform/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

interface Session {
  user: UserSummary;
  applications: ApplicationSummary[];
}
interface AuthValue {
  session: Session | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    try {
      setSession(await api<Session>('/auth/session'));
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    const clear = () => {
      queryClient.clear();
      setSession(null);
      setLoading(false);
    };
    window.addEventListener('version-platform:unauthenticated', clear);
    return () => window.removeEventListener('version-platform:unauthenticated', clear);
  }, [queryClient]);
  const value = useMemo<AuthValue>(
    () => ({
      session,
      loading,
      refresh,
      login: async (username, password) => {
        await api('/auth/login', { method: 'POST', body: { username, password } });
        await refresh();
      },
      logout: async () => {
        await api('/auth/logout', { method: 'POST', body: '{}' });
        queryClient.clear();
        setSession(null);
      },
    }),
    [session, loading, queryClient],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
