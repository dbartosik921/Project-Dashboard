import { handle, send, clearCookie } from '../lib/auth.js';

export default handle(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  send(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
});
