import { q } from '../lib/db.js';
import { handle, send, jsonBody, clientIp, authRow, appEmail, hashPassword, checkNewPassword, safeEqual, sessionCookie, checkRateLimit, recordFailure } from '../lib/auth.js';

// One-time password creation. Works only while no password exists, and only with
// the SETUP_TOKEN from the project's environment variables.
export default handle(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const ip = clientIp(req);
  await checkRateLimit(ip);
  const { token, password } = await jsonBody(req);
  const email = appEmail();
  const expected = process.env.SETUP_TOKEN || '';
  if (!email || expected.length < 20) return send(res, 500, { error: 'APP_EMAIL and SETUP_TOKEN must be set in Vercel.' });
  const row = await authRow();
  if (row && row.pw_hash) return send(res, 409, { error: 'A password has already been set. Sign in instead.', code: 'already_set' });
  if (!safeEqual(token || '', expected)) { await recordFailure(ip); return send(res, 403, { error: 'This setup link is not valid.', code: 'bad_token' }); }
  const pw = checkNewPassword(password);
  const hash = hashPassword(pw);
  const rows = await q(`insert into pm_auth (id, email, pw_hash, session_version) values (1, $1, $2, 1)
    on conflict (id) do update set email = excluded.email, pw_hash = excluded.pw_hash,
      session_version = pm_auth.session_version + 1, updated_at = now()
    where pm_auth.pw_hash is null
    returning email, session_version`, [email, hash]);
  if (!rows.length) return send(res, 409, { error: 'A password has already been set. Sign in instead.', code: 'already_set' });
  send(res, 200, { email: rows[0].email }, { 'Set-Cookie': sessionCookie(rows[0].email, rows[0].session_version) });
});
