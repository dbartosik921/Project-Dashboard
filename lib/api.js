// Shared helpers for the data endpoints.
import crypto from 'node:crypto';
import { handle, send, jsonBody, requireSession } from './auth.js';
import { ensureSchema } from './db.js';

export const newId = () => crypto.randomUUID();

export const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** Wraps a {GET, POST, PATCH, DELETE} handler map with session check + schema. */
export function route(methods) {
  return handle(async (req, res) => {
    const fn = methods[req.method];
    if (!fn) return send(res, 405, { error: 'Method not allowed' });
    await requireSession(req);
    await ensureSchema();
    const url = new URL(req.url, 'http://x');
    const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await jsonBody(req);
    const out = await fn({ req, res, query: Object.fromEntries(url.searchParams), body });
    if (!res.writableEnded) send(res, 200, out ?? { ok: true });
  });
}

export function str(v, { max = 200, required = false, name = 'Value' } = {}) {
  if (v === undefined || v === null) { if (required) throw bad(`${name} is required.`); return undefined; }
  const s = String(v).trim();
  if (required && !s) throw bad(`${name} is required.`);
  if (s.length > max) throw bad(`${name} is too long (max ${max} characters).`);
  return s;
}

export function oneOf(v, list, name) {
  if (v === undefined || v === null) return undefined;
  if (!list.includes(v)) throw bad(`${name} must be one of: ${list.join(', ')}.`);
  return v;
}

export function num(v, name) {
  if (v === undefined || v === null) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${name} must be a number.`);
  return n;
}

export function bool(v) {
  if (v === undefined || v === null) return undefined;
  return v === true || v === 'true' || v === 1;
}
