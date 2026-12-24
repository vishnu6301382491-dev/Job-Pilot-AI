import { env } from '../../config/env.js';
import { Integration } from '../../models/Integration.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { parseLinkedInJobAlertEmail } from './linkedinAlertParser.js';

const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export function isGmailOAuthConfigured() {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function buildGmailOAuthUrl(state) {
  if (!isGmailOAuthConfigured()) {
    return null;
  }
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: GMAIL_READONLY_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state: String(state || ''),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGmailCodeForTokens(code) {
  if (!isGmailOAuthConfigured()) {
    throw new Error('Google OAuth client credentials are not configured on the server');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail OAuth token exchange failed: ${errText}`);
  }
  return res.json();
}

export async function refreshGmailAccessToken(refreshToken) {
  if (!isGmailOAuthConfigured()) {
    throw new Error('Google OAuth client credentials are not configured on the server');
  }
  if (!refreshToken) {
    throw new Error('No Gmail refresh_token available. Please reconnect Gmail OAuth.');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail OAuth token refresh failed: ${errText}`);
  }
  return res.json();
}

export async function saveGmailIntegrationTokens(userId, tokens, accountEmail = '') {
  const encrypted = encryptSecret(tokens);
  const expiresAt = tokens.expires_in ? new Date(Date.now() + Number(tokens.expires_in) * 1000) : null;
  return Integration.findOneAndUpdate(
    { userId, provider: 'gmail_oauth' },
    {
      $set: {
        displayName: 'Gmail OAuth (Read-Only Job Alerts)',
        status: 'Connected',
        encryptedTokens: encrypted,
        tokenExpiresAt: expiresAt,
        scopes: [GMAIL_READONLY_SCOPE],
        ...(accountEmail ? { accountEmail } : {}),
        lastSyncError: '',
      },
    },
    { upsert: true, new: true }
  );
}

async function getValidGmailAccessToken(userId, integration, forceRefresh = false) {
  const tokenJson = decryptSecret(integration.encryptedTokens);
  const tokens = JSON.parse(tokenJson || '{}');
  const expiresAtMs = integration.tokenExpiresAt ? new Date(integration.tokenExpiresAt).getTime() : 0;
  const isExpiredOrExpiring = expiresAtMs > 0 && Date.now() >= expiresAtMs - 60000;

  if (forceRefresh || isExpiredOrExpiring || (!tokens.access_token && tokens.refresh_token)) {
    if (!tokens.refresh_token) {
      integration.status = 'Authorization Required';
      integration.lastSyncError = 'Gmail access token expired and no refresh token is available.';
      await integration.save();
      throw new Error('Gmail access token expired. Please reconnect Gmail OAuth.');
    }

    try {
      const refreshed = await refreshGmailAccessToken(tokens.refresh_token);
      const mergedTokens = {
        ...tokens,
        ...refreshed,
        refresh_token: refreshed.refresh_token || tokens.refresh_token,
      };
      await saveGmailIntegrationTokens(userId, mergedTokens, integration.accountEmail);
      return mergedTokens.access_token;
    } catch (err) {
      integration.status = 'Authorization Required';
      integration.lastSyncError = err.message;
      await integration.save();
      throw err;
    }
  }

  if (!tokens.access_token) {
    throw new Error('Missing Gmail access token. Please reconnect Gmail OAuth.');
  }
  return tokens.access_token;
}

export async function fetchLinkedInAlertsFromGmail(userId) {
  const integration = await Integration.findOne({ userId, provider: 'gmail_oauth' }).select(
    '+encryptedTokens'
  );
  if (!integration || integration.status !== 'Connected' || !integration.encryptedTokens) {
    throw new Error('Gmail OAuth is not connected. Authorization required.');
  }

  let accessToken = await getValidGmailAccessToken(userId, integration, false);

  // Strictly query ONLY job-alert emails (least-access behavior)
  const q = encodeURIComponent('from:jobalerts-noreply@linkedin.com OR subject:"LinkedIn Job Alert"');
  let listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=10`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    }
  );

  if (listRes.status === 401) {
    accessToken = await getValidGmailAccessToken(userId, integration, true);
    listRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=10`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      }
    );
  }

  if (!listRes.ok) {
    throw new Error(`Gmail API error (${listRes.status})`);
  }
  const listData = await listRes.json();
  const messages = listData.messages || [];
  const extractedJobs = [];

  for (const msg of messages) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!msgRes.ok) continue;
    const msgData = await msgRes.json();
    const headers = msgData.payload?.headers || [];
    const subject = headers.find((h) => h.name.toLowerCase() === 'subject')?.value || 'LinkedIn Job Alert';
    const dateStr = headers.find((h) => h.name.toLowerCase() === 'date')?.value || null;
    const bodyData = extractBodyFromGmailPayload(msgData.payload);
    const jobs = parseLinkedInJobAlertEmail({
      subject,
      body: bodyData.text,
      html: bodyData.html,
      receivedAt: dateStr,
    });
    extractedJobs.push(...jobs);
  }

  return extractedJobs;
}

function extractBodyFromGmailPayload(payload) {
  if (!payload) return { text: '', html: '' };
  let text = '';
  let html = '';

  const walk = (part) => {
    if (!part) return;
    if (part.body?.data) {
      const decoded = Buffer.from(part.body.data, 'base64url').toString('utf8');
      if (part.mimeType === 'text/plain') text += `\n${decoded}`;
      if (part.mimeType === 'text/html') html += `\n${decoded}`;
    }
    if (Array.isArray(part.parts)) {
      part.parts.forEach(walk);
    }
  };

  walk(payload);
  return { text: text.trim(), html: html.trim() };
}
