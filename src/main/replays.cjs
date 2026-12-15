// Match Review: reads the replays Fortnite saves on this PC (%LOCALAPPDATA%\FortniteGame\Saved\Demos, one per match
// when "Record Replays" is on). Read-only and local: it never touches the game, only these finished files.
// A replay is Unreal's local replay format: a header (with the AES key the game used), then chunks. Only the event
// chunks are read here (a few KB of a 10-30 MB file): the recording player's match stats, the team's placement, and
// every knock and elimination in the lobby with where it happened, who was involved and what did it.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAGIC = 0x1ca2e27f;
const INDEX_VERSION = 4; // bump when summarize() changes, so cached summaries are read again
const STILL_RECORDING_MS = 3 * 60 * 1000; // a file written to in the last few minutes is the match being played
// EDeathCause, as the game's own type mappings list it (read with mapmine's enum mode, Fortnite 44.00)
const CAUSE = ['Storm', 'Fall damage', 'Pistol', 'Shotgun', 'Rifle', 'SMG', 'Sniper', 'Sniper (no scope)', 'Melee', 'Infinity Blade', 'Grenade', 'C4', 'Grenade launcher', 'Rocket launcher', 'Minigun', 'Bow', 'Trap', 'Bled out', 'Banned', 'Removed from the game', 'Melee', 'Dive bomb', 'Ranged', 'Vehicle', 'Shopping cart', 'ATK', 'Quadcrasher', 'Biplane', 'Biplane gun', 'LMG', 'Gas grenade', 'The map', 'Fell out of the world', 'Under the map', 'Turret', 'Ship cannon', 'Cube', 'Balloon', 'Storm surge', 'Lava', 'Fiend', 'Elite fiend', 'Ranged fiend', 'Brute', 'Elite brute', 'Mega brute', 'Spectating', 'Logged out', 'Switched teams', 'Won the match', 'Other'];
const causeName = (n) => CAUSE[n] || 'Other';

function demosDir() { return path.join(process.env.LOCALAPPDATA || '', 'FortniteGame', 'Saved', 'Demos'); }

// Reads a replay's header and events without loading the whole file
async function readReplay(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const at = async (pos, len) => { const b = Buffer.alloc(len); const { bytesRead } = await fh.read(b, 0, len, pos); return b.subarray(0, bytesRead); };
    const head = await at(0, Math.min(size, 64 * 1024));
    let o = 0;
    const u32 = () => { const v = head.readUInt32LE(o); o += 4; return v; }, i32 = () => { const v = head.readInt32LE(o); o += 4; return v; };
    const skipStr = () => { const n = i32(); o += n < 0 ? -n * 2 : n; };
    if (u32() !== MAGIC) throw new Error('not a replay');
    const fileVersion = u32();
    if (fileVersion >= 7) { const n = i32(); o += n * 20; } // custom versions
    const lengthMs = i32(); u32(); const changelist = u32(); skipStr(); const live = u32();
    if (fileVersion >= 3) o += 8; // timestamp
    if (fileVersion >= 2) u32(); // compressed
    let key = null, encrypted = 0;
    if (fileVersion >= 6) { encrypted = u32(); const n = i32(); key = head.subarray(o, o + n); o += n; }
    const dec = (x) => { if (!encrypted || !x.length) return x; const d = crypto.createDecipheriv('aes-256-ecb', key, null); d.setAutoPadding(false); return Buffer.concat([d.update(x), d.final()]); };
    const out = { lengthMs, changelist, live: !!live, stats: null, team: null, elims: [], level: '' };
    let pos = o;
    while (pos + 8 <= size) {
      const h = await at(pos, 8); if (h.length < 8) break;
      const type = h.readUInt32LE(0), len = h.readInt32LE(4);
      if (len < 0 || pos + 8 + len > size) break; // the tail of a file still being written
      if (type === 0 && len < 8192) {
        // the header chunk names the map: /Vega_Map/... is the Battle Royale island, others are Creative islands
        const c = await at(pos + 8, len); const m = /\/[\w-]+\/Maps\/[\w-]+/.exec(c.toString('latin1')); if (m) out.level = m[0];
      } else if (type === 3) {
        const c = await at(pos + 8, len); let p = 0;
        const s32 = () => { const v = c.readInt32LE(p); p += 4; return v; };
        const rstr = () => { const n = s32(); if (!n) return ''; if (n < 0) { const s = c.toString('utf16le', p, p - n * 2 - 2); p += -n * 2; return s; } const s = c.toString('latin1', p, p + n - 1); p += n; return s; };
        rstr(); const group = rstr(), meta = rstr(); const t = c.readUInt32LE(p); p += 8; const n = s32();
        const x = dec(c.subarray(p, p + n));
        if (meta === 'AthenaMatchStats' && x.length >= 48) out.stats = { accuracy: x.readFloatLE(4), assists: x.readUInt32LE(8), eliminations: x.readUInt32LE(12), weaponDamage: x.readUInt32LE(16), otherDamage: x.readUInt32LE(20), revives: x.readUInt32LE(24), damageTaken: x.readUInt32LE(28), damageToBuilds: x.readUInt32LE(32), materialsGathered: x.readUInt32LE(36), materialsUsed: x.readUInt32LE(40), traveled: x.readUInt32LE(44) };
        else if (meta === 'AthenaMatchTeamStats' && x.length >= 12) out.team = { placement: x.readUInt32LE(4), players: x.readUInt32LE(8) };
        else if (group === 'playerElim') { const e = elimination(x); if (e) out.elims.push({ t, ...e }); }
      }
      pos += 8 + len;
    }
    return out;
  } finally { await fh.close(); }
}

// One knock or elimination. The positions are doubles; where they start moves a byte between versions, so it is found
// by the shape: a rotation (4), a location (3), a uniform scale (3), for the victim and then the eliminator. The scale is
// usually 1, but some characters are bigger (1.1), so any equal three between 0.5 and 2 counts.
function elimination(x) {
  let a = -1;
  for (let s = 4; s <= 12 && a < 0; s++) {
    if (s + 168 > x.length) break;
    const d = (k) => x.readDoubleLE(s + 8 * k);
    const uniform = (i) => d(i) === d(i + 1) && d(i) === d(i + 2) && d(i) > 0.5 && d(i) < 2;
    if (uniform(7) && uniform(17) && Math.abs(d(3)) <= 1 && Math.abs(d(13)) <= 1) a = s;
  }
  if (a < 0) return null;
  const d = (k) => x.readDoubleLE(a + 8 * k);
  let p = a + 160;
  const who = () => {
    const kind = x[p++];
    if (kind === 17) { const n = x[p++]; const id = x.subarray(p, p + n).toString('hex'); p += n; return { id }; } // a player: their Epic account ID
    if (kind === 16) { const n = x.readInt32LE(p); p += 4; const name = n > 0 ? x.toString('latin1', p, p + n - 1) : ''; p += Math.max(0, n); return { bot: true, name }; }
    return { bot: true };
  };
  const victim = who(), killer = who();
  if (p + 5 > x.length) return null;
  const cause = x[p++], knocked = x.readUInt32LE(p) === 1;
  const at = [d(4), d(5), d(6)].map(Math.round);
  return { victim, killer, cause, knocked, at: at.every((v) => v === 0) ? null : at };
}

// What the review shows: the match as the recording player saw it
function summarize(r, me, file, stat) {
  const mine = me ? r.elims.filter((e) => e.killer.id === me) : [];
  const deaths = me ? r.elims.filter((e) => e.victim.id === me) : [];
  const finishes = r.elims.filter((e) => !e.knocked);
  const island = /\/Vega_Map\//i.test(r.level); // positions only mean something on the island the map page shows
  const br = !!r.team; // modes without a team placement (respawn modes, Creative) are listed, but not as Battle Royale
  // you're out for good at your last elimination, unless you did something after it (rebooted, reloaded, respawned)
  const last = deaths.filter((e) => !e.knocked).at(-1);
  const end = br && last && !mine.some((e) => e.t > last.t) ? last : null;
  const comebacks = deaths.filter((e) => !e.knocked && mine.some((m) => m.t > e.t)).length;
  return {
    file, size: stat.size, at: stat.mtimeMs, lengthMs: r.lengthMs, build: r.changelist, mode: br && island ? 'br' : br ? 'other-placed' : 'other', island,
    level: (r.level.split('/').pop() || '').replace(/_/g, ' '),
    builds: !!r.stats && r.stats.materialsUsed > 0, // Zero Build can still break walls, but never uses materials
    placement: r.team?.placement ?? null, players: r.team?.players ?? null, stats: r.stats,
    kills: mine.filter((e) => !e.knocked).length, knocks: mine.filter((e) => e.knocked).length, comebacks,
    diedAt: end ? end.t : null, killedBy: end ? { ...end.killer, cause: causeName(end.cause), t: end.t } : null,
    lobbyEliminations: finishes.length, mine: !!me,
    // your knocks, eliminations and times you went down, for the drops and hot-zones view: [seconds, kind, x, y]
    // with kind 0 knock, 1 elimination, 2 knocked, 3 eliminated, and x, y in metres
    pts: r.elims.filter((e) => e.at && me && (e.killer.id === me || e.victim.id === me) && e.killer.id !== e.victim.id).slice(0, 60)
      .map((e) => [Math.round(e.t / 1000), (e.victim.id === me ? 2 : 0) + (e.knocked ? 0 : 1), Math.round(e.at[0] / 100), Math.round(e.at[1] / 100)]),
  };
}

module.exports = function createReplays({ app, myId, names, readerDir }) {
  const cacheFile = () => path.join(app.getPath('userData'), 'replays-index.json');
  let cache = null;
  const loadCache = () => { if (cache) return cache; try { cache = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')); } catch { cache = {}; } return cache; };
  const saveCache = () => fsp.writeFile(cacheFile(), JSON.stringify(cache)).catch(() => {});

  async function list() {
    const dir = demosDir();
    let files;
    try { files = (await fsp.readdir(dir)).filter((f) => f.toLowerCase().endsWith('.replay')); }
    catch { return { dir, exists: false, matches: [] }; }
    const me = myId(), c = loadCache(), now = Date.now(), out = [];
    let recording = 0, changed = false;
    for (const f of files) {
      const full = path.join(dir, f);
      let st; try { st = await fsp.stat(full); } catch { continue; }
      if (now - st.mtimeMs < STILL_RECORDING_MS) { recording++; continue; }
      const k = `${INDEX_VERSION}|${f}|${st.size}|${Math.round(st.mtimeMs)}|${me || ''}`;
      if (!c[k]) {
        try { c[k] = summarize(await readReplay(full), me, f, st); } catch (e) { c[k] = { file: f, at: st.mtimeMs, size: st.size, error: String(e.message || e).slice(0, 80) }; }
        changed = true;
      }
      out.push(c[k]);
    }
    // forget files that are gone
    const keep = new Set(out.map((m) => `${INDEX_VERSION}|${m.file}|${m.size}|${Math.round(m.at)}|${me || ''}`));
    for (const k of Object.keys(c)) if (!keep.has(k)) { delete c[k]; changed = true; }
    if (changed) saveCache();
    out.sort((a, b) => b.at - a.at);
    return { dir, exists: true, me: !!me, recording, matches: out };
  }

  // A match in full: everything in the summary, every knock and elimination, and names for the players in them
  // ---- movement: the replay's network data, read by replayread.exe (tools/replayread, FortniteReplayDecompressor) next to
  // mapmine. Every player's path, the storm, names, which player recorded it. Cached per replay (it takes a second or two).
  const cacheDir = () => path.join(app.getPath('userData'), 'replays-cache');
  const MOVE_VERSION = 1;
  function runReader(full, low = false) {
    return new Promise((resolve, reject) => {
      const exe = path.join(readerDir(), 'replayread.exe');
      if (!fs.existsSync(exe)) return reject(new Error('reader missing'));
      const p = require('node:child_process').spawn(exe, [full], { cwd: readerDir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      try { const P = require('node:os').constants.priority; require('node:os').setPriority(p.pid, low ? P.PRIORITY_LOW : P.PRIORITY_BELOW_NORMAL); } catch { /* best effort */ }
      const out = [], err = []; let size = 0;
      const kill = setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 90 * 1000);
      p.stdout.on('data', (d) => { size += d.length; if (size > 64 * 1024 * 1024) { try { p.kill(); } catch { /* gone */ } } else out.push(d); });
      p.stderr.on('data', (d) => err.push(d));
      p.on('error', (e) => { clearTimeout(kill); reject(e); });
      p.on('close', (code) => { clearTimeout(kill); if (code !== 0) return reject(new Error(Buffer.concat(err).toString().trim().slice(0, 200) || `exit ${code}`)); try { resolve(JSON.parse(Buffer.concat(out).toString('utf8'))); } catch (e) { reject(e); } });
    });
  }
  // The paths and the storm use the game's world clock; the events use the replay's. Every player who died has both, so
  // the offset between the clocks is the median difference (it agrees to within a second across a lobby).
  function lineUp(raw, r) {
    const lastDeath = new Map();
    for (const e of r.elims) if (!e.knocked && e.victim.id) lastDeath.set(e.victim.id, e.t);
    const diffs = raw.players.filter((p) => p.deathTime != null && lastDeath.has(p.id)).map((p) => p.deathTime - lastDeath.get(p.id) / 1000).sort((a, b) => a - b);
    if (!diffs.length) return null;
    // with a few deaths, drop the one that disagrees most (a death the replay saw late)
    const off = diffs.length >= 3 ? diffs[diffs.length >> 1] : diffs[0];
    const ms = (w) => Math.round((w - off) * 1000);
    const players = raw.players.map((p) => {
      const t = [], n = p.track.length / 6;
      for (let i = 0; i < n; i++) {
        const o = i * 6, tm = ms(p.track[o] / 10), x = p.track[o + 1] * 10, y = p.track[o + 2] * 10;
        if (tm < -5000 || tm > r.lengthMs + 5000) continue;
        t.push(tm, x, y, p.track[o + 4], p.track[o + 5]);
      }
      return { id: p.id, name: p.name || '', team: p.team, bot: !!p.bot, owner: !!p.owner, placement: p.placement ?? null, kills: p.kills ?? 0, died: p.deathTime != null ? ms(p.deathTime) : null, track: t };
    });
    // each storm phase shrinks from the last circle to the next one; the first starts as a circle around the next centre
    const zones = []; let prev = null;
    for (const z of raw.zones || []) {
      if (!z.next) continue;
      const fromR = prev ? prev.nextRadius : z.radius || z.nextRadius * 1.7, from = prev ? prev.next : z.next;
      zones.push({ start: ms(z.start), finish: ms(z.finish), from: { x: from[0], y: from[1], r: fromR }, to: { x: z.next[0], y: z.next[1], r: z.nextRadius } });
      prev = z;
    }
    return { v: MOVE_VERSION, offset: off, playlist: raw.playlist || '', players, zones };
  }
  // your route in every match, kept small (where you landed, and where you were every 3 seconds, in metres) for the
  // Your island view; the full movement stays in the per-match cache
  const routesFile = () => path.join(app.getPath('userData'), 'replays-routes.json');
  const ROUTE_VERSION = 3;
  let routesCache = null;
  const loadRoutes = () => { if (routesCache) return routesCache; try { routesCache = JSON.parse(fs.readFileSync(routesFile(), 'utf8')); } catch { routesCache = {}; } return routesCache; };
  // where you landed: the first moment after the bus that you move at running pace for a few seconds (skydiving and
  // gliding are several times faster), and that is on the island
  function landingIndex(tr, n) {
    const T = (i) => tr[i * 5], X = (i) => tr[i * 5 + 1], Y = (i) => tr[i * 5 + 2];
    // skip the warm-up before the bus: you have no position while on the bus, so the last long gap in the first three
    // minutes ends it; the first skydiving sample does too
    let start = 0;
    for (let i = 0; i + 1 < n && T(i + 1) < 180000; i++) { if (T(i + 1) - T(i) >= 8000) start = i + 1; if (tr[i * 5 + 4] & 8) { start = Math.max(start, i); break; } }
    for (let i = start; i < n; i++) {
      if (tr[i * 5 + 4] & 8) continue;
      let j = i; while (j + 1 < n && T(j + 1) - T(i) < 4000) j++;
      if (j === i || T(j) - T(i) < 2500) continue;
      const speed = Math.hypot(X(j) - X(i), Y(j) - Y(i)) / ((T(j) - T(i)) / 1000); // cm/s
      if (speed < 1100) return i;
    }
    return -1;
  }
  function routeOf(m, r) {
    const me = m.players.find((p) => p.owner); if (!me || !me.track.length) return null;
    const tr = me.track, n = tr.length / 5, li = landingIndex(tr, n); if (li < 0) return null;
    const landed = [Math.round(tr[li * 5 + 1] / 100), Math.round(tr[li * 5 + 2] / 100), Math.round(tr[li * 5] / 1000)];
    const pathOut = []; let lastT = -1e9;
    for (let i = li; i < n; i++) if (tr[i * 5] - lastT >= 3000) { pathOut.push(Math.round(tr[i * 5 + 1] / 100), Math.round(tr[i * 5 + 2] / 100)); lastT = tr[i * 5]; }
    // your knocks, eliminations and times you went down, with "you" being whoever recorded the replay
    const pts = r ? r.elims.filter((e) => e.at && (e.killer.id === me.id || e.victim.id === me.id) && e.killer.id !== e.victim.id).slice(0, 60)
      .map((e) => [Math.round(e.t / 1000), (e.victim.id === me.id ? 2 : 0) + (e.knocked ? 0 : 1), Math.round(e.at[0] / 100), Math.round(e.at[1] / 100)]) : null;
    return { landed, path: pathOut, pts };
  }
  async function movement(file, full, st, r, low = false) {
    const key = path.join(cacheDir(), `${file}.${st.size}.v${MOVE_VERSION}.json`);
    const keep = (m) => { const rk = `${file}|${st.size}`, rc = loadRoutes(); if (m && (!rc[rk] || rc[rk].v !== ROUTE_VERSION)) { rc[rk] = { v: ROUTE_VERSION, ...(routeOf(m, r) || { none: true }) }; fsp.writeFile(routesFile(), JSON.stringify(rc)).catch(() => {}); } return m; };
    try { return keep(JSON.parse(await fsp.readFile(key, 'utf8'))); } catch { /* not read yet */ }
    const m = lineUp(await runReader(full, low), r);
    if (!m) return null;
    keep(m);
    await fsp.mkdir(cacheDir(), { recursive: true });
    await fsp.writeFile(key, JSON.stringify(m));
    // keep the 25 most recent
    try {
      const files = (await fsp.readdir(cacheDir())).filter((f) => f.endsWith('.json'));
      if (files.length > 25) {
        const withTime = await Promise.all(files.map(async (f) => ({ f, t: (await fsp.stat(path.join(cacheDir(), f))).mtimeMs })));
        for (const { f } of withTime.sort((a, b) => b.t - a.t).slice(25)) await fsp.rm(path.join(cacheDir(), f), { force: true });
      }
    } catch { /* tidy next time */ }
    return m;
  }

  async function detail(file) {
    if (!/^[\w .-]+\.replay$/i.test(file)) throw new Error('bad name');
    const full = path.join(demosDir(), file);
    const st = await fsp.stat(full);
    const r = await readReplay(full);
    let mv = null, moveError = null;
    try { mv = await movement(file, full, st, r); } catch (e) { moveError = String(e.message || e).slice(0, 120); }
    // "you" is the player who recorded the replay when the replay says so, else the Epic account signed in here
    const me = mv?.players.find((p) => p.owner)?.id || myId();
    const sum = summarize(r, me, file, st);
    const ids = [...new Set(r.elims.flatMap((e) => [e.victim.id, e.killer.id]).filter(Boolean))];
    const fromReplay = Object.fromEntries((mv?.players || []).filter((p) => p.id && p.name).map((p) => [p.id, p.name]));
    const missing = ids.filter((id) => !fromReplay[id]);
    const known = { ...(missing.length ? await names(missing).catch(() => ({})) : {}), ...fromReplay };
    const label = (w) => (w.id ? (w.id === me ? 'You' : known[w.id] || 'A player') : w.name || 'A bot');
    const elims = r.elims.map((e) => ({ t: e.t, knocked: e.knocked, cause: causeName(e.cause), at: e.at, victim: label(e.victim), killer: e.killer.id === e.victim.id ? 'Themselves' : label(e.killer), mine: !!me && e.killer.id === me && e.victim.id !== me, me: !!me && e.victim.id === me, bot: !!e.victim.bot,
      // the same player across their knock and their elimination (stays on this PC; used to credit eliminations)
      vk: e.victim.id ? e.victim.id.slice(0, 12) : e.victim.name ? 'n:' + e.victim.name : null }));
    // movement for the page: ids stay here; the page gets names, teams and who is you or your squad
    const myTeam = mv?.players.find((p) => p.id === me)?.team;
    const ownerP = mv?.players.find((p) => p.owner), li = ownerP ? landingIndex(ownerP.track, ownerP.track.length / 5) : -1;
    const landed = li >= 0 ? { t: ownerP.track[li * 5], x: ownerP.track[li * 5 + 1], y: ownerP.track[li * 5 + 2] } : null;
    const move = mv ? { landed, playlist: mv.playlist, zones: mv.zones, players: mv.players.filter((p) => p.track.length).map((p) => ({ name: p.id === me ? 'You' : p.name || (p.bot ? 'A bot' : 'A player'), me: p.id === me, mate: myTeam != null && p.team === myTeam && p.id !== me, team: p.team, bot: p.bot, placement: p.placement, kills: p.kills, died: p.died, track: p.track })) } : null;
    return { ...sum, elims, move, moveError };
  }

  // Your island: routes for every Battle Royale match, reading the ones not read yet one at a time, at the lowest priority
  let routing = null;
  function routes(onProgress = () => {}) {
    if (routing) return routing;
    routing = (async () => {
      const l = await list(); const rc = loadRoutes();
      const todo = l.matches.filter((m) => !m.error && m.mode === 'br' && m.island && rc[`${m.file}|${m.size}`]?.v !== ROUTE_VERSION);
      let done = 0; onProgress({ done, total: todo.length });
      for (const m of todo) {
        try {
          const full = path.join(demosDir(), m.file), st = await fsp.stat(full);
          const mv = await movement(m.file, full, st, await readReplay(full), true);
          if (!mv) { rc[`${m.file}|${m.size}`] = { v: ROUTE_VERSION, none: true }; }
        } catch { rc[`${m.file}|${m.size}`] = { v: ROUTE_VERSION, none: true }; }
        onProgress({ done: ++done, total: todo.length });
      }
      await fsp.writeFile(routesFile(), JSON.stringify(rc)).catch(() => {});
      const out = {};
      for (const m of l.matches) { const r = rc[`${m.file}|${m.size}`]; if (r && !r.none && r.v === ROUTE_VERSION) out[m.file] = r; }
      return out;
    })().finally(() => { routing = null; });
    return routing;
  }

  return { list, detail, routes, dir: demosDir, readReplay, summarize };
};
module.exports.readReplay = readReplay;
module.exports.causeName = causeName;
