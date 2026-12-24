import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { RevokedToken } from '../models/RevokedToken.js';

export function signJwt(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      jti: crypto.randomUUID(),
      purpose: 'auth',
      email: user.email,
      isDemo: Boolean(user.isDemo),
      role: user.role,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

export function signSseTicket(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      jti: crypto.randomUUID(),
      purpose: 'sse_stream',
    },
    env.JWT_SECRET,
    { expiresIn: '60s' }
  );
}

export function extractRequestAuthToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies.jobpilot_token) {
    return req.cookies.jobpilot_token;
  }
  return '';
}

export async function requireAuth(req, res, next) {
  try {
    const isSseStream = req.path.endsWith('/stream');
    let token = '';
    let fromTicket = false;

    if (isSseStream && req.query && req.query.ticket) {
      token = String(req.query.ticket);
      fromTicket = true;
    } else {
      token = extractRequestAuthToken(req);
    }

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const decoded = jwt.verify(token, env.JWT_SECRET);

    if (fromTicket) {
      if (decoded.purpose !== 'sse_stream') {
        return res.status(401).json({ error: 'Invalid SSE stream ticket' });
      }
    } else if (decoded.purpose === 'sse_stream' && !isSseStream) {
      return res.status(401).json({ error: 'SSE stream ticket cannot be used for API calls' });
    }

    if (decoded.jti) {
      const isRevoked = await RevokedToken.exists({ jti: decoded.jti });
      if (isRevoked) {
        return res.status(401).json({ error: 'Authentication token has been revoked' });
      }
    }

    const user = await User.findById(decoded.sub);
    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }

    req.user = user;
    req.userId = user._id;
    req.authTokenPayload = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}
