import axios from 'axios';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

const ACCESS_KEY = 'brv_access_token';
const REFRESH_KEY = 'brv_refresh_token';

export function getStoredTokens() {
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearStoredTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

api.interceptors.request.use((config) => {
  const { accessToken } = getStoredTokens();
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

let refreshing: Promise<string | null> | null = null;

api.interceptors.response.use(
  (res) => {
    const ct = String(res.headers?.['content-type'] ?? '');
    if (ct.includes('text/html') && typeof res.data === 'string' && res.data.trim().startsWith('<!doctype html')) {
      return Promise.reject(new Error('API backend is not connected yet.'));
    }
    return res;
  },
  async (err) => {
    const original = err.config;
    if (err.response?.status === 401 && !original?._retry && !original?.url?.includes('/auth/')) {
      original._retry = true;
      const { refreshToken } = getStoredTokens();
      if (!refreshToken) return Promise.reject(err);

      refreshing =
        refreshing ??
        axios
          .post(`${API_BASE_URL}/auth/refresh`, { refreshToken })
          .then((r) => {
            const data = r.data?.data;
            if (data?.accessToken && data?.refreshToken) {
              setStoredTokens(data.accessToken, data.refreshToken);
              return data.accessToken as string;
            }
            return null;
          })
          .catch(() => {
            clearStoredTokens();
            return null;
          })
          .finally(() => {
            refreshing = null;
          });

      const nextToken = await refreshing;
      if (nextToken) {
        original.headers.Authorization = `Bearer ${nextToken}`;
        return api(original);
      }
    }
    return Promise.reject(err);
  },
);

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    return err.response?.data?.error?.message || err.message || 'Request failed';
  }
  return err instanceof Error ? err.message : 'Unexpected error';
}
