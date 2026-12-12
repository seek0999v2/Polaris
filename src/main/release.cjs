// New versions: asks GitHub for the latest release of this repository (package.json "repository"), downloads the
// installer into userData/updates on its own, and runs it on request. The installer updates in place and keeps the data.
const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');

// The update is only ever fetched from GitHub, and only run when its SHA-256 matches the hash GitHub publishes
// for the release asset (checked after the download and again right before it runs).
const UPDATE_HOSTS = /^(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|[a-z0-9-]+\.githubusercontent\.com)$/i;
const sha256File = (file) => new Promise((resolve, reject) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex'))); });

module.exports = function createRelease({ app, get, set, send, notify, quit }) {
  const pkg = require('../../package.json');
  const repo = String((!app.isPackaged && process.env.POLARIS_RELEASE_REPO) || (pkg.repository && pkg.repository.url) || pkg.repository || '')
    .replace(/^github:/, '').replace(/^git\+/, '').replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  const HOUR = 60 * 60 * 1000;
  const current = () => (!app.isPackaged && process.env.POLARIS_RELEASE_TEST_VERSION) || app.getVersion();
  const dir = () => path.join(app.getPath('userData'), 'updates');
  let latest = null, inFlight = null;
  let dl = null; // { version, pct, bytes, total, file, done, error }

  const parse = (v) => String(v || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const newer = (a, b) => { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  const state = () => ({ latest: latest || get('release', null), download: dl, current: current(), autoDownload: get('autoDownload', true) });
  let onProgress = null; // the updating window, while it is open
  const push = () => { send('release:state', state()); onProgress?.(); };

  const headers = (extra = {}) => ({ 'User-Agent': 'Polaris/' + app.getVersion(), ...extra });
  function request(url, opts, hops = 0) {
    return new Promise((resolve, reject) => {
      const req = https.get(url, { headers: headers(opts.headers), timeout: opts.timeout || 15000 }, (r) => {
        if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && hops < 5) {
          r.resume(); const next = new URL(r.headers.location, url);
          if (next.protocol !== 'https:' || !UPDATE_HOSTS.test(next.hostname)) return reject(new Error('redirect to an unexpected host'));
          return request(next.href, opts, hops + 1).then(resolve, reject);
        }
        if (r.statusCode !== 200) { r.resume(); return reject(new Error('HTTP ' + r.statusCode)); }
        resolve(r);
      });
      req.on('timeout', () => req.destroy(new Error('timed out')));
      req.on('error', reject);
    });
  }
  async function fetchJson(url) {
    const r = await request(url, { headers: { Accept: 'application/vnd.github+json' } });
    let body = ''; r.setEncoding('utf8');
    for await (const d of r) body += d;
    return JSON.parse(body);
  }

  async function check(manual = false) {
    if (!repo) throw new Error('NO_REPOSITORY');
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const r = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`);
      const version = String(r.tag_name || '').replace(/^v/i, '');
      if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error('release has no version tag');
      const asset = (r.assets || []).find(a => /\.exe$/i.test(a.name || ''));
      latest = {
        version, current: current(), newer: newer(version, current()),
        page: r.html_url, download: asset ? asset.browser_download_url : r.html_url, size: asset ? asset.size : 0, name: asset ? asset.name : 'Polaris-Setup.exe',
        sha256: asset && /^sha256:[0-9a-f]{64}$/i.test(asset.digest || '') ? asset.digest.slice(7).toLowerCase() : null,
        published: r.published_at || null, notes: String(r.body || '').slice(0, 4000), checked: Date.now(),
      };
      set('release', latest);
      push();
      if (latest.newer) {
        if (!manual && get('releaseNotified', '') !== version) { set('releaseNotified', version); notify(`Polaris ${version} is out`, get('autoDownload', true) ? 'It is downloading now. Click the green arrow in Polaris to update.' : 'Open Polaris to download the new version.', 'settings'); }
        if (get('autoDownload', true) && asset) download().catch(() => {});
      }
      return latest;
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  // Downloads the latest installer once; a finished file of the right size is reused.
  let dlWait = null;
  function download() { if (!dlWait) dlWait = downloadNow().finally(() => { dlWait = null; }); return dlWait; }
  async function downloadNow() {
    const l = latest || get('release', null);
    if (!l || !l.newer || !l.size) throw new Error('NOTHING_TO_DOWNLOAD');
    if (!l.sha256) throw new Error('NO_CHECKSUM');
    if (!String(l.download || '').startsWith(`https://github.com/${repo}/releases/download/`)) throw new Error('UNEXPECTED_DOWNLOAD_URL');
    if (dl && dl.version === l.version && !dl.error && (dl.done || dl.active)) return dl;
    const file = path.join(dir(), `Polaris-Setup-${l.version}.exe`), part = file + '.part';
    await fsp.mkdir(dir(), { recursive: true });
    try { const st = await fsp.stat(file); if (st.size === l.size && await sha256File(file) === l.sha256) { dl = { version: l.version, pct: 100, bytes: st.size, total: st.size, file, sha256: l.sha256, done: true }; push(); return dl; } } catch { /* not there yet */ }
    for (const f of await fsp.readdir(dir()).catch(() => [])) if (f !== path.basename(file)) fsp.rm(path.join(dir(), f), { force: true }).catch(() => {});
    dl = { version: l.version, pct: 0, bytes: 0, total: l.size, file, done: false, active: true, error: null };
    push();
    try {
      const r = await request(l.download, { headers: { Accept: 'application/octet-stream' }, timeout: 60000 });
      const ws = fs.createWriteStream(part);
      let lastPush = 0;
      await new Promise((resolve, reject) => {
        r.on('data', (chunk) => { dl.bytes += chunk.length; dl.pct = Math.min(99, Math.floor(100 * dl.bytes / dl.total)); if (Date.now() - lastPush > 250) { lastPush = Date.now(); push(); } });
        r.on('error', reject); ws.on('error', reject);
        r.pipe(ws); ws.on('finish', resolve);
      });
      const st = await fsp.stat(part);
      if (st.size !== l.size) throw new Error(`download incomplete (${st.size} of ${l.size} bytes)`);
      if (await sha256File(part) !== l.sha256) throw new Error('the download does not match the published checksum');
      await fsp.rename(part, file);
      dl = { version: l.version, pct: 100, bytes: st.size, total: st.size, file, sha256: l.sha256, done: true };
      push();
      notify(`Polaris ${l.version} is ready`, 'Click the green arrow in Polaris to update.', 'settings');
      return dl;
    } catch (e) {
      await fsp.rm(part, { force: true }).catch(() => {});
      dl = { version: l.version, pct: 0, bytes: 0, total: l.size, file, done: false, error: e.message };
      push();
      throw e;
    }
  }

  // Runs the downloaded installer, which updates this install in place, then quits so its files can be replaced.
  async function install() {
    await verify();
    const child = spawnInstaller(['--setup']);
    child.unref();
    setTimeout(() => quit(), 400);
    return true;
  }
  async function verify() {
    if (!dl || !dl.done) throw new Error('NOT_DOWNLOADED');
    const st = await fsp.stat(dl.file); if (st.size !== dl.total) { dl = null; throw new Error('NOT_DOWNLOADED'); }
    if (!dl.sha256 || await sha256File(dl.file) !== dl.sha256) { await fsp.rm(dl.file, { force: true }).catch(() => {}); dl = null; push(); throw new Error('CHECKSUM_MISMATCH'); }
  }
  function spawnInstaller(args) {
    const env = { ...process.env }; delete env.PORTABLE_EXECUTABLE_FILE; delete env.PORTABLE_EXECUTABLE_DIR; delete env.PORTABLE_EXECUTABLE_APP_FILENAME;
    fs.writeFileSync(path.join(dir(), 'auto-update.json'), JSON.stringify({ version: dl.version, at: Date.now() }));
    return spawn(dl.file, args, { detached: true, stdio: 'ignore', cwd: path.dirname(dl.file), env, windowsHide: false });
  }

  // "Update now": downloads (or waits for the download already running), checks it against GitHub's checksum, then
  // starts the installer quietly (/S: no unpack splash) in update mode. `show` gets each step for the updating window.
  // The installer opens its own updating window and takes the single-instance lock, which closes this app; if it
  // exits before that, or never gets there, this rejects so the window can offer to try again.
  async function update(show) {
    const l = latest || get('release', null);
    if (!l || !l.newer) throw new Error('NOTHING_TO_UPDATE');
    const v = l.version, mb = (b) => Math.max(0, Math.round(b / 1048576));
    if (!(dl && dl.done && dl.version === v)) {
      show({ phase: 'download', title: 'Downloading update', sub: 'Connecting to GitHub', pct: null, version: v });
      onProgress = () => { if (dl && dl.active && !dl.done && dl.total) show({ phase: 'download', title: 'Downloading update', bytes: dl.bytes, total: dl.total, pct: dl.pct, version: v }); };
      onProgress();
      try { await download(); } finally { onProgress = null; }
    }
    show({ phase: 'verify', title: 'Checking the file', sub: 'Matching it to GitHub’s checksum', pct: null, version: v });
    await verify();
    show({ phase: 'handoff', title: 'Getting ready', sub: 'Polaris closes and reopens on its own', pct: null, version: v });
    const child = spawnInstaller(['/S', '--setup', '--update']);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('INSTALLER_SLOW')), 3 * 60 * 1000);
      child.once('error', (e) => { clearTimeout(t); reject(e); });
      child.once('exit', (code) => { clearTimeout(t); reject(new Error('INSTALLER_EXITED ' + code)); });
      child.unref();
      // resolves never on success: the installer's lock closes this app first
    });
  }

  function schedule() {
    setTimeout(() => check().catch(() => {}), 20 * 1000);
    setInterval(() => check().catch(() => {}), HOUR);
  }

  return { check, download, install, update, state, schedule, latest: () => latest || get('release', null), repo: () => repo, newer, setAutoDownload: (on) => { set('autoDownload', !!on); push(); return state(); } };
};
