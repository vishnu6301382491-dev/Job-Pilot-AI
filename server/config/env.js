import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(rootDir, '.env') });

const DEV_JWT_PLACEHOLDERS = new Set([
  'jobpilot-dev-secret-change-in-production-32chars',
  'change-this-to-a-long-random-secret-at-least-32-chars',
  'jobpilot-local-dev-jwt-secret-key-2026-secure',
]);

const DEV_ENCRYPTION_KEY_PLACEHOLDERS = new Set([
  '8f4e2d9c7b1a6f3e5d0c4b8a2f7e9d1c3b5a7f9e1d3c5b7a9f1e3d5c7b9a1f3e',
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
]);

export function validateProductionSecrets(envSource = process.env) {
  if (envSource.NODE_ENV !== 'production') return true;

  const jwtSecret = String(envSource.JWT_SECRET || '').trim();
  if (!jwtSecret || DEV_JWT_PLACEHOLDERS.has(jwtSecret) || jwtSecret.length < 32) {
    throw new Error(
      'Production security error: JWT_SECRET must be set to a unique random secret (at least 32 characters) and must not match a dev placeholder.'
    );
  }

  const encKey = String(envSource.TOKEN_ENCRYPTION_KEY || '').trim();
  if (!encKey || DEV_ENCRYPTION_KEY_PLACEHOLDERS.has(encKey) || encKey.length < 32) {
    throw new Error(
      'Production security error: TOKEN_ENCRYPTION_KEY must be set to a unique random key (at least 32 characters / 64 hex chars) and must not match a dev placeholder.'
    );
  }

  return true;
}

validateProductionSecrets(process.env);

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 5001),
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/jobpilot_ai',
  JWT_SECRET: process.env.JWT_SECRET || 'jobpilot-dev-secret-change-in-production-32chars',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  TOKEN_ENCRYPTION_KEY:
    process.env.TOKEN_ENCRYPTION_KEY ||
    '8f4e2d9c7b1a6f3e5d0c4b8a2f7e9d1c3b5a7f9e1d3c5b7a9f1e3d5c7b9a1f3e',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  API_BASE_URL: process.env.API_BASE_URL || 'http://localhost:5001',
  AI_PROVIDER: (process.env.AI_PROVIDER || 'demo').toLowerCase(),
  AI_API_KEY: process.env.AI_API_KEY || '',
  AI_MODEL: process.env.AI_MODEL || '',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_REDIRECT_URI:
    process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5001/api/integrations/email/callback',
  EMAIL_NOTIFICATION_CONFIG: process.env.EMAIL_NOTIFICATION_CONFIG || '',
  APPLICATION_WORKER_ENABLED: process.env.APPLICATION_WORKER_ENABLED !== 'false',
  WORKER_POLL_INTERVAL_MS: Number(process.env.WORKER_POLL_INTERVAL_MS || 2500),
  WORKER_MAX_CONCURRENCY: Number(process.env.WORKER_MAX_CONCURRENCY || 2),
  PLAYWRIGHT_HEADLESS: process.env.PLAYWRIGHT_HEADLESS !== 'false',
  WARM_BROWSER_ON_START:
    process.env.WARM_BROWSER_ON_START === 'true'
      ? true
      : process.env.WARM_BROWSER_ON_START === 'false'
        ? false
        : process.env.NODE_ENV !== 'production',
  COOKIE_SAME_SITE: ['lax', 'none', 'strict'].includes(
    String(process.env.COOKIE_SAME_SITE || '').trim().toLowerCase()
  )
    ? String(process.env.COOKIE_SAME_SITE).trim().toLowerCase()
    : '',
  AUTOMATION_MIN_DELAY_MS: Number(process.env.AUTOMATION_MIN_DELAY_MS || 1200),
  AUTOMATION_MAX_DELAY_MS: Number(process.env.AUTOMATION_MAX_DELAY_MS || 3500),
  AUTOMATION_MAX_PER_HOUR: Number(process.env.AUTOMATION_MAX_PER_HOUR || 10),
  AUTOMATION_REVIEW_BEFORE_SUBMIT: process.env.AUTOMATION_REVIEW_BEFORE_SUBMIT === 'true',
  DEMO_MODE: process.env.DEMO_MODE !== 'false',
  ROOT_DIR: rootDir,
  UPLOAD_DIR: path.join(rootDir, 'server', 'uploads'),
};
