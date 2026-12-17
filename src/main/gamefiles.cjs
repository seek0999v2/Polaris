// Ask's game_files tool: lets the assistant read the Fortnite install on this PC, when the person turned it on in the
// Ask panel. It runs the bundled reader (mapmine, read-only: it never writes to the game folder or touches the game's
// memory) and keeps it open for a few minutes between questions.
// Two modes (whileOpen()):
//  - allowed while Fortnite runs (the default for now): the reader runs at idle priority, so the game always comes
//    first; it only ever reads files Windows lets other programs share.
//  - closed only: before every read it checks that Fortnite is closed (game.cjs, gameRunningStrict: names, the install
//    folder and the anti-cheat), and a watchdog shuts the reader down within 2 seconds of anything of Fortnite's starting.
// Nothing it reads leaves this PC except the short result the assistant asked for, sent with the question.
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { spawn } = require('node:child_process');
const G = require('./game.cjs');

const IDLE_MS = 4 * 60 * 1000, WATCH_MS = 2000, MOUNT_TIMEOUT = 4 * 60 * 1000, CALL_TIMEOUT = 90 * 1000, MAX_OUT = 14000;
const AES_URL = 'https://fortnite-api.com/v2/aes';

module.exports = function createGameFiles({ app, findGame, exporterDir, whileOpen = () => true, log = () => {} }) {
  const userData = () => app.getPath('userData');
  const own = () => path.join(userData(), 'askfiles');
  const minedWork = () => path.join(userData(), 'mined', 'work');
  let session = null; // { p, pending, next, ready, dir, watch, idle, stopped }

  // why Fortnite counts as open, in words for the assistant and the panel
  const WHY = { process: 'Fortnite is running', folder: 'a program from the Fortnite folder is running', anticheat: 'Epic’s anti-cheat is still running', check_failed: 'Polaris couldn’t confirm that Fortnite is closed' };

  async function state() {
    const dir = await findGame();
    if (!dir) return { ok: false, why: 'no_game', text: 'Polaris couldn’t find Fortnite on this PC.' };
    if (!fs.existsSync(path.join(exporterDir(), 'mapmine.exe'))) return { ok: false, why: 'no_reader', text: 'This copy of Polaris is missing its game file reader. Reinstall Polaris.' };
    const r = await G.gameRunningStrict(dir);
    if (r.running && !whileOpen()) return { ok: false, why: 'game_open', detail: r.why, what: r.what, text: `${WHY[r.why] || 'Fortnite is running'}${r.what ? ` (${r.what})` : ''}. Close Fortnite completely to let Ask read its files.` };
    return { ok: true, dir, gameOpen: r.running && r.why !== 'check_failed', what: r.what };
  }

  function stop(reason) {
    const s = session; session = null; if (!s || s.stopped) return;
    s.stopped = true; clearInterval(s.watch); clearTimeout(s.idle);
    for (const q of s.pending.values()) q({ ok: false, error: reason || 'stopped' }); s.pending.clear();
    try { s.p.stdin.write('exit\n'); } catch { /* gone */ }
    // a reader must never stay open next to the game: kill it if it doesn't leave by itself
    setTimeout(() => { try { s.p.kill(); } catch { /* gone */ } }, reason === 'game_started' ? 0 : 1500);
    log('[askfiles] closed:', reason || 'idle');
  }

  async function keys() {
    await fsp.mkdir(own(), { recursive: true });
    const aes = path.join(own(), 'aes.json');
    try {
      const r = await fetch(AES_URL, { signal: AbortSignal.timeout(15000) });
      if (r.ok) await fsp.writeFile(aes, Buffer.from(await r.arrayBuffer()));
    } catch { /* use the last copy */ }
    const mined = path.join(minedWork(), 'aes.json');
    const aesFile = fs.existsSync(aes) ? aes : fs.existsSync(mined) ? mined : null;
    if (!aesFile) throw new Error('Polaris couldn’t get the game’s keys (fortnite-api.com didn’t answer).');
    const usmap = [path.join(minedWork(), 'fortnite.usmap'), path.join(exporterDir(), 'fortnite.usmap')].find((f) => fs.existsSync(f));
    if (!usmap) throw new Error('Polaris is missing the game’s type mappings. Let it update its map data once, then try again.');
    return { aesFile, usmap };
  }

  async function open(dir) {
    if (session && session.dir === dir) return session.ready.then(() => session);
    stop('switch');
    const { aesFile, usmap } = await keys();
    const ias = path.join(minedWork(), 'ias');
    const p = spawn(path.join(exporterDir(), 'mapmine.exe'), ['batch', G.paksOf(dir), usmap, aesFile], {
      cwd: exporterDir(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      // on-demand doubles the file index, so only when the last full read needed it; a light heap while the game runs
      env: { ...process.env, UE_GAME: 'GAME_UE6_0', MM_THREADS: '2', IAS_HOST: fs.existsSync(path.join(minedWork(), 'ias-needed')) ? 'https://download.epicgames.com' : 'off', IAS_CACHE: ias, FIND_MAX: '80', DOTNET_GCHeapHardLimit: '0x' + Math.round(Math.min(4 * 2 ** 30, Math.max(2 * 2 ** 30, require('node:os').totalmem() * 0.25))).toString(16), DOTNET_GCConserveMemory: '7' },
    });
    // the game always comes first: idle priority, the lowest Windows has
    try { require('node:os').setPriority(p.pid, require('node:os').constants.priority.PRIORITY_LOW); } catch { /* best effort */ }
    const s = session = { p, dir, pending: new Map(), next: 1, stopped: false };
    s.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => { reject(new Error('Opening the game files took too long.')); stop('timeout'); }, MOUNT_TIMEOUT);
      let buf = '';
      p.stdout.on('data', (d) => {
        buf += d; let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue;
          let j; try { j = JSON.parse(l); } catch { continue; }
          if (j.ready) { clearTimeout(t); resolve(); continue; }
          const q = s.pending.get(j.id); if (q) { s.pending.delete(j.id); q(j); }
        }
      });
      p.stderr.on('data', () => {});
      p.on('error', (e) => { clearTimeout(t); reject(e); stop('error'); });
      p.on('close', () => { clearTimeout(t); reject(new Error('The game file reader stopped.')); if (session === s) stop('exited'); });
    });
    // closed-only mode: the moment Fortnite (or anything of it) starts, the reader goes
    s.watch = setInterval(async () => {
      if (s.stopped || s.checking || whileOpen()) return;
      s.checking = true;
      try { if (await G.gameRunningFast()) stop('game_started'); } finally { s.checking = false; }
    }, WATCH_MS);
    await s.ready;
    return s;
  }

  async function call(s, args) {
    clearTimeout(s.idle);
    const id = s.next++, out = path.join(own(), `out-${id}.txt`);
    const res = await new Promise((resolve) => {
      const t = setTimeout(() => { s.pending.delete(id); resolve({ ok: false, error: 'timeout' }); }, CALL_TIMEOUT);
      s.pending.set(id, (j) => { clearTimeout(t); resolve(j); });
      s.p.stdin.write(JSON.stringify({ id, args, out }) + '\n');
    });
    s.idle = setTimeout(() => { if (session === s) stop('idle'); }, IDLE_MS);
    let text = '';
    try { text = await fsp.readFile(out, 'utf8'); } catch { /* none */ }
    fsp.rm(out, { force: true }).catch(() => {});
    if (!res.ok) throw new Error(res.error === 'game_started' ? 'Fortnite started, so Polaris stopped reading its files.' : /timed out/i.test(String(res.error)) ? 'That search pattern was too slow: use a simpler one.' : `The read failed (${String(res.error || res.code).slice(0, 120)}).`);
    return text;
  }

  // Runs one game_files request from the assistant: { action: 'text' | 'find' | 'read', query }
  async function run(input, onStep = () => {}) {
    const action = String(input?.action || ''), query = String(input?.query || '').slice(0, 200).trim();
    if (!query) return 'Empty query.';
    const st = await state();
    if (!st.ok) return st.text;
    onStep(session ? 'Reading your Fortnite files' : 'Opening your Fortnite files (the first time takes about half a minute)');
    let s; try { s = await open(st.dir); } catch (e) { return `Couldn’t open the game files: ${e.message}`; }
    // closed-only mode: checked again right before reading, on the full check
    if (!whileOpen()) {
      const again = await G.gameRunningStrict(st.dir);
      if (again.running) { stop('game_started'); return 'Fortnite started, so Polaris stopped. Close Fortnite completely to let Ask read its files.'; }
    }
    onStep('Reading your Fortnite files');
    let out;
    try {
      if (action === 'text') out = await call(s, ['strings', query.replace(/[^\p{L}\p{N} '’.-]/gu, ' ').replace(/\s+/g, ' ').trim(), '50']);
      else if (action === 'find') { try { new RegExp(query); } catch { return 'That is not a valid regular expression.'; } out = await call(s, ['find', query]); }
      else if (action === 'read') {
        const p = query.replace(/\\/g, '/').replace(/\.(uasset|umap)$/i, '');
        if (!/^[\w./ -]+$/.test(p) || p.includes('..')) return 'Give an asset path from a find result.';
        out = await call(s, ['json', p.endsWith('.uasset') || p.endsWith('.umap') ? p : p + '.uasset']);
      } else return "Unknown action: use 'text', 'find' or 'read'.";
    } catch (e) { return e.message; }
    out = String(out || '').trim();
    if (action === 'text') {
      if (!out || /"none":true/.test(out)) return `No English text in the game files contains "${query}".`;
      const rows = out.split('\n').map((l) => { try { const j = JSON.parse(l); return `${j.text}   [${j.ns || '-'}:${j.key}]`; } catch { return null; } }).filter(Boolean);
      out = `${rows.length} strings in the game's English text contain "${query}":\n${rows.join('\n')}`;
    } else if (action === 'find') out = out ? `Asset paths matching /${query}/ (up to 80):\n${out}` : `No asset paths match /${query}/.`;
    else out = compactJson(out);
    return out.length > MAX_OUT ? out.slice(0, MAX_OUT) + '\n…(cut short)' : out;
  }

  return { state, run, stop };
};

// an asset's JSON without the noise: no import tables, guids or long number arrays
function compactJson(text) {
  return text.replace(/^\s*"(Guid|PersistentGuid|ExportGuid|SerialSize|SerialOffset|PackageGuid|bIsAsset|ObjectFlags|Flags|ClassIndex|SuperIndex|TemplateIndex|OuterIndex)": .*,?\n/gm, '')
    .replace(/\[\s*(-?[\d.e+-]+,\s*){24,}-?[\d.e+-]+\s*\]/g, '[…numbers…]')
    .replace(/\n\s*\n/g, '\n');
}
