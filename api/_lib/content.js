// Validates what the admin editor sends and works out every file a save touches:
// apps.json, sites.json, the sitemap, the <noscript> lists, and pages for new or removed apps.
const { HttpError } = require('./http');
const links = require('./links');

const SITE = 'https://theflighttechlabs.vercel.app';
const STATUSES = ['available', 'prerelease', 'coming-soon'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Files the editor loads. Only apps.json and sites.json are guarded against
// concurrent edits; the rest are regenerated from them on every save.
const DATA_FILES = ['apps.json', 'sites.json'];
const DERIVED_FILES = ['sitemap.xml', 'index.html', 'apps/index.html', 'projects.html'];
// every page that carries ftl:* link blocks, for a given app list
const pagesFor = (apps) => Array.from(new Set(DERIVED_FILES.filter((p) => p.endsWith('.html')).concat(links.pagesFor(apps))));

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function bad(where, msg) { throw new HttpError(422, where + ': ' + msg); }

function str(v, where, { max = 500, required = false } = {}) {
  if (v == null) v = '';
  if (typeof v !== 'string') bad(where, 'must be text.');
  v = v.trim();
  if (required && !v) bad(where, 'is required.');
  if (v.length > max) bad(where, 'is longer than ' + max + ' characters.');
  return v;
}

function url(v, where, { required = false, allowPath = false } = {}) {
  v = str(v, where, { max: 2000, required });
  if (!v) return '';
  if (allowPath && v.startsWith('/') && !v.startsWith('//')) return v;
  let u;
  try { u = new URL(v); } catch (e) { bad(where, 'is not a valid link.'); }
  if (u.protocol !== 'https:') bad(where, 'must start with https://.');
  return v;
}

function list(v, where, max, each) {
  if (v == null) return [];
  if (!Array.isArray(v)) bad(where, 'must be a list.');
  if (v.length > max) bad(where, 'has more than ' + max + ' items.');
  return v.map((x, i) => each(x, where + ' #' + (i + 1))).filter((x) => x !== '');
}

function date(v, where) {
  v = str(v, where, { max: 10 });
  if (v && !DATE.test(v)) bad(where, 'must look like 2026-11-27.');
  return v;
}

function cleanApp(a, i) {
  if (!a || typeof a !== 'object') bad('App #' + (i + 1), 'is not valid.');
  const name = str(a.name, 'App #' + (i + 1) + ' name', { max: 80, required: true });
  const w = (f) => name + ' ' + f;
  const id = str(a.id, w('id'), { max: 60, required: true });
  if (!SLUG.test(id)) bad(w('id'), 'may only use lowercase letters, numbers and single dashes.');
  const status = str(a.status, w('status')) || 'available';
  if (!STATUSES.includes(status)) bad(w('status'), 'must be one of ' + STATUSES.join(', ') + '.');
  const file = url(a.file, w('download link'), { allowPath: true });
  if (status !== 'coming-soon' && !file) bad(w('download link'), 'is required unless the status is "coming-soon".');
  return {
    id,
    slug: id,
    name,
    monogram: str(a.monogram, w('monogram'), { max: 3 }) || name.slice(0, 2).toUpperCase(),
    tagline: str(a.tagline, w('tagline'), { max: 140, required: true }),
    description: str(a.description, w('description'), { max: 2000, required: true }),
    features: list(a.features, w('features'), 30, (x, ww) => str(x, ww, { max: 300 })),
    version: str(a.version, w('version'), { max: 40 }),
    platform: str(a.platform, w('platform'), { max: 80 }),
    requirements: str(a.requirements, w('requirements'), { max: 600 }),
    size: str(a.size, w('size'), { max: 20 }),
    releaseDate: date(a.releaseDate, w('release date')),
    status,
    file: status === 'coming-soon' ? '' : file,
    fileName: str(a.fileName, w('file name'), { max: 120 }),
    downloadLabel: str(a.downloadLabel, w('button text'), { max: 40 }) || 'Download for Windows',
    screenshots: list(a.screenshots, w('screenshots'), 12, (s, ww) => {
      if (!s || typeof s !== 'object') bad(ww, 'is not valid.');
      const src = url(s.src, ww + ' image', { required: true, allowPath: true });
      return { src, alt: str(s.alt, ww + ' description', { max: 200 }) || name + ' screenshot' };
    }),
    releaseNotes: str(a.releaseNotes, w('latest note'), { max: 300 }),
    changelog: list(a.changelog, w('changelog'), 100, (c, ww) => {
      if (!c || typeof c !== 'object') bad(ww, 'is not valid.');
      return {
        version: str(c.version, ww + ' version', { max: 40, required: true }),
        date: date(c.date, ww + ' date'),
        notes: list(c.notes, ww + ' notes', 40, (n, www) => str(n, www, { max: 400 })),
      };
    }),
  };
}

function cleanSite(s, i) {
  if (!s || typeof s !== 'object') bad('Project #' + (i + 1), 'is not valid.');
  const name = str(s.name, 'Project #' + (i + 1) + ' name', { max: 80, required: true });
  return {
    name,
    url: url(s.url, name + ' link', { required: true }),
    monogram: str(s.monogram, name + ' monogram', { max: 3 }) || name.slice(0, 2).toUpperCase(),
    category: str(s.category, name + ' category', { max: 40 }),
    about: str(s.about, name + ' description', { max: 600, required: true }),
  };
}

function validate(apps, sites) {
  if (!Array.isArray(apps) || !Array.isArray(sites)) throw new HttpError(422, 'Send apps and projects as lists.');
  if (apps.length > 50 || sites.length > 100) throw new HttpError(422, 'Too many entries.');
  const cleanApps = apps.map(cleanApp);
  const seen = new Set();
  cleanApps.forEach((a) => {
    if (seen.has(a.id)) bad(a.name, 'uses the id "' + a.id + '", which another app already has.');
    seen.add(a.id);
  });
  return { apps: cleanApps, sites: sites.map(cleanSite) };
}

// ---------- generated content ----------
const DL_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>';

// Page for an app added in the admin. main.js fills the text from apps.json, so later
// edits only change apps.json. The static text here is what crawlers see first.
function appPage(a) {
  const title = esc(a.name) + ' | The Flight Tech Labs';
  const desc = esc((a.name + ': ' + a.tagline).slice(0, 155));
  const pageUrl = SITE + '/apps/' + a.slug;
  const img = SITE + '/assets/img/og-image.png';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${desc}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${esc(a.tagline)}">
  <meta property="og:type" content="product">
  <link rel="canonical" href="${pageUrl}">
  <meta name="robots" content="index, follow">
  <meta property="og:url" content="${pageUrl}">
  <meta property="og:site_name" content="The Flight Tech Labs">
  <meta property="og:image" content="${img}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${img}">
  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/css/styles.css">
  <script src="/assets/js/main.js" defer></script>
  <!-- ftl:app-jsonld --><!-- /ftl:app-jsonld -->
</head>
<body>

  <nav class="site-nav" aria-label="Main">
    <div class="wrap nav-inner">
      <a class="brand" href="/"><span class="logo">FT</span>The Flight Tech Labs</a>
      <button class="menu-toggle" aria-expanded="false" aria-controls="nav-links">Menu</button>
      <ul class="nav-links" id="nav-links">
        <li><a href="/apps" aria-current="page">Apps</a></li>
        <li><a href="/install">Install</a></li>
        <li><a href="/projects">Projects</a></li>
        <li><a href="/changelog">Changelog</a></li>
        <li><a href="/faq">FAQ</a></li>
        <li><a href="/about">About</a></li>
      </ul>
      <div class="nav-cta"><a class="btn btn-primary btn-sm" href="/apps">Get apps</a></div>
    </div>
  </nav>

  <main data-app-id="${esc(a.id)}">
    <section class="page-hero">
      <div class="wrap">
        <div class="crumbs"><a href="/">Home</a> / <a href="/apps">Apps</a> / ${esc(a.name)}</div>
        <div class="detail-head">
          <div class="icon" aria-hidden="true" data-bind="monogram" data-fallback="${esc(a.monogram)}">${esc(a.monogram)}</div>
          <div>
            <h1 data-bind="name">${esc(a.name)}</h1>
            <p class="tagline" style="font-size:1.1rem" data-bind="tagline">${esc(a.tagline)}</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section tight" style="padding-top:0">
      <div class="wrap detail-grid">

        <div>
          <div class="panel">
            <h2>About this app</h2>
            <p class="desc" style="font-size:1.02rem" data-bind="description">${esc(a.description)}</p>
          </div>

          <div class="panel">
            <h2>Features</h2>
            <ul class="features" data-list="features">${a.features.map((f) => '<li>' + esc(f) + '</li>').join('')}</ul>
          </div>

          <div class="panel">
            <h2>Screenshots</h2>
            <div class="screens" data-screens></div>
          </div>

          <div class="panel prose">
            <h2>Getting started</h2>
            <ol>
              <li>Download ${esc(a.name)} using the button on this page.</li>
              <li>Open the downloaded file and follow the setup steps.</li>
              <li>Launch ${esc(a.name)} and follow its first-run setup.</li>
            </ol>
            <p>If your device shows a protection prompt, see the <a href="/install">install guide</a>. Need help? <a href="/faq">Check the FAQ</a> or <a href="/contact">contact us</a>.</p>
          </div>

          <div class="panel">
            <h2>Version history</h2>
            <p class="muted" style="margin:0">Latest release: <strong style="color:var(--text)" data-bind="version"></strong>. <a href="/changelog">View full changelog</a>.</p>
          </div>

          <!-- ftl:related-apps --><!-- /ftl:related-apps -->
        </div>

        <aside class="dl-panel">
          <div class="panel">
            <a class="btn btn-primary btn-block" data-href href="/download/${esc(a.slug)}">
              ${DL_SVG}
              <span data-label>${esc(a.downloadLabel)}</span>
            </a>
            <p class="hint">Starts the download straight away.</p>
          </div>

          <div class="panel">
            <h2>Details</h2>
            <dl class="spec">
              <dt>Version</dt><dd data-bind="version" data-fallback="—"></dd>
              <dt>Platform</dt><dd data-bind="platform" data-fallback="—"></dd>
              <dt>Requirements</dt><dd data-bind="requirements" data-fallback="See install guide"></dd>
              <dt>File size</dt><dd data-bind="size" data-fallback="—"></dd>
              <dt>Released</dt><dd data-bind="releaseDate" data-fallback="—"></dd>
              <dt>File</dt><dd data-bind="fileName" data-fallback="—" style="word-break:break-all"></dd>
            </dl>
          </div>

          <div class="callout warn" style="margin-top:20px" data-show-status="prerelease" hidden>
            <div><strong>Pre-release</strong><br>This is an early build. Some features may change or have bugs. Found one? <a href="/contact">Tell us</a>.</div>
          </div>
        </aside>

      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="wrap">
      <div class="foot-grid">
        <div>
          <a class="brand" href="/"><span class="logo">FT</span>The Flight Tech Labs</a>
          <p>Practical apps and web projects. Built in-house, shipped with clear versions and honest notes.</p>
        </div>
        <div><h5>Apps</h5><!-- ftl:footer-apps --><!-- /ftl:footer-apps --></div>
        <div><h5>Product</h5><a href="/apps">Apps</a><a href="/install">Install guide</a><a href="/changelog">Changelog</a><a href="/projects">Projects</a></div>
        <div><h5>Help</h5><a href="/faq">FAQ</a><a href="/contact">Contact</a><a href="/about">About</a></div>
        <div><h5>Legal</h5><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
      </div>
      <div class="copy"><span>&copy; <span data-year></span> The Flight Tech Labs. All rights reserved.</span></div>
    </div>
  </footer>
</body>
</html>
`;
}

function noscriptList(items) {
  return '<noscript>\n            <ul class="state" style="text-align:left;list-style:none;padding:0">\n' +
    items.map((x) => '              <li><a href="' + esc(x.href) + '"><strong>' + esc(x.name) + '</strong></a>: ' + esc(x.text) + '</li>\n').join('') +
    '            </ul>\n          </noscript>';
}

// Replaces the <noscript> list that follows `marker`. Leaves the file alone if the marker is missing.
function replaceNoscript(html, marker, items) {
  const re = new RegExp('(' + marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*<p class="state">[^<]*</p>\\s*)<noscript>[\\s\\S]*?</noscript>');
  return html.replace(re, (m, before) => before + noscriptList(items));
}

function syncSitemap(xml, apps, today) {
  const appUrl = (slug) => SITE + '/apps/' + slug;
  const keep = new Set(apps.map((a) => appUrl(a.slug)));
  // drop pages of removed apps (but never /apps itself or other pages under an app)
  xml = xml.replace(/^[ \t]*<url><loc>(https:\/\/[^<]+\/apps\/[a-z0-9-]+)<\/loc>.*<\/url>\r?\n/gm, (line, loc) => (keep.has(loc) ? line : ''));
  const missing = apps.filter((a) => xml.indexOf('<loc>' + appUrl(a.slug) + '</loc>') < 0);
  if (missing.length) {
    const add = missing.map((a) => '  <url><loc>' + appUrl(a.slug) + '</loc><lastmod>' + today + '</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n').join('');
    xml = xml.replace('</urlset>', add + '</urlset>');
  }
  // the app list and changelog change with every save
  ['/apps', '/changelog', '/', '/projects'].forEach((p) => {
    xml = xml.replace(new RegExp('(<loc>' + (SITE + p).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '</loc><lastmod>)[^<]*'), '$1' + today);
  });
  apps.forEach((a) => {
    xml = xml.replace(new RegExp('(<loc>' + appUrl(a.slug).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '</loc><lastmod>)[^<]*'), '$1' + today);
  });
  return xml;
}

// Works out the full change set for a save.
function plan(rawFiles, apps, sites) {
  const today = new Date().toISOString().slice(0, 10);
  // compare and edit with LF line endings, whatever the checkout uses
  const files = {};
  Object.keys(rawFiles).forEach((p) => {
    files[p] = rawFiles[p] ? { content: rawFiles[p].content.replace(/\r\n/g, '\n'), sha: rawFiles[p].sha } : null;
  });
  const json = (v) => JSON.stringify(v, null, 2) + '\n';
  const oldApps = JSON.parse(files['apps.json'].content);
  const oldSites = files['sites.json'] ? JSON.parse(files['sites.json'].content) : [];
  const changes = [];
  const put = (p, content) => {
    const cur = files[p] ? files[p].content : null;
    if (content !== cur) changes.push({ path: p, content });
  };

  put('apps.json', json(apps));
  put('sites.json', json(sites));

  const oldIds = new Set(oldApps.map((a) => a.id));
  const newIds = new Set(apps.map((a) => a.id));
  const added = apps.filter((a) => !oldIds.has(a.id));
  const removed = oldApps.filter((a) => !newIds.has(a.id));
  added.forEach((a) => changes.push({ path: 'apps/' + a.slug + '/index.html', content: appPage(a) }));
  removed.forEach((a) => changes.push({ path: 'apps/' + (a.slug || a.id) + '/index.html', content: null }));

  const appItems = apps.map((a) => ({ href: '/apps/' + a.slug, name: a.name, text: a.tagline }));
  const siteItems = sites.map((s) => ({ href: s.url, name: s.name, text: s.about }));
  if (files['index.html']) {
    let h = files['index.html'].content;
    h = replaceNoscript(h, '<div class="grid" data-featured>', appItems);
    h = replaceNoscript(h, '<div class="grid" data-sites-featured>', siteItems);
    put('index.html', h);
  }
  if (files['apps/index.html']) put('apps/index.html', replaceNoscript(files['apps/index.html'].content, '<div class="grid" data-app-grid>', appItems));
  if (files['projects.html']) put('projects.html', replaceNoscript(files['projects.html'].content, '<div class="grid" data-sites>', siteItems));

  // footer app links, "More from" panels and JSON-LD on every page
  const pending = Object.fromEntries(changes.map((c) => [c.path, c]));
  links.pagesFor(apps).forEach((p) => {
    const c = pending[p];
    const current = c ? c.content : files[p] ? files[p].content : null;
    if (current === null) return;
    const synced = links.syncPage(p, current, apps);
    if (synced === current) return;
    if (c) c.content = synced;
    else { const ch = { path: p, content: synced }; changes.push(ch); pending[p] = ch; }
  });

  const dataChanged = changes.some((c) => c.path === 'apps.json' || c.path === 'sites.json');
  if (dataChanged && files['sitemap.xml']) put('sitemap.xml', syncSitemap(files['sitemap.xml'].content, apps, today));

  return { changes: dataChanged ? changes : [], summary: summarize(oldApps, apps, oldSites, sites, added, removed) };
}

function summarize(oldApps, apps, oldSites, sites, added, removed) {
  const lines = [];
  const byId = Object.fromEntries(oldApps.map((a) => [a.id, a]));
  added.forEach((a) => lines.push('Add app ' + a.name));
  removed.forEach((a) => lines.push('Remove app ' + a.name));
  apps.forEach((a) => {
    const o = byId[a.id];
    if (!o) return;
    if (o.file !== a.file) lines.push(a.name + ': new download link' + (a.version ? ' (v' + a.version + ')' : ''));
    else if (JSON.stringify(cleanForCompare(o)) !== JSON.stringify(cleanForCompare(a))) lines.push('Update ' + a.name);
  });
  if (JSON.stringify(oldApps.map((a) => a.id)) !== JSON.stringify(apps.map((a) => a.id)) && !added.length && !removed.length) lines.push('Reorder apps');
  if (JSON.stringify(oldSites) !== JSON.stringify(sites)) lines.push('Update projects');
  return lines;
}

function cleanForCompare(a) {
  try { return cleanApp(a, 0); } catch (e) { return a; }
}

module.exports = { validate, plan, pagesFor, DATA_FILES, DERIVED_FILES, STATUSES };
