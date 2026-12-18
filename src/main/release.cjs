// New versions: asks fortnite.polaris.fm which version is the latest (its size, SHA-256 and patch notes, published by the
// site's build from the release), downloads the installer from polaris.fm into userData/updates on its own, and runs it on
// request. The installer updates in place and keeps the data. If the site can't be reached, the same release is read
// from the repository's release page instead.
const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');

// The update is only ever fetched from polaris.fm (or the release itself), and only run when its SHA-256 matches the
// hash published for the release (checked after the download and again right before it runs).
const SITE = 'https://fortnite.polaris.fm/data/release';
// just the newest version number, straight from the release (the site's copy can trail a fresh release by a few minutes)
const TIP = 'https://polaris.fm/latest';
const UPDATE_HOSTS = /^(polaris\.fm|fortnite\.polaris\.fm|github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|[a-z0-9-]+\.githubusercontent\.com)$/i;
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
  // what the last check saved, compared again with the version running now: right after an update the new app opens with
  // the old app's "a newer version is out", which is this version
  const saved = () => { const r = latest || get('release', null); return r ? { ...r, current: current(), newer: newer(r.version, current()) } : null; };
  const isFix = (a, b) => { const x = parse(a), y = parse(b); return x[0] === y[0] && x[1] === y[1]; };
  const state = () => ({ latest: saved(), download: dl, current: current(), autoDownload: get('autoDownload', true), updateOnOpen: get('updateOnOpen', true) });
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
    if (inFlight) return inFlight;
    inFlight = (async () => {
      // the site's copy has the size, checksum and notes; if the release itself is already newer than that copy,
      // read the release directly, so "Update now" always goes to the newest version
      const [site, tip] = await Promise.all([fromSite().catch((e) => { console.log('[release] site:', e.message); return null; }), fetchJson(TIP).catch(() => null)]);
      let info = site;
      if (!info || (tip && /^\d+\.\d+\.\d+$/.test(tip.version || '') && newer(tip.version, info.version))) info = await fromRepo();
      const { version } = info;
      const asset = !!info.download;
      latest = { ...info, current: current(), newer: newer(version, current()), checked: Date.now() };
      set('release', latest);
      push();
      if (latest.newer) {
        // a fix (only the last number changed, 0.4.0 -> 0.4.1) shows the update arrow without a Windows notification;
        // a feature update (0.4 -> 0.5) also notifies
        if (!manual && get('releaseNotified', '') !== version && !isFix(version, current())) { set('releaseNotified', version); notify(`Polaris ${version} is out`, (get('autoDownload', true) ? `A ${Math.round((latest.size || 0) / 1048576)} MB update, downloading now. Click the green arrow in Polaris to see what's new and update.` : `A ${Math.round((latest.size || 0) / 1048576)} MB update. Open Polaris to see what's new.`), 'patchnotes'); }
        if (get('autoDownload', true) && asset) download().catch(() => {});
      }
      return latest;
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  // the latest version as fortnite.polaris.fm publishes it (tools/web/releases.cjs)
  async function fromSite() {
    const r = await fetchJson(`${SITE}/latest.json`);
    if (!/^\d+\.\d+\.\d+$/.test(r.version || '')) throw new Error('no version');
    return { version: r.version, title: r.title || null, page: 'https://fortnite.polaris.fm/#patchnotes', download: r.download || null, size: r.size || 0, name: 'Polaris-Setup.exe',
      sha256: /^[0-9a-f]{64}$/.test(r.sha256 || '') ? r.sha256 : null, published: r.published || null, notes: String(r.notes || '').slice(0, 8000) };
  }
  // the same, straight from the release, if the site is down
  async function fromRepo() {
    if (!repo) throw new Error('NO_REPOSITORY');
    const r = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`);
    const version = String(r.tag_name || '').replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error('release has no version tag');
    const asset = (r.assets || []).find(a => /\.exe$/i.test(a.name || ''));
    return { version, title: r.name || null, page: 'https://fortnite.polaris.fm/#patchnotes', download: asset ? `https://polaris.fm/download/v${version}` : null, size: asset ? asset.size : 0, name: asset ? asset.name : 'Polaris-Setup.exe',
      sha256: asset && /^sha256:[0-9a-f]{64}$/i.test(asset.digest || '') ? asset.digest.slice(7).toLowerCase() : null, published: r.published_at || null, notes: String(r.body || '').slice(0, 8000) };
  }
  // every version with its notes, for the Patch notes page
  async function history() {
    try { const r = await fetchJson(`${SITE}/all.json`); if (Array.isArray(r.releases)) return r.releases; } catch (e) { console.log('[release] history:', e.message); }
    const list = await fetchJson(`https://api.github.com/repos/${repo}/releases?per_page=100`);
    return list.filter(x => !x.draft && /^v\d+\.\d+\.\d+$/.test(x.tag_name || '')).map(x => { const exe = (x.assets || []).find(a => a.name === 'Polaris-Setup.exe'); return { version: x.tag_name.slice(1), title: x.name, published: x.published_at, notes: x.body || '', size: exe ? exe.size : null }; });
  }

  // Downloads the latest installer once; a finished file of the right size is reused. If a newer version turns up while
  // an older one is still downloading, the newer one is downloaded right after it.
  let dlWait = null, dlFor = null;
  function download() {
    const want = saved()?.version || null;
    if (dlWait && dlFor === want) return dlWait;
    const prev = dlWait;
    const p = (prev ? prev.catch(() => {}) : Promise.resolve()).then(downloadNow).finally(() => { if (dlWait === p) { dlWait = null; dlFor = null; } });
    dlWait = p; dlFor = want;
    return p;
  }
  async function downloadNow() {
    const l = saved();
    if (!l || !l.newer || !l.size) throw new Error('NOTHING_TO_DOWNLOAD');
    if (!l.sha256) throw new Error('NO_CHECKSUM');
    const okUrl = l.download === `https://polaris.fm/download/v${l.version}` || String(l.download || '').startsWith(`https://github.com/${repo}/releases/download/`);
    if (!okUrl) throw new Error('UNEXPECTED_DOWNLOAD_URL');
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

  // Runs the downloaded installer, which updates this install in place, then quits so its files can be replaced. Always
  // the newest: if a newer version came out after the one already downloaded, that one is fetched first, so someone
  // who skipped several updates goes straight to the latest in one step.
  async function install() {
    await check(true).catch((e) => console.log('[release] check before install:', e.message));
    const l = saved();
    if (l?.newer && !(dl && dl.done && dl.version === l.version)) await download();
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
    // development only: the whole update runs, then stops short of starting the installer (it would update this PC's
    // installed Polaris); a file says it got there. Packaged builds never read this.
    if (!app.isPackaged && process.env.POLARIS_UPDATE_DRY) { fs.writeFileSync(path.join(dir(), 'dry-run.json'), JSON.stringify({ version: dl.version, args, at: Date.now() })); const fake = new (require('node:events'))(); fake.unref = () => {}; return fake; }
    const env = { ...process.env }; delete env.PORTABLE_EXECUTABLE_FILE; delete env.PORTABLE_EXECUTABLE_DIR; delete env.PORTABLE_EXECUTABLE_APP_FILENAME;
    fs.writeFileSync(path.join(dir(), 'auto-update.json'), JSON.stringify({ version: dl.version, at: Date.now() }));
    return spawn(dl.file, args, { detached: true, stdio: 'ignore', cwd: path.dirname(dl.file), env, windowsHide: false });
  }

  // "Update now": downloads (or waits for the download already running), checks it against GitHub's checksum, then
  // starts the installer quietly (/S: no unpack splash) in update mode. `show` gets each step for the updating window.
  // The installer opens its own updating window and takes the single-instance lock, which closes this app; if it
  // exits before that, or never gets there, this rejects so the window can offer to try again.
  async function update(show) {
    // always the newest: look again first, in case a newer version came out since the last check
    show({ phase: 'download', title: 'Finding the newest version', sub: 'Asking polaris.fm', pct: null });
    await check(true).catch((e) => console.log('[release] check before update:', e.message));
    const l = saved();
    if (!l || !l.newer) throw new Error('NOTHING_TO_UPDATE');
    const v = l.version, mb = (b) => Math.max(0, Math.round(b / 1048576));
    for (let tries = 0; !(dl && dl.done && dl.version === v); tries++) {
      if (tries > 2) throw new Error('NOT_DOWNLOADED');
      show({ phase: 'download', title: 'Downloading update', sub: 'Connecting to polaris.fm', pct: null, version: v });
      onProgress = () => { if (dl && dl.active && !dl.done && dl.total) show({ phase: 'download', title: 'Downloading update', bytes: dl.bytes, total: dl.total, pct: dl.pct, version: v }); };
      onProgress();
      try { await download(); } finally { onProgress = null; }
      if (dl && dl.error) throw new Error(dl.error);
    }
    show({ phase: 'verify', title: 'Checking the file', sub: 'Matching it to the published checksum', pct: null, version: v });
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

  // Update as Polaris opens (Settings -> Update when Polaris opens, on by default): true when a newer version with a
  // checked installer is out and this one wasn't just tried. A try that didn't take (Polaris opening again on the old
  // version within 6 hours) isn't repeated on every start; the green arrow still updates by hand.
  async function dueOnOpen() {
    if (!get('updateOnOpen', true) || (!app.isPackaged && !process.env.POLARIS_RELEASE_TEST_VERSION)) return false;
    const l = await check(true).catch((e) => { console.log('[release] check on open:', e.message); return saved(); });
    if (!l?.newer || !l.download || !l.sha256) return false;
    const tried = get('updateTried', null);
    if (tried && tried.version === l.version && Date.now() - tried.at < 6 * HOUR) return false;
    set('updateTried', { version: l.version, at: Date.now() });
    return true;
  }

  function schedule() {
    setTimeout(() => check().catch(() => {}), 20 * 1000);
    setInterval(() => check().catch(() => {}), HOUR / 2);
  }
  // when the window is opened again after a while, look straight away instead of waiting for the timer
  const freshen = () => { const at = saved()?.checked || 0; if (Date.now() - at > 10 * 60 * 1000) check().catch(() => {}); };

  return { check, freshen, history, download, install, update, state, schedule, dueOnOpen, latest: saved, repo: () => repo, newer, isFix, setAutoDownload: (on) => { set('autoDownload', !!on); push(); return state(); }, setUpdateOnOpen: (on) => { set('updateOnOpen', !!on); push(); return state(); } };
};
