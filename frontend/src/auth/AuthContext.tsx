import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, clearAccessToken, getAccessToken, saveAccessToken } from '../api/client';
import { getCurrentUser, login as loginRequest, loginDemo, register as registerRequest } from '../api/auth';
import type { LoginPayload, RegisterPayload } from '../api/auth';
import type { Store, User } from '../types/api';

interface AuthContextValue {
  user: User | null;
  store: Store | null;
  loading: boolean;
  sessionError: string | null;
  login: (payload: LoginPayload) => Promise<void>;
  loginDemo: () => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => void;
  retrySession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [loading, setLoading] = useState(Boolean(getAccessToken()));
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionAttempt, setSessionAttempt] = useState(0);

  const logout = useCallback(() => {
    clearAccessToken();
    setUser(null);
    setStore(null);
    setSessionError(null);
  }, []);

  const retrySession = useCallback(() => {
    setSessionAttempt((attempt) => attempt + 1);
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setStore(null);
      setSessionError(null);
    };
    window.addEventListener('codguard:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('codguard:unauthorized', handleUnauthorized);
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      setLoading(false);
      setSessionError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setSessionError(null);
    getCurrentUser()
      .then(({ user: currentUser, store: currentStore }) => {
        if (active) {
          setUser(currentUser);
          setStore(currentStore);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setUser(null);
          setStore(null);
          if (error instanceof ApiError && error.status === 401) {
            logout();
          } else {
            setSessionError('Unable to verify your session. Check your connection and try again.');
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [logout, sessionAttempt]);

  const establishSession = useCallback((result: { token: string; user: User; store: Store | null }) => {
    saveAccessToken(result.token);
    setUser(result.user);
    setStore(result.store);
  }, []);

  const login = useCallback(async (payload: LoginPayload) => {
    establishSession(await loginRequest(payload));
  }, [establishSession]);

  const register = useCallback(async (payload: RegisterPayload) => {
    establishSession(await registerRequest(payload));
  }, [establishSession]);

  const exploreDemo = useCallback(async () => {
    establishSession(await loginDemo());
  }, [establishSession]);

  const value = useMemo(
    () => ({ user, store, loading, sessionError, login, loginDemo: exploreDemo, register, logout, retrySession }),
    [user, store, loading, sessionError, login, exploreDemo, register, logout, retrySession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    return {
      user: null,
      store: null,
      loading: false,
      sessionError: null,
      login: async () => {},
      loginDemo: async () => {},
      register: async () => {},
      logout: () => {},
      retrySession: () => {},
    };
  }
  return value;
}
