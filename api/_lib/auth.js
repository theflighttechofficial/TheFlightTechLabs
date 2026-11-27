// Admin sign-in: one password (ADMIN_PASSWORD), a signed session cookie,
// and same-origin checks on every request that changes something.
const crypto = require('crypto');
const { HttpError } = require('./http');

const SESSION_HOURS = 8;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

const isLocal = () => process.env.LOCAL_CONTENT_DIR !== undefined;
// __Host- cookies must be Secure, which plain http://localhost cannot satisfy in every browser.
const cookieName = () => (isLocal() ? 'ftl_admin' : '__Host-ftl_admin');

function config() {
  const password = process.env.ADMIN_PASSWORD || '';
  const secret = process.env.SESSION_SECRET || '';
  // Fail closed: without both settings nobody can sign in.
  if (password.length < 12) throw new HttpError(503, 'Admin sign-in is not set up. Set ADMIN_PASSWORD (12 characters or more) in Vercel.');
  if (secret.length < 32) throw new HttpError(503, 'Admin sign-in is not set up. Set SESSION_SECRET (32 characters or more) in Vercel.');
  return { password, secret };
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hmac = (secret, data) => b64url(crypto.createHmac('sha256', secret).update(data).digest());

function safeEqual(a, b) {
  // hash first so the comparison takes the same time whatever the lengths
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function sessionCookie(value, maxAge) {
  const parts = [cookieName() + '=' + value, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=' + maxAge];
  if (!isLocal()) parts.push('Secure');
  return parts.join('; ');
}

function createSession() {
  const { secret } = config();
  const payload = b64url(JSON.stringify({ exp: Date.now() + SESSION_HOURS * 3600e3, n: b64url(crypto.randomBytes(9)) }));
  return sessionCookie(payload + '.' + hmac(secret, payload), SESSION_HOURS * 3600);
}

const clearSession = () => sessionCookie('', 0);

function readSession(req) {
  const { secret } = config();
  const raw = parseCookies(req)[cookieName()];
  if (!raw || raw.indexOf('.') < 0) return null;
  const [payload, sig] = raw.split('.');
  if (!safeEqual(sig, hmac(secret, payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
    return data.exp > Date.now() ? data : null;
  } catch (e) {
    return null;
  }
}

// Blocks cross-site requests. SameSite=Strict already keeps the cookie off them;
// this is a second lock that does not depend on the browser.
function requireSameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!origin || !host) throw new HttpError(403, 'Missing Origin header.');
  let o;
  try { o = new URL(origin); } catch (e) { throw new HttpError(403, 'Bad Origin header.'); }
  if (o.host !== host) throw new HttpError(403, 'Cross-site request blocked.');
  if (req.headers['x-ftl-admin'] !== '1') throw new HttpError(403, 'Missing admin header.');
}

function requireAdmin(req) {
  if (!readSession(req)) throw new HttpError(401, 'Your session has ended. Sign in again.');
  if (req.method !== 'GET') requireSameOrigin(req);
}

// Failed sign-ins are counted per IP. Serverless instances do not share memory,
// so this slows guessing down rather than stopping it: use a long password.
// kept on globalThis so a module reload (scripts/dev-server.js) does not reset it
const attempts = globalThis.__ftlLoginAttempts || (globalThis.__ftlLoginAttempts = new Map());
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket && req.socket.remoteAddress || 'unknown').split(',')[0].trim();
}
function checkLock(ip) {
  const a = attempts.get(ip);
  if (a && a.until > Date.now()) {
    const mins = Math.ceil((a.until - Date.now()) / 60000);
    throw new HttpError(429, 'Too many failed sign-ins. Try again in ' + mins + ' minute' + (mins === 1 ? '' : 's') + '.');
  }
}
function recordFail(ip) {
  const a = attempts.get(ip) || { count: 0, until: 0 };
  a.count += 1;
  if (a.count >= MAX_FAILS) { a.until = Date.now() + LOCK_MINUTES * 60e3; a.count = 0; }
  attempts.set(ip, a);
}

async function login(req, password) {
  const ip = clientIp(req);
  checkLock(ip);
  const cfg = config();
  if (typeof password !== 'string' || !safeEqual(password, cfg.password)) {
    recordFail(ip);
    await new Promise((r) => setTimeout(r, 700));
    throw new HttpError(401, 'Wrong password.');
  }
  attempts.delete(ip);
  return createSession();
}

module.exports = { login, clearSession, readSession, requireAdmin, requireSameOrigin, config };
