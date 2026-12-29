export const LOCAL_APP_ORIGIN = 'http://localhost:5173';
export const LOCAL_LOGIN_URL = `${LOCAL_APP_ORIGIN}/login`;
export const LOCAL_REGISTER_URL = `${LOCAL_APP_ORIGIN}/register`;
export const LOCAL_FORGOT_PASSWORD_URL = `${LOCAL_APP_ORIGIN}/forgot-password`;

export function isStaticPreviewHost() {
  if (typeof window === 'undefined') return false;
  const hasApiBase = Boolean((import.meta.env.VITE_API_URL || '').trim());
  return !hasApiBase && window.location.hostname.endsWith('github.io');
}
