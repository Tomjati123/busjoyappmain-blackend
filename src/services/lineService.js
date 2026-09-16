const https = require('https');
const querystring = require('querystring');
const crypto = require('crypto');

// ==========================================
// LINE Login v2.1 Service
// แปลงจาก PHP LineLogin class
// ==========================================
// URL คงที่ของ LINE API (ตรงกับ PHP constants)
const LINE_AUTH_URL    = 'https://access.line.me/oauth2/v2.1/authorize';
const LINE_TOKEN_URL   = 'https://api.line.me/oauth2/v2.1/token';
const LINE_PROFILE_URL = 'https://api.line.me/v2/profile';
const LINE_REVOKE_URL  = 'https://api.line.me/oauth2/v2.1/revoke';
const LINE_VERIFY_URL  = 'https://api.line.me/oauth2/v2.1/verify';
const LINE_PUSH_URL    = 'https://api.line.me/v2/bot/message/push';

const CLIENT_ID     = () => process.env.LINE_CLIENT_ID;
const CLIENT_SECRET = () => process.env.LINE_CLIENT_SECRET;
const REDIRECT_URL  = () => process.env.LINE_REDIRECT_URL;

// Helper: HTTP Request (ไม่ต้องใช้ axios)
function httpRequest(url, options, postData) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const reqOptions = {
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'GET',
      headers: options.headers || {},
    };
    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

// getAuthUrl - เหมือน getLink() ใน PHP
function getAuthUrl(stateOverride) {
  const cid = CLIENT_ID();
  const redirect = REDIRECT_URL();
  if (!cid || !redirect) {
    throw new Error('LINE_CLIENT_ID หรือ LINE_REDIRECT_URL ยังไม่ได้ตั้งค่าใน .env');
  }
  const state = stateOverride || crypto
    .createHash('sha256')
    .update(Date.now().toString() + Math.random().toString())
    .digest('hex');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: cid,
    redirect_uri: redirect,
    scope: 'profile openid email',
    state,
  });
  return { url: `${LINE_AUTH_URL}?${params.toString()}`, state };
}

// getToken - เหมือน token() ใน PHP
async function getToken(code) {
  const cid = CLIENT_ID();
  const csec = CLIENT_SECRET();
  const redirect = REDIRECT_URL();
  if (!cid || !csec || !redirect) {
    throw new Error('LINE credentials ยังไม่ได้ตั้งค่าใน .env');
  }
  const body = querystring.stringify({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirect,
    client_id: cid,
    client_secret: csec,
  });
  const response = await httpRequest(LINE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);
  return JSON.parse(response);
}

// refreshToken - เหมือน refresh() ใน PHP
async function refreshToken(token) {
  const body = querystring.stringify({
    grant_type: 'refresh_token',
    refresh_token: token,
    client_id: CLIENT_ID(),
    client_secret: CLIENT_SECRET(),
  });
  const response = await httpRequest(LINE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);
  return JSON.parse(response);
}

// getProfile - เหมือน profile() ใน PHP
async function getProfile(accessToken) {
  const response = await httpRequest(LINE_PROFILE_URL, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return JSON.parse(response);
}

// parseIdToken - เหมือน profileFormIdToken() ใน PHP
// ถอด payload จาก JWT (id_token) เพื่อดึง name/picture/email
function parseIdToken(tokenData) {
  const result = {
    access_token: tokenData.access_token || null,
    refresh_token: tokenData.refresh_token || null,
    name: '',
    picture: '',
    email: '',
    line_user_id: '',
  };
  if (!tokenData.id_token) return result;
  try {
    const parts = tokenData.id_token.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(
        Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
      );
      if (payload.sub)     result.line_user_id = payload.sub;
      if (payload.name)    result.name         = payload.name;
      if (payload.picture) result.picture      = payload.picture;
      if (payload.email)   result.email        = payload.email;
    }
  } catch (err) {
    console.error('[LINE] parseIdToken error:', err.message);
  }
  return result;
}

// verifyToken - เหมือน verify() ใน PHP
async function verifyToken(accessToken) {
  const url = `${LINE_VERIFY_URL}?access_token=${encodeURIComponent(accessToken)}`;
  const response = await httpRequest(url, { method: 'GET' });
  return JSON.parse(response);
}

// revokeToken - เหมือน revoke() ใน PHP
async function revokeToken(accessToken) {
  const body = querystring.stringify({
    access_token: accessToken,
    client_id: CLIENT_ID(),
    client_secret: CLIENT_SECRET(),
  });
  const response = await httpRequest(LINE_REVOKE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);
  return JSON.parse(response);
}

// ตรวจว่า LINE credentials ถูกตั้งค่าครบหรือไม่
function isConfigured() {
  const cid = CLIENT_ID();
  const csec = CLIENT_SECRET();
  const redirect = REDIRECT_URL();
  return !!(cid && csec && redirect &&
    cid !== 'your_line_channel_id' &&
    csec !== 'your_line_channel_secret');
}

function isMessagingConfigured() {
  return !!(process.env.LINE_CHANNEL_ACCESS_TOKEN &&
    process.env.LINE_CHANNEL_ACCESS_TOKEN !== 'your_channel_access_token');
}

async function pushMessage(to, text) {
  if (!isMessagingConfigured()) {
    return { sent: false, skipped: true, reason: 'LINE_CHANNEL_ACCESS_TOKEN is not configured' };
  }
  const body = JSON.stringify({ to, messages: [{ type: 'text', text }] });
  const response = await httpRequest(LINE_PUSH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);
  let parsed;
  try { parsed = JSON.parse(response); } catch (_) { parsed = {}; }
  if (parsed.message) throw new Error(parsed.message);
  return { sent: true };
}

async function pushImage(to, originalContentUrl, previewImageUrl = originalContentUrl) {
  if (!isMessagingConfigured()) {
    return { sent: false, skipped: true, reason: 'LINE_CHANNEL_ACCESS_TOKEN is not configured' };
  }
  if (!/^https:\/\//i.test(originalContentUrl) || !/^https:\/\//i.test(previewImageUrl)) {
    throw new Error('LINE image URLs must use HTTPS');
  }
  const body = JSON.stringify({
    to,
    messages: [{ type: 'image', originalContentUrl, previewImageUrl }],
  });
  const response = await httpRequest(LINE_PUSH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);
  let parsed;
  try { parsed = JSON.parse(response); } catch (_) { parsed = {}; }
  if (parsed.message) throw new Error(parsed.message);
  return { sent: true };
}

module.exports = {
  getAuthUrl,
  getToken,
  refreshToken,
  getProfile,
  parseIdToken,
  verifyToken,
  revokeToken,
  isConfigured,
  isMessagingConfigured,
  pushMessage,
  pushImage,
};
