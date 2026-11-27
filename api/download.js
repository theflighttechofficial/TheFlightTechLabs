// GET /download/<app>  ->  redirects to the app's current download link in apps.json.
// Short names work too: /download/fridgechef finds "fridgechef-ai".
// apps.json is bundled with each deployment, and every admin save redeploys.
const apps = require('../apps.json');

module.exports = (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams.get('app') || '';
  const key = q.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const app = apps.find((a) => a.id === key) || apps.find((a) => key && a.id.indexOf(key + '-') === 0);
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  res.statusCode = 302;
  res.setHeader('Location', !app ? '/apps' : app.file || '/apps/' + app.slug);
  res.end();
};
