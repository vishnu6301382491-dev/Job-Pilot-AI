import axios from 'axios';
import { getApiOrigin, isStaticPreviewHost } from '../utils/envUtils.js';

const API_URL = getApiOrigin();

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: true,
  timeout: 25000,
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
  if (!err?.response) {
    if (getApiOrigin()) {
      return 'Could not reach the backend API (it may be waking up or offline). Please wait 30–60 seconds and retry.';
    }
    if (err?.code === 'ECONNABORTED') {
      return 'Request timed out waiting for the backend server. Please retry.';
    }
    return err?.message || fallback;
  }
  if (!data || typeof data === 'string') {
    if (isStaticPreviewHost() && (status === 404 || status === 405)) {
      return 'Backend API is not connected yet. Configure your deployed HTTPS backend URL in Server Settings or set VITE_API_URL in GitHub Actions.';
    }
    if (status >= 500) {
      return 'Backend API server is temporarily unavailable or restarting. Please retry in a moment.';
    }
    return err?.message || fallback;
  }
  if (Array.isArray(data.details) && data.details.length > 0) {
    return `${data.error || fallback}: ${data.details.join('; ')}`;
  }
  return data.error || data.message || fallback;
}
