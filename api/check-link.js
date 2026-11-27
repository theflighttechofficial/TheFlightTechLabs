// POST /api/check-link  { url }  ->  { ok, status, size, sizeLabel, fileName }
// Lets the editor confirm a new download link works before publishing it.
const { send, readJson, methods, HttpError } = require('./_lib/http');
const { requireAdmin } = require('./_lib/auth');

function label(bytes) {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? Math.round(mb) + ' MB' : mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

function nameFrom(res, finalUrl) {
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  if (m) return decodeURIComponent(m[1]);
  try { return decodeURIComponent(new URL(finalUrl).pathname.split('/').pop()); } catch (e) { return ''; }
}

module.exports = methods(['POST'], async (req, res) => {
  requireAdmin(req);
  const { url } = await readJson(req);
  let u;
  try { u = new URL(String(url || '')); } catch (e) { throw new HttpError(422, 'That is not a valid link.'); }
  if (u.protocol !== 'https:') throw new HttpError(422, 'The link must start with https://.');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    let r = await fetch(u, { method: 'HEAD', redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': 'flighttechlabs-admin' } });
    // some hosts do not answer HEAD; ask for the first byte instead
    if (r.status === 405 || r.status === 403) {
      r = await fetch(u, { method: 'GET', redirect: 'follow', signal: ctrl.signal, headers: { Range: 'bytes=0-0', 'User-Agent': 'flighttechlabs-admin' } });
      if (r.body) r.body.cancel().catch(() => {});
    }
    const range = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
    const size = range ? Number(range[1]) : Number(r.headers.get('content-length') || 0);
    send(res, 200, {
      ok: r.ok,
      status: r.status,
      size,
      sizeLabel: label(size),
      fileName: nameFrom(r, r.url),
      contentType: r.headers.get('content-type') || '',
    });
  } catch (e) {
    send(res, 200, { ok: false, status: 0, error: e.name === 'AbortError' ? 'The server took too long to answer.' : 'Could not reach that link.' });
  } finally {
    clearTimeout(timer);
  }
});
