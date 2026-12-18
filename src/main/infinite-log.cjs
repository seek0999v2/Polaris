// The player's Infinite level and personal best, as Fortnite itself last saw them, from the game's own log on this PC:
//   ...Frontend: Magpie ACK; streak=[0], secondaryStreak=[0], maxStreak=[4], seasonalMaxStreak=[4], ...   (lobby loads)
//   ...ClientNotifyRoundWon: round-won received on client...                                         (a win, then within a second:)
//   ...Client: OnRep_RunState fired; streak=[3].                                                       (the run's level)
//   ...Client: OnRep_SeasonalMaxWinStreak fired; seasonalMaxStreak=[4].                                (the season best)
// streak is the Infinite level (wins in the current run); seasonalMaxStreak the personal best this season. During a run
// the game goes straight into the next invasion without the lobby, so the run lines matter as much as the lobby one.
// The newest line of each kind wins. The log grows while the game runs; watch() looks every 2 seconds and reads only
// what was added since (a few KB), so a win shows in Polaris about 2 seconds after the game writes it.
const fs = require('node:fs');
const path = require('node:path');

const TS = String.raw`\[(\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d):\d{3}\]\[\s*\d+\]`;
const LINES = new RegExp(TS + String.raw`Log(?:BrightCalmPersistence|BrightCalm): \[[0-9a-f]+\] (?:Frontend: Magpie ACK; streak=\[(\d+)\], secondaryStreak=\[\d+\], maxStreak=\[(\d+)\], seasonalMaxStreak=\[(\d+)\]|Client: OnRep_RunState fired; streak=\[(\d+)\]|Client: OnRep_SeasonalMaxWinStreak fired; seasonalMaxStreak=\[(\d+)\]|Client: OnRep_MaxWinStreak fired; maxStreak=\[(\d+)\])`, 'g');
const iso = (m) => new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString();

// fold the lines of some log text into a state { level, best, bestEver, at, levelAt, bestAt } (later lines win)
function fold(text, s = {}) {
  let m; LINES.lastIndex = 0;
  while ((m = LINES.exec(text))) {
    const at = iso(m);
    if (m[7] != null) { s.level = +m[7]; s.bestEver = +m[8]; s.best = +m[9]; s.levelAt = s.bestAt = s.lobbyAt = at; }
    else if (m[10] != null) { s.level = +m[10]; s.levelAt = at; }
    else if (m[11] != null) { s.best = +m[11]; s.bestAt = at; }
    else if (m[12] != null) { s.bestEver = +m[12]; s.bestAt = at; }
    s.at = at;
  }
  return s;
}
const done = (s) => s.level != null && s.best != null;
// a finished state: the best is never below the level the run has reached
function shape(s) {
  if (s.level == null && s.best == null) return null;
  const best = Math.max(s.best ?? 0, s.level ?? 0);
  return { level: s.level ?? 0, best, bestEver: Math.max(s.bestEver ?? 0, best), at: s.at, lobbyAt: s.lobbyAt || null };
}
// back-compat with the first version's tests: the last lobby ACK in a piece of text
function lastAck(text) { const s = fold(String(text).split(/\r?\n/).filter((l) => l.includes('Magpie ACK')).join('\n')); return s.level == null ? null : { level: s.level, best: s.best, bestEver: s.bestEver, at: s.at }; }

// reads a file backwards in chunks until both a level and a best turn up, or `limit` bytes were read; the newest line
// of each kind is the one kept (each chunk is older than the one after it)
function scanTail(file, limit = 48 * 2 ** 20, chunk = 4 * 2 ** 20) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try {
    const size = fs.fstatSync(fd).size;
    let end = size, carry = '', s = {};
    while (end > 0 && size - end < limit && !done(s)) {
      const start = Math.max(0, end - chunk), buf = Buffer.alloc(end - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      const text = buf.toString('latin1') + carry, older = fold(text);
      if (s.level == null && older.level != null) { s.level = older.level; s.levelAt = older.levelAt; }
      if (!s.lobbyAt && older.lobbyAt) s.lobbyAt = older.lobbyAt;
      if (s.best == null && older.best != null) { s.best = older.best; s.bestAt = older.bestAt; }
      if (s.bestEver == null && older.bestEver != null) s.bestEver = older.bestEver;
      if (!s.at && older.at) s.at = older.at;
      carry = text.slice(0, 400); // a line cut at the chunk edge is completed by the next chunk
      end = start;
    }
    return Object.keys(s).length ? { s, size } : null;
  } finally { fs.closeSync(fd); }
}

function logsDir() { return path.join(process.env.LOCALAPPDATA || '', 'FortniteGame', 'Saved', 'Logs'); }
function logFiles(dir) {
  try { return fs.readdirSync(dir).filter((f) => /^FortniteGame(-backup-[\d.-]+)?\.log$/i.test(f)).map((f) => { const p = path.join(dir, f); return { p, t: fs.statSync(p).mtimeMs }; }).sort((a, b) => b.t - a.t).slice(0, 6); } catch { return []; }
}
// newest first: the live log, then the backups of earlier sessions, until a level and a best are known
function latest(dir = logsDir()) {
  const s = {};
  for (const f of logFiles(dir)) {
    const r = scanTail(f.p); if (!r) continue;
    for (const k of ['level', 'levelAt', 'best', 'bestAt', 'bestEver', 'at', 'lobbyAt']) if (s[k] == null && r.s[k] != null) s[k] = r.s[k];
    if (done(s)) break;
  }
  return shape(s);
}

// ---- live: while Polaris runs, the log is checked every few seconds; only the bytes added since the last look are read
let state = null, file = null, offset = 0, lookedAt = 0;
function refresh(dir = logsDir()) {
  const live = path.join(dir, 'FortniteGame.log');
  let size = -1; try { size = fs.statSync(live).size; } catch { /* no log */ }
  if (!state || file !== live || size < offset) { state = latest(dir); file = live; offset = Math.max(0, size); return state; }
  if (size > offset) {
    const fd = fs.openSync(live, 'r');
    try { const n = Math.min(size - offset, 16 * 2 ** 20), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n); const s = fold(buf.toString('latin1'), { level: state?.level, best: state?.best, bestEver: state?.bestEver, at: state?.at, lobbyAt: state?.lobbyAt }); state = shape(s); }
    finally { fs.closeSync(fd); }
    offset = size;
  }
  return state;
}
function infiniteMe() { if (Date.now() - lookedAt > 1500) { lookedAt = Date.now(); try { refresh(); } catch { /* unreadable */ } } return state; }
// onChange(state) when the level or best changes (a win, a lost run, a new best); onLobby(state) when the game is back
// in the lobby after a match (a good moment to re-read the account). Returns a stop function.
function watch(onChange, onLobby = () => {}, every = 2000) {
  const first = infiniteMe();
  let last = JSON.stringify(first && { l: first.level, b: first.best }), lobby = first?.lobbyAt || null;
  const t = setInterval(() => {
    const s = infiniteMe(); const key = JSON.stringify(s && { l: s.level, b: s.best });
    if (key !== last) { last = key; onChange(s); }
    if (s?.lobbyAt && s.lobbyAt !== lobby) { lobby = s.lobbyAt; onLobby(s); }
  }, every);
  t.unref?.();
  return () => clearInterval(t);
}

module.exports = { fold, lastAck, scanTail, latest, refresh, infiniteMe, watch };
