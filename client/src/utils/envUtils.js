const CUSTOM_API_STORAGE_KEY = 'jobpilot_api_url';

export function normalizeApiOrigin(raw) {
  return String(raw || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
}

export function validateCustomApiOrigin(raw) {
  const cleaned = normalizeApiOrigin(raw);
  if (!cleaned) {
    return { valid: false, origin: '', error: 'Please enter your deployed backend URL (e.g. https://jobpilot-ai-api.onrender.com).' };
  }
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { valid: false, origin: '', error: 'Enter a valid HTTPS URL (e.g. https://jobpilot-ai-api.onrender.com).' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, origin: '', error: 'Backend URL must not include embedded credentials.' };
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    return { valid: false, origin: '', error: 'Remote backend URL must use HTTPS.' };
  }
  return { valid: true, origin: parsed.origin, error: '' };
}

export function getSavedCustomApiOrigin() {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(CUSTOM_API_STORAGE_KEY) || '';
    const check = validateCustomApiOrigin(raw);
    return check.valid ? check.origin : '';
  } catch {
    return '';
  }
}

export function saveCustomApiOrigin(raw) {
  const check = validateCustomApiOrigin(raw);
  if (!check.valid) return check;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(CUSTOM_API_STORAGE_KEY, check.origin);
  }
  return check;
}

export function clearCustomApiOrigin() {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(CUSTOM_API_STORAGE_KEY);
  }
}

export function getEnvApiOrigin() {
  return normalizeApiOrigin(import.meta.env.VITE_API_URL || '');
}

export function getApiOrigin() {
  return getEnvApiOrigin() || getSavedCustomApiOrigin();
}

export function isStaticPreviewHost() {
  if (typeof window === 'undefined') return false;
  return !getApiOrigin() && window.location.hostname.endsWith('github.io');
}
