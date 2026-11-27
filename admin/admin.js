/* The Flight Tech Labs: admin editor.
   Edits are a draft in the browser until "Publish changes" sends them to /api/content,
   which commits them to GitHub. Vercel then redeploys the public site. */
(function () {
  'use strict';

  var STATUSES = [
    ['available', 'Available'],
    ['prerelease', 'Pre-release'],
    ['coming-soon', 'Coming soon (no download)']
  ];
  var DRAFT_KEY = 'ftl-admin-draft';

  var state = {
    apps: [], sites: [], base: null, store: '',
    published: '',          // JSON of the last published content
    publishedIds: [],       // app ids that already exist on the site (their id is locked)
    tab: 'downloads', appIndex: 0, openRelease: null, busy: false
  };

  // ---------- small helpers ----------
  var $ = function (sel, root) { return (root || document).querySelector(sel); };

  // h('div.cls', {attrs}, children...) builds DOM without innerHTML, so content is never parsed as HTML.
  function h(tag, attrs) {
    var parts = tag.split('.');
    var el = document.createElement(parts[0] || 'div');
    if (parts.length > 1) el.className = parts.slice(1).join(' ');
    var kids = Array.prototype.slice.call(arguments, 2);
    if (attrs && (attrs.nodeType || typeof attrs !== 'object' || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    (function add(list) {
      list.forEach(function (c) {
        if (c == null || c === false) return;
        if (Array.isArray(c)) add(c);
        else el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
      });
    })(kids);
    return el;
  }

  var clone = function (v) { return JSON.parse(JSON.stringify(v)); };
  var today = function () { var d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  var lines = function (text) { return String(text || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean); };
  var slugify = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); };
  var snapshot = function () { return JSON.stringify({ apps: state.apps, sites: state.sites }); };
  var isDirty = function () { return state.published !== '' && snapshot() !== state.published; };
  var statusLabel = function (s) { return (STATUSES.filter(function (x) { return x[0] === s; })[0] || STATUSES[0])[1]; };

  function api(method, url, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json', 'X-FTL-Admin': '1' } : { 'X-FTL-Admin': '1' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var err = new Error(data.error || ('Request failed (' + r.status + ').'));
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  function toast(msg) {
    var t = h('div.toast', msg);
    $('#toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, 4200);
  }

  function notice(kind, content, action) {
    var n = $('#notice');
    n.className = 'notice' + (kind ? ' ' + kind : '');
    n.textContent = '';
    n.appendChild(typeof content === 'string' ? document.createTextNode(content) : content);
    if (action) n.appendChild(action);
    n.hidden = false;
  }
  function clearNotice() { $('#notice').hidden = true; }

  // ---------- draft persistence (per browser, survives a refresh) ----------
  function saveDraft() {
    try {
      if (isDirty()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ base: state.base, apps: state.apps, sites: state.sites, at: Date.now() }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch (e) { /* storage blocked: the draft just lives in memory */ }
  }
  function loadDraft() {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; }
  }
  function dropDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ } }

  // Every edit goes through here.
  function changed(rerender) {
    updateBar();
    saveDraft();
    if (rerender) render();
  }

  function updateBar() {
    var dirty = isDirty();
    var s = $('#save-state');
    s.className = 'save-state' + (dirty ? ' dirty' : ' ok');
    s.textContent = dirty ? 'Unpublished changes' : 'All changes published';
    $('#publish-btn').disabled = !dirty || state.busy;
    $('#discard-btn').hidden = !dirty;
  }

  // ---------- form building blocks ----------
  function field(label, input, opts) {
    opts = opts || {};
    var id = 'f' + Math.random().toString(36).slice(2, 9);
    input.id = id;
    return h('div.field' + (opts.cls ? '.' + opts.cls : ''),
      h('label', { for: id }, label),
      input,
      opts.help ? h('span.help', opts.help) : null);
  }

  // Text input bound to obj[key].
  function text(obj, key, attrs, onAfter) {
    var a = Object.assign({ type: 'text', value: obj[key] == null ? '' : obj[key] }, attrs || {});
    a.oninput = function (e) { obj[key] = e.target.value; changed(false); if (onAfter) onAfter(e.target.value); };
    return h('input', a);
  }
  function area(obj, key, attrs) {
    var a = Object.assign({ value: obj[key] || '' }, attrs || {});
    a.oninput = function (e) { obj[key] = e.target.value; changed(false); };
    return h('textarea', a);
  }
  // Textarea of one item per line, bound to an array.
  function linesArea(obj, key, attrs) {
    var a = Object.assign({ value: (obj[key] || []).join('\n') }, attrs || {});
    a.oninput = function (e) { obj[key] = lines(e.target.value); changed(false); };
    return h('textarea', a);
  }
  function statusSelect(obj, onAfter) {
    return h('select', {
      onchange: function (e) { obj.status = e.target.value; changed(false); if (onAfter) onAfter(); }
    }, STATUSES.map(function (s) { return h('option', { value: s[0], selected: obj.status === s[0] }, s[1]); }));
  }

  function move(list, i, d) {
    var j = i + d;
    if (j < 0 || j >= list.length) return false;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    return true;
  }
  function rowTools(list, i, onChange, label) {
    return h('div.row-tools',
      h('button.icon-btn', { type: 'button', disabled: i === 0, 'aria-label': 'Move ' + label + ' up', onclick: function () { if (move(list, i, -1)) onChange(i - 1); } }, '↑'),
      h('button.icon-btn', { type: 'button', disabled: i === list.length - 1, 'aria-label': 'Move ' + label + ' down', onclick: function () { if (move(list, i, 1)) onChange(i + 1); } }, '↓'),
      h('button.icon-btn.danger', { type: 'button', 'aria-label': 'Remove ' + label, onclick: function () { list.splice(i, 1); onChange(-1); } }, 'Remove'));
  }

  // Link checker used by the Downloads tab and the app editor.
  function linkChecker(getUrl, onResult) {
    var out = h('div.check', { hidden: true });
    var btn = h('button.btn.btn-ghost.btn-sm', {
      type: 'button',
      onclick: function () {
        var url = getUrl().trim();
        if (!url) { out.hidden = false; out.className = 'check badl'; out.textContent = 'Paste a link first.'; return; }
        btn.disabled = true;
        out.hidden = false; out.className = 'check'; out.textContent = 'Checking...';
        api('POST', '/api/check-link', { url: url }).then(function (r) {
          if (r.ok) {
            out.className = 'check good';
            out.textContent = '✓ Link works (HTTP ' + r.status + ')' + (r.sizeLabel ? ' · ' + r.sizeLabel : '') + (r.fileName ? ' · ' + r.fileName : '');
          } else {
            out.className = 'check badl';
            out.textContent = '✗ ' + (r.error || ('The link answered HTTP ' + r.status + '. Check the address.'));
          }
          if (onResult) onResult(r);
        }).catch(function (e) {
          out.className = 'check badl'; out.textContent = '✗ ' + e.message;
          if (e.status === 401) showLogin();
        }).then(function () { btn.disabled = false; });
      }
    }, 'Check link');
    return { button: btn, output: out };
  }

  // ---------- Downloads tab ----------
  function chipsFor(app) {
    var cls = app.status === 'prerelease' ? 'chip-pre' : app.status === 'coming-soon' ? 'chip-soon' : 'chip-ok';
    return h('div.chips',
      h('span.chip.' + cls, statusLabel(app.status)),
      app.version ? h('span.chip', 'v' + app.version) : null,
      app.size ? h('span.chip', app.size) : null);
  }

  function publishedApp(id) {
    try { return JSON.parse(state.published).apps.filter(function (a) { return a.id === id; })[0]; } catch (e) { return null; }
  }

  function renderDownloads() {
    var root = $('#dl-list');
    root.textContent = '';
    if (!state.apps.length) { root.appendChild(h('p.muted', 'No apps yet. Add one in the Apps tab.')); return; }
    state.apps.forEach(function (app, i) {
      var pub = publishedApp(app.id);
      var edited = !pub || pub.file !== app.file || pub.version !== app.version;
      var card = h('article.panel.dl-card',
        h('div.dl-head',
          h('div.icon', { 'aria-hidden': 'true' }, app.monogram || app.name.slice(0, 2)),
          h('h2', app.name, edited ? h('span.changed-dot', { title: 'Unpublished change' }) : null),
          chipsFor(app)),
        h('dl.dl-current',
          h('dt', 'Download link'),
          h('dd', app.file ? h('a.mono', { href: app.file, target: '_blank', rel: 'noopener' }, app.file) : h('span.muted', 'None (coming soon)')),
          h('dt', 'Released'), h('dd', app.releaseDate || '—'),
          h('dt', 'Short link'), h('dd.mono', location.origin + '/download/' + app.id)),
        state.openRelease === i ? releaseForm(app, i) : h('div.row-end',
          h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: function () { state.openRelease = i; renderDownloads(); } }, 'New release / swap link')));
      root.appendChild(card);
    });
  }

  function releaseForm(app, i) {
    var f = {
      file: app.file, version: app.version, fileName: app.fileName, size: app.size,
      releaseDate: today(), status: app.status === 'coming-soon' ? 'available' : app.status,
      downloadLabel: app.downloadLabel, notes: ''
    };
    var sizeIn = text(f, 'size', { placeholder: '123 MB' });
    var nameIn = text(f, 'fileName', { placeholder: 'MyApp-Setup-1.0.0.exe' });
    var checker = linkChecker(function () { return f.file; }, function (r) {
      if (r.ok && r.sizeLabel) { f.size = r.sizeLabel; sizeIn.value = r.sizeLabel; }
    });
    var fileIn = h('input', { type: 'url', value: f.file, placeholder: 'https://github.com/.../releases/download/...', oninput: function (e) { f.file = e.target.value; } });
    var form = h('form.dl-form', {
      onsubmit: function (e) {
        e.preventDefault();
        var err = checkUrl(f.file, true);
        if (err) { checker.output.hidden = false; checker.output.className = 'check badl'; checker.output.textContent = '✗ ' + err; return; }
        var versionChanged = f.version.trim() && f.version.trim() !== app.version;
        app.file = f.file.trim();
        app.version = f.version.trim();
        app.fileName = f.fileName.trim();
        app.size = f.size.trim();
        app.releaseDate = f.releaseDate;
        app.status = f.status;
        if (f.downloadLabel.trim()) app.downloadLabel = f.downloadLabel.trim();
        var notes = lines(f.notes);
        if (notes.length) app.releaseNotes = notes[0];
        if (versionChanged || notes.length) {
          app.changelog = app.changelog || [];
          var existing = app.changelog.filter(function (c) { return c.version === app.version; })[0];
          if (existing) {
            existing.date = app.releaseDate;
            if (notes.length) existing.notes = notes;
          } else {
            app.changelog.unshift({ version: app.version || app.releaseDate, date: app.releaseDate, notes: notes.length ? notes : ['New release.'] });
          }
        }
        state.openRelease = null;
        changed(true);
        toast(app.name + ' updated. Publish to make it live.');
      }
    },
      h('div.grid-2',
        field('New download link', h('div.input-row', fileIn, checker.button), { cls: 'span-all', help: 'Paste the direct file link, for example a GitHub release asset.' }),
        h('div.span-all', checker.output),
        field('Version', text(f, 'version', { placeholder: '1.0.1' }, function (v) {
          // keep a versioned file name in step: MyApp-Setup-1.0.0.exe -> MyApp-Setup-1.0.1.exe
          if (app.version && app.fileName.indexOf(app.version) >= 0 && v.trim()) {
            f.fileName = app.fileName.split(app.version).join(v.trim());
            nameIn.value = f.fileName;
          }
        })),
        field('Release date', text(f, 'releaseDate', { type: 'date' })),
        field('File size', sizeIn, { help: 'Filled in by "Check link" when the server reports it.' }),
        field('File name', nameIn, { help: 'Shown on the app page.' }),
        field('Status', statusSelect(f)),
        field('Button text', text(f, 'downloadLabel', { placeholder: 'Download for Windows' })),
        field('What changed (optional)', area(f, 'notes', { placeholder: 'One change per line. Adds a changelog entry.' }), { cls: 'span-all' })),
      h('div.row-end',
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: function () { state.openRelease = null; renderDownloads(); } }, 'Cancel'),
        h('button.btn.btn-primary.btn-sm', { type: 'submit' }, 'Apply to draft')));
    // fields here edit the local copy `f`; the app itself only changes on "Apply to draft"
    return form;
  }

  function checkUrl(v, required) {
    v = String(v || '').trim();
    if (!v) return required ? 'A download link is required.' : '';
    if (v.charAt(0) === '/' && v.charAt(1) !== '/') return '';
    try { if (new URL(v).protocol !== 'https:') return 'The link must start with https://.'; } catch (e) { return 'That is not a valid link.'; }
    return '';
  }

  // ---------- Apps tab ----------
  function renderAppList() {
    var ul = $('#app-list');
    ul.textContent = '';
    state.apps.forEach(function (app, i) {
      ul.appendChild(h('li', h('button.item', {
        type: 'button', 'aria-current': String(i === state.appIndex),
        onclick: function () { state.appIndex = i; renderApps(); }
      }, h('span.mini', app.monogram || (app.name || '?').slice(0, 2)), app.name || 'Untitled app')));
    });
  }

  function renderApps() {
    renderAppList();
    var root = $('#app-editor');
    root.textContent = '';
    var app = state.apps[state.appIndex];
    if (!app) { root.appendChild(h('p.muted', 'Pick an app on the left, or add one.')); return; }
    var i = state.appIndex;
    var locked = state.publishedIds.indexOf(app.id) >= 0;
    var listItemName = function () { renderAppList(); };

    var checker = linkChecker(function () { return app.file || ''; }, function (r) {
      if (r.ok && r.sizeLabel && !app.size) { app.size = r.sizeLabel; changed(true); }
    });

    root.appendChild(h('div.panel',
      h('div.editor-head',
        h('h2', app.name || 'Untitled app'),
        h('button.icon-btn', { type: 'button', disabled: i === 0, onclick: function () { move(state.apps, i, -1); state.appIndex = i - 1; changed(true); } }, 'Move up'),
        h('button.icon-btn', { type: 'button', disabled: i === state.apps.length - 1, onclick: function () { move(state.apps, i, 1); state.appIndex = i + 1; changed(true); } }, 'Move down'),
        h('button.icon-btn.danger', { type: 'button', onclick: function () { confirmRemoveApp(i); } }, 'Delete app'),
        locked ? h('a.icon-btn', { href: '/apps/' + app.id, target: '_blank', rel: 'noopener' }, 'View page') : null),

      h('fieldset',
        h('div.grid-2',
          field('Name', text(app, 'name', { required: true, maxlength: 80 }, function (v) {
            if (!locked) { app.id = app.slug = slugify(v); idIn.value = app.id; }
            listItemName();
          })),
          field('Page address (id)', (function () {
            idIn = text(app, 'id', { readonly: locked, pattern: '[a-z0-9]+(-[a-z0-9]+)*', maxlength: 60 }, function (v) { app.slug = v; });
            return idIn;
          })(), { help: locked ? 'Locked: the page /apps/' + app.id + ' already exists.' : 'Becomes /apps/' + (app.id || 'your-app') + '. Lowercase letters, numbers and dashes.' }),
          field('Monogram', text(app, 'monogram', { maxlength: 3 }, listItemName), { help: '2 or 3 letters for the icon.' }),
          field('Tagline', text(app, 'tagline', { maxlength: 140 })),
          field('Description', area(app, 'description', { maxlength: 2000 }), { cls: 'span-all' }))),

      h('div.group', h('h3', 'Download'),
        h('div.grid-2',
          field('Status', statusSelect(app, function () { renderApps(); })),
          field('Button text', text(app, 'downloadLabel', { placeholder: 'Download for Windows' })),
          field('Download link', h('div.input-row', text(app, 'file', { type: 'url', disabled: app.status === 'coming-soon', placeholder: app.status === 'coming-soon' ? 'Not needed while the app is coming soon' : 'https://...' }), checker.button), { cls: 'span-all' }),
          h('div.span-all', checker.output),
          field('File name', text(app, 'fileName')),
          field('File size', text(app, 'size', { placeholder: '123 MB' })),
          field('Version', text(app, 'version', { placeholder: '1.0.0' })),
          field('Release date', text(app, 'releaseDate', { type: 'date' })),
          field('Latest note', text(app, 'releaseNotes', { maxlength: 300 }), { cls: 'span-all', help: 'Short line under the app card.' }))),

      h('div.group', h('h3', 'Details'),
        h('div.grid-2',
          field('Platform', text(app, 'platform', { placeholder: 'Windows 10 / 11 (64-bit)' })),
          field('Requirements', area(app, 'requirements')),
          field('Features', linesArea(app, 'features', { class: 'tall' }), { cls: 'span-all', help: 'One feature per line.' }))),

      h('div.group', h('h3', 'Screenshots'), screenshotRows(app)),
      h('div.group', h('h3', 'Changelog'), changelogRows(app))));
  }
  var idIn;

  function screenshotRows(app) {
    app.screenshots = app.screenshots || [];
    var wrap = h('div.rows');
    app.screenshots.forEach(function (s, i) {
      wrap.appendChild(h('div.row-item',
        h('div.grid-2',
          field('Image link', text(s, 'src', { placeholder: '/assets/img/... or https://...' })),
          field('Description', text(s, 'alt', { placeholder: 'What the screenshot shows' }))),
        rowTools(app.screenshots, i, function () { changed(true); }, 'screenshot')));
    });
    wrap.appendChild(h('div', h('button.icon-btn', { type: 'button', onclick: function () { app.screenshots.push({ src: '', alt: '' }); changed(true); } }, '+ Add screenshot')));
    return wrap;
  }

  function changelogRows(app) {
    app.changelog = app.changelog || [];
    var wrap = h('div.rows');
    wrap.appendChild(h('div', h('button.icon-btn', { type: 'button', onclick: function () { app.changelog.unshift({ version: '', date: today(), notes: [] }); changed(true); } }, '+ Add entry at the top')));
    app.changelog.forEach(function (c, i) {
      wrap.appendChild(h('div.row-item',
        h('div.grid-2',
          field('Version', text(c, 'version', { placeholder: '1.0.1' })),
          field('Date', text(c, 'date', { type: 'date' })),
          field('Notes', linesArea(c, 'notes', { placeholder: 'One change per line.' }), { cls: 'span-all' })),
        rowTools(app.changelog, i, function () { changed(true); }, 'changelog entry')));
    });
    return wrap;
  }

  function addApp() {
    var n = 1, id = 'new-app';
    var ids = state.apps.map(function (a) { return a.id; });
    while (ids.indexOf(id) >= 0) id = 'new-app-' + (++n);
    state.apps.push({
      id: id, slug: id, name: 'New app', monogram: 'NA', tagline: '', description: '', features: [],
      version: '', platform: 'Windows 10 / 11 (64-bit)', requirements: '', size: '', releaseDate: '',
      status: 'coming-soon', file: '', fileName: '', downloadLabel: 'Download for Windows',
      screenshots: [], releaseNotes: '', changelog: []
    });
    state.appIndex = state.apps.length - 1;
    changed(true);
  }

  function confirmRemoveApp(i) {
    var app = state.apps[i];
    var live = state.publishedIds.indexOf(app.id) >= 0;
    ask('Delete ' + (app.name || 'this app') + '?',
      [live ? 'When you publish, its card, its page at /apps/' + app.id + ' and its changelog are removed from the site.' : 'This app has not been published yet.',
        'You can undo with "Discard" until you publish.'],
      'Delete app', true).then(function (yes) {
      if (!yes) return;
      state.apps.splice(i, 1);
      state.appIndex = Math.max(0, Math.min(state.appIndex, state.apps.length - 1));
      changed(true);
    });
  }

  // ---------- Projects tab ----------
  function renderSites() {
    var root = $('#site-list');
    root.textContent = '';
    state.sites.forEach(function (s, i) {
      root.appendChild(h('article.panel.site-card',
        h('div.editor-head', h('h2', s.name || 'Untitled project'),
          s.url ? h('a.icon-btn', { href: s.url, target: '_blank', rel: 'noopener' }, 'Open site') : null),
        h('div.grid-2',
          field('Name', text(s, 'name', { maxlength: 80 })),
          field('Link', text(s, 'url', { type: 'url', placeholder: 'https://...' })),
          field('Monogram', text(s, 'monogram', { maxlength: 3 })),
          field('Category', text(s, 'category', { maxlength: 40 })),
          field('Description', area(s, 'about', { maxlength: 600 }), { cls: 'span-all' })),
        rowTools(state.sites, i, function () { changed(true); }, 'project')));
    });
    if (!state.sites.length) root.appendChild(h('p.muted', 'No projects yet.'));
  }

  // ---------- validation before publish (the server checks again) ----------
  function problems() {
    var out = [];
    var ids = {};
    state.apps.forEach(function (a) {
      var n = a.name || 'An app';
      if (!String(a.name || '').trim()) out.push('An app has no name.');
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id || '')) out.push(n + ': the page address may only use lowercase letters, numbers and single dashes.');
      if (ids[a.id]) out.push(n + ': another app already uses the address "' + a.id + '".');
      ids[a.id] = true;
      if (!String(a.tagline || '').trim()) out.push(n + ': add a tagline.');
      if (!String(a.description || '').trim()) out.push(n + ': add a description.');
      if (a.status !== 'coming-soon') { var e = checkUrl(a.file, true); if (e) out.push(n + ': ' + e); }
      (a.changelog || []).forEach(function (c, i) { if (!String(c.version || '').trim()) out.push(n + ': changelog entry ' + (i + 1) + ' needs a version.'); });
      (a.screenshots || []).forEach(function (s, i) { var e2 = checkUrl(s.src, true); if (e2) out.push(n + ': screenshot ' + (i + 1) + ': ' + e2.replace('A download link', 'An image link')); });
    });
    state.sites.forEach(function (s) {
      var n = s.name || 'A project';
      if (!String(s.name || '').trim()) out.push('A project has no name.');
      var e = checkUrl(s.url, true);
      if (e || String(s.url || '').charAt(0) === '/') out.push(n + ': ' + (e || 'use a full https:// link.').replace('A download link', 'A link'));
      if (!String(s.about || '').trim()) out.push(n + ': add a description.');
    });
    return out;
  }

  function summary() {
    var pub = JSON.parse(state.published);
    var out = [];
    var old = {};
    pub.apps.forEach(function (a) { old[a.id] = a; });
    state.apps.forEach(function (a) {
      var o = old[a.id];
      if (!o) out.push('Add app: ' + a.name);
      else if (o.file !== a.file) out.push(a.name + ': new download link' + (a.version ? ' (v' + a.version + ')' : ''));
      else if (JSON.stringify(o) !== JSON.stringify(a)) out.push('Update ' + a.name);
    });
    pub.apps.forEach(function (a) { if (!state.apps.some(function (x) { return x.id === a.id; })) out.push('Remove app: ' + a.name); });
    if (JSON.stringify(pub.apps.map(function (a) { return a.id; })) !== JSON.stringify(state.apps.map(function (a) { return a.id; })) &&
      pub.apps.length === state.apps.length) out.push('Reorder apps');
    if (JSON.stringify(pub.sites) !== JSON.stringify(state.sites)) out.push('Update projects');
    return out;
  }

  // ---------- dialog ----------
  function ask(title, body, okLabel, danger) {
    var d = $('#dialog');
    d.textContent = '';
    return new Promise(function (resolve) {
      var done = function (v) { d.close(); resolve(v); };
      d.appendChild(h('h2', title));
      d.appendChild(Array.isArray(body) && body.length && body[0].charAt(0) === '•'
        ? h('ul', body.map(function (b) { return h('li', b.slice(1).trim()); }))
        : h('div', (Array.isArray(body) ? body : [body]).map(function (b) { return h('p.muted', b); })));
      d.appendChild(h('div.row-end',
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: function () { done(false); } }, 'Cancel'),
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: function () { done(true); }, style: danger ? 'background:#ff6b6b;color:#05080f' : null }, okLabel)));
      d.addEventListener('cancel', function () { resolve(false); }, { once: true });
      d.showModal();
    });
  }

  // ---------- publish ----------
  function publish() {
    var issues = problems();
    if (issues.length) {
      ask('Fix these first', issues.map(function (x) { return '• ' + x; }), 'OK').then(function () {});
      return;
    }
    var items = summary();
    ask('Publish ' + items.length + ' change' + (items.length === 1 ? '' : 's') + '?',
      items.map(function (x) { return '• ' + x; }).concat(state.store === 'github' ? ['• Saved as one commit on GitHub. The site updates in about a minute.'] : []),
      'Publish').then(function (yes) {
      if (!yes) return;
      state.busy = true;
      updateBar();
      $('#save-state').textContent = 'Publishing...';
      api('PUT', '/api/content', { apps: state.apps, sites: state.sites, base: state.base }).then(function (r) {
        if (r.base) state.base = r.base;
        state.published = snapshot();
        state.publishedIds = state.apps.map(function (a) { return a.id; });
        dropDraft();
        render();
        if (r.unchanged) { notice('ok', 'Nothing to publish: the site already has this content.'); return; }
        var msg = h('span', 'Published. ');
        if (r.commit && r.commit.url) msg.appendChild(h('a', { href: r.commit.url, target: '_blank', rel: 'noopener' }, 'View the commit'));
        msg.appendChild(document.createTextNode(state.store === 'github' ? ' · Waiting for Vercel to deploy...' : ' · Saved to local files.'));
        notice('ok', msg);
        if (state.store === 'github') waitForDeploy();
      }).catch(function (e) {
        if (e.status === 401) { showLogin(e.message); return; }
        if (e.status === 409) {
          notice('error', e.message + ' Your draft is kept in this browser.',
            h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: function () { load(true); } }, 'Reload latest'));
          return;
        }
        notice('error', 'Could not publish: ' + e.message);
      }).then(function () { state.busy = false; updateBar(); });
    });
  }

  // Polls the public apps.json until the new deployment serves the published content.
  function waitForDeploy() {
    var want = JSON.stringify(state.apps);
    var tries = 0;
    (function poll() {
      tries++;
      fetch('/apps.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (live) {
        if (JSON.stringify(live) === want) {
          notice('ok', h('span', 'Live now. ', h('a', { href: '/', target: '_blank', rel: 'noopener' }, 'Open the site')));
          return;
        }
        if (tries < 40) setTimeout(poll, 6000);
        else notice('', 'Published, but the site has not updated after 4 minutes. Check the deployment in your Vercel dashboard.');
      }).catch(function () { if (tries < 40) setTimeout(poll, 6000); });
    })();
  }

  // ---------- views ----------
  function render() {
    document.querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === state.tab)); });
    document.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== state.tab; });
    if (state.tab === 'downloads') renderDownloads();
    if (state.tab === 'apps') renderApps();
    if (state.tab === 'projects') renderSites();
    updateBar();
  }

  function showLogin(msg) {
    $('#app-view').hidden = true;
    $('#login-view').hidden = false;
    var err = $('#login-error');
    err.hidden = !msg;
    err.textContent = msg || '';
    setTimeout(function () { $('#password').focus(); }, 0);
  }

  function load(ignoreDraft) {
    clearNotice();
    $('#login-view').hidden = true;
    $('#app-view').hidden = false;
    $('#save-state').textContent = 'Loading...';
    return api('GET', '/api/content').then(function (r) {
      state.store = r.store;
      state.base = r.base;
      state.published = JSON.stringify({ apps: r.apps, sites: r.sites });
      state.publishedIds = r.apps.map(function (a) { return a.id; });
      state.apps = clone(r.apps);
      state.sites = clone(r.sites);
      var draft = !ignoreDraft && loadDraft();
      if (draft && JSON.stringify({ apps: draft.apps, sites: draft.sites }) !== state.published) {
        var stale = JSON.stringify(draft.base) !== JSON.stringify(r.base);
        state.apps = draft.apps;
        state.sites = draft.sites;
        notice(stale ? 'error' : '', stale
          ? 'Restored your unpublished draft, but the site changed since you started it. Publishing will be refused until you reload.'
          : 'Restored your unpublished changes from last time.',
          h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: discard }, 'Discard draft'));
      }
      if (state.store === 'local') toast('Local mode: changes are written to files on this computer.');
      render();
    }).catch(function (e) {
      if (e.status === 401) showLogin();
      else notice('error', 'Could not load content: ' + e.message, h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: function () { load(); } }, 'Try again'));
    });
  }

  function discard() {
    ask('Discard unpublished changes?', 'The editor goes back to what is live on the site.', 'Discard', true).then(function (yes) {
      if (!yes) return;
      var pub = JSON.parse(state.published);
      state.apps = pub.apps;
      state.sites = pub.sites;
      state.openRelease = null;
      state.appIndex = 0;
      dropDraft();
      clearNotice();
      render();
    });
  }

  function init() {
    $('#login-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      $('#login-error').hidden = true;
      api('POST', '/api/login', { password: $('#password').value }).then(function () {
        $('#password').value = '';
        load();
      }).catch(function (err) {
        $('#login-error').textContent = err.message;
        $('#login-error').hidden = false;
      }).then(function () { btn.disabled = false; });
    });
    $('#logout-btn').addEventListener('click', function () {
      var go = function () { api('POST', '/api/logout', {}).catch(function () {}).then(function () { showLogin(); }); };
      if (!isDirty()) return go();
      ask('Sign out?', 'Your unpublished changes stay saved in this browser.', 'Sign out').then(function (yes) { if (yes) go(); });
    });
    $('#publish-btn').addEventListener('click', publish);
    $('#discard-btn').addEventListener('click', discard);
    $('#add-app').addEventListener('click', addApp);
    $('#add-site').addEventListener('click', function () {
      state.sites.push({ name: 'New project', url: '', monogram: 'NP', category: '', about: '' });
      changed(true);
    });
    document.querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); state.openRelease = null; render(); });
    });
    window.addEventListener('beforeunload', function (e) {
      if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
    });

    api('GET', '/api/session').then(function (r) {
      if (r.setupError) { showLogin(r.setupError); $('#login-form button[type="submit"]').disabled = true; return; }
      if (r.signedIn) load(); else showLogin();
    }).catch(function () { showLogin('Could not reach the server. The admin needs the Vercel API routes (or scripts/dev-server.js locally).'); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
