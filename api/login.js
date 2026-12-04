import { handle, send, jsonBody, clientIp, authRow, appEmail, verifyPassword, sessionCookie, checkRateLimit, recordFailure, clearFailures } from '../lib/auth.js';

export default handle(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const ip = clientIp(req);
  await checkRateLimit(ip);
  const { email, password } = await jsonBody(req);
  const row = await authRow();
  const ok = !!row && !!row.pw_hash && !!appEmail()
    && String(email || '').trim().toLowerCase() === appEmail()
    && row.email === appEmail()
    && verifyPassword(password, row.pw_hash);
  if (!ok) {
    await recordFailure(ip);
    return send(res, 401, { error: 'That email and password don’t match.', code: 'bad_credentials' });
  }
  await clearFailures(ip);
  send(res, 200, { email: row.email }, { 'Set-Cookie': sessionCookie(row.email, row.session_version) });
});
