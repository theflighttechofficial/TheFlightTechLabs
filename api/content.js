// GET /api/content  ->  latest apps.json and sites.json from the repository
// PUT /api/content  { apps, sites, base }  ->  validates and saves them as one commit
const { send, readJson, methods, HttpError } = require('./_lib/http');
const { requireAdmin } = require('./_lib/auth');
const { getStore } = require('./_lib/store');
const { validate, plan, pagesFor, DATA_FILES, DERIVED_FILES } = require('./_lib/content');

module.exports = methods(['GET', 'PUT'], async (req, res) => {
  requireAdmin(req);
  const store = getStore();

  if (req.method === 'GET') {
    const { ref, files } = await store.read(DATA_FILES);
    if (!files['apps.json']) throw new HttpError(500, 'apps.json is missing from the repository.');
    return send(res, 200, {
      apps: JSON.parse(files['apps.json'].content),
      sites: files['sites.json'] ? JSON.parse(files['sites.json'].content) : [],
      base: Object.fromEntries(DATA_FILES.map((p) => [p, files[p] ? files[p].sha : null])),
      ref,
      store: store.kind,
    });
  }

  const body = await readJson(req);
  if (!body.base || typeof body.base !== 'object') throw new HttpError(400, 'Missing base versions. Reload the editor.');
  const { apps, sites } = validate(body.apps, body.sites);

  const { files } = await store.read(Array.from(new Set(DATA_FILES.concat(DERIVED_FILES, pagesFor(apps)))));
  const { changes, summary } = plan(files, apps, sites);
  if (!changes.length) return send(res, 200, { ok: true, unchanged: true });

  const title = summary.length === 1 ? summary[0] : 'Update site content (' + summary.length + ' changes)';
  const message = 'admin: ' + title + (summary.length > 1 ? '\n\n' + summary.map((l) => '- ' + l).join('\n') : '') + '\n';
  const expected = {};
  DATA_FILES.forEach((p) => { expected[p] = body.base[p] === undefined ? null : body.base[p]; });
  const commit = await store.commit(changes, message, expected);

  const fresh = await store.read(DATA_FILES);
  send(res, 200, {
    ok: true,
    commit,
    summary,
    files: changes.map((c) => c.path),
    base: Object.fromEntries(DATA_FILES.map((p) => [p, fresh.files[p] ? fresh.files[p].sha : null])),
  });
});
