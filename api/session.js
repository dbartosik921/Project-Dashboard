import { handle, send, getSession, authRow, appEmail } from '../lib/auth.js';

// GET: who is signed in, and whether the password still needs to be created.
export default handle(async (req, res) => {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  const s = await getSession(req);
  if (s) return send(res, 200, { email: s.email });
  const row = await authRow();
  send(res, 200, { email: null, setupNeeded: !(row && row.pw_hash), configured: !!appEmail() });
});
