import net from 'net';
import rateLimit from 'express-rate-limit';

export function isLoopbackRequest(req) {
  const rawIp = String(req?.ip || req?.socket?.remoteAddress || '')
    .trim()
    .toLowerCase();
  if (!rawIp) return false;
  if (rawIp === '::1' || rawIp === '0:0:0:0:0:0:0:1') return true;
  const ipv4Candidate = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  return net.isIPv4(ipv4Candidate) && ipv4Candidate.startsWith('127.');
}

export function shouldSkipRateLimit(req) {
  if (process.env.NODE_ENV === 'test') return true;
  if (process.env.NODE_ENV === 'production') return false;
  return isLoopbackRequest(req);
}

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => (process.env.NODE_ENV === 'production' ? 600 : 3000),
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  message: { error: 'Too many requests, please try again later.' },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  message: { error: 'Too many authentication attempts, please try again later.' },
});
