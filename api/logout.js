// POST /api/logout  ->  clears the session cookie
const { send, methods } = require('./_lib/http');
const { clearSession, requireSameOrigin } = require('./_lib/auth');

module.exports = methods(['POST'], async (req, res) => {
  requireSameOrigin(req);
  send(res, 200, { ok: true }, { 'Set-Cookie': clearSession() });
});
