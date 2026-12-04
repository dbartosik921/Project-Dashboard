import { q } from '../lib/db.js';
import { handle, send, jsonBody, clientIp, requireSession, authRow, verifyPassword, hashPassword, checkNewPassword, sessionCookie, checkRateLimit, recordFailure } from '../lib/auth.js';

// Change password (signed in). Signs out every other device.
export default handle(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const s = await requireSession(req);
  const ip = clientIp(req);
  await checkRateLimit(ip);
  const { current, next } = await jsonBody(req);
  const row = await authRow();
  if (!verifyPassword(current, row.pw_hash)) { await recordFailure(ip); return send(res, 400, { error: 'Your current password is not right.', code: 'bad_credentials' }); }
  const pw = checkNewPassword(next);
  const rows = await q(`update pm_auth set pw_hash = $1, session_version = session_version + 1, updated_at = now()
    where id = 1 returning email, session_version`, [hashPassword(pw)]);
  send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(s.email, rows[0].session_version) });
});
