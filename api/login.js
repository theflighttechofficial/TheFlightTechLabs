// POST /api/login  { password }  ->  sets the session cookie
const { send, readJson, methods } = require('./_lib/http');
const { login, requireSameOrigin } = require('./_lib/auth');

module.exports = methods(['POST'], async (req, res) => {
  requireSameOrigin(req);
  const body = await readJson(req);
  const cookie = await login(req, body.password);
  send(res, 200, { ok: true }, { 'Set-Cookie': cookie });
});
