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

module.exports = function createReplays({ app, myId, names }) {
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
  async function detail(file) {
    if (!/^[\w .-]+\.replay$/i.test(file)) throw new Error('bad name');
    const full = path.join(demosDir(), file);
    const st = await fsp.stat(full);
    const r = await readReplay(full), me = myId();
    const sum = summarize(r, me, file, st);
    const ids = [...new Set(r.elims.flatMap((e) => [e.victim.id, e.killer.id]).filter(Boolean))];
    const known = await names(ids).catch(() => ({}));
    const label = (w) => (w.id ? (w.id === me ? 'You' : known[w.id] || 'A player') : w.name || 'A bot');
    const elims = r.elims.map((e) => ({ t: e.t, knocked: e.knocked, cause: causeName(e.cause), at: e.at, victim: label(e.victim), killer: e.killer.id === e.victim.id ? 'Themselves' : label(e.killer), mine: !!me && e.killer.id === me && e.victim.id !== me, me: !!me && e.victim.id === me, bot: !!e.victim.bot,
      // the same player across their knock and their elimination (stays on this PC; used to credit eliminations)
      vk: e.victim.id ? e.victim.id.slice(0, 12) : e.victim.name ? 'n:' + e.victim.name : null }));
    return { ...sum, elims };
  }

  return { list, detail, dir: demosDir, readReplay, summarize };
};
module.exports.readReplay = readReplay;
module.exports.causeName = causeName;
