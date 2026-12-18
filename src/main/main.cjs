const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, shell, nativeImage, powerMonitor, safeStorage, screen, clipboard, dialog } = require('electron');
const path = require('node:path');
// launch timing, for finding what makes the first window slow (POLARIS_BOOT_TRACE=1 prints it)
const boot = (n) => { if (process.env.POLARIS_BOOT_TRACE) console.log('[boot]', n, process.uptime().toFixed(3) + 's'); };
boot('main.cjs starts');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');
// A main-process error while starting used to leave Electron's error box on screen, and that stuck, hidden copy kept the
// update's files locked, so the next update ran the same broken files again (0.7.0). Until a window has loaded, an
// error is written to %TEMP%\polaris-crash.log and the app quits; the version that started the update then says the
// update didn't finish and offers to try again. POLARIS_SMOKE=1 (the release build's start check) quits on any error,
// and exits 0 once the first page has drawn.
let startedOk = false;
process.on('uncaughtException', (e) => {
  try { fs.appendFileSync(path.join(require('node:os').tmpdir(), 'polaris-crash.log'), `${new Date().toISOString()} ${process.execPath}\n${e && e.stack || e}\n\n`); } catch { /* nowhere to write */ }
  if (!startedOk || process.env.POLARIS_SMOKE === '1') { console.error(e); app.exit(1); return; }
  try { dialog.showErrorBox('Polaris hit an error', String(e && e.stack || e).slice(0, 1500)); } catch { /* no dialog */ }
});
app.on('browser-window-created', (_e, w) => w.webContents.once('did-finish-load', () => { startedOk = true; }));
if (process.env.POLARIS_SMOKE === '1') setTimeout(() => { console.error('smoke: not done within 240 s'); app.exit(2); }, 240000).unref();

// ---------- security guards ----------
// Every IPC handler only answers Polaris's own pages (the files in src/renderer), so a page that is not ours can never
// reach the filesystem, the shell or the Epic account, even if a window were somehow pointed at one.
const PAGES = pathToFileURL(path.join(__dirname, '..', 'renderer')).href.toLowerCase() + '/';
const ownPage = (e) => String(e?.senderFrame?.url || '').toLowerCase().startsWith(PAGES);
for (const m of ['handle', 'handleOnce']) {
  const orig = ipcMain[m].bind(ipcMain);
  ipcMain[m] = (channel, fn) => orig(channel, (e, ...args) => { if (!ownPage(e)) throw new Error('blocked: not a Polaris page'); return fn(e, ...args); });
}
// links open in the browser only when they are plain https
const safeExternal = (url) => { try { const u = new URL(String(url)); if (u.protocol === 'https:') { shell.openExternal(u.href); return true; } } catch { /* not a URL */ } return false; };
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (ev) => ev.preventDefault());
  wc.on('will-redirect', (ev) => ev.preventDefault());
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
  wc.setWindowOpenHandler(({ url }) => { safeExternal(url); return { action: 'deny' }; });
});
app.whenReady().then(() => {
  // no camera, microphone, location, notifications-from-pages and so on: the only one a page uses is writing to the clipboard
  const { session } = require('electron');
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'clipboard-sanitized-write'));
});

const API = 'https://fortnite-api.com';
const APP_NAME = 'Polaris';
const ICON = path.join(__dirname, '..', '..', 'build', 'icon.png');
// One fixed data folder (AppData/Roaming/polaris-fortnite) so the uninstaller can offer to remove it. Older builds used the product name.
const dataDir = process.env.POLARIS_DATA_DIR ? path.resolve(process.env.POLARIS_DATA_DIR) : path.join(app.getPath('appData'), 'polaris-fortnite');
try { const old = path.join(app.getPath('appData'), 'Polaris Fortnite'); if (!fs.existsSync(dataDir) && fs.existsSync(old)) fs.renameSync(old, dataDir); } catch { /* keep going with a fresh folder */ }
app.setPath('userData', dataDir);
let win = null;
let tray = null;
let quitting = false;

// ---------- persistent store ----------
const storePath = () => path.join(app.getPath('userData'), 'store.json');
let store = null;
function loadStore() {
  if (store) return store;
  // the file is written through a temp name, and the last good copy is kept as .bak, so a crash mid-write never costs the wishlist or collection
  for (const f of [storePath(), storePath() + '.bak']) { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && typeof j === 'object') { store = j; if (f !== storePath()) console.error('store.json was unreadable, recovered from backup'); return store; } } catch { /* try the next */ } }
  store = {};
  return store;
}
function saveStore() {
  const file = storePath(); fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = JSON.stringify(loadStore(), null, 2);
  fs.writeFileSync(file + '.tmp', body);
  try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch { /* best effort */ }
  fs.renameSync(file + '.tmp', file);
}
const get = (k, d) => (loadStore()[k] === undefined ? d : loadStore()[k]);
const set = (k, v) => { loadStore()[k] = v; saveStore(); };

// ---------- API with disk cache ----------
const cacheDir = () => path.join(app.getPath('userData'), 'cache');
function cacheFile(p) { return path.join(cacheDir(), encodeURIComponent(p) + '.json'); }

// stale: a cached copy fetched since this UTC day began (the shop resets at 00:00 UTC) is shown at once, even past its
// ttl, and fetched again in the background; the shop watcher reloads the page if that copy turns out to be different
const sinceToday = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
async function apiGet(p, { auth = false, ttl = 0, fresh = false, stale = false } = {}) {
  const file = cacheFile(p);
  if (ttl > 0 && !fresh) {
    try {
      const st = await fsp.stat(file);
      if (Date.now() - st.mtimeMs < ttl) return JSON.parse(await fsp.readFile(file, 'utf8'));
      if (stale && st.mtimeMs >= sinceToday()) {
        const cached = JSON.parse(await fsp.readFile(file, 'utf8'));
        apiGet(p, { auth, ttl, fresh: true }).catch(() => { /* the next look tries again */ });
        return cached;
      }
    } catch { /* no cache */ }
  }
  const headers = { 'User-Agent': 'PolarisFortnite/0.1' };
  if (auth) {
    const key = get('apiKey', '');
    if (!key) throw new Error('NO_API_KEY');
    headers.Authorization = key;
  }
  const url = new URL(String(p), API + '/');
  if (url.origin !== new URL(API).origin || !String(p).startsWith('/')) throw new Error('BAD_PATH');
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (ttl > 0) {
    await fsp.mkdir(cacheDir(), { recursive: true });
    await fsp.writeFile(file, JSON.stringify(body));
  }
  return body;
}

// ---------- notifications ----------
// show(): the Windows notification itself. Everything else goes through alerts (src/main/alerts.cjs), which applies the
// switches, quiet hours and "hold while I play" from Settings → Alerts and keeps the history.
// Clicking one opens the page it is about. Two things used to lose that click: Windows drops a notification's click
// handler once the object is garbage collected (so a toast clicked a while later did nothing), and a toast clicked
// from the Action Center after Polaris restarted had no handler at all. Now the toast itself carries a
// polaris-fortnite://open/<page> link that Windows opens on click (handled in openNav below, also on a cold start),
// and the last few notification objects are kept alive for the in-process click.
const SCHEME = app.isPackaged ? 'polaris-fortnite' : 'polaris-fortnite-dev';
const { NAV_OK, linkFor } = require('./links.cjs');
const navFromLink = (url) => require('./links.cjs').navFromLink(url, SCHEME);
let linkReady = false, pendingNav = null, lastNav = { to: '', at: 0 };
const liveToasts = [];
// Windows reads a custom toast's picture straight from disk, and the packaged icon sits inside app.asar: copy it out once
let toastIconPath = null;
function toastIcon() {
  if (toastIconPath) return toastIconPath;
  const f = path.join(app.getPath('userData'), 'toast-icon.png');
  try { if (!fs.existsSync(f)) fs.copyFileSync(ICON, f); toastIconPath = f; } catch { toastIconPath = ''; }
  return toastIconPath;
}
const xmlEsc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
function registerLink() {
  if (process.platform !== 'win32' || !app.isPackaged) return; // a dev copy must never take the installed app's link
  try { app.setAsDefaultProtocolClient(SCHEME); linkReady = app.isDefaultProtocolClient(SCHEME); } catch (e) { console.error('link', e.message); }
}
// open the window on a page; the toast's own click and its link can both arrive for one click, so a repeat is ignored
function openNav(to) {
  if (!to || !NAV_OK.test(to)) { showWindow(); return; }
  if (lastNav.to === to && Date.now() - lastNav.at < 4000) return;
  lastNav = { to, at: Date.now() };
  showWindow();
  if (!win || win.webContents.isLoading()) { pendingNav = to; return; }
  win.webContents.send('nav', to);
}
function show(title, body, navTo, { silent = false } = {}) {
  if (!Notification.isSupported()) return;
  const to = navTo || 'inbox';
  const opts = { title, body, icon: ICON, silent };
  if (linkReady) opts.toastXml = `<toast activationType="protocol" launch="${xmlEsc(linkFor(to, SCHEME))}"><visual><binding template="ToastGeneric"><text>${xmlEsc(title)}</text><text>${xmlEsc(body)}</text>${toastIcon() ? `<image placement="appLogoOverride" src="${xmlEsc(pathToFileURL(toastIcon()).href)}"/>` : ''}</binding></visual>${silent ? '<audio silent="true"/>' : ''}</toast>`;
  const n = new Notification(opts);
  n.on('click', () => openNav(to));
  liveToasts.push(n); if (liveToasts.length > 30) liveToasts.shift();
  n.show();
}
const alerts = require('./alerts.cjs').createAlerts({ get, set, show, onLog: () => { try { win?.webContents.send('alerts:changed'); } catch { /* window gone */ } },
  // what would hold an alert back right now: a match in progress (a replay being written) or Fortnite being open
  held: async (mode) => { if (mode === 'match') return datamine.inMatch?.() ? 'match' : null; if (mode === 'game') return (await gameRunningCached()) ? 'game' : null; return null; } });
// the modules that notify on their own (release, Epic) map onto alert kinds by where the click goes
function notify(title, body, navTo) { return alerts.send(navTo === 'winterfest' ? 'app.winterfest' : navTo === 'patchnotes' || navTo === 'settings' ? 'app.updates' : 'game.build', title, body, navTo); }

// ---------- background refresh: keeps the data current and notices new builds ----------
const MIN = 60 * 1000;
function hash(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
const parseBuild = (b) => (/Release-([\d.]+)/.exec(b || '') || [])[1] || b || '';
const WATCH = {
  // every 3 minutes: Epic adds sections during the day (collabs), seen within minutes
  shop:  { path: '/v2/shop?responseFlags=4', every: 3 * MIN, fp: d => hash((d.data?.entries || []).map(e => e.offerId).sort().join(',')) },
  new:   { path: '/v2/cosmetics/new?responseFlags=4', every: 30 * MIN, fp: d => `${d.data?.build}|${d.data?.hashes?.all}` },
  build: { path: '/v2/aes', every: 10 * MIN, fp: d => `${d.data?.build}|${d.data?.mainKey || ''}` },
};
const lastRun = {};
let refreshing = null;
function refresh(force = false, kinds = Object.keys(WATCH)) {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const changed = [];
    const fps = get('fingerprints', {});
    const checked = get('checked', {});
    for (const kind of kinds) {
      const w = WATCH[kind];
      if (!force && lastRun[kind] && Date.now() - lastRun[kind] < w.every) continue;
      lastRun[kind] = Date.now();
      try {
        const data = await apiGet(w.path, { ttl: w.every, fresh: true });
        const fp = w.fp(data);
        checked[kind] = Date.now();
        if (kind === 'new' && !get('lastAdditions', '')) set('lastAdditions', data.data?.lastAdditions?.all || '');
        if (fps[kind] && fps[kind] !== fp) { changed.push(kind); await onChanged(kind, data, fps[kind]); }
        fps[kind] = fp;
      } catch (e) { console.error('refresh', kind, e.message); }
    }
    set('fingerprints', fps); set('checked', checked);
    if (changed.length) win?.webContents.send('data:changed', changed);
    return { changed, checked };
  })();
  return refreshing.finally(() => { refreshing = null; });
}

async function onChanged(kind, data, prevFp) {
  if (kind === 'shop') { checkWishlist(); alerts.shopChanged(data).catch((e) => console.error('shop alerts', e.message)); return; }
  if (kind !== 'build' && kind !== 'new') return;
  // the full cosmetics list is cached for hours: once new items land, the next look must fetch it again
  if (kind === 'new') await fsp.rm(cacheFile('/v2/cosmetics/br?responseFlags=6'), { force: true }).catch(() => {});
  const build = data.data?.build;
  const prevBuild = prevFp.split('|')[0];
  if (build && build !== prevBuild) {
    const nb = get('notifiedBuilds', {});
    if (!nb[build]) {
      nb[build] = Date.now(); set('notifiedBuilds', nb);
      alerts.send('game.build', `Fortnite ${parseBuild(build)} is live`, 'Update the game in the Epic launcher. Polaris reads the new files once it has downloaded and writes up what changed.', 'updates');
    }
  }
  if (kind === 'new') {
    const prevAdd = get('lastAdditions', '');
    const nowAdd = data.data?.lastAdditions?.all || '';
    if (prevAdd && nowAdd > prevAdd) {
      const items = Object.values(data.data?.items || {}).flat().filter(x => (x.added || '') > prevAdd);
      if (items.length) alerts.send('game.cosmetics', `${items.length} new cosmetic${items.length === 1 ? '' : 's'} added`, items.slice(0, 5).map(x => x.name || x.title).filter(Boolean).join(', ') + (items.length > 5 ? '…' : ''), 'cosmetics#new');
    }
    set('lastAdditions', nowAdd);
  }
}

// ---------- wishlist alerts ----------
function matchWishlist(entries, ids) {
  const want = new Set(ids);
  const hits = [];
  const seen = new Set();
  for (const e of entries) for (const it of e.brItems || []) {
    if (want.has(it.id) && !seen.has(it.id)) { seen.add(it.id); hits.push(it); }
  }
  return hits;
}

// ---------- the shop straight from Epic, through api.polaris.fm (server shop.ts, renderer lib/catalog.js) ----------
// Polaris's server reads Epic's catalog every 2 seconds from 00:00 UTC and has the new shop seconds after the reset;
// fortnite-api takes minutes. A look sends the copy we have (If-None-Match), so "no change" is a few bytes.
const POLARIS_SHOP = 'https://api.polaris.fm/v1/shop/';
const catalogLib = () => import(pathToFileURL(path.join(__dirname, '..', 'renderer', 'lib', 'catalog.js')).href);
async function epicShop(tag) {
  const r = await fetch(POLARIS_SHOP + 'catalog', { headers: tag ? { 'If-None-Match': tag } : {}, signal: AbortSignal.timeout(20000) });
  if (r.status === 304) return null;
  if (!r.ok) throw new Error('polaris shop ' + r.status);
  const next = r.headers.get('ETag') || '', changed = Date.parse(r.headers.get('X-Polaris-Changed') || '') || Date.now();
  const catalog = await r.json();
  const layout = await fetch(POLARIS_SHOP + 'layout', { signal: AbortSignal.timeout(20000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  // names and pictures: the cosmetics list (cached on disk for hours) and fortnite-api's shop where it has caught up
  const [cosmetics, lent] = await Promise.all([
    apiGet('/v2/cosmetics/br?responseFlags=6', { ttl: 6 * 60 * MIN }).then((d) => new Map((d.data || []).map((c) => [String(c.id).toLowerCase(), c]))).catch(() => new Map()),
    apiGet('/v2/shop?responseFlags=4', { ttl: MIN, fresh: true }).then((d) => d.data).catch(() => null),
  ]);
  const { shopFromCatalog } = await catalogLib();
  return { tag: next, data: shopFromCatalog({ catalog, layout, cosmetics, api: lent, now: changed }) };
}
const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

async function checkWishlist(given) {
  try {
    const ids = get('wishlist', []).map(w => w.id);
    if (ids.length === 0) return;
    const shop = given || await apiGet('/v2/shop?responseFlags=4', { ttl: 10 * 60 * 1000 });
    const date = shop.data.date;
    const notified = get('notified', {});
    const hits = matchWishlist(shop.data.entries, ids).filter(it => notified[it.id] !== date);
    if (hits.length === 0) return;
    for (const it of hits) notified[it.id] = date;
    set('notified', notified);
    alerts.send('shop.wishlist', hits.length === 1 ? `${hits[0].name} is in the Item Shop` : `${hits.length} wishlisted items are in the shop`, hits.map(h => h.name).join(', '), 'shop#wl');
  } catch (e) { console.error('wishlist check failed', e.message); }
}

function scheduleChecks() {
  refresh(true).then(checkWishlist);
  setInterval(() => refresh(), MIN); // each kind still waits its own 'every' (the shop: 3 min)
  setInterval(checkWishlist, 15 * MIN);
  powerMonitor.on('resume', () => setTimeout(() => refresh(true), 5000));
  // the sprite calendar and held-back alerts, once a minute
  setInterval(alertTick, 60 * 1000); setTimeout(alertTick, 20 * 1000);
  const msToRotation = () => {
    const n = new Date();
    return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1) - n.getTime() + 2 * 1000;
  };
  // At the reset: Epic's shop through api.polaris.fm, every 2 seconds until it's the new day's (usually within
  // seconds), then the alerts and the Shop page. Only if that can't be had in 10 minutes, fortnite-api as before.
  const arm = () => setTimeout(async () => {
    try {
      const start = Date.now(), day = utcDay();
      let tag = get('shopTag', ''), got = null;
      while (!got && Date.now() - start < 10 * MIN) {
        try { const s = await epicShop(tag); if (s) { tag = s.tag; if (s.data.date.slice(0, 10) === day) got = s; } } catch (e) { console.error('polaris shop', e.message); }
        if (!got) await new Promise((res) => setTimeout(res, Date.now() - start < 3 * MIN ? 2000 : 10000));
      }
      if (got) {
        set('shopTag', got.tag);
        win?.webContents.send('data:changed', ['shop']);
        await alerts.shopChanged(got).catch((e) => console.error('shop alerts', e.message));
        await checkWishlist(got);
        win?.webContents.send('rotation');
        arm(); return;
      }
    } catch (e) { console.error('rotation (polaris)', e.message); }
    try {
      const before = get('fingerprints', {}).shop || '';
      // every 10 s for the first 10 minutes, then every minute for up to two hours
      for (let i = 0; i < 60 + 110; i++) {
        const r = await refresh(true, ['shop']).catch(() => ({}));
        if (r.changed?.includes('shop') || (get('fingerprints', {}).shop || '') !== before) break;
        await new Promise(res => setTimeout(res, (i < 60 ? 10 : 60) * 1000));
      }
      await checkWishlist().catch?.(() => {}); win?.webContents.send('rotation');
    } catch (e) { console.error('rotation check', e.message); }
    arm();
  }, msToRotation());
  arm();
}

// which sprite rotations Epic has switched on, with exact times (server live.ts), at most every 5 minutes
let liveCache = { t: 0, v: null };
async function liveSprites() {
  if (Date.now() - liveCache.t < 5 * 60e3) return liveCache.v;
  try { const r = await fetch('https://api.polaris.fm/v1/live/sprites', { signal: AbortSignal.timeout(10000) }); liveCache = { t: Date.now(), v: r.ok ? await r.json() : liveCache.v }; } catch { liveCache.t = Date.now(); }
  return liveCache.v;
}
async function alertTick() {
  try {
    const data = require('./alerts.cjs').applyLive(await datamine.load('sprites'), await liveSprites());
    if (data) { await alerts.spriteTick(data, get('sprites', null) || {}); seeSprites(data); }
    await alerts.flush();
  } catch (e) { console.error('alerts', e.message); }
}

// ---------- patch recap: what a new Fortnite version brought, once the game files are read ----------
// The sprites seen so far are kept, so the first read of a new version can say which sprites are new in it.
function seeSprites(data) { if (!get('spritesSeen', null) && data?.sprites) set('spritesSeen', { build: data.build || '', ids: data.sprites.map(s => s.id) }); }
async function onMined(last) {
  try {
    const data = await datamine.load('sprites'); if (!data?.sprites) return;
    const version = parseBuild(last.build || data.build), prev = get('recap', null);
    const seen = get('spritesSeen', null);
    const ids = data.sprites.map(s => s.id);
    if (!seen) { set('spritesSeen', { build: data.build || '', ids }); return; }
    if (!version || prev?.version === version) return;
    const fresh = ids.filter(id => !seen.ids.includes(id));
    set('spritesSeen', { build: data.build || '', ids: [...new Set([...seen.ids, ...ids])] });
    const recap = { version, build: last.build || data.build, at: Date.now(), newSprites: fresh };
    set('recap', recap);
    win?.webContents.send('data:changed', ['recap']);
    const names = fresh.map(id => data.sprites.find(s => s.id === id)?.name?.replace(/ Sprite$/, '')).filter(Boolean);
    alerts.send('game.recap', `What's new in Fortnite v${version}`, names.length ? `${names.length} new sprite${names.length === 1 ? '' : 's'} (${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}), plus every weapon, loot and map change. Click to see it in Updates.` : 'Every new cosmetic, weapon, loot and map change, read from the game files. Click to see it in Updates.', 'updates#recap');
  } catch (e) { console.error('recap', e.message); }
}

// ---------- window & tray ----------
function showWindow() {
  startHidden = false;
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  if (maximizeOnShow) { maximizeOnShow = false; win.maximize(); }
  win.show();
  win.focus();
  if (updateOnShow) { updateOnShow = false; updateOnOpen(); return; }
  try { release.freshen(); } catch { /* not set up yet */ }
}

// The window fits the screen it opens on (laptops at 125% scaling have less room than it looks), and remembers where it was.
function windowBounds() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const fit = { width: Math.min(1320, wa.width - 24), height: Math.min(860, wa.height - 24) };
  const saved = get('winBounds', null);
  if (saved && saved.width && saved.height) {
    const d = screen.getDisplayMatching(saved).workArea;
    const inside = saved.x >= d.x - 8 && saved.y >= d.y - 8 && saved.x + saved.width <= d.x + d.width + 8 && saved.y + saved.height <= d.y + d.height + 8;
    if (inside) return { ...saved, maximized: !!saved.maximized };
  }
  return { ...fit, maximized: wa.width <= 1400 || wa.height <= 800 };
}
// Started by Windows at sign-in: stay in the tray until the user opens the window.
let startHidden = process.argv.includes('--hidden'), maximizeOnShow = false;
function applyStartup() {
  if (!app.isPackaged || !setup.isInstalledCopy()) return; // only the installed copy registers, never a dev or test build
  try { app.setLoginItemSettings({ openAtLogin: !!get('startWithWindows', true), path: process.execPath, args: ['--hidden'], name: 'Polaris' }); }
  catch (err) { console.error('[startup]', err.message); }
}
// the page background, so the window never shows a different colour before its first frame
const BOOT_BG = '#0b0e17';
// the installer, after an install or update, waits for this file before it closes, so there's no moment with no window
function opened() { try { const f = path.join(app.getPath('userData'), 'updates', 'opened.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ version: app.getVersion(), at: Date.now() })); } catch { /* the installer gives up waiting on its own */ } }
function createWindow() {
  const b = windowBounds();
  // The window appears once its first frame (the launch screen) is painted, never as an empty frame, and at most a
  // couple of seconds after it was made even if painting is slow
  win = new BrowserWindow({
    show: false,
    width: b.width, height: b.height, x: b.x, y: b.y, minWidth: Math.min(980, b.width), minHeight: Math.min(640, b.height),
    backgroundColor: BOOT_BG,
    title: APP_NAME,
    icon: ICON,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#141821', symbolColor: '#ffffff', height: 45 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  if (b.maximized) maximizeOnShow = true;
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', () => boot('page loaded'));
  // (not while an update that started as Polaris opened has the screen: the updating window stays alone)
  const reveal = () => { clearTimeout(slow); if (!win || win.isDestroyed() || startHidden || updating || win.isVisible()) return; showWindow(); };
  const slow = setTimeout(reveal, 2500);
  win.once('ready-to-show', () => { boot('first paint'); reveal(); });
  win.once('show', () => opened());
  let boundsTimer = null;
  const remember = () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(() => { if (!win || win.isDestroyed() || win.isMinimized()) return; const nb = win.isMaximized() ? { ...(get('winBounds', null) || win.getNormalBounds()), maximized: true } : { ...win.getNormalBounds(), maximized: false }; set('winBounds', nb); }, 400); };
  win.on('resize', remember); win.on('move', remember); win.on('maximize', remember); win.on('unmaximize', remember);
  win.on('close', (e) => {
    if (!quitting && get('closeToTray', true)) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Polaris', click: showWindow },
    { label: 'Check for updates now', click: () => refresh(true).then(checkWishlist) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

// ---------- IPC ----------
ipcMain.handle('store:get', (_e, k, d) => get(k, d));
ipcMain.on('boot:shown', (_e, what) => boot(String(what).slice(0, 40)));
ipcMain.on('boot:done', () => { boot('launch done'); if (process.env.POLARIS_SMOKE === '1') smokePages(); });
// the release check: every page must draw without an error and without text that leaks code ("[object Object]",
// "undefined", "NaN": what 0.8.0's Updates page showed). Exits 0 when all are clean, 1 with what was wrong.
async function smokePages() {
  console.log('smoke: first page drawn');
  const pages = ['shop', 'cosmetics', 'passes', 'map', 'sprites', 'infinite', 'updates', 'players', 'winterfest', 'wishlist', 'settings', 'stats', 'patchnotes'];
  const js = `(async () => {
    const { navigate } = await import(new URL('.', document.baseURI).href + 'app.js');
    const bad = /\\[object [A-Za-z]+\\]|\\bundefined\\b|\\bNaN\\b/, out = [], errs = [];
    window.addEventListener('error', (e) => errs.push(String(e.message)));
    for (const p of ${JSON.stringify(pages)}) {
      try { await navigate(p); } catch (e) { out.push(p + ': ' + e.message); continue; }
      await new Promise((r) => setTimeout(r, 2500));
      const w = document.createTreeWalker(document.getElementById('page'), NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const t = w.currentNode.textContent, unquoted = t.replace(/["\u201c][^"\u201d]*["\u201d]/g, ''); if (bad.test(unquoted)) { out.push(p + ': ' + t.trim().slice(0, 100)); break; } }
      // an error screen fails the check, unless it's the 'data is taking a break' one (fortnite-api down, not our code)
      const errEl = document.querySelector('#page .ll-error, #page .llama-error');
      if (errEl && !/taking a break|isn.t answering|offline/i.test(document.getElementById('page').innerText)) out.push(p + ': error screen');
    }
    return [...out, ...errs.map((e) => 'error: ' + e)];
  })()`;
  try {
    const problems = await win.webContents.executeJavaScript(js, true);
    if (problems.length) { console.error('smoke: problems\n' + problems.join('\n')); app.exit(1); return; }
    console.log('smoke: every page drew clean');
    // the reset watch's path: catalog.js loaded by the main process from inside the packaged app, and Epic's shop built
    const { shopFromCatalog } = await catalogLib();
    if (typeof shopFromCatalog !== 'function') { console.error('smoke: catalog.js has no shopFromCatalog'); app.exit(1); return; }
    const s = await epicShop('').catch((e) => { console.warn('smoke: api.polaris.fm shop not reachable (' + e.message + '), not counted'); return null; });
    if (s && s.data.entries.length < 50) { console.error('smoke: Epic shop built only ' + s.data.entries.length + ' offers'); app.exit(1); return; }
    if (s) console.log('smoke: Epic shop built, ' + s.data.entries.length + ' offers');
    app.exit(0);
  } catch (e) { console.error('smoke: ' + e.message); app.exit(1); }
}
const MAIN_KEYS = new Set(['alerts', 'alertLog', 'alertSeen', 'alertQueue', 'alertFired', 'alertShopDay', 'recap', 'spritesSeen', 'release', 'releaseNotified', 'autoDownload', 'updateOnOpen', 'updateTried', 'gamePath', 'epic', 'checked', 'fingerprints', 'lastAdditions', 'notified', 'notifiedBuilds', 'shopTag', 'upcomingSeen', 'questsTried', 'mineAuto', 'mineLast', 'mineLog', 'mineTries', 'winBounds']);
ipcMain.handle('store:set', (_e, k, v) => { if (typeof k !== 'string' || MAIN_KEYS.has(k)) throw new Error('not a setting pages can change'); set(k, v); if (k === 'startWithWindows') applyStartup(); return true; });
ipcMain.handle('api:get', async (_e, p, opts) => {
  try { return { ok: true, data: await apiGet(p, opts) }; }
  catch (e) { return { ok: false, error: e.message, status: e.status || 0 }; }
});
ipcMain.handle('api:clearCache', async () => { await fsp.rm(cacheDir(), { recursive: true, force: true }); return true; });
ipcMain.handle('open', (_e, url) => { safeExternal(url); });
ipcMain.handle('notify', (_e, title, body) => show(title, body, null));
ipcMain.handle('wishlist:check', checkWishlist);
ipcMain.handle('refresh:now', () => refresh(true));
ipcMain.handle('refresh:status', () => ({ checked: get('checked', {}), build: (get('fingerprints', {}).build || '').split('|')[0] }));
ipcMain.handle('app:version', () => app.getVersion());
// user map layers: any JSON in userData/map-layers becomes a toggleable layer on the Map page
const layersDir = () => path.join(app.getPath('userData'), 'map-layers');
const LAYER_README = `Polaris map layers
==================
Drop .json files in this folder and they show up as layers on the Map page.

Format (world coordinates in Unreal units, the same ones Fortnite uses internally):
{
  "name": "Chests",
  "color": "#ffc24d",
  "points": [
    { "x": 12345, "y": -67890, "z": 300, "name": "Chest", "desc": "On the roof" }
  ]
}
A bare array of points also works. x/y are required, everything else is optional.
`;
ipcMain.handle('map:markers', () => datamine.load('map'));
ipcMain.handle('map:layers', async () => {
  const out = [];
  try {
    const dir = layersDir(); await fsp.mkdir(dir, { recursive: true });
    for (const f of (await fsp.readdir(dir)).filter(f => f.toLowerCase().endsWith('.json'))) {
      try {
        const j = JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8'));
        const pts = Array.isArray(j) ? j : (j.points || j.markers || []);
        out.push({ file: f, name: j.name || f.replace(/.json$/i, ''), color: j.color || '#3fe3c5', points: pts.filter(q => Number.isFinite(+q.x) && Number.isFinite(+q.y)).map(q => ({ x: +q.x, y: +q.y, z: +q.z || 0, name: q.name || '', desc: q.desc || q.description || '' })) });
      } catch (e) { console.error('layer', f, e.message); }
    }
  } catch (e) { console.error('layers', e.message); }
  return out;
});
ipcMain.handle('map:openLayers', async () => {
  const dir = layersDir(); await fsp.mkdir(dir, { recursive: true });
  const readme = path.join(dir, 'README.txt');
  try { await fsp.access(readme); } catch { await fsp.writeFile(readme, LAYER_README); }
  shell.openPath(dir); return dir;
});
ipcMain.handle('app:quit', () => { quitting = true; app.quit(); });
ipcMain.handle('sprites:data', () => datamine.load('sprites'));
ipcMain.handle('infinite:data', () => datamine.load('infinite'));
// the Infinite level and personal best Fortnite last wrote to its log on this PC (infinite-log.cjs)
ipcMain.handle('infinite:me', () => require('./infinite-log.cjs').infiniteMe());
ipcMain.handle('updates:data', () => datamine.load('updates'));
ipcMain.handle('app:openUserData', () => { shell.openPath(app.getPath('userData')); return app.getPath('userData'); });
// wipe everything Polaris keeps on this PC (settings, wishlist, collection, cache) and quit
ipcMain.handle('app:deleteUserData', async () => {
  const dir = app.getPath('userData'); quitting = true;
  try { await fsp.rm(dir, { recursive: true, force: true }); } catch (e) { console.error('delete data', e.message); }
  app.exit(0);
});

async function browseGame() {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(win, { title: 'Pick your Fortnite folder (the one that contains FortniteGame)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const n = require('./game.cjs').normalizeGameDir(r.filePaths[0]);
  if (!n) return { error: 'NOT_FORTNITE' };
  return datamine.setGame(n);
}

// Datamine: keep map / sprites / Infinite / updates in step with the installed game
const datamine = require('./datamine.cjs')({ app, get, set, send: (ch, data) => { try { win?.webContents.send(ch, data); } catch { /* window gone */ } if (ch === 'datamine:progress' && !data?.running && data?.last?.ok) onMined(data.last); }, notify: (title, body) => alerts.send('game.data', title, body, 'updates') });
ipcMain.handle('alerts:get', () => ({ settings: alerts.settings(), history: alerts.history(), queue: get('alertQueue', []).length }));
ipcMain.handle('alerts:set', (_e, v) => alerts.setSettings(v));
// the inbox (the bell in the header): every alert Polaris sent or held, newest first; unread = newer than the last look
ipcMain.handle('alerts:inbox', () => { const seen = get('alertSeen', 0), items = alerts.history(); return { items, seen, unread: items.filter((a) => a.at > seen).length }; });
ipcMain.handle('alerts:seen', () => { set('alertSeen', Date.now()); return true; });
ipcMain.handle('alerts:clear', () => { set('alertLog', []); set('alertSeen', Date.now()); return true; });
ipcMain.handle('nav:pending', () => { const p = pendingNav; pendingNav = null; return p; });
ipcMain.handle('alerts:upcoming', async () => { const data = await datamine.load('sprites'); return data ? alerts.upcoming(data, get('sprites', null) || {}) : []; });
ipcMain.handle('alerts:test', (_e, kind) => {
  const T = { 'shop.wishlist': ['Renegade Raider is in the Item Shop', 'On your wishlist. 1,200 V-Bucks, leaves in 23 hours.', 'shop#wl'], 'shop.returns': ['Galaxy is back after 2 years', 'Last in the Item Shop 2 years ago.', 'shop#back'], 'shop.daily': ['The Item Shop just reset', '54 items today, 2 back after a long break.', 'shop'], 'shop.upcoming': ['Coming to the shop: Kung Fu Panda', "On Epic's shop page now, in the shop in 3 h 12 min.", 'shop#soon'], 'sprites.drops': ['Sprite drop is live', '4 new sprites with v44.10. In the loot pool now.', 'sprites'], 'sprites.wanted': ['Ghost is back', 'On your sprite wishlist, in the loot pool from now.', 'sprites'], 'sprites.leaving': ['Water, Ghost, Peeky Peely leave tomorrow', "You're still missing 3 variants from them.", 'sprites'], 'game.build': ['Fortnite v44.10 is live', 'Update the game in the Epic launcher.', 'updates'], 'game.cosmetics': ['16 new cosmetics added', "Posty's Claymore, Stoney Bat…", 'cosmetics#new'], 'game.recap': ["What's new in Fortnite v44.10", 'Click to see it in Updates.', 'updates#recap'], 'game.data': ['Polaris', 'Map, sprites and Infinite data refreshed from your Fortnite install.', 'updates'], 'app.updates': ['Polaris 0.4.0 is out', 'Click the green arrow in Polaris to update.', 'patchnotes'], 'app.winterfest': ['Winterfest is here', 'Your presents are waiting in Fortnite.', 'winterfest'] };
  const t = T[kind] || ['Polaris', 'Alerts are working.', 'inbox'];
  return alerts.send(kind || 'game.build', t[0], t[1], t[2], { force: true });
});
ipcMain.handle('recap:get', () => get('recap', null));
ipcMain.handle('datamine:status', () => datamine.status());
ipcMain.handle('datamine:start', (_e, opts) => datamine.start(opts || {}));
ipcMain.handle('datamine:cancel', () => datamine.cancel());
ipcMain.handle('datamine:setAuto', (_e, on) => datamine.setAuto(on));
ipcMain.handle('datamine:setGame', (_e, dir) => datamine.setGame(dir));
ipcMain.handle('datamine:browseGame', browseGame);
ipcMain.handle('datamine:openFolder', () => { const d = datamine.folder(); try { fs.mkdirSync(d, { recursive: true }); } catch { /* fine */ } shell.openPath(d); return d; });
app.on('will-quit', () => { datamine.cancel(); });

// the installed app's Windows identity; a run from the source gets its own, so its shortcuts never take over the real app's name and icon
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'app.polaris.fortnite' : 'app.polaris.fortnite.dev');

// New-version check: GitHub release of this repository, every 6 hours and on demand
const release = require('./release.cjs')({ app, get, set, send: (ch, data) => { try { win?.webContents.send(ch, data); } catch { /* window gone */ } }, notify, quit: () => { quitting = true; app.quit(); } });
ipcMain.handle('release:check', () => release.check(true));
ipcMain.handle('release:latest', () => release.latest());
ipcMain.handle('release:history', () => release.history());
ipcMain.handle('release:state', () => release.state());
ipcMain.handle('release:download', () => release.download());
ipcMain.handle('release:install', () => release.install());

// The assistant (Ask): questions go to api.polaris.fm with a random install ID (for the daily limit) and nothing else
// from this PC. A source run may point it elsewhere with POLARIS_AI_URL (e.g. wrangler dev).
const AI_BASE = (!app.isPackaged && process.env.POLARIS_AI_URL) || 'https://api.polaris.fm';
const aiPost = async (pathName, body) => {
  const r = await fetch(AI_BASE + pathName, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Polaris/' + app.getVersion() }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
// A question, with progress: the server sends a line per step while it works, then the answer; each step goes to the panel
const aiAsk = async (body, onStep) => {
  const r = await fetch(AI_BASE + '/v1/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Polaris/' + app.getVersion() }, body: JSON.stringify({ ...body, stream: true }), signal: AbortSignal.timeout(120_000) });
  if (!/ndjson/.test(r.headers.get('content-type') || '')) return { status: r.status, ...(await r.json().catch(() => ({}))) };
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '', final = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!l) continue;
      let o; try { o = JSON.parse(l); } catch { continue; }
      if (o.done) final = o; else onStep(o);
    }
  }
  if (!final) return { status: 0, error: 'offline' };
  const { done, status, ...rest } = final;
  return { status, ...rest };
};
// Ask is for established Fortnite players: once a week the app proves the signed-in Epic account to the server with a
// one-time exchange code, and gets a pass back. The pass is kept here; the exchange code is used once and gone.
async function aiPass(install, fresh = false) {
  const saved = get('aiPass', null);
  if (!fresh && saved?.pass && Date.parse(saved.expires) - Date.now() > 3600_000) return { pass: saved.pass };
  if (!epic.connected()) return { error: 'epic_sign_in' };
  let code; try { code = await epic.exchangeCode(); } catch { return { error: 'epic_sign_in' }; }
  const r = await aiPost('/v1/auth', { install, code });
  if (r.pass) { set('aiPass', { pass: r.pass, expires: r.expires }); return { pass: r.pass }; }
  set('aiPass', null);
  return { error: r.error || 'offline', why: r.why, status: r.status };
}
// Is the assistant's server up? The Ask button only shows when it is.
ipcMain.handle('ai:status', async () => {
  try { const r = await fetch(AI_BASE + '/v1/status', { headers: { 'User-Agent': 'Polaris/' + app.getVersion() }, signal: AbortSignal.timeout(8000) }); return r.ok ? await r.json() : { ok: false }; }
  catch { return { ok: false }; }
});
// Match Review: the replays Fortnite saves on this PC, read locally (replays.cjs). Names come from Epic when signed in.
const replays = require('./replays.cjs')({ app, myId: () => get('epic', null)?.accountId || null, names: (ids) => epic.displayNames(ids), readerDir: () => process.env.POLARIS_MAPMINE || (app.isPackaged ? path.join(process.resourcesPath, 'mapmine') : path.join(app.getAppPath(), 'tools', 'mapmine', 'publish')) });
ipcMain.handle('replays:list', () => replays.list());
ipcMain.handle('replays:detail', (e, file) => replays.detail(String(file || '')));
ipcMain.handle('replays:routes', (e) => replays.routes((p) => { try { e.sender.send('replays:routes-progress', p); } catch { /* window gone */ } }));
ipcMain.handle('replays:folder', () => { const d = replays.dir(); return require('node:fs').existsSync(d) ? shell.openPath(d) : 'missing'; });
// Match Review's coach: the match goes to api.polaris.fm as numbers and known words only (review.ts on the server):
// no names, no account IDs, no replay file. Uses one of today's Ask questions.
ipcMain.handle('replays:review', async (e, req) => {
  let install = get('installId', null);
  if (!install) { install = require('node:crypto').randomUUID(); set('installId', install); }
  let d; try { d = await replays.detail(String(req?.file || '')); } catch { return { error: 'unreadable' }; }
  if (d.mode !== 'br') return { error: 'not_br' };
  const extra = req?.extra && typeof req.extra === 'object' ? req.extra : {};
  const fights = [];
  d.elims.forEach((x, i) => {
    if (!x.mine && !x.me) return;
    const ex = extra[i] || {};
    fights.push({ t: Math.round(x.t / 1000), kind: x.me ? (x.knocked ? 'knocked' : 'died') : (x.knocked ? 'knock' : 'kill'), cause: x.cause, ...(typeof ex.place === 'string' ? { place: ex.place } : {}), ...(x.mine && x.bot ? { bot: true } : {}), ...(Number.isFinite(ex.x) && Number.isFinite(ex.y) ? { x: ex.x, y: ex.y } : {}) });
  });
  // players left, sampled every minute from the lobby's eliminations
  const fin = d.elims.filter((x) => !x.knocked).map((x) => x.t).sort((a, b) => a - b), players = d.players || 100, left = [];
  for (let t = 0; t <= d.lengthMs; t += 60000) left.push([t / 1000, Math.max(1, players - fin.filter((f) => f <= t).length)]);
  const s = d.stats;
  const match = {
    builds: !!d.builds, placement: d.placement, players: d.players, length: Math.round(d.lengthMs / 1000), out: d.diedAt == null ? null : Math.round(d.diedAt / 1000),
    stats: s ? { accuracy: s.accuracy, assists: s.assists, eliminations: s.eliminations, damage: s.weaponDamage + s.otherDamage, taken: s.damageTaken, builds: s.damageToBuilds, gathered: s.materialsGathered, used: s.materialsUsed, travelled: Math.round(s.traveled / 100000), revives: s.revives } : null,
    fights, left, lobbyElims: d.lobbyEliminations, history: Array.isArray(req?.history) ? req.history.slice(0, 15) : [],
  };
  try {
    let p = await aiPass(install);
    if (!p.pass) return { error: p.error || 'epic_sign_in', why: p.why };
    let r = await aiPost('/v1/review', { install, pass: p.pass, match });
    if (r.status === 401) { p = await aiPass(install, true); if (!p.pass) return { error: p.error || 'epic_sign_in' }; r = await aiPost('/v1/review', { install, pass: p.pass, match }); }
    return r;
  } catch { return { error: 'offline' }; }
});
// Share links (server/src/share.ts): your locker or sprites as a polaris.fm/l/ link. Made only when you press the button, with the
// same weekly pass Ask uses; the delete key stays on this PC so you can take a link down again.
ipcMain.handle('share:link', async (_e, req) => {
  let install = get('installId', null);
  if (!install) { install = require('node:crypto').randomUUID(); set('installId', install); }
  const kind = req?.kind === 'sprites' ? 'sprites' : 'locker';
  const body = { kind, data: req?.data, image: req?.image };
  try {
    let p = await aiPass(install);
    if (!p.pass) return { error: p.error || 'epic_sign_in', why: p.why };
    let r = await aiPost('/v1/share', { install, pass: p.pass, ...body });
    if (r.status === 401) { p = await aiPass(install, true); if (!p.pass) return { error: p.error || 'epic_sign_in' }; r = await aiPost('/v1/share', { install, pass: p.pass, ...body }); }
    if (!r.id) return { error: r.error || 'offline' };
    // the same thing shared before comes back as its existing link (server share.ts): listed once, its delete key kept;
    // one someone else made (no delete key for us) is used but not listed as ours
    const list = get('shareLinks', []) || [], had = list.find((x) => x.id === r.id);
    const link = { id: r.id, url: r.url, del: r.del || had?.del || null, kind, at: had?.at || new Date().toISOString(), total: (kind === 'sprites' ? req?.data?.owned?.length : req?.data?.summary?.total) || 0 };
    if (link.del) set('shareLinks', [link, ...list.filter((x) => x.id !== r.id)].slice(0, 50));
    return { id: link.id, url: link.url, reused: !!r.reused };
  } catch { return { error: 'offline' }; }
});
ipcMain.handle('share:links', () => (get('shareLinks', []) || []).map(({ del, ...l }) => l));
ipcMain.handle('share:unlink', async (_e, id) => {
  const all = get('shareLinks', []) || [], l = all.find((x) => x.id === id); if (!l) return { ok: true };
  try { const r = await aiPost('/v1/share/delete', { install: get('installId', ''), id: l.id, del: l.del }); if (!r.ok && r.status !== 403) return { error: 'offline' }; }
  catch { return { error: 'offline' }; }
  set('shareLinks', all.filter((x) => x.id !== id));
  return { ok: true };
});
// Ask reading the game files (off unless the person turns it on in the Ask panel; only with Fortnite closed)
const gameFiles = require('./gamefiles.cjs')({
  app, log: (...a) => console.log(...a),
  whileOpen: () => get('askFilesWhileOpen', true), // for now it may read with Fortnite running (idle priority); false = closed only
  findGame: () => require('./game.cjs').findGame(get('gamePath', '')),
  exporterDir: () => process.env.POLARIS_MAPMINE || (app.isPackaged ? path.join(process.resourcesPath, 'mapmine') : path.join(app.getAppPath(), 'tools', 'mapmine', 'publish')),
});
app.on('will-quit', () => gameFiles.stop('quit'));
ipcMain.handle('askfiles:get', async () => ({ on: !!get('askFiles', false), closedOnly: !get('askFilesWhileOpen', true), ...(await gameFiles.state()) }));
ipcMain.handle('askfiles:set', async (e, on) => { set('askFiles', !!on); if (!on) gameFiles.stop('off'); return { on: !!on, closedOnly: !get('askFilesWhileOpen', true), ...(await gameFiles.state()) }; });
ipcMain.handle('ai:ask', async (e, req) => {
  const step = (s) => { try { e.sender.send('ai:step', s); } catch { /* window gone */ } };
  let install = get('installId', null);
  if (!install) { install = require('node:crypto').randomUUID(); set('installId', install); }
  const messages = Array.isArray(req?.messages) ? req.messages.slice(-12).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 1500), ...(m.sig ? { sig: String(m.sig) } : {}) })) : [];
  try {
    let p = await aiPass(install);
    if (!p.pass) return { status: p.status || 0, error: p.error, why: p.why };
    const page = typeof req?.page === 'string' ? req.page : undefined;
    const files = !!get('askFiles', false);
    let r = await aiAsk({ install, pass: p.pass, page, messages, files }, step);
    if (r.status === 401) { p = await aiPass(install, true); if (!p.pass) return { status: p.status || 0, error: p.error, why: p.why }; r = await aiAsk({ install, pass: p.pass, page, messages, files }, step); }
    // the assistant asked to read the game files: read them here (gamefiles.cjs checks Fortnite is closed), send the results back
    for (let round = 0; r.need && r.resume && round < 6; round++) {
      const results = [];
      for (const n of r.need.slice(0, 5)) {
        const content = n.name === 'game_files' && files ? await gameFiles.run(n.input, (label) => step({ step: 'tool', label })) : 'Not available.';
        results.push({ id: String(n.id), content: String(content).slice(0, 18000) });
      }
      r = await aiAsk({ install, pass: p.pass, page, messages, files, resume: { ...r.resume, results } }, step);
    }
    if (r.need) return { status: 0, error: 'offline' };
    return r;
  } catch (e) { return { status: 0, error: 'offline' }; }
});
// Giveaways: the app shows the current one, and enters it with the signed-in Epic account. The server gets a one-time
// Epic code (used once to check the account, never kept) and the contact you typed; it stores only a one-way hash of the
// account and the contact, encrypted (PRIVACY.md, Giveaways). This PC remembers that you entered and the masked contact.
const installId = () => { let i = get('installId', null); if (!i) { i = require('node:crypto').randomUUID(); set('installId', i); } return i; };
// Fortnite player counts: api.polaris.fm keeps Epic's official figures and the islands on Discover (server/src/official.ts, players.ts)
// the last answer per range is kept on disk, so the page paints at once and refreshes behind it
const playersFile = (r) => path.join(cacheDir(), `players-${r}.json`);
ipcMain.handle('players:get', async (e, range, opts = {}) => {
  const r = ['1h', '24h', '7d', '30d', '1y', 'all'].includes(range) ? range : '24h';
  if (opts?.cached) { try { return JSON.parse(await fsp.readFile(playersFile(r), 'utf8')); } catch { return null; } }
  try {
    const res = await fetch(`${AI_BASE}/v1/players?range=${r}&v=2`, { headers: { 'User-Agent': 'Polaris/' + app.getVersion() }, signal: AbortSignal.timeout(15_000) });
    const j = await res.json();
    if (j?.count || j?.now) { await fsp.mkdir(cacheDir(), { recursive: true }).catch(() => {}); fsp.writeFile(playersFile(r), JSON.stringify(j)).catch(() => {}); }
    return j;
  } catch { return { error: 'offline' }; }
});
ipcMain.handle('players:island', async (e, code) => {
  const c = String(code || '').trim().toLowerCase();
  if (!/^(\d{4}-\d{4}-\d{4}|[a-z0-9_]{3,60})$/.test(c)) return { error: 'bad_code' };
  try { const res = await fetch(`${AI_BASE}/v1/players/island?code=${encodeURIComponent(c)}`, { headers: { 'User-Agent': 'Polaris/' + app.getVersion() }, signal: AbortSignal.timeout(20_000) }); return await res.json(); }
  catch { return { error: 'offline' }; }
});
ipcMain.handle('giveaway:get', async () => {
  const mine = get('giveawayMine', null);
  try {
    const r = await fetch(AI_BASE + '/v1/giveaway', { headers: { 'User-Agent': 'Polaris/' + app.getVersion() }, signal: AbortSignal.timeout(10_000) });
    const j = await r.json();
    return { giveaway: j.giveaway || null, mine: mine && j.giveaway && mine.id === j.giveaway.id ? mine : null };
  } catch { return { error: 'offline', giveaway: null, mine }; }
});
async function giveawayCall(pathName, body) {
  if (!epic.connected()) return { error: 'epic_sign_in' };
  let code; try { code = await epic.exchangeCode(); } catch { return { error: 'epic_sign_in' }; }
  try { return await aiPost(pathName, { install: installId(), code, ...body }); } catch { return { status: 0, error: 'offline' }; }
}
ipcMain.handle('giveaway:enter', async (_e, req) => {
  const id = String(req?.giveaway || ''), type = String(req?.type || ''), value = String(req?.value || '').slice(0, 254);
  const r = await giveawayCall('/v1/giveaway/enter', { giveaway: id, contact: { type, value }, age: req?.age === true });
  if (r.ok) set('giveawayMine', { id, type, contact: r.contact, at: Date.now() });
  else if (r.error === 'already_entered') set('giveawayMine', { id, type: null, contact: null, at: Date.now() });
  return r;
});
// anonymous feedback (server feedback.ts): only the text, its kind and this version go; sent from here, so no web page
// can send it as Polaris. The hidden field is the form's bot trap, passed on as typed.
ipcMain.handle('feedback:send', async (_e, req) => {
  const body = { kind: String(req?.kind || 'other').slice(0, 10), text: String(req?.text || '').slice(0, 2100), version: app.getVersion(), src: 'app', website: String(req?.website || '').slice(0, 200) };
  try {
    const r = await fetch(((!app.isPackaged && process.env.POLARIS_AI_URL) || 'https://api.polaris.fm') + '/v1/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Polaris/' + app.getVersion() }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true } : { error: j.error || 'HTTP ' + r.status };
  } catch { return { error: 'offline' }; }
});
ipcMain.handle('giveaway:leave', async (_e, req) => {
  const id = String(req?.giveaway || '');
  const r = await giveawayCall('/v1/giveaway/leave', { giveaway: id });
  if (r.ok || r.error === 'not_entered') set('giveawayMine', null);
  return r;
});

// "Update now": the window goes away and the small updating window takes over until the new version opens
let updating = false;
const UPDATE_ERRORS = [
  [/CHECKSUM_MISMATCH|NOT_DOWNLOADED/, 'The download did not match the published file, so Polaris deleted it. Try again to download it fresh.'],
  [/INSTALLER_EXITED|INSTALLER_SLOW|ENOENT|EACCES|EPERM/, 'The installer did not start. Try again, or check that your antivirus is not blocking it.'],
  [/HTTP|ENOTFOUND|ECONN|EAI_AGAIN|timed out|socket|incomplete|network/i, 'Polaris could not reach polaris.fm. Check your connection and try again.'],
];
ipcMain.handle('release:update', () => startUpdate());
async function startUpdate() {
  if (updating) return true;
  updating = true;
  const ui = require('./updater-ui.cjs');
  const back = () => { updating = false; ui.close(); showWindow(); };
  const run = async () => {
    try { await release.update((s) => u.set(s)); }
    catch (e) {
      const msg = String(e?.message || e);
      if (msg === 'NOTHING_TO_UPDATE') { back(); return; } // already on the newest version: nothing went wrong
      u.set({ phase: 'error', error: true, title: 'Update didn’t finish', sub: (UPDATE_ERRORS.find(([re]) => re.test(msg)) || [0, 'Something went wrong. Try again.'])[1], version: release.latest()?.version, actions: [['retry', 'Try again', true], ['open', 'Open Polaris']] });
    }
  };
  // (closing it mid-download, or 'Open Polaris', goes back to the app; quitting for the installer is not that)
  const u = ui.open((a) => { if (a === 'retry') run(); else if (!quitting) back(); });
  win?.hide();
  await u.shown;
  run();
  return true;
}
ipcMain.handle('release:setAutoDownload', (_e, on) => release.setAutoDownload(on));
ipcMain.handle('release:setUpdateOnOpen', (_e, on) => release.setUpdateOnOpen(on));
// a new version when Polaris opens: the same update as "Update now", straight away. Started hidden with Windows, it
// waits for the window to be opened, so nothing pops up at login. A check that takes too long leaves the green arrow.
let updateOnShow = false;
async function updateOnOpen() {
  const t0 = Date.now();
  try { if (await release.dueOnOpen() && Date.now() - t0 < 20000 && !quitting) startUpdate(); }
  catch (e) { console.log('[release] update on open:', e.message); }
}

// Epic account link: read-only profile sync for mastered sprites, the locker, quests and career
const epic = require('./epic.cjs')({ app, get, set, send: (ch, data) => { try { win?.webContents.send(ch, data); } catch { /* window gone */ } }, notify, safeStorage, openExternal: (u) => shell.openExternal(u), loadSprites: () => datamine.load('sprites') });
ipcMain.handle('epic:state', () => epic.state());
ipcMain.handle('epic:login', () => epic.startLogin());
ipcMain.handle('epic:cancelLogin', () => epic.cancelLogin());
ipcMain.handle('epic:sync', async () => { const r = await epic.sync('manual'); datamine.questsCheck().catch(() => {}); return r; });
ipcMain.handle('epic:forget', () => epic.forget(true));
ipcMain.handle('epic:locker', () => epic.locker());
ipcMain.handle('epic:quests', () => epic.quests());
ipcMain.handle('epic:career', () => epic.career());
ipcMain.handle('epic:value', () => epic.value());
// Winterfest: Epic's own list of Winterfest items, read live from its content page (kept 3 hours), else the copy shipped with the app
const winterfestLib = require('./winterfest-lib.cjs');
let winterfestList = null;
ipcMain.handle('winterfest:list', async () => {
  if (winterfestList && Date.now() - winterfestList.at < 3 * 60 * 60 * 1000) return winterfestList;
  try {
    const r = await fetch('https://fortnitecontent-website-prod07.ol.epicgames.com/content/api/pages/fortnite-game', { headers: { 'User-Agent': 'Polaris/' + app.getVersion() }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = winterfestLib.fromFeed(await r.json());
    if (!list.ids.length) throw new Error('empty');
    winterfestList = { at: Date.now(), built: new Date().toISOString(), ...list };
  } catch (e) {
    console.log('[winterfest] live list:', e.message);
    if (!winterfestList) winterfestList = { at: Date.now() - 2.5 * 60 * 60 * 1000, ...JSON.parse(await fsp.readFile(path.join(__dirname, '..', '..', 'data', 'winterfest', 'list.json'), 'utf8')) };
  }
  return winterfestList;
});
ipcMain.handle('epic:wrapped', (_e, year, fresh) => epic.wrapped(year, { fresh }));
ipcMain.handle('epic:questNames', async () => { try { return JSON.parse(await fsp.readFile(path.join(datamine.folder(), 'quests', 'names.json'), 'utf8')).quests; } catch { return null; } });
// Play: hands Fortnite to the Epic Games Launcher (its own launch link); Polaris never starts the game itself
const PLAY_URI = 'com.epicgames.launcher://apps/fn%3A4fe75bbc5a674f4f9b356b5c90567da5%3AFortnite?action=launch&silent=true';
ipcMain.handle('game:play', async () => { await shell.openExternal(PLAY_URI); return true; });
// "is Fortnite running" is asked by the header and the data bar every 20 s: one tasklist answers both, for 10 s
let runningCache = { at: 0, p: null };
const gameRunningCached = () => { if (runningCache.p && Date.now() - runningCache.at < 10_000) return runningCache.p; runningCache = { at: Date.now(), p: require('./game.cjs').gameRunning() }; return runningCache.p; };
// a dev copy started with POLARIS_IGNORE_GAME=1 acts as if Fortnite were closed (to try effects that pause in game)
ipcMain.handle('game:running', () => (!app.isPackaged && process.env.POLARIS_IGNORE_GAME === '1' ? false : gameRunningCached()));

// Share images: a card rendered in an offscreen window at 2x, captured to PNG. One render at a time.
let shareBusy = null;
async function renderShare(payload) {
  const W = Math.max(payload.phone ? 400 : 800, Math.min(2000, Number(payload.width) || 1200)), SCALE = Math.max(1, Math.min(2, Number(payload.scale) || 2));
  const w = new BrowserWindow({ show: false, width: W * SCALE, height: 1200 * SCALE, useContentSize: true, backgroundColor: '#0b0e17',
    webPreferences: { offscreen: true, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, zoomFactor: SCALE, backgroundThrottling: false } });
  try {
    const ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('the card took too long to draw')), 150000);
      const on = (e, h) => { if (e.sender !== w.webContents) return; clearTimeout(t); ipcMain.removeListener('share:ready', on); resolve(h); };
      ipcMain.on('share:ready', on);
    });
    await w.loadFile(path.join(__dirname, '..', 'renderer', 'share.html'));
    w.webContents.setZoomFactor(SCALE);
    w.webContents.send('share:payload', payload);
    const h = Math.max(300, Math.min(15000, Number(await ready) || 900));
    // big walls: keep both sides under the GPU's 16k texture limit and the whole image under ~28 megapixels;
    // a page with hundreds of pictures is sometimes not ready for the first capture: wait and try again, then go smaller
    let s = Math.min(SCALE, 16000 / h, 16000 / W, Math.sqrt(28e6 / (W * h))), img = null;
    for (let tries = 0; !img; tries++) {
      w.webContents.setZoomFactor(s);
      w.setContentSize(Math.ceil(W * s), Math.ceil(h * s));
      await new Promise(r => setTimeout(r, h > 3000 ? 1200 : 350));
      try { img = await w.webContents.capturePage({ x: 0, y: 0, width: Math.ceil(W * s), height: Math.ceil(h * s) }); if (img.isEmpty()) throw new Error('empty capture'); }
      catch (e) { img = null; if (process.env.POLARIS_SHARE_DEBUG) console.error('[share] capture failed at', s, e.message); if (tries >= 3) throw e; if (tries >= 1) s *= 0.7; else await new Promise(r => setTimeout(r, 1500)); }
    }
    const dir = path.join(app.getPath('userData'), 'shares'); await fsp.mkdir(dir, { recursive: true });
    for (const f of await fsp.readdir(dir).catch(() => [])) { const p = path.join(dir, f); try { if (Date.now() - (await fsp.stat(p)).mtimeMs > 7 * 864e5) await fsp.rm(p); } catch { /* fine */ } }
    const safe = String(payload.file || payload.kind || 'polaris').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'polaris';
    // Discord takes 10 MB on a free account: a PNG past 8 MB (the big locker walls) goes out as a JPEG instead
    let data = img.toPNG(), ext = '.png';
    if (data.length > 8e6) { ext = '.jpg'; data = img.toJPEG(90); if (data.length > 9.5e6) data = img.toJPEG(80); }
    const file = path.join(dir, 'polaris-' + safe + '-' + new Date().toISOString().slice(0, 10) + '-' + Date.now().toString(36) + ext);
    await fsp.writeFile(file, data);
    const size = img.getSize();
    return { file, width: size.width, height: size.height, bytes: data.length, preview: img.resize({ width: payload.phone ? 600 : 900 }).toDataURL() };
  } finally { if (!w.isDestroyed()) w.destroy(); }
}
ipcMain.handle('share:render', async (_e, payload) => { if (shareBusy) await shareBusy.catch(() => {}); shareBusy = renderShare(payload || {}); try { return await shareBusy; } finally { shareBusy = null; } });
const sharesDir = () => path.join(app.getPath('userData'), 'shares');
const ownShare = (f) => typeof f === 'string' && path.resolve(f).startsWith(path.resolve(sharesDir()) + path.sep) && /\.(png|jpg)$/.test(f);
// Copying a share image. Windows lets one app hold the clipboard at a time, and a write while another app holds it
// fails without a word, so every copy is checked and tried again. A picture too big for the clipboard, or a JPEG (a
// big wall pasted as a picture comes back out as a huge PNG), is copied as the file itself, the way Explorer copies
// one: it pastes into Discord and chats as that file. Answers 'image' or 'file', or fails with CLIPBOARD_BUSY.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const copyFileToClipboard = (f) => new Promise((resolve, reject) => execFile('powershell.exe',
  ['-NoProfile', '-NonInteractive', '-STA', '-Command', 'Set-Clipboard -LiteralPath $env:POLARIS_CLIP; if (-not (Get-Clipboard -Format FileDropList)) { exit 3 }'],
  { env: { ...process.env, POLARIS_CLIP: f }, windowsHide: true, timeout: 20000 }, (err) => err ? reject(err) : resolve()));
ipcMain.handle('share:copy', async (_e, f) => {
  if (!ownShare(f)) throw new Error('not a Polaris image');
  const img = f.endsWith('.png') ? nativeImage.createFromPath(f) : null;
  const size = img && !img.isEmpty() ? img.getSize() : null;
  // up to about 40 million pixels the picture itself goes on the clipboard (pastes anywhere, Paint included)
  if (size && size.width * size.height <= 40e6) {
    for (let i = 0; i < 4; i++) {
      try { clipboard.clear(); clipboard.writeImage(img); } catch { /* held by another app: try again */ }
      if (clipboard.availableFormats().some((x) => /^image\//.test(x))) return 'image';
      await pause(120 * (i + 1));
    }
  }
  if (process.platform !== 'win32') throw new Error('CLIPBOARD_BUSY');
  for (let i = 0; i < 3; i++) {
    try { await copyFileToClipboard(f); return 'file'; } catch { await pause(300 * (i + 1)); }
  }
  throw new Error('CLIPBOARD_BUSY');
});
ipcMain.handle('share:save', async (_e, f) => {
  if (!ownShare(f)) throw new Error('not a Polaris image');
  const jpg = f.endsWith('.jpg');
  const r = await dialog.showSaveDialog(win, { title: 'Save image', defaultPath: path.join(app.getPath('pictures'), path.basename(f).replace(/-[a-z0-9]+\.(png|jpg)$/, jpg ? '.jpg' : '.png')), filters: [jpg ? { name: 'JPEG image', extensions: ['jpg'] } : { name: 'PNG image', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return null;
  await fsp.copyFile(f, r.filePath); return r.filePath;
});
ipcMain.handle('share:saveAll', async (_e, files) => {
  if (!Array.isArray(files) || !files.length || files.length > 60 || !files.every(ownShare)) throw new Error('not Polaris images');
  const r = await dialog.showOpenDialog(win, { title: 'Pick a folder for the ' + files.length + ' images', defaultPath: app.getPath('pictures'), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths?.[0]) return null;
  const dir = r.filePaths[0], base = path.basename(files[0]).replace(/-[a-z0-9]+\.(png|jpg)$/, '');
  for (let i = 0; i < files.length; i++) await fsp.copyFile(files[i], path.join(dir, `${base}-${i + 1}-of-${files.length}${path.extname(files[i])}`));
  shell.showItemInFolder(path.join(dir, `${base}-1-of-${files.length}${path.extname(files[0])}`));
  return dir;
});
ipcMain.handle('share:reveal', (_e, f) => { if (ownShare(f)) shell.showItemInFolder(f); });

boot('main.cjs loaded');
// Setup mode turns asar reading off when it loads, so nothing may be required after this line.
const setup = require('./setup.cjs');
const SETUP_MODE = setup.mode();
if (SETUP_MODE) {
  // The downloaded exe installing itself, or the installed copy removing itself. A running Polaris sees the
  // {setup:true} lock data and closes so its files can be replaced.
  // (an update takes the lock only once its own updating window is up, so the switch from the old app is seamless)
  if (SETUP_MODE !== 'update') app.requestSingleInstanceLock({ setup: true });
  app.whenReady().then(() => setup.open(SETUP_MODE));
  app.on('window-all-closed', () => app.exit(0));
} else {
  const gotLock = app.requestSingleInstanceLock({ setup: false });
  if (!gotLock) { console.error('Another instance is running; exiting.'); app.quit(); }
  else {
    app.on('second-instance', (_e, argv, _cwd, data) => {
      if (data && data.setup) { quitting = true; app.quit(); return; }
      // a notification clicked in the Action Center (or any polaris-fortnite:// link) arrives as a second launch
      const to = (argv || []).map(navFromLink).find(Boolean);
      if (to) openNav(to); else showWindow();
    });
    // started by a notification click while Polaris was closed: open on that page once the window is up
    pendingNav = process.argv.map(navFromLink).find(Boolean) || null;
    app.whenReady().then(() => {
      boot('electron ready');
      registerLink();
      createWindow();
      boot('window created');
      createTray();
      applyStartup();
      scheduleChecks();
      datamine.schedule();
      release.schedule();
      if (startHidden) updateOnShow = true; else updateOnOpen();
      epic.schedule();
      // early shop: a section on Epic's shop page before it goes on sale (server shop.ts) -> an alert, every 15 minutes
      // (the first look only records what's there, so starting Polaris never sends a burst)
      const soonCheck = async () => {
        try {
          const r = await fetch('https://api.polaris.fm/v1/shop/upcoming', { signal: AbortSignal.timeout(15000) }); if (!r.ok) return;
          const list = (await r.json()).sections || [], seen = get('upcomingSeen', null), known = new Set(seen || []);
          const fresh = seen ? list.filter((s) => !known.has(s.id)) : [];
          set('upcomingSeen', [...new Set([...(seen || []), ...list.map((s) => s.id)])].slice(-200));
          for (const s of fresh.slice(0, 3)) {
            const start = s.starts ? Date.parse(s.starts) : 0, left = start - Date.now();
            const when = left > 0 ? `in the shop in ${left < 3600e3 ? Math.max(1, Math.round(left / 60e3)) + ' min' : Math.floor(left / 3600e3) + ' h ' + String(Math.round((left % 3600e3) / 60e3)).padStart(2, '0') + ' min'}` : 'not on sale yet';
            alerts.send('shop.upcoming', `Coming to the shop: ${s.name}`, `On Epic's shop page now, ${when}.`, 'shop#soon');
          }
        } catch (e) { console.error('upcoming', e.message); }
      };
      setTimeout(soonCheck, 45 * 1000); setInterval(soonCheck, 15 * 60 * 1000);
      // the Infinite level and best, live from Fortnite's own log (infinite-log.cjs): the page redraws within seconds of a
      // win; back in the lobby after a match, the account is read again (at most every 10 minutes) for eliminations and ticks
      require('./infinite-log.cjs').watch(
        () => { try { win?.webContents.send('data:changed', ['infinite-me']); } catch { /* window gone */ } },
        () => { const last = Date.parse(get('epic', null)?.lastSync || 0) || 0; if (epic.connected() && Date.now() - last > 10 * 60 * 1000) epic.sync('match').catch((e) => console.error('[epic] after match', e.code || e.message)); },
      );
      // each version unpacks its installer to %TEMP%\polaris-setup-<version>; old ones (~170 MB each) are removed once this copy runs
      if (process.platform === 'win32' && app.isPackaged && !SETUP_MODE) setTimeout(() => { try { const tmp = require('node:os').tmpdir(); for (const d of fs.readdirSync(tmp)) if (/^polaris-setup(-[\d.]+)?$/i.test(d) && !process.execPath.toLowerCase().startsWith(path.join(tmp, d).toLowerCase())) fs.rm(path.join(tmp, d), { recursive: true, force: true }, () => {}); } catch { /* temp unreadable */ } }, 60000);
      if (process.platform === 'win32' && app.isPackaged) setTimeout(() => require('./winfix.cjs').repair({ shell, exe: process.execPath, version: app.getVersion(), startMenuDir: path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') }).then(d => { if (d.length) console.log('[winfix]', d.join(', ')); }).catch(e => console.error('[winfix]', e.message)), 8000);
    });
    app.on('window-all-closed', (e) => { /* keep alive in tray */ });
    app.on('before-quit', () => { quitting = true; });
  }
}
