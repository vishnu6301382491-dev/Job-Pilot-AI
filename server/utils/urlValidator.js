import dns from 'dns/promises';
import net from 'net';
import { AppError } from '../middleware/errorHandler.js';

function normalizeHost(hostname) {
  let h = String(hostname || '').trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) {
    h = h.slice(1, -1);
  }
  const zoneIdx = h.indexOf('%');
  if (zoneIdx !== -1) {
    h = h.slice(0, zoneIdx);
  }
  return h;
}

function parseIpv4Octets(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

export function isLoopbackAddress(hostOrIp) {
  const h = normalizeHost(hostOrIp);
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '::1') return true;
  if (h.startsWith('::ffff:')) {
    const tail = h.slice(7);
    if (net.isIPv4(tail)) return isLoopbackAddress(tail);
    if (tail === '7f00:1' || tail.startsWith('7f')) return true;
  }
  const octets = parseIpv4Octets(h);
  if (octets && octets[0] === 127) return true;
  return false;
}

export function isPrivateOrBlockedIp(ip) {
  const h = normalizeHost(ip);
  if (!h) return true;

  if (net.isIPv4(h)) {
    const o = parseIpv4Octets(h);
    if (!o) return true;
    const [a, b] = o;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(h)) {
    if (h === '::' || h === '::1') return true;
    if (h.startsWith('::ffff:')) {
      const mapped = h.slice(7);
      if (net.isIPv4(mapped)) {
        return isPrivateOrBlockedIp(mapped);
      }
      // Handle hex IPv4-mapped form e.g. ::ffff:a9fe:a9fe or ::ffff:c0a8:0101
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrBlockedIp(ipv4);
        }
      }
    }
    const firstWord = parseInt(h.split(':')[0] || '0', 16);
    if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstWord & 0xff00) === 0xff00) return true; // multicast
    return false;
  }

  return false;
}

function shouldAllowLoopback(options = {}) {
  if (typeof options.allowLoopback === 'boolean') return options.allowLoopback;
  return (options.nodeEnv || process.env.NODE_ENV || 'development') !== 'production';
}

export function validateExternalUrlSync(rawUrl, options = {}) {
  const str = String(rawUrl || '').trim();
  if (!str) {
    throw new AppError('External URL is required', 400);
  }

  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new AppError('Invalid URL format; must be http:// or https://', 400);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('URL protocol must be http:// or https://', 400);
  }

  const host = normalizeHost(parsed.hostname);
  if (!host) {
    throw new AppError('URL must include a valid hostname', 400);
  }

  const allowLoopback = shouldAllowLoopback(options);

  if (
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    throw new AppError('Blocked internal/metadata hostname in external URL', 400);
  }

  if (isLoopbackAddress(host)) {
    if (!allowLoopback) {
      throw new AppError('Loopback addresses are not permitted in production', 400);
    }
    return parsed.href;
  }

  if (net.isIP(host) && isPrivateOrBlockedIp(host)) {
    throw new AppError('Private, link-local, or metadata IP addresses are not permitted', 400);
  }

  return parsed.href;
}

export async function assertSafeExternalUrl(rawUrl, options = {}) {
  const safeHref = validateExternalUrlSync(rawUrl, options);
  const parsed = new URL(safeHref);
  const host = normalizeHost(parsed.hostname);
  const allowLoopback = shouldAllowLoopback(options);

  if (isLoopbackAddress(host)) {
    return safeHref;
  }

  if (!net.isIP(host) && options.resolveDns !== false) {
    try {
      const records = await dns.lookup(host, { all: true });
      for (const rec of records) {
        if (isLoopbackAddress(rec.address)) {
          if (!allowLoopback) {
            throw new AppError('URL resolved to a blocked loopback address', 400);
          }
          continue;
        }
        if (isPrivateOrBlockedIp(rec.address)) {
          throw new AppError('URL resolved to a blocked private or metadata IP address', 400);
        }
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Ignore NXDOMAIN/offline DNS errors here so fetch() handles unreachable domains or test mocks naturally
    }
  }

  return safeHref;
}

export async function safeFetch(rawUrl, fetchOptions = {}, validatorOptions = {}) {
  const maxRedirects = Number(validatorOptions.maxRedirects ?? 3);
  let currentUrl = await assertSafeExternalUrl(rawUrl, validatorOptions);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, {
      ...fetchOptions,
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      if (hop === maxRedirects) {
        throw new AppError('Too many HTTP redirects on external request', 400);
      }
      const nextRaw = new URL(location, currentUrl).href;
      currentUrl = await assertSafeExternalUrl(nextRaw, validatorOptions);
      continue;
    }

    return res;
  }

  throw new AppError('Too many HTTP redirects on external request', 400);
}
