// Small helpers shared by the API routes. They only use the plain Node
// request/response API, so the routes run the same on Vercel and in
// scripts/dev-server.js.

function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  Object.entries(headers || {}).forEach(([k, v]) => res.setHeader(k, v));
  res.end(JSON.stringify(body));
}

function fail(res, status, message, extra) {
  send(res, status, Object.assign({ error: message }, extra || {}));
}

// Vercel parses JSON bodies into req.body. The local dev server does the same.
// Fall back to reading the stream so a route never depends on either.
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 2 * 1024 * 1024) throw new HttpError(413, 'Request body is too large.');
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function methods(allowed, handler) {
  return async (req, res) => {
    if (!allowed.includes(req.method)) {
      res.setHeader('Allow', allowed.join(', '));
      return fail(res, 405, 'Method not allowed.');
    }
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof HttpError) return fail(res, err.status, err.message, err.extra);
      if (err instanceof SyntaxError) return fail(res, 400, 'Request body is not valid JSON.');
      console.error(err);
      fail(res, 500, 'Something went wrong on the server. Check the function logs.');
    }
  };
}

module.exports = { send, fail, readJson, HttpError, methods };
