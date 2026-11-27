// Rewrites the ftl:* blocks (footer app links, "More from" panels, JSON-LD) in every page
// from apps.json. The admin does this on every save; run it after editing apps.json by hand.
//   node scripts/sync-links.js
const fs = require('fs');
const path = require('path');
const { syncPage, pagesFor } = require('../api/_lib/links');

const root = path.resolve(__dirname, '..');
const apps = JSON.parse(fs.readFileSync(path.join(root, 'apps.json'), 'utf8'));
let n = 0;
pagesFor(apps).forEach((p) => {
  const file = path.join(root, p);
  if (!fs.existsSync(file)) return console.warn('missing', p);
  const before = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const after = syncPage(p, before, apps);
  if (after !== before) { fs.writeFileSync(file, after); n++; console.log('updated', p); }
});
console.log(n ? n + ' page(s) updated.' : 'All pages already in sync.');
