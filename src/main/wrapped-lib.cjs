// Fortnite Wrapped: a player's year, from Epic's own records. Pure: no network, no files. The app runs it on the PC
// (epic.cjs fetches the stats); the website runs the same code in the browser (tools/web/build.cjs bundles it), so both
// count a year the same way.
//
// Where each number comes from:
//   - hours, matches, wins, kills, players outlived: Epic's stats service (statsproxy statsv2), read for the whole year.
//     Epic keeps those stats in blocks: recent play day by day (UTC), older play merged into longer blocks, and a read
//     only returns blocks that lie wholly inside the window asked for. So a year is read as one window, Jan 1 to Jan 1
//     UTC, and that is exact: every match it returns was played that year. A block that runs across New Year belongs to
//     neither side; two more reads per boundary (everything from a date on, everything up to a date) count exactly how
//     many matches sit in such blocks, and the page says so instead of guessing a year for them. Seasons can't be split
//     this way (blocks run across season lines), so the season-by-season view uses the profile's own season records.
//   - season levels, season wins, passes bought: the athena profile's past_seasons (the current season from its live
//     attributes and pass item).
//   - items added to the locker: each item's creation_time in the athena profile.
//   - V-Bucks spent: common_core's purchase records, by date.
// Epic's stats service tracks Battle Royale and its modes (and Creative's playground in earlier years); LEGO, Festival,
// Rocket Racing and most Creative islands aren't in it, and the page says so.

// Every season, by Epic's own season number (past_seasons.seasonNumber). Start dates from the Fortnite wiki's season
// list; a season runs until the next one starts (08:00 UTC on launch day, when the servers go down for the new season).
const SEASONS = [
  [1, 'Chapter 1 Season 1', '', '2017-10-26'], [2, 'Chapter 1 Season 2', '', '2017-12-14'], [3, 'Chapter 1 Season 3', '', '2018-02-22'],
  [4, 'Chapter 1 Season 4', '', '2018-05-01'], [5, 'Chapter 1 Season 5', '', '2018-07-12'], [6, 'Chapter 1 Season 6', '', '2018-09-27'],
  [7, 'Chapter 1 Season 7', '', '2018-12-06'], [8, 'Chapter 1 Season 8', '', '2019-02-28'], [9, 'Chapter 1 Season 9', '', '2019-05-09'],
  [10, 'Chapter 1 Season X', '', '2019-08-01'],
  [11, 'Chapter 2 Season 1', '', '2019-10-15'], [12, 'Chapter 2 Season 2', 'Top Secret', '2020-02-20'], [13, 'Chapter 2 Season 3', 'Splashdown', '2020-06-17'],
  [14, 'Chapter 2 Season 4', 'Nexus War', '2020-08-27'], [15, 'Chapter 2 Season 5', 'Zero Point', '2020-12-02'], [16, 'Chapter 2 Season 6', 'Primal', '2021-03-16'],
  [17, 'Chapter 2 Season 7', 'Invasion', '2021-06-08'], [18, 'Chapter 2 Season 8', 'Cubed', '2021-09-13'],
  [19, 'Chapter 3 Season 1', 'Flipped', '2021-12-05'], [20, 'Chapter 3 Season 2', 'Resistance', '2022-03-20'], [21, 'Chapter 3 Season 3', "Vibin'", '2022-06-05'],
  [22, 'Chapter 3 Season 4', 'Paradise', '2022-09-18'],
  [23, 'Chapter 4 Season 1', 'A New Beginning', '2022-12-04'], [24, 'Chapter 4 Season 2', 'Mega', '2023-03-10'], [25, 'Chapter 4 Season 3', 'Wilds', '2023-06-09'],
  [26, 'Chapter 4 Season 4', 'Last Resort', '2023-08-25'], [27, 'Chapter 4', 'Fortnite OG', '2023-11-03'],
  [28, 'Chapter 5 Season 1', 'Underground', '2023-12-03'], [29, 'Chapter 5 Season 2', 'Myths & Mortals', '2024-03-08'], [30, 'Chapter 5 Season 3', 'Wrecked', '2024-05-24'],
  [31, 'Chapter 5 Season 4', 'Absolute Doom', '2024-08-16'], [32, 'Chapter 5', 'Chapter 2 Remix', '2024-11-02'],
  [33, 'Chapter 6 Season 1', 'Hunters', '2024-12-01'], [34, 'Chapter 6 Season 2', 'Lawless', '2025-02-21'], [35, 'Chapter 6 Mini Season', 'Galactic Battle', '2025-05-02'],
  [36, 'Chapter 6 Season 3', 'Super', '2025-06-07'], [37, 'Chapter 6 Season 4', "Shock 'N Awesome", '2025-08-07'], [38, 'Chapter 6 Mini Season', 'The Simpsons', '2025-11-01'],
  [39, 'Chapter 7 Season 1', 'Pacific Break', '2025-11-29'], [40, 'Chapter 7 Season 2', 'Showdown', '2026-03-19'], [41, 'Chapter 7 Season 3', 'Runners', '2026-06-06'],
  [42, 'Chapter 7 Season 4', 'Override', '2026-08-20'], [43, 'Chapter 7 Mini Season', 'Treasure Hunters', '2026-11-01'],
  [44, 'Chapter 8 Season 1', '', '2026-12-05'],
].map(([n, label, name, start]) => ({ n, label, name, start: Date.parse(start + 'T08:00:00Z') }));
// the last season's announced end; past it, Polaris doesn't know the next season yet and counts it as the same one
const LAST_END = Date.parse('2027-03-03T08:00:00Z');
SEASONS.forEach((s, i) => { s.end = i + 1 < SEASONS.length ? SEASONS[i + 1].start : LAST_END; });
const FIRST_YEAR = 2017;

const seasonOf = (n) => SEASONS.find((s) => s.n === n) || null;
const FAR = 4102444800; // 2100-01-01: a window that ends in the future also returns the block still being filled
const jan1 = (y) => Date.UTC(y, 0, 1) / 1000;
const yearStart = (y) => jan1(y) * 1000;
// every year that can have a Wrapped, newest first
function years(now = Date.now()) { const out = []; for (let y = new Date(now).getUTCFullYear(); y >= FIRST_YEAR; y--) out.push(y); return out; }

// The reads for every year at once (the same list in the app and on the website):
//   in:<y>    Jan 1 y -> Jan 1 y+1: the blocks wholly inside year y
//   from:<y>  Jan 1 y -> the future: every block that starts on or after Jan 1 y
//   upto:<y>  the start -> Jan 1 y:  every block that ends on or before Jan 1 y
function reads(now = Date.now()) {
  const ys = years(now).slice().reverse(), last = ys[ys.length - 1], out = [];
  for (const y of ys) out.push({ key: 'in:' + y, from: jan1(y), to: jan1(y + 1) });
  for (let y = FIRST_YEAR; y <= last + 1; y++) out.push({ key: 'from:' + y, from: jan1(y), to: FAR });
  for (let y = FIRST_YEAR; y <= last + 1; y++) out.push({ key: 'upto:' + y, from: 0, to: jan1(y) });
  return out;
}

// ---- stats keys: br_<stat>_<input>_m0_playlist_<playlist>
const KEY = /^br_([a-z0-9]+)_([a-z]+)_m0_playlist_(.+)$/;
const STATS = ['minutesplayed', 'matchesplayed', 'placetop1', 'kills', 'playersoutlived', 'score'];
// playlist codename -> the mode players know it as. With fortnite-api.com's playlist list, by the game type Epic gives
// the playlist; without it (or for a playlist Epic has retired), by the codename.
const TYPES = { BR: 'Battle Royale', ZeroBuild: 'Zero Build', BlastBerry: 'Reload', ForbiddenFruit: 'Blitz Royale', Figment: 'Fortnite OG', BRArena: 'Arena and tournaments', BRLTM: 'Limited-time modes', Creative: 'Creative', Playground: 'Creative' };
function modeOf(key, gameType) {
  if (/habanero/.test(key)) return /blastberry|punchberry|sunflower|reload/.test(key) ? 'Ranked Reload' : 'Ranked';
  const t = TYPES[String(gameType || '').replace(/^EFortGameType::/, '')];
  if (t) return t;
  if (/blastberry|punchberry|sunflower|reload/.test(key)) return 'Reload';
  if (/blitz|forbiddenfruit/.test(key)) return 'Blitz Royale';
  if (/nobuild/.test(key)) return /figment/.test(key) ? 'Fortnite OG' : 'Zero Build';
  if (/^figment/.test(key)) return 'Fortnite OG';
  if (/^default(solo|duo|squad)$|^trios$/.test(key)) return 'Battle Royale';
  if (/showdown/.test(key)) return 'Arena and tournaments';
  if (/playground|creative/.test(key)) return 'Creative';
  return 'Other modes';
}
// regroup a year's playlists into modes with the playlist list: { codename (lower case, no "playlist_") -> gameType }
function groupModes(playlists, gameTypes) {
  const out = {};
  for (const p of playlists || []) { const m = modeOf(p.playlist, gameTypes && gameTypes[p.playlist]); const o = out[m] ||= { mode: m, ...blank() }; for (const k of Object.keys(blank())) o[k] += p[k] || 0; }
  return Object.values(out).filter((m) => m.matches || m.minutes).sort((x, y) => y.minutes - x.minutes || y.matches - x.matches);
}
const INPUT = { keyboardmouse: 'Keyboard and mouse', gamepad: 'Controller', touch: 'Touch' };

function blank() { return { minutes: 0, matches: 0, wins: 0, kills: 0, outlived: 0, score: 0 }; }
function addStat(t, stat, v) {
  if (stat === 'minutesplayed') t.minutes += v; else if (stat === 'matchesplayed') t.matches += v; else if (stat === 'placetop1') t.wins += v;
  else if (stat === 'kills') t.kills += v; else if (stat === 'playersoutlived') t.outlived += v; else if (stat === 'score') t.score += v;
}
// one statsv2 answer ({ stats: {key: n} }) -> totals, per mode, per input, per playlist
function readStats(body) {
  const total = blank(), modes = {}, inputs = {}, playlists = {};
  for (const [k, v] of Object.entries(body?.stats || {})) {
    const m = KEY.exec(k); if (!m || typeof v !== 'number' || !STATS.includes(m[1])) continue;
    const [, stat, input, pl] = m;
    addStat(total, stat, v);
    addStat(modes[modeOf(pl)] ||= blank(), stat, v);
    addStat(inputs[input] ||= blank(), stat, v);
    addStat(playlists[pl] ||= blank(), stat, v);
  }
  return { total, modes, inputs, playlists };
}
const sum = (a, b) => { for (const k of Object.keys(a)) a[k] += b[k] || 0; return a; };

// The Wrapped for one year.
//   stats: { [read key]: statsv2 answer or null }  from reads()
//   profiles: { athena, common_core }               the raw profiles (common_core optional)
function wrap(year, stats, profiles, { now = Date.now() } = {}) {
  const a = yearStart(year), b = yearStart(year + 1);
  const inYear = (iso) => { const t = Date.parse(iso || ''); return t >= a && t < b; };
  const attrs = profiles?.athena?.stats?.attributes || {};
  const got = (k) => (stats && stats[k] ? readStats(stats[k]) : null);
  const inside = got('in:' + year);
  const r = inside || { total: blank(), modes: {}, inputs: {}, playlists: {} };
  const total = r.total, modes = r.modes, inputs = r.inputs, playlists = r.playlists;
  // matches in blocks that run across a New Year: started this year and ended later (out), or started earlier and
  // ended this year (in). from:y - from:y+1 is every block starting this year; upto:y+1 - upto:y every block ending in it.
  const T = (k) => got(k)?.total || null;
  const diff = (x, y, z) => (x && y && z ? { matches: x.matches - y.matches - z.matches, minutes: x.minutes - y.minutes - z.minutes } : null);
  const spillOut = diff(T('from:' + year), T('from:' + (year + 1)), total);
  const spillIn = diff(T('upto:' + (year + 1)), T('upto:' + year), total);
  // seasons that ran during the year, with the level reached and whether the pass was bought
  const past = new Map((attrs.past_seasons || []).map((x) => [x.seasonNumber, x]));
  const cur = attrs.season_num;
  // Battle Pass bought: past_seasons (older seasons), past_season_passes (recent ones), or the live AthenaSeason item
  const bp = new Map();
  for (const x of attrs.past_season_passes || []) { const m = /athenaseason(\d+)$/i.exec(x.seasonTemplateId || ''); if (m) bp.set(+m[1], !!x.purchased); }
  for (const it of Object.values(profiles?.athena?.items || {})) { const m = /^AthenaSeason:athenaseason(\d+)$/i.exec(it.templateId || ''); if (m) bp.set(+m[1], !!it.attributes?.purchased); }
  if (cur && !past.has(cur)) past.set(cur, { seasonNumber: cur, seasonLevel: attrs.level, bookLevel: attrs.book_level, numWins: attrs.season?.numWins });
  const seasons = [];
  for (const s of SEASONS) {
    if (s.end <= a || s.start >= b || s.start > now) continue;
    const p = past.get(s.n);
    if (!p) continue;
    seasons.push({ n: s.n, label: s.label, name: s.name, start: s.start, end: s.end, level: p.seasonLevel ?? null, pass: p.bookLevel ?? null, wins: p.numWins ?? null, bought: !!(p.purchasedVIP || bp.get(s.n)), current: s.n === cur });
  }
  // locker: items whose creation_time falls in the year
  const COS = /^(Athena(Character|Backpack|Pickaxe|Glider|Dance|ItemWrap|LoadingScreen|MusicPack|Skydive|SkyDiveContrail|Pet|PetCarrier|Toy|Spray|Emoji|Sidekick|Shoe|Shoes|VehicleCosmetic)|CosmeticShoes)$/i;
  const added = [];
  for (const it of Object.values(profiles?.athena?.items || {})) {
    const [kind, raw] = String(it.templateId || '').split(':');
    if (!raw || !COS.test(kind) || /coldtrophy|sprite/i.test(raw)) continue;
    const t = Date.parse(it.attributes?.creation_time || '');
    if (t >= a && t < b) added.push({ id: raw.toLowerCase(), kind: kind.replace(/^Athena/, '').toLowerCase(), at: t, gift: !!it.attributes?.giftFromAccountId });
  }
  added.sort((x, y) => x.at - y.at);
  const cc = profiles?.common_core?.stats?.attributes || {};
  const buys = (cc.mtx_purchase_history?.purchases || []).filter((p) => !p.refundDate && inYear(p.purchaseDate));
  const money = (cc.rmt_purchase_history?.purchases || []).filter((p) => inYear(p.purchaseDate));
  // months (UTC, like the year): when items arrived
  const months = Array(12).fill(0);
  for (const x of added) months[new Date(x.at).getUTCMonth()]++;
  const top = (k) => seasons.filter((s) => s[k]).sort((x, y) => y[k] - x[k])[0] || null;
  return {
    year, built: now, live: b > now,
    // Epic only started keeping time-windowed stats partway through Chapter 1: a year with levels but no matches is
    // a year Epic has no match records for, not a year with zero matches
    hasStats: !!inside && (total.matches > 0 || total.minutes > 0),
    read: !!inside,
    // most of the year's matches are in such blocks (Epic's oldest records): the dated part alone would mislead
    partial: !!inside && ((spillOut?.matches > 0 ? spillOut.matches : 0) + (spillIn?.matches > 0 ? spillIn.matches : 0)) > total.matches,
    // matches Epic keeps in blocks that run across New Year, so they count in neither year (null when unknown)
    across: { out: spillOut && spillOut.matches > 0 ? spillOut : null, in: spillIn && spillIn.matches > 0 ? spillIn : null },
    total,
    modes: Object.entries(modes).map(([mode, v]) => ({ mode, ...v })).filter((m) => m.matches || m.minutes).sort((x, y) => y.minutes - x.minutes || y.matches - x.matches),
    inputs: Object.entries(inputs).map(([k, v]) => ({ input: k, label: INPUT[k] || k, ...v })).filter((m) => m.matches || m.minutes).sort((x, y) => y.minutes - x.minutes),
    playlists: Object.entries(playlists).map(([k, v]) => ({ playlist: k, ...v })).filter((m) => m.matches || m.minutes || m.kills || m.wins).sort((x, y) => y.matches - x.matches),
    seasons,
    levels: seasons.reduce((n, s) => n + (s.level || 0), 0),
    passes: seasons.filter((s) => s.bought).length,
    best: { level: top('level'), wins: top('wins') },
    locker: { added: added.length, gifts: added.filter((x) => x.gift).length, first: added[0] || null, last: added[added.length - 1] || null, outfits: added.filter((x) => x.kind === 'character').map((x) => x.id), months },
    vbucks: { spent: buys.reduce((n, p) => n + (p.totalMtxPaid || 0), 0), purchases: buys.filter((p) => p.totalMtxPaid > 0).length },
    moneyPurchases: money.length,
  };
}

module.exports = { SEASONS, LAST_END, FIRST_YEAR, FAR, years, reads, wrap, readStats, modeOf, groupModes, seasonOf, yearStart };
