// Keeps the map, sprites, Infinite and updates data in step with the Fortnite install on this PC: runs the bundled
// exporter and tools/mapmine/pipeline.cjs against the game files, below normal priority and never while the game is
// running. Results live in userData/mined/current; the data bundled with the app is the fallback and the floor
// (a mined copy is only served when it is at least as new as the bundled one).
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const G = require('./game.cjs');

const MIN = 60 * 1000;
const DATA_FORMAT = 1;
const MIN_FREE = 2 * 1024 * 1024 * 1024; // the work folder, caches and dumps need room
const FILES = { map: ['map', 'markers.json'], sprites: ['sprites', 'sprites.json'], infinite: ['infinite', 'infinite.json'], updates: ['updates', 'updates.json'] };
const clOf = (build) => +((String(build || '').match(/CL-(\d+)/) || [])[1] || 0);
const shortBuild = (b) => String(b || '').replace(/^\+\+Fortnite\+Release-/, 'v').replace(/-CL-.*/, '');

module.exports = function createDatamine({ app, get, set, send, notify }) {
  const root = () => path.join(app.getPath('userData'), 'mined');
  const current = () => path.join(root(), 'current');
  const staging = () => path.join(root(), 'staging');
  const work = () => path.join(root(), 'work');
  const exporterDir = () => process.env.POLARIS_MAPMINE || (app.isPackaged ? path.join(process.resourcesPath, 'mapmine') : path.join(app.getAppPath(), 'tools', 'mapmine', 'publish'));
  const scriptsDir = () => process.env.POLARIS_MM_SCRIPTS || (app.isPackaged ? path.join(process.resourcesPath, 'mapmine', 'scripts') : path.join(app.getAppPath(), 'tools', 'mapmine'));
  const bundled = () => path.join(app.getAppPath(), 'data');
  // files are parsed once and kept until they change on disk (the status check runs every 20 seconds and reads the
  // map, sprites, Infinite and updates files: re-parsing ~1.6 MB each time stalled the main process, and every click)
  const jsonCache = new Map();
  const readJson = (f) => {
    try {
      const st = fs.statSync(f), k = st.mtimeMs + ':' + st.size, c = jsonCache.get(f);
      if (c && c.k === k) return c.v;
      const v = JSON.parse(fs.readFileSync(f, 'utf8')); jsonCache.set(f, { k, v }); return v;
    } catch { return null; }
  };
  const manifest = () => readJson(path.join(current(), 'manifest.json'));
  const log = (...a) => console.log('[datamine]', ...a);

  let run = null; // { ac, startedAt, step, pct, text, sub, log, reason }
  // the quests on the connected Epic account, if any (read-only sync writes them)
  const questIds = () => { try { return (JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'epic', 'quests.json'), 'utf8')).quests || []).map(q => q.id); } catch { return []; } };
  let gameDir = null, gameLookedAt = 0;
  const game = async () => { if (gameDir && G.hasGame(gameDir)) return gameDir; if (!gameDir && Date.now() - gameLookedAt < 10 * MIN) return null; gameLookedAt = Date.now(); gameDir = await G.findGame(get('gamePath', ''));
    // the game moved (reinstalled to another folder): remember where it is now
    if (gameDir && get('gamePath', '') && !G.hasGame(get('gamePath', ''))) set('gamePath', gameDir);
    return gameDir; };

  // The file a data kind is served from: the mined copy when its step succeeded and it is at least as new as the bundled one.
  function resolve(kind) {
    const [dir, file] = FILES[kind];
    const b = path.join(bundled(), dir, file), m = path.join(current(), dir, file);
    const man = manifest();
    if (man && man.format === DATA_FORMAT && man.steps?.[kind]?.ok && fs.existsSync(m)) {
      const mined = readJson(m);
      if (mined && clOf(man.installed || mined.build) >= clOf(readJson(b)?.build)) return { file: m, mined: true, dir: path.join(current(), dir) };
    }
    return { file: b, mined: false, dir: path.join(bundled(), dir) };
  }
  async function load(kind) {
    const envFile = process.env['POLARIS_' + kind.toUpperCase()] || (kind === 'map' ? process.env.POLARIS_MARKERS : null);
    const r = envFile ? { file: envFile, mined: false, dir: path.dirname(envFile) } : resolve(kind);
    const raw = readJson(r.file); if (!raw) return null;
    const j = { ...raw }; // the cached copy is shared: what's added here goes on a copy
    const iconUrl = (d) => pathToFileURL(path.join(d, 'icons') + path.sep).href;
    if (kind === 'sprites' && r.mined) j.iconBase = iconUrl(r.dir);
    if (kind === 'infinite') { if (r.mined) j.iconBase = iconUrl(r.dir); const s = resolve('sprites'); if (s.mined) j.spriteIconBase = iconUrl(s.dir); }
    j.mined = r.mined;
    return j;
  }

  async function status() {
    const g = gameDir || await game();
    const installed = g ? G.installedBuild(g) : null;
    const man = manifest();
    return {
      game: g, exporter: fs.existsSync(path.join(exporterDir(), 'mapmine.exe')), installed,
      bundledBuild: readJson(path.join(bundled(), 'map', 'markers.json'))?.build || '',
      mined: man ? { build: man.installed || man.build, finished: man.finished, seconds: man.seconds, steps: man.steps } : null,
      kinds: Object.fromEntries(Object.keys(FILES).map(k => [k, resolve(k).mined])),
      auto: get('mineAuto', true), last: get('mineLast', null),
      running: run ? { startedAt: run.startedAt, step: run.step, pct: run.pct, text: run.text, sub: run.sub, reason: run.reason, gentle: !!run.gentle } : null,
      inMatch: inMatch(),
      log: run ? run.log.slice(-60) : get('mineLog', []),
      folder: current(),
    };
  }

  async function start({ reason = 'manual', steps } = {}) {
    if (run) return status();
    const ac = new AbortController();
    run = { ac, startedAt: new Date().toISOString(), step: 'prepare', pct: 0, text: 'Starting', sub: null, log: [], reason, starting: true };
    let g, mm;
    try {
      g = await game(); if (!g) throw new Error('GAME_NOT_FOUND');
      mm = path.join(exporterDir(), 'mapmine.exe'); if (!fs.existsSync(mm)) throw new Error('EXPORTER_MISSING');
      run.gentle = await G.gameRunning(); // Fortnite open: read gently (lowest priority, 2 threads)
      const free = G.freeSpace(root()); if (free != null && free < MIN_FREE) throw new Error('LOW_DISK');
    } catch (e) { run = null; throw e; }
    run.starting = false;
    const installedNow = G.installedBuild(g);
    // if Fortnite starts or closes while we read, the read follows: gentle while it is open, full speed once it closes
    const watchdog = setInterval(async () => { try { if (run) { const open = await G.gameRunning(); if (open !== run.gentle) log(open ? 'Fortnite opened: reading at the lowest priority' : 'Fortnite closed: back to normal speed'); run.gentle = open; } } catch { /* ignore */ } }, 20 * 1000);
    const push = () => send('datamine:progress', { running: true, step: run.step, pct: run.pct, text: run.text, sub: run.sub, startedAt: run.startedAt, reason });
    push(); log('start', reason, steps || 'all');
    (async () => {
      let man = null, error = null;
      try {
        await fsp.rm(staging(), { recursive: true, force: true });
        await fsp.mkdir(staging(), { recursive: true });
        if (fs.existsSync(current())) await fsp.cp(current(), staging(), { recursive: true });
        const { run: pipeline } = require(path.join(scriptsDir(), 'pipeline.cjs'));
        man = await pipeline({
          game: g, out: staging(), work: work(), mm, scripts: scriptsDir(), bundled: bundled(), usmapFallback: path.join(exporterDir(), 'fortnite.usmap'), steps: steps ? steps : [...['map', 'sprites', 'infinite', 'updates'], ...(questIds().length ? ['quests'] : [])], questIds: questIds(), signal: ac.signal, format: DATA_FORMAT, gentle: () => !!run?.gentle,
          node: { exec: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } }, appVersion: app.getVersion(),
          log: (l) => { run.log.push(l); if (run.log.length > 400) run.log.shift(); send('datamine:log', l); },
          progress: (p) => { if (p.step) run.step = p.step; if (p.pct != null) { run.pct = p.pct; run.sub = null; } if (p.text) run.text = p.text; if (p.sub != null) run.sub = p.sub; push(); },
        });
        if (man.ok) {
          // steps that did not run or failed keep what we already had, and the manifest remembers every step's last good result
          const prevMan = manifest();
          const merged = { ...man, steps: { ...(prevMan?.format === DATA_FORMAT ? prevMan.steps : {}), ...man.steps } };
          for (const [kind, [dir]] of Object.entries(FILES)) {
            if (man.steps[kind]?.ok) continue;
            const from = path.join(current(), dir), to = path.join(staging(), dir);
            await fsp.rm(to, { recursive: true, force: true });
            if (fs.existsSync(from) && merged.steps[kind]?.ok) await fsp.cp(from, to, { recursive: true }); else delete merged.steps[kind];
          }
          // the build the map was read from is what "do we have this build" means; a hotfix-only run must not claim a newer one
          if (!man.steps.map?.ok && prevMan?.installed) merged.installed = prevMan.installed;
          await fsp.writeFile(path.join(staging(), 'manifest.json'), JSON.stringify(merged, null, 2));
          await swapIn();
        } else error = Object.values(man.steps).map(s => s.error).filter(Boolean)[0] || 'nothing could be built';
      } catch (e) { error = e.message; log('failed', e.message); }
      clearInterval(watchdog);
      const last = { when: new Date().toISOString(), ok: !!man?.ok && !error, error, reason, seconds: man?.seconds || Math.round((Date.now() - Date.parse(run.startedAt)) / 1000), build: installedNow?.build || man?.installed || man?.build || null, steps: man?.steps || null, cancelled: error === 'CANCELLED', whileOpen: !!run.gentle };
      set('mineLast', last); set('mineLog', run.log.slice(-80));
      run = null;
      send('datamine:progress', { running: false, last });
      if (last.ok && reason !== 'quests') {
        send('data:changed', ['map', 'sprites', 'infinite', 'updates']);
        if (reason === 'quests') send('data:changed', ['quests']);
        else if (reason !== 'manual') notify('Polaris', `Map, sprites and Infinite data refreshed from your Fortnite install (${shortBuild(last.build)}).`);
      }
    })();
    return status();
  }
  function cancel() { if (run) run.ac.abort(); return status(); }
  // staging -> current with retries (antivirus or an Explorer window can hold a folder for a moment) and a rollback if the second move fails
  async function swapIn() {
    const prev = path.join(root(), 'prev');
    const mv = async (a, b) => { let e; for (let i = 0; i < 8; i++) { try { await fsp.rename(a, b); return; } catch (err) { e = err; await new Promise(r => setTimeout(r, 500 * (i + 1))); } } throw e; };
    await fsp.rm(prev, { recursive: true, force: true });
    const had = fs.existsSync(current());
    if (had) await mv(current(), prev);
    try { await mv(staging(), current()); }
    catch (e) { if (had) { try { await mv(prev, current()); } catch { /* keep going */ } } throw new Error('could not move the new data into place: ' + e.message); }
    fsp.rm(prev, { recursive: true, force: true }).catch(() => {});
  }

  // Runs on its own when the installed build moves past what we have, or when the game cached a newer hotfix payload.
  async function check() {
    if (run || !get('mineAuto', true)) return;
    const g = await game(); if (!g) return;
    const installed = G.installedBuild(g); if (!installed?.cl) return;
    const last = get('mineLast', null);
    const man = manifest();
    const have = Math.max(man?.format === DATA_FORMAT ? clOf(man.installed) : 0, clOf(readJson(path.join(bundled(), 'map', 'markers.json'))?.build));
    const newBuild = +installed.cl > have;
    let hot = false;
    try {
      const ems = path.join(process.env.LOCALAPPDATA || '', 'FortniteGame', 'Saved', 'PersistentDownloadDir', 'EMS');
      let latest = 0; for (const f of fs.readdirSync(ems)) latest = Math.max(latest, fs.statSync(path.join(ems, f)).mtimeMs);
      const since = Date.parse(last?.when || readJson(resolve('updates').file)?.generated || 0) || 0;
      hot = latest > since + MIN && latest > Date.now() - 14 * 24 * 60 * MIN;
    } catch { /* the game never cached a hotfix here */ }
    if (!newBuild && !hot) return;
    // the launcher is still writing the patch: wait until the pak folder has been quiet for a while
    try {
      const paks = G.paksOf(g); let newest = 0;
      for (const f of fs.readdirSync(paks)) if (/\.(utoc|ucas|pak|uondemandtoc)$/i.test(f)) newest = Math.max(newest, fs.statSync(path.join(paks, f)).mtimeMs);
      if (Date.now() - newest < 5 * MIN) { log('game files still changing, waiting'); return; }
    } catch { return; }
    if (last && !last.ok && !last.cancelled && last.build === installed.build) {
      // keys and mappings for a fresh build can lag by hours: retry every 30 min on the day of the patch, then every 6 h
      const age = Date.now() - Date.parse(last.when), tries = get('mineTries', 0);
      if (age < (tries < 48 ? 30 * MIN : 6 * 60 * MIN)) return;
      set('mineTries', tries + 1);
    } else set('mineTries', 0);
    // with Fortnite open it still reads (gently), but not in the middle of a match
    if (await G.gameRunning() && !inLobby()) { waitingForGame = true; return; }
    waitingForGame = false;
    start({ reason: newBuild ? 'new build' : 'hotfix', steps: newBuild ? undefined : ['updates'] }).catch((e) => log('auto start failed', e.message));
  }
  // Is a match being played? Fortnite writes a replay while a match runs (when replays are on), so a replay file written
  // in the last minute and a half means mid-match. Without replays Polaris can't tell, and then it waits for the game to
  // close before reading on its own (Update now always works).
  const demos = () => path.join(process.env.LOCALAPPDATA || '', 'FortniteGame', 'Saved', 'Demos');
  function inMatch() {
    try { const now = Date.now(); return fs.readdirSync(demos()).some((f) => f.endsWith('.replay') && now - fs.statSync(path.join(demos(), f)).mtimeMs < 90 * 1000); } catch { return false; }
  }
  function inLobby() {
    // true only when replays are recorded on this PC (a replay from the last two weeks) and none is being written now
    try { const now = Date.now(); const recent = fs.readdirSync(demos()).some((f) => f.endsWith('.replay') && now - fs.statSync(path.join(demos(), f)).mtimeMs < 14 * 24 * 60 * MIN); return recent && !inMatch(); } catch { return false; }
  }
  // a read that was due while a match was on starts within a minute of it ending (or of the game closing)
  let waitingForGame = false;
  function schedule() {
    setTimeout(() => check().catch(() => {}), 45 * 1000);
    setInterval(() => { if (waitingForGame && !run) check().catch(() => {}); }, 60 * 1000);
    setInterval(() => check().then(() => questsCheck()).catch(() => {}), 5 * MIN);
    try { require('electron').powerMonitor?.on('resume', () => setTimeout(() => check().catch(() => {}), 60 * 1000)); } catch { /* not in electron */ }
  }

  // true when the current data was read from this very build with every step good, so a new read would change nothing
  function isCurrent() {
    const man = manifest(); if (!man || man.format !== DATA_FORMAT) return false;
    const g = gameDir; const installed = g ? G.installedBuild(g) : null; if (!installed?.cl) return false;
    return clOf(man.installed) === +installed.cl && Object.keys(FILES).every(k => man.steps?.[k]?.ok);
  }
  async function questsCheck() {
    if (run) return false;
    const ids = questIds(); if (!ids.length) return false;
    let known = {}; try { known = JSON.parse(fs.readFileSync(path.join(current(), 'quests', 'names.json'), 'utf8')).quests || {}; } catch { /* none yet */ }
    const missing = ids.filter(id => !(id.toLowerCase() in known));
    if (missing.length < 3 && Object.keys(known).length) return false;
    if (await G.gameRunning() && !inLobby()) return false;
    const last = get('questsTried', 0); if (Date.now() - last < 30 * MIN) return false;
    set('questsTried', Date.now());
    await start({ reason: 'quests', steps: ['quests'] });
    return true;
  }
  async function setGame(dir) { const n = G.normalizeGameDir(dir); set('gamePath', n || ''); gameDir = null; return status(); }
  return { load, resolve, status, start, cancel, schedule, questsCheck, setGame, inMatch, isCurrent: async () => { await game(); return isCurrent(); }, setAuto: (on) => { set('mineAuto', !!on); return status(); }, folder: current };
};
module.exports.DATA_FORMAT = DATA_FORMAT;
