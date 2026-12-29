export const LOCAL_LOGIN_URL = 'http://localhost:5173/login';

export function isStaticPreviewHost() {
  if (typeof window === 'undefined') return false;
  const hasApiBase = Boolean((import.meta.env.VITE_API_URL || '').trim());
  return !hasApiBase && window.location.hostname.endsWith('github.io');
}
