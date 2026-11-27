// GET /api/session  ->  { signedIn }  (also reports whether the server is set up)
const { send, methods, HttpError } = require('./_lib/http');
const { readSession, config } = require('./_lib/auth');

module.exports = methods(['GET'], async (req, res) => {
  try {
    config();
  } catch (e) {
    if (e instanceof HttpError) return send(res, 200, { signedIn: false, setupError: e.message });
    throw e;
  }
  send(res, 200, { signedIn: !!readSession(req) });
});
