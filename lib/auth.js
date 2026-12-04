// Single-user sign-in: one email (APP_EMAIL), a scrypt password hash stored in Neon,
// and an HMAC-signed, HttpOnly session cookie.
import crypto from 'node:crypto';
import { q, ensureSchema } from './db.js';

const COOKIE = '__Host-pm_session';
const SESSION_DAYS = 14;

export const appEmail = () => String(process.env.APP_EMAIL || '').trim().toLowerCase();

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw Object.assign(new Error('SESSION_SECRET is not configured.'), { status: 500 });
  return s;
}

// ---------- responses / requests ----------
export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body ?? {}));
}

/** JSON body, and refuse non-JSON POSTs (blocks cross-site form posts). */
export async function jsonBody(req) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.includes('application/json')) throw Object.assign(new Error('Expected JSON'), { status: 415 });
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

export function handle(fn) {
  return async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      send(res, status, { error: status >= 500 ? (e.status ? e.message : 'Server error') : e.message, code: e.code || (status === 401 ? 'unauthenticated' : status === 429 ? 'resource_exhausted' : status >= 500 ? 'unavailable' : 'bad_request') });
    }
  };
}

// ---------- passwords ----------
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const want = Buffer.from(h, 'base64');
  const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), want.length, SCRYPT);
  return crypto.timingSafeEqual(got, want);
}
export function checkNewPassword(pw) {
  pw = String(pw || '');
  if (pw.length < 12) throw Object.assign(new Error('Use at least 12 characters.'), { status: 400 });
  if (pw.length > 200) throw Object.assign(new Error('That password is too long.'), { status: 400 });
  return pw;
}
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---------- auth row ----------
export async function authRow() {
  await ensureSchema();
  const rows = await q('select email, pw_hash, session_version from pm_auth where id = 1');
  return rows[0] || null;
}

// ---------- sessions ----------
const b64u = (b) => Buffer.from(b).toString('base64url');
function sign(payload) { return crypto.createHmac('sha256', secret()).update(payload).digest('base64url'); }

export function sessionCookie(email, version) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const payload = b64u(JSON.stringify({ e: email, v: version, exp }));
  const val = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${val}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function readCookie(req) {
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    if (part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}

/** Returns {email} for a valid session, or null. */
export async function getSession(req) {
  const val = readCookie(req); if (!val) return null;
  const [payload, mac] = val.split('.');
  if (!payload || !mac || !safeEqual(sign(payload), mac)) return null;
  let p; try { p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!p || p.exp < Date.now()) return null;
  const row = await authRow();
  if (!row || !row.pw_hash || row.session_version !== p.v || row.email !== p.e || p.e !== appEmail()) return null;
  return { email: p.e };
}

export async function requireSession(req) {
  const s = await getSession(req);
  if (!s) throw Object.assign(new Error('Please sign in.'), { status: 401, code: 'unauthenticated' });
  return s;
}

// ---------- brute-force limits ----------
export async function checkRateLimit(ip) {
  await ensureSchema();
  await q(`delete from pm_login_attempts where at < now() - interval '1 day'`);
  const [mine] = await q(`select count(*)::int as n from pm_login_attempts where ip = $1 and at > now() - interval '15 minutes'`, [ip]);
  const [all] = await q(`select count(*)::int as n from pm_login_attempts where at > now() - interval '15 minutes'`);
  if (mine.n >= 8 || all.n >= 40) throw Object.assign(new Error('Too many attempts. Wait 15 minutes and try again.'), { status: 429 });
}
export const recordFailure = (ip) => q('insert into pm_login_attempts (ip) values ($1)', [ip]);
export const clearFailures = (ip) => q('delete from pm_login_attempts where ip = $1', [ip]);
