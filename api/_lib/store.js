// Where site content is read from and written to.
//   GitHub (production): every save is one commit on GITHUB_BRANCH. Vercel sees the
//   push and redeploys, so the public site stays plain static files.
//   Local (LOCAL_CONTENT_DIR set): reads and writes files on disk, for scripts/dev-server.js.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./http');

const blobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
};

// ---------- GitHub ----------
function githubStore() {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  // accept "owner/repo" as well as a pasted https://github.com/owner/repo(.git) link
  const repo = (process.env.GITHUB_REPO || '').trim()
    .replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const branch = (process.env.GITHUB_BRANCH || '').trim() || 'main';
  if (!token) {
    throw new HttpError(503, 'Saving is not set up: GITHUB_TOKEN is missing in this deployment. Add it in Vercel for the Production environment, then redeploy.');
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new HttpError(503, repo
      ? 'Saving is not set up: GITHUB_REPO is "' + repo + '". It must look like theflighttechofficial/TheFlightTechLabs.'
      : 'Saving is not set up: GITHUB_REPO is missing in this deployment. Add it in Vercel for the Production environment, then redeploy.');
  }
  const base = 'https://api.github.com/repos/' + repo;

  async function gh(method, url, body) {
    const r = await fetch(base + url, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'flighttechlabs-admin',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 404 && method === 'GET' && url.startsWith('/contents/')) return null;
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 401) throw new HttpError(502, 'GitHub rejected the token. Check GITHUB_TOKEN in Vercel.');
      if (r.status === 403 || r.status === 404) throw new HttpError(502, 'GitHub refused access. The token needs "Contents: Read and write" on ' + repo + '.');
      const e = new HttpError(502, 'GitHub error ' + r.status + ': ' + (data.message || 'unknown'));
      e.githubStatus = r.status;
      throw e;
    }
    return data;
  }

  const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
  const head = async () => (await gh('GET', '/git/ref/heads/' + encodeURIComponent(branch))).object.sha;

  return {
    kind: 'github',
    async read(paths) {
      const ref = await head();
      const out = {};
      await Promise.all(paths.map(async (p) => {
        const f = await gh('GET', '/contents/' + encPath(p) + '?ref=' + ref);
        out[p] = f ? { content: Buffer.from(f.content, 'base64').toString('utf8'), sha: f.sha } : null;
      }));
      return { ref, files: out };
    },
    // changes: [{ path, content }] where content === null deletes the file.
    // expected: { path: blobSha } of files the editor loaded; a mismatch means someone else changed them.
    async commit(changes, message, expected) {
      const ref = await head();
      const now = await this.read(Object.keys(expected));
      for (const [p, sha] of Object.entries(expected)) {
        const cur = now.files[p] ? now.files[p].sha : null;
        if (cur !== sha) throw new HttpError(409, p + ' changed since you loaded the editor. Reload to get the latest version.');
      }
      const parent = await gh('GET', '/git/commits/' + ref);
      const tree = await gh('POST', '/git/trees', {
        base_tree: parent.tree.sha,
        tree: changes.map((c) => (c.content === null
          ? { path: c.path, mode: '100644', type: 'blob', sha: null }
          : { path: c.path, mode: '100644', type: 'blob', content: c.content })),
      });
      const commit = await gh('POST', '/git/commits', { message, tree: tree.sha, parents: [ref] });
      try {
        await gh('PATCH', '/git/refs/heads/' + encodeURIComponent(branch), { sha: commit.sha, force: false });
      } catch (e) {
        if (e.githubStatus === 422) throw new HttpError(409, 'The branch moved while saving. Reload and try again.');
        throw e;
      }
      return { sha: commit.sha, url: 'https://github.com/' + repo + '/commit/' + commit.sha };
    },
  };
}

// ---------- Local files ----------
function localStore(dir) {
  const abs = (p) => {
    const full = path.resolve(dir, p);
    if (!full.startsWith(path.resolve(dir) + path.sep)) throw new HttpError(400, 'Bad path.');
    return full;
  };
  const readOne = (p) => {
    try {
      const content = fs.readFileSync(abs(p), 'utf8');
      return { content, sha: blobSha(content) };
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  };
  return {
    kind: 'local',
    async read(paths) {
      const files = {};
      paths.forEach((p) => { files[p] = readOne(p); });
      return { ref: 'local', files };
    },
    async commit(changes, message, expected) {
      for (const [p, sha] of Object.entries(expected)) {
        const cur = readOne(p);
        if ((cur ? cur.sha : null) !== sha) throw new HttpError(409, p + ' changed since you loaded the editor. Reload to get the latest version.');
      }
      changes.forEach((c) => {
        const full = abs(c.path);
        if (c.content === null) { fs.rmSync(full, { force: true }); return; }
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, c.content);
      });
      return { sha: 'local', url: null, message };
    },
  };
}

function getStore() {
  const dir = process.env.LOCAL_CONTENT_DIR;
  return dir !== undefined ? localStore(dir || process.cwd()) : githubStore();
}

module.exports = { getStore, blobSha };
