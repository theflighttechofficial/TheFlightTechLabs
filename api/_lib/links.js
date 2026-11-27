// Internal links and structured data that depend on the app list.
// Each block sits between <!-- ftl:NAME --> and <!-- /ftl:NAME --> markers, so a save
// in the admin (api/_lib/content.js) and scripts/sync-links.js can rewrite it in place.

const SITE = 'https://theflighttechlabs.vercel.app';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// JSON inside <script> must not be able to close the tag
const ld = (obj) => '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, '\\u003c') + '</script>';

// Every public page. App pages are added from apps.json.
const STATIC_PAGES = [
  '404.html', 'index.html', 'about.html', 'changelog.html', 'contact.html', 'faq.html', 'install.html',
  'privacy.html', 'projects.html', 'terms.html', 'apps/index.html', 'apps/resumeforge-ai/privacy.html',
];
const pagesFor = (apps) => STATIC_PAGES.concat(apps.map((a) => 'apps/' + a.slug + '/index.html'));

function footerApps(apps) {
  return apps.map((a) => '<a href="/apps/' + esc(a.slug) + '">' + esc(a.name) + '</a>').join('');
}

function relatedApps(apps, self) {
  const others = apps.filter((a) => a.id !== self.id);
  return '\n          <div class="panel">\n            <h2>More from The Flight Tech Labs</h2>\n' +
    (others.length
      ? '            <ul class="related">\n' + others.map((a) =>
        '              <li><a href="/apps/' + esc(a.slug) + '"><strong>' + esc(a.name) + '</strong></a><span>' + esc(a.tagline) + '</span></li>\n').join('') + '            </ul>\n'
      : '') +
    '            <p class="muted" style="margin:14px 0 0">Browse <a href="/apps">all apps</a>, our live <a href="/projects">web projects</a>, the <a href="/install">install guide</a> and the <a href="/changelog">changelog</a>.</p>\n' +
    '          </div>\n          ';
}

const OS = { windows: 'Windows', android: 'Android', web: 'Web' };
function appJsonLd(a) {
  const url = SITE + '/apps/' + a.slug;
  const os = Object.keys(OS).filter((k) => (a.platform || '').toLowerCase().indexOf(k) >= 0).map((k) => OS[k]);
  const app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: a.name,
    description: a.tagline,
    url,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: os.join(', ') || undefined,
    softwareVersion: a.version || undefined,
    datePublished: a.releaseDate || undefined,
    fileSize: a.size || undefined,
    downloadUrl: a.file ? SITE + '/download/' + a.slug : undefined,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    publisher: { '@type': 'Organization', name: 'The Flight Tech Labs', url: SITE + '/' },
  };
  return ld(app) + '\n  ' + ld(breadcrumbs([['Home', '/'], ['Apps', '/apps'], [a.name, '/apps/' + a.slug]]));
}

function breadcrumbs(trail) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t[0], item: SITE + t[1] })),
  };
}

function homeJsonLd(apps) {
  return ld({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': SITE + '/#org', name: 'The Flight Tech Labs', url: SITE + '/', logo: SITE + '/assets/img/og-image.png', email: 'umasubramanian81@gmail.com', sameAs: ['https://github.com/theflighttechofficial'] },
      { '@type': 'WebSite', '@id': SITE + '/#website', name: 'The Flight Tech Labs', url: SITE + '/', publisher: { '@id': SITE + '/#org' } },
      { '@type': 'ItemList', name: 'Apps', itemListElement: apps.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + '/apps/' + a.slug, name: a.name })) },
    ],
  });
}

function replaceBlock(html, name, inner) {
  const re = new RegExp('(<!-- ftl:' + name + ' -->)[\\s\\S]*?(<!-- /ftl:' + name + ' -->)');
  return html.replace(re, (m, a, b) => a + inner + b);
}

// Rewrites every marked block in one page. Pages without markers come back unchanged.
function syncPage(path, html, apps) {
  html = replaceBlock(html, 'footer-apps', footerApps(apps));
  const m = /^apps\/([a-z0-9-]+)\/index\.html$/.exec(path);
  const self = m && apps.find((a) => a.slug === m[1]);
  if (self) {
    html = replaceBlock(html, 'related-apps', relatedApps(apps, self));
    html = replaceBlock(html, 'app-jsonld', appJsonLd(self));
  }
  if (path === 'index.html') html = replaceBlock(html, 'home-jsonld', homeJsonLd(apps));
  return html;
}

module.exports = { syncPage, pagesFor, breadcrumbs, ld, footerApps, relatedApps, appJsonLd, homeJsonLd, STATIC_PAGES };
