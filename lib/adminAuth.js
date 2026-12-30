'use strict';

/**
 * Minimal staff authentication.
 *
 * One shared admin password (env ADMIN_PASSWORD) exchanged for an HMAC-signed,
 * HttpOnly cookie. Enough for a demo or a single-workstation front desk; for a
 * real PHI deployment put this behind real accounts + MFA and an audit log.
 */

const crypto = require('node:crypto');

const PASSWORD = process.env.ADMIN_PASSWORD || 'cedarridge';
const SESSION_HOURS = 8;
const COOKIE = 'crm_admin';

const SECRET =
  process.env.ADMIN_SECRET ||
  crypto.createHash('sha256').update(`crm-admin:${PASSWORD}`).digest('hex');

function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('base64url');
}

function issue(res) {
  const payload = Buffer.from(
    JSON.stringify({ sub: 'admin', exp: Date.now() + SESSION_HOURS * 3600 * 1000 })
  ).toString('base64url');
  const token = `${payload}.${sign(payload)}`;
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_HOURS * 3600 * 1000,
    path: '/'
  });
}

function clear(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function parseCookies(header = '') {
  return String(header)
    .split(';')
    .reduce((out, pair) => {
      const idx = pair.indexOf('=');
      if (idx > -1) out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
      return out;
    }, {});
}

function decode(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const expected = sign(payload);
  const a = Buffer.from(mac || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function checkPassword(value) {
  const given = Buffer.from(String(value == null ? '' : value));
  const want = Buffer.from(PASSWORD);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

function requireAdmin(req, res, next) {
  const session = decode(req);
  if (!session) {
    if (req.path.startsWith('/api/') || req.is('application/json')) {
      return res.status(401).json({ ok: false, message: 'Sign in required.' });
    }
    const next = encodeURIComponent(req.originalUrl || '/admin');
    return res.redirect(303, `/admin/login?next=${next}`);
  }
  req.admin = session;
  res.locals.adminAuthed = true;
  next();
}

module.exports = { issue, clear, decode, checkPassword, requireAdmin, COOKIE, SESSION_HOURS };
