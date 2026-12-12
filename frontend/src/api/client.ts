import axios, { AxiosError } from 'axios';

const TOKEN_KEY = 'codguard.accessToken';
const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();

export function resolveApiBaseUrl(
  configuredUrl: string | undefined,
  production: boolean,
  origin: string
): string {
  const candidate = configuredUrl?.trim();
  if (!candidate) {
    if (!production) return 'http://localhost:5000/api';

    const pageOrigin = new URL(origin);
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(pageOrigin.hostname);
    if (pageOrigin.protocol !== 'https:' && !isLoopback) {
      throw new Error('Production frontend and API must use HTTPS.');
    }
    return '/api';
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate, origin);
  } catch {
    throw new Error('VITE_API_BASE_URL must be a valid URL or path.');
  }

  const pageOrigin = new URL(origin);
  const isLoopbackOrigin = ['localhost', '127.0.0.1', '[::1]'].includes(pageOrigin.hostname);
  if (production && pageOrigin.protocol !== 'https:' && !isLoopbackOrigin) {
    throw new Error('Production frontend and API must use HTTPS.');
  }

  if (
    !['http:', 'https:'].includes(parsedUrl.protocol) ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error('VITE_API_BASE_URL must not contain credentials, query parameters, or fragments.');
  }

  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname);
  if (production && parsedUrl.protocol !== 'https:' && !(isLoopback && isLoopbackOrigin)) {
    throw new Error('VITE_API_BASE_URL must use HTTPS in production.');
  }

  return candidate;
}

export const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(configuredBaseUrl, import.meta.env.PROD, window.location.origin),
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
});

export class ApiError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function getAccessToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function saveAccessToken(token: string): void {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearAccessToken(): void {
  window.localStorage.removeItem(TOKEN_KEY);
}

apiClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const status = error.response?.status;
    const payload = error.response?.data?.error;
    if (status === 401 && getAccessToken()) {
      clearAccessToken();
      window.dispatchEvent(new Event('codguard:unauthorized'));
    }

    const message = payload?.message
      ?? (status ? `Request failed (${status}).` : 'Unable to reach the CODGuard API. Check your connection.');
    return Promise.reject(new ApiError(message, payload?.code ?? 'API_ERROR', status));
  }
);
