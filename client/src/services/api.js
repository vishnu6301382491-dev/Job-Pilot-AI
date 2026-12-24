import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || '';

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('jobpilot_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err?.response?.status === 401) {
      const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
      const rawPath = window.location.pathname;
      const currentPath = base && rawPath.startsWith(base) ? rawPath.slice(base.length) || '/' : rawPath;
      if (!['/login', '/register', '/forgot-password', '/reset-password', '/'].includes(currentPath)) {
        localStorage.removeItem('jobpilot_token');
      }
    }
    return Promise.reject(err);
  }
);

export function getApiErrorMessage(err, fallback = 'Request failed') {
  const status = err?.response?.status;
  const data = err?.response?.data;
  if (!data || typeof data === 'string') {
    if (status >= 500) {
      return 'Backend API server is temporarily unavailable or restarting (port 5001). Please retry in a moment.';
    }
    return err?.message || fallback;
  }
  if (Array.isArray(data.details) && data.details.length > 0) {
    return `${data.error || fallback}: ${data.details.join('; ')}`;
  }
  return data.error || data.message || fallback;
}
