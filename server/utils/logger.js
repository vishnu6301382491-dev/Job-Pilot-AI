const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'encryptedTokens',
  'secret',
  'apiKey',
  'authorization',
  'cookie',
  'resetPasswordToken',
]);

export function redactSensitive(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k) || k.toLowerCase().includes('token') || k.toLowerCase().includes('secret')) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitive(v);
      }
    }
    return out;
  }
  return value;
}

export const logger = {
  info(msg, meta) {
    if (process.env.NODE_ENV === 'test') return;
    if (meta !== undefined) {
      console.log(`[INFO] ${new Date().toISOString()} ${msg}`, redactSensitive(meta));
    } else {
      console.log(`[INFO] ${new Date().toISOString()} ${msg}`);
    }
  },
  warn(msg, meta) {
    if (process.env.NODE_ENV === 'test') return;
    if (meta !== undefined) {
      console.warn(`[WARN] ${new Date().toISOString()} ${msg}`, redactSensitive(meta));
    } else {
      console.warn(`[WARN] ${new Date().toISOString()} ${msg}`);
    }
  },
  error(msg, meta) {
    if (meta !== undefined) {
      console.error(`[ERROR] ${new Date().toISOString()} ${msg}`, redactSensitive(meta));
    } else {
      console.error(`[ERROR] ${new Date().toISOString()} ${msg}`);
    }
  },
};
