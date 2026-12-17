// Polaris installs itself: the downloaded exe is the app, started in setup mode. It copies itself into
// the user's programs folder, creates shortcuts, registers with Add/Remove Programs (per user, no admin)
// and launches the installed copy. The installed copy run with --uninstall reverses all of it.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { spawn, execFile } = require('node:child_process');
const { parseReg, uninstallEntry, removeScript, chosenDir } = require('./setup-lib.cjs');
const G = require('./game.cjs');
const createDatamine = require('./datamine.cjs');
// loaded here, before asar reading is turned off below: nothing can be required from the app archive after that
const updaterUi = require('./updater-ui.cjs');

// Electron makes .asar archives look like folders to fs; the installer copies them as plain files.
if (process.argv.includes('--setup') || process.argv.includes('--uninstall') || process.env.PORTABLE_EXECUTABLE_FILE) process.noAsar = true;

const TEST = process.env.POLARIS_SETUP_TEST || ''; // a scratch root: installs, shortcuts and data land there, registry key is PolarisTest
const KEY = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${TEST ? 'PolarisTest' : 'Polaris'}`;
const APP_ID = 'app.polaris.fortnite';
const exeName = () => path.basename(process.execPath);
const sourceDir = () => path.dirname(process.execPath);
const markerOf = (dir) => path.join(dir, 'install.json');
const isInstalledCopy = () => fs.existsSync(markerOf(sourceDir()));
const defaultDir = () => TEST ? path.join(TEST, 'Polaris') : path.join(process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local'), 'Programs', 'Polaris');
const desktopDir = () => TEST ? path.join(TEST, 'shortcuts', 'Desktop') : app.getPath('desktop');
const startMenuDir = () => TEST ? path.join(TEST, 'shortcuts', 'StartMenu') : path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const dataDir = () => TEST ? path.join(TEST, 'userdata') : app.getPath('userData');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Which mode this process runs in: 'install' for the downloaded exe, 'update' when a running Polaris started it to
// update itself (newer builds pass --update; older ones leave the auto-update note), 'uninstall' for the installed copy
// run from Windows, else null.
function mode() {
  if (process.argv.includes('--uninstall')) return 'uninstall';
  if (process.argv.includes('--update')) return 'update';
  if (process.argv.includes('--setup')) return readNote() ? 'update' : 'install';
  if (process.env.PORTABLE_EXECUTABLE_FILE && !isInstalledCopy()) return 'install';
  return null;
}

const reg = (args) => new Promise((res) => execFile('reg', args, { windowsHide: true }, (err, out) => res(err ? null : out)));
async function installed() {
  const v = parseReg(await reg(['query', KEY]));
  if (!v.InstallLocation) return null;
  let marker = null; try { marker = JSON.parse(fs.readFileSync(markerOf(v.InstallLocation), 'utf8')); } catch { /* older or broken install */ }
  return { dir: v.InstallLocation, version: v.DisplayVersion || marker?.version || '?', marker };
}
async function walk(dir, out = []) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out); else if (e.isFile()) out.push({ path: p, size: (await fsp.stat(p)).size });
  }
  return out;
}
async function waitUnlocked(file, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (!fs.existsSync(file)) return true;
    try { const h = await fsp.open(file, 'r+'); await h.close(); return true; } catch { await sleep(400); }
  }
  return false;
}
async function copyRetry(src, dest) {
  for (let i = 0; ; i++) {
    try { await fsp.copyFile(src, dest); return; } catch (e) { if (i >= 12 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; await sleep(500); }
  }
}
function shortcut(file, dir, create) {
  if (!create) { try { fs.unlinkSync(file); } catch { /* not there */ } return; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const target = path.join(dir, exeName());
  shell.writeShortcutLink(file, 'create', { target, cwd: dir, icon: target, iconIndex: 0, description: 'Polaris, an unofficial Fortnite companion', appUserModelId: APP_ID });
}

// the app's settings file (userData/store.json): the chosen Fortnite folder is saved there for the installed app to read
const storeFile = () => path.join(dataDir(), 'store.json');
function readStore() { try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { return {}; } }
async function writeStore(patch) { const j = { ...readStore(), ...patch }; await fsp.mkdir(dataDir(), { recursive: true }); await fsp.writeFile(storeFile(), JSON.stringify(j, null, 2)); }

// Started by Polaris itself for an update: the note names the version it downloaded and is good for a quarter of an hour.
const noteFile = () => path.join(dataDir(), 'updates', 'auto-update.json');
function readNote() { try { const n = JSON.parse(fs.readFileSync(noteFile(), 'utf8').replace(/^\uFEFF/, '')); return n.version === app.getVersion() && Date.now() - n.at < 15 * 60 * 1000; } catch { return false; } }
function autoUpdateNote() { const ok = readNote(); try { fs.unlinkSync(noteFile()); } catch { /* none */ } return ok; }
async function info() {
  const ex = await installed();
  const files = await walk(sourceDir());
  const game = await G.findGame(readStore().gamePath || '');
  return {
    game, gameBuild: game ? G.installedBuild(game) : null,
    version: app.getVersion(), source: sourceDir(), dir: ex?.dir || defaultDir(), existing: ex, dataDir: dataDir(), test: !!TEST, autoUpdate: !!ex && autoUpdateNote(),
    sizeBytes: files.reduce((n, f) => n + f.size, 0), files: files.length, mode: mode(),
    desktop: ex?.marker ? ex.marker.desktop !== false : true, startMenu: ex?.marker ? ex.marker.startMenu !== false : true,
  };
}

async function install(win, opts) {
  const dir = path.resolve(opts.dir), src = sourceDir();
  const send = (p) => { if (!win.isDestroyed()) win.webContents.send('setup:progress', p); };
  if (path.resolve(dir) === path.resolve(src)) throw new Error('Pick a different folder: that one is where the setup is running from.');
  send({ phase: 'prepare', pct: 1, text: 'Waiting for Polaris to close' });
  if (!await waitUnlocked(path.join(dir, exeName()), 25000)) throw new Error('Polaris is still running from that folder. Close it and try again.');
  const files = await walk(src);
  const total = files.reduce((n, f) => n + f.size, 0);
  let copied = 0, n = 0;
  const hadMarker = fs.existsSync(markerOf(dir));
  // never install into a folder that already holds other things: uninstalling removes the whole folder
  if (!hadMarker && (await fsp.readdir(dir).catch(() => [])).length) throw new Error('That folder already has other files in it. Pick an empty folder, or a new one.');
  const keep = new Set();
  await fsp.mkdir(dir, { recursive: true });
  for (const f of files) {
    const rel = path.relative(src, f.path), dest = path.join(dir, rel);
    keep.add(dest.toLowerCase());
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await copyRetry(f.path, dest);
    copied += f.size; n++;
    if (n % 5 === 0 || n === files.length) send({ phase: 'copy', pct: 3 + 87 * copied / total, text: rel.replace(/\\/g, ' / '), done: n, files: files.length });
  }
  // files from an older version that this one no longer ships (only when the folder was a Polaris install before: never sweep a folder the user picked that holds other things)
  if (hadMarker) for (const f of await walk(dir)) if (!keep.has(f.path.toLowerCase()) && path.basename(f.path) !== 'install.json') { try { await fsp.unlink(f.path); } catch { /* best effort */ } }
  send({ phase: 'register', pct: 92, text: 'Adding Polaris to Windows apps' });
  const entry = uninstallEntry({ dir, exe: exeName(), version: app.getVersion(), sizeBytes: total, test: !!TEST });
  for (const [k, v] of Object.entries(entry.strings)) await reg(['add', KEY, '/v', k, '/t', 'REG_SZ', '/d', v, '/f']);
  for (const [k, v] of Object.entries(entry.dwords)) await reg(['add', KEY, '/v', k, '/t', 'REG_DWORD', '/d', String(v), '/f']);
  send({ phase: 'shortcuts', pct: 96, text: 'Creating shortcuts' });
  shortcut(path.join(desktopDir(), 'Polaris.lnk'), dir, !!opts.desktop);
  shortcut(path.join(startMenuDir(), 'Polaris.lnk'), dir, true); // always: Windows takes Polaris's name, icon and notifications from it
  await fsp.writeFile(markerOf(dir), JSON.stringify({ version: app.getVersion(), installedAt: new Date().toISOString(), desktop: !!opts.desktop, startMenu: !!opts.startMenu, test: !!TEST }, null, 2));
  if (opts.game !== undefined) { try { await writeStore({ gamePath: opts.game || '' }); } catch (e) { console.error('game path', e.message); } }
  send({ phase: 'done', pct: 100, text: 'Installed' });
  process.noAsar = false;
  process.env.POLARIS_MAPMINE = path.join(dir, 'resources', 'mapmine');
  process.env.POLARIS_MM_SCRIPTS = path.join(dir, 'resources', 'mapmine', 'scripts');
  installedDir = dir;
  return { dir, mine: opts.update ? null : await mineInfo() };
}

// First read of the game files, live in the setup window. Same runner as the app, writing to the same data folder.
let dm = null;
function miner() {
  if (dm) return dm;
  const store = { get: (k, d) => { const s = readStore(); return k in s ? s[k] : d; }, set: (k, v) => { const s = readStore(); s[k] = v; fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(storeFile(), JSON.stringify(s, null, 2)); } };
  dm = createDatamine({ app, ...store, send: (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }, notify: () => {} });
  return dm;
}
async function mineInfo() {
  const game = await G.findGame(readStore().gamePath || '');
  let current = false; try { current = !!game && await miner().isCurrent(); } catch { /* no data yet */ }
  return { game, build: game ? G.installedBuild(game) : null, exporter: fs.existsSync(path.join(process.env.POLARIS_MAPMINE || '', 'mapmine.exe')), running: game ? await G.gameRunning() : false, free: G.freeSpace(dataDir()), current };
}
function stopMining() { try { dm?.cancel(); } catch { /* nothing running */ } }

async function uninstall(win, opts) {
  const send = (p) => { if (!win.isDestroyed()) win.webContents.send('setup:progress', p); };
  const ex = await installed();
  const dir = ex?.dir || (isInstalledCopy() ? sourceDir() : null);
  send({ phase: 'prepare', pct: 5, text: 'Removing shortcuts' });
  shortcut(path.join(desktopDir(), 'Polaris.lnk'), dir || '', false);
  shortcut(path.join(startMenuDir(), 'Polaris.lnk'), dir || '', false);
  send({ phase: 'register', pct: 30, text: 'Removing the Windows apps entry' });
  await reg(['delete', KEY, '/f']);
  if (!TEST) {
    await reg(['delete', 'HKCU\\Software\\Classes\\polaris', '/f']); try { app.removeAsDefaultProtocolClient('polaris'); } catch { /* fine */ }
    await reg(['delete', 'HKCU\\Software\\Classes\\polaris-fortnite', '/f']); // the notification links (main.cjs registerLink)
    await reg(['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'Polaris', '/f']);
    await reg(['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run', '/v', 'Polaris', '/f']);
  }
  if (opts.deleteData) {
    send({ phase: 'data', pct: 55, text: 'Deleting your data' });
    for (const d of [dataDir(), TEST ? null : path.join(app.getPath('appData'), 'Polaris Fortnite')]) if (d) { try { await fsp.rm(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  // only a folder Polaris installed itself into (it has the install.json marker) is removed
  if (dir && fs.existsSync(dir) && fs.existsSync(markerOf(dir))) {
    send({ phase: 'files', pct: 80, text: 'Scheduling the program folder for removal' });
    const script = path.join(app.getPath('temp'), `polaris-remove-${Date.now()}.cmd`);
    await fsp.writeFile(script, removeScript(dir));
    spawn('cmd.exe', ['/c', script], { detached: true, stdio: 'ignore', windowsHide: true, cwd: app.getPath('temp') }).unref();
  }
  send({ phase: 'done', pct: 100, text: 'Removed' });
  return { dir, dataDeleted: !!opts.deleteData };
}

// After starting the installed Polaris, the installer's own window stays up until Polaris's window is on screen (it
// writes updates/opened.json when it shows), then closes: no gap with nothing on screen. 20 seconds at most.
const openedFile = () => path.join(dataDir(), 'updates', 'opened.json');
function exitWhenOpened(min = 600) {
  const t0 = Date.now();
  const tick = () => {
    let seen = false; try { seen = fs.statSync(openedFile()).mtimeMs >= t0 - 2000; } catch { /* not yet */ }
    if ((seen && Date.now() - t0 >= min) || Date.now() - t0 > 20000) app.exit(0); else setTimeout(tick, 150);
  };
  tick();
}
function launchInstalled(dir) {
  try { fs.rmSync(openedFile(), { force: true }); } catch { /* fine */ }
  const env = { ...process.env }; delete env.PORTABLE_EXECUTABLE_FILE; delete env.PORTABLE_EXECUTABLE_DIR; delete env.PORTABLE_EXECUTABLE_APP_FILENAME;
  spawn(path.join(dir, exeName()), ['--welcome'], { detached: true, stdio: 'ignore', cwd: dir, env }).unref();
}

// Update mode: no installer screens, just the small updating window. It opens where the old app's one was, then takes
// the single-instance lock (the running Polaris sees {setup:true} and closes), replaces the files and reopens Polaris.
// The game files are not read here: the app does that on its own, in the background, never while Fortnite runs.
const UPDATE_STEPS = { prepare: 'Closing old version', copy: 'Installing update', register: 'Finishing up', shortcuts: 'Finishing up', done: 'Finishing up' };
const UPDATE_SUBS = { prepare: 'Waiting for it to close', register: 'Adding Polaris to Windows', shortcuts: 'Adding Polaris to Windows', done: 'Adding Polaris to Windows' };
async function openUpdate() {
  const ui = updaterUi;
  const version = app.getVersion();
  let busy = false, dir = null;
  const go = async () => {
    if (busy) return; busy = true; u.locked = true;
    try {
      const ex = await installed();
      if (!ex) { busy = false; u.locked = false; open('install'); ui.close(); return; } // nothing to update: the normal setup
      dir = ex.dir; autoUpdateNote();
      const shell = { isDestroyed: () => false, webContents: { send: (_ch, p) => u.set({ phase: p.phase, title: UPDATE_STEPS[p.phase] || 'Installing update', sub: p.phase === 'copy' ? `${Math.round(p.pct)}%  ·  your data stays as it is` : UPDATE_SUBS[p.phase] || '', pct: p.phase === 'prepare' ? null : p.pct, version }) } };
      await install(shell, { dir, desktop: ex.marker ? ex.marker.desktop !== false : true, startMenu: true, update: true });
      u.set({ phase: 'launch', title: 'Starting Polaris', sub: `Welcome to ${version}`, pct: 100, version });
      try { app.releaseSingleInstanceLock(); } catch { /* fine */ }
      if (!TEST) { launchInstalled(dir); exitWhenOpened(1200); } else setTimeout(() => { u.locked = false; app.exit(0); }, 3500);
    } catch (e) {
      busy = false; u.locked = false;
      const running = /still running/i.test(e.message);
      u.set({ phase: 'error', error: true, title: 'Update didn’t finish', sub: running ? 'Polaris did not close in time. Close it from the tray and try again.' : e.message.replace(/^Error: /, '').slice(0, 160), version, actions: [['retry', 'Try again', true], ['open', 'Open Polaris']] });
    }
  };
  const u = ui.open((a) => {
    if (a === 'retry') return go();
    if (a === 'open' && dir && !TEST && fs.existsSync(path.join(dir, exeName()))) { try { app.releaseSingleInstanceLock(); } catch { /* fine */ } launchInstalled(dir); exitWhenOpened(); return; }
    app.exit(0);
  });
  await u.shown;
  app.requestSingleInstanceLock({ setup: true });
  go();
}

let win = null, installedDir = null;
function open(m) {
  registerHandlers();
  if (TEST) app.setPath('userData', dataDir());
  if (m === 'update') { openUpdate(); return null; }
  win = new BrowserWindow({
    width: 920, height: 600, resizable: false, maximizable: false, frame: false, show: false,
    backgroundColor: '#0b0e17', title: m === 'uninstall' ? 'Remove Polaris' : 'Polaris setup',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'setup.html'), { query: { mode: m } });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { try { if (new URL(url).protocol === 'https:') shell.openExternal(url); } catch { /* not a URL */ } return { action: 'deny' }; });
  win.on('closed', () => { win = null; });
  return win;
}

// The setup window's handlers exist only while Polaris runs as its own installer or uninstaller.
let registered = false;
function registerHandlers() {
if (registered) return; registered = true;
ipcMain.handle('setup:info', () => info());
ipcMain.handle('setup:browse', async (_e, current) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose where to install Polaris', defaultPath: current, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : chosenDir(r.filePaths[0]);
});
ipcMain.handle('setup:browseGame', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Pick your Fortnite folder (the one that contains FortniteGame)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const n = G.normalizeGameDir(r.filePaths[0]);
  return n ? { game: n, gameBuild: G.installedBuild(n) } : { error: 'NOT_FORTNITE' };
});
ipcMain.handle('setup:install', (_e, opts) => install(win, opts));
ipcMain.handle('setup:uninstall', (_e, opts) => uninstall(win, opts));
// launches the copy this setup just installed (or the existing install), never a path from the page
ipcMain.handle('setup:launch', async () => { stopMining(); const dir = installedDir || (await installed())?.dir; try { app.releaseSingleInstanceLock(); } catch { /* fine */ } if (!TEST && dir && fs.existsSync(markerOf(dir))) { launchInstalled(dir); exitWhenOpened(); } else setTimeout(() => app.exit(0), 600); });
ipcMain.handle('setup:close', () => { stopMining(); setTimeout(() => app.exit(0), dm ? 400 : 0); });
ipcMain.handle('setup:mineStart', () => miner().start({ reason: 'install' }));
ipcMain.handle('setup:mineCancel', () => miner().cancel());
ipcMain.handle('setup:mineStatus', () => miner().status());
ipcMain.handle('setup:gameRunning', () => G.gameRunning());
ipcMain.handle('setup:minimize', () => win?.minimize());
ipcMain.handle('setup:license', async () => { const was = process.noAsar; try { process.noAsar = false; return await fsp.readFile(path.join(app.getAppPath(), 'build', 'license.txt'), 'utf8'); } catch { return 'License file missing from this build.'; } finally { process.noAsar = was; } });
}

module.exports = { mode, open, isInstalledCopy };
