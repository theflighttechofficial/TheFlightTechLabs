// Local preview of the whole site, including the admin and its API routes.
//   node scripts/dev-server.js            -> http://localhost:3000, admin at /admin
// Saves are written to the files in this folder (no GitHub). Review them with git diff.
// The password comes from ADMIN_PASSWORD, or a .env file next to this repo's vercel.json.
const fs = require('fs');
const http = require('http');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 3000);

// tiny .env reader (KEY=value lines), so local secrets stay out of the shell history
try {
  fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/).forEach((line) => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (e) { /* no .env */ }

process.env.LOCAL_CONTENT_DIR = process.env.LOCAL_CONTENT_DIR || root;
if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = 'local-admin-password';
  console.log('ADMIN_PASSWORD not set. Local password: local-admin-password');
}
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = require('crypto').randomBytes(32).toString('hex');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon',
};

function sendFile(res, file, status) {
  res.writeHead(status || 200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

// same lookup order as Vercel with cleanUrls: /x -> x, x.html, x/index.html
function resolveStatic(urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, '');
  const base = path.resolve(root, rel);
  if (base !== root && !base.startsWith(root + path.sep)) return null;
  for (const f of [base, base + '.html', path.join(base, 'index.html')]) {
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let pathname = url.pathname;

  const dl = /^\/download\/([^/]+)$/.exec(pathname);
  if (dl) { req.url = '/api/download?app=' + encodeURIComponent(dl[1]); pathname = '/api/download'; }

  const api = /^\/api\/([a-z-]+)$/.exec(pathname);
  if (api) {
    const file = path.join(root, 'api', api[1] + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
    // reload the route and its helpers on every request, so edits show up without a restart
    Object.keys(require.cache).forEach((k) => { if (k.startsWith(path.join(root, 'api')) || k.endsWith('apps.json')) delete require.cache[k]; });
    try {
      return await require(file)(req, res);
    } catch (e) {
      console.error(e);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      return res.end('API route failed to load: ' + e.message);
    }
  }

  if (pathname.startsWith('/api/') || pathname.startsWith('/scripts/') || pathname.startsWith('/.')) { res.writeHead(404); return res.end('Not found'); }
  const file = resolveStatic(pathname);
  if (file) return sendFile(res, file);
  sendFile(res, path.join(root, '404.html'), 404);
}).listen(port, () => console.log('Site: http://localhost:' + port + '   Admin: http://localhost:' + port + '/admin'));
