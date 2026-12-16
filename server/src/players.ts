import * as of from './official.ts';
// Live Fortnite player counts, straight from Epic's Discovery service: the same "X playing" numbers the Fortnite lobby
// shows, for Epic's own modes and creator islands. Read with Polaris's own Epic login (the EPIC_BOT secret, made once
// by polaris-admin/tools/epic-bot/login.cjs; never logged or returned). Only public game data is read and stored:
// island codes, titles and player counts. No player's data.

export type Bot = { client: { id: string; secret: string }; accountId: string; deviceId: string; secret: string };
type KV = { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void>; delete?(k: string): Promise<void> };
export type PcEnv = { EPIC_BOT?: string; LIMITS: KV };

const ACCOUNT = 'https://account-public-service-prod.ol.epicgames.com/account/api';
const DISCOVERY = 'https://fn-service-discovery-live-public.ogs.live.on.epicgames.com/api/v2/discovery/surface';
const VERSION = 'https://fortnite-public-service-prod11.ol.epicgames.com/fortnite/api/version';
const UA = 'polaris-api';
// Epic's official, public Fortnite Data API (creator islands' published figures; no login)
const DATA_API = 'https://api.fortnite.com/ecosystem/v1/islands/';

export class PcError extends Error { code: string; constructor(code: string, detail = '') { super(code + (detail ? ': ' + detail : '')); this.code = code; } }

function bot(env: PcEnv): Bot {
  if (!env.EPIC_BOT) throw new PcError('no_bot');
  try { return JSON.parse(env.EPIC_BOT) as Bot; } catch { throw new PcError('bad_bot'); }
}

// One Epic login, kept until shortly before it expires (like the game, which signs in once and stays signed in)
export async function token(env: PcEnv): Promise<{ token: string; accountId: string }> {
  const cached = await env.LIMITS.get('pc:tok');
  if (cached) { const c = JSON.parse(cached); if (c.exp > Date.now() + 120_000) return { token: c.token, accountId: c.accountId }; }
  const b = bot(env);
  const r = await fetch(`${ACCOUNT}/oauth/token`, {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'User-Agent': UA, Authorization: 'basic ' + btoa(`${b.client.id}:${b.client.secret}`), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'device_auth', account_id: b.accountId, device_id: b.deviceId, secret: b.secret }).toString(),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!j.access_token) throw new PcError('login', j.errorCode || String(r.status));
  const exp = Date.parse(j.expires_at) || Date.now() + (j.expires_in || 3600) * 1000;
  await env.LIMITS.put('pc:tok', JSON.stringify({ token: j.access_token, accountId: j.account_id, exp }), { expirationTtl: Math.max(60, Math.floor((exp - Date.now()) / 1000)) });
  return { token: j.access_token, accountId: j.account_id };
}

// Discovery wants the game build ("stream"), e.g. ++Fortnite+Release-44.00
export async function stream(env: PcEnv): Promise<string> {
  const c = await env.LIMITS.get('pc:stream'); if (c) return c;
  const j: any = await (await fetch(VERSION, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) })).json().catch(() => ({}));
  const m = /Release-\d+\.\d+/.exec(j.branch || j.version || ''); if (!m) throw new PcError('version');
  const s = `++Fortnite+${m[0]}`; await env.LIMITS.put('pc:stream', s, { expirationTtl: 3600 }); return s;
}

export async function discovery(env: PcEnv, surface: string, extra: Record<string, unknown> = {}, path = ''): Promise<any> {
  const t = await token(env), st = await stream(env);
  const body = { playerId: t.accountId, partyMemberIds: [t.accountId], locale: 'en', matchmakingRegion: 'NAE', platform: 'Windows', isCabined: false, ratingAuthority: 'ESRB', rating: 'TEEN', numLocalPlayers: 1, ...extra };
  const r = await fetch(`${DISCOVERY}/${encodeURIComponent(surface)}${path}?appId=Fortnite&stream=${encodeURIComponent(st)}`, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'User-Agent': UA, Authorization: 'bearer ' + t.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const text = await r.text();
  if (r.status === 401) await env.LIMITS.delete?.('pc:tok');
  if (r.status !== 200) throw new PcError('discovery', `${r.status} ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

// Every island on a surface's rows, first pages only: { linkCode: players now }
export function countsOf(s: any): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of s?.panels || []) for (const r of p.firstPage?.results || []) if (r.linkCode && r.globalCCU >= 0) out.set(r.linkCode, Math.max(out.get(r.linkCode) || 0, r.globalCCU));
  return out;
}

// ---- collecting: the Browse surface and every category and collab surface it links to, merged into one count per
// island. That is everything Discovery lists with a live count (Epic's modes and every creator island on a row); islands
// on no row aren't counted, so the total is what Discovery shows, a little under everyone in a match.
const SURFACE_NAMES: Record<string, string> = { br: 'BR', twd: 'TWD', tmnt: 'TMNT', lego: 'LEGO', fallguys: 'FallGuys', rhythmparty: 'RhythmParty' };
export function surfaceFor(ref: string): string | null {
  const m = /^reference_surface_(category|collab)_([a-z0-9]+)$/.exec(ref); if (!m) return null;
  const part = SURFACE_NAMES[m[2]] || m[2][0].toUpperCase() + m[2].slice(1);
  return `CreativeDiscoverySurface_Nested_${m[1] === 'category' ? 'Category' : 'Collab'}_${part}`;
}
// Epic's own modes, by their Discovery link: names used until Epic's links service has given its own
export const EPIC_MODES: Record<string, string> = {
  experience_br: 'Battle Royale', experience_reload: 'Reload', experience_blitz: 'Blitz Royale', playlist_juno: 'LEGO Fortnite',
  playlist_sprout: 'LEGO Fortnite Brick Life', playlist_pilgrimquickplay: 'Fortnite Festival', playlist_respawn_alt_minimobile: 'Battle Royale Mini',
};
export const isIsland = (code: string) => /^\d{4}-\d{4}-\d{4}$/.test(code);

// one surface, tried up to three times with a short, uneven wait between tries (Epic's service sometimes answers a
// request with an error or not at all; one missed page must not look like everyone left)
const pause = (a: number, b: number) => new Promise((r) => setTimeout(r, a + Math.random() * (b - a)));
async function read(env: PcEnv, name: string, errs: string[]): Promise<any> {
  for (let i = 0; ; i++) {
    try { return await discovery(env, name); }
    catch (e) { const m = e instanceof Error ? e.message : String(e); if (i >= 2) { errs.push(`${name}: ${m.slice(0, 160)}`); throw e; } await pause(1500, 4000); }
  }
}
type Surf = Record<string, { t: number; c: [string, number][] }>;
export type Snapshot = { t: number; total: number; epic: Record<string, number>; creative: number; islands: number; top: [string, number][]; fresh: string[]; rows?: Record<string, string[]>; stale?: string[] };

export async function collect(env: PcEnv): Promise<Snapshot> {
  const errs: string[] = [], t = Date.now();
  // what each surface listed at its last good read: a surface that still fails after its retries counts with that
  // (if it is under 40 minutes old) instead of as nobody
  const last: Surf = JSON.parse((await env.LIMITS.get('pc:surf')) || '{}'), good: Surf = {}, stale: string[] = [];
  try {
    const browse = await read(env, 'CreativeDiscoverySurface_Browse', errs);
    const all = countsOf(browse), fresh = new Set<string>(), rows: Record<string, string[]> = {};
    good.Browse = { t, c: [...all] };
    const noteFresh = (sur: any) => { for (const p of sur?.panels || []) if (/new/i.test(p.panelName || '')) for (const r of p.firstPage?.results || []) if (isIsland(r.linkCode)) fresh.add(r.linkCode); };
    noteFresh(browse);
    // the rows Discover shows right now (its home page and each category page), for "most time on Discover"
    const noteRows = (where: string, sur: any) => { for (const p of sur?.panels || []) { const c = (p.firstPage?.results || []).map((r: any) => r.linkCode).filter((x: string) => !x.startsWith('reference_')).slice(0, 12); if (c.length) rows[where + '/' + p.panelName] = c; } };
    noteRows('Browse', browse);
    // the category and collab pages Browse links to rotate, so the known ones are always read, plus any new ones it links to
    const KNOWN = ['category_br', 'category_combat', 'category_roleplay', 'category_survival', 'category_tycoon', 'category_platformer', 'category_driving', 'category_rhythmparty', 'collab_twd', 'collab_tmnt', 'collab_lego', 'collab_fallguys'].map((x) => 'reference_surface_' + x);
    const refs = [...new Set([...KNOWN, ...[...all.keys()].filter((k) => k.startsWith('reference_surface_'))])];
    for (const ref of refs) {
      const name = surfaceFor(ref); if (!name) continue;
      let counts: Map<string, number> | null = null;
      try { const sur = await read(env, name, errs); noteFresh(sur); noteRows(name.replace('CreativeDiscoverySurface_Nested_', ''), sur); counts = countsOf(sur); good[name] = { t, c: [...counts] }; }
      catch { const l = last[name]; if (l && t - l.t < 40 * 60_000) { counts = new Map(l.c); stale.push(name); } }
      if (counts) for (const [k, v] of counts) all.set(k, Math.max(all.get(k) || 0, v));
      // a short, uneven pause between pages, like someone scrolling
      await pause(400, 2000);
    }
    const epic: Record<string, number> = {}; let creative = 0, islands = 0; const top: [string, number][] = [];
    for (const [code, n] of all) {
      if (code.startsWith('reference_')) continue;
      if (isIsland(code)) { creative += n; islands++; top.push([code, n]); } else epic[code] = n;
    }
    // Battle Royale is half of everyone: a read without it is a broken read, not a quiet hour
    if (!epic.experience_br) throw new PcError('incomplete', 'Battle Royale missing (' + (errs.join('; ') || 'not on its page') + ')');
    top.sort((a, b) => b[1] - a[1]);
    const total = creative + Object.values(epic).reduce((a, b) => a + b, 0);
    await env.LIMITS.put('pc:surf', JSON.stringify({ ...last, ...good }), { expirationTtl: 86400 });
    return { t, total, epic, creative, islands, top: top.slice(0, 300), fresh: [...fresh], rows, stale };
  } finally {
    // what went wrong, kept short (the last 30), so a bad read can be explained later
    if (errs.length || stale.length) {
      const log: string[] = JSON.parse((await env.LIMITS.get('pc:errs')) || '[]');
      log.unshift(`${new Date(t).toISOString()} ${errs.join(' | ')}${stale.length ? ' | used last read: ' + stale.join(',') : ''}`);
      await env.LIMITS.put('pc:errs', JSON.stringify(log.slice(0, 30)), { expirationTtl: 30 * 86400 });
    }
  }
}

// ---- storing: the latest snapshot with each shown island's details; a day's samples (time, total, Battle Royale,
// Reload, creative); daily peaks for long ranges; the peak since Polaris started counting, overall and per island
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
export type Meta = { title: string; creator: string; tags: string[]; img: string; published: string | null };
// an island's or mode's details from Epic's links service (title, creator, tags, picture, release date), kept 3 days
async function metaOf(env: PcEnv, code: string, budget: { n: number }): Promise<Meta | null> {
  const k = 'pc:meta:' + code, c = await env.LIMITS.get(k); if (c) return c === '-' ? null : JSON.parse(c);
  if (budget.n <= 0) return null; budget.n--;
  try {
    const j: any = await link(env, code), m = j.metadata || {};
    const v: Meta = {
      title: String(m.title || '').replace(/\s+/g, ' ').trim().slice(0, 80), creator: String(j.creatorName || '').slice(0, 40),
      tags: (j.descriptionTags || []).slice(0, 6).map((t: string) => String(t).slice(0, 30)),
      img: String(m.image_urls?.url_s || m.image_urls?.url_m || m.image_url || '').slice(0, 300), published: j.published || null,
    };
    await env.LIMITS.put(k, JSON.stringify(v), { expirationTtl: 3 * 86400 }); return v;
  } catch { await env.LIMITS.put(k, '-', { expirationTtl: 6 * 3600 }); return null; }
}
export async function store(env: PcEnv, s: Snapshot): Promise<void> {
  // details for what the page shows: Epic's modes, the top islands, the new ones; at most 40 new lookups a read (the rest
  // come from the cache, so after the first few reads this is almost free)
  const budget = { n: 40 }, meta: Record<string, Meta> = {};
  const want = [...Object.keys(s.epic), ...s.top.slice(0, 160).map((x) => x[0]), ...s.fresh.slice(0, 40), ...Object.values(s.rows || {}).flat()];
  for (const code of [...new Set(want)]) { const m = await metaOf(env, code, budget); if (m) meta[code] = m; }
  const prev = JSON.parse((await env.LIMITS.get('pc:now')) || 'null');
  await env.LIMITS.put('pc:now', JSON.stringify({ ...s, meta }));
  const m = Math.round(s.t / 60000), dt = day(s.t);
  // each island's and mode's own history, a point per read (the 300 biggest islands and every mode), for its page
  const ik = 'pc:isl:' + dt, isl: Record<string, number[][]> = JSON.parse((await env.LIMITS.get(ik)) || '{}');
  for (const [code, n] of [...s.top, ...Object.entries(s.epic)]) (isl[code] ||= []).push([m, n]);
  await env.LIMITS.put(ik, JSON.stringify(isl), { expirationTtl: 120 * 86400 });
  // time on Discover: every island on a home-page row gets the minutes since the last read (at most 20, so a gap in
  // the reads doesn't count as hours on the page), per row
  if (s.rows) {
    const gap = Math.min(20, Math.max(1, prev?.t ? Math.round((s.t - prev.t) / 60000) : 12));
    const dk2 = 'pc:disc:' + dt, disc: Record<string, Record<string, number>> = JSON.parse((await env.LIMITS.get(dk2)) || '{}');
    // per read, an island counts once: anywhere on Discover ('*'), and on a category's Top 10 or Top Rated row ('top')
    const any = new Set<string>(), top = new Set<string>();
    for (const [row, codes] of Object.entries(s.rows)) for (const c of codes) { any.add(c); if (/top ?(10|rated)/i.test(row)) top.add(c); }
    for (const [k, set] of [['*', any], ['top', top]] as const) { const r = (disc[k] ||= {}); for (const c of set) r[c] = (r[c] || 0) + gap; }
    await env.LIMITS.put(dk2, JSON.stringify(disc), { expirationTtl: 120 * 86400 });
  }
  // each island's and mode's own peak since counting began (the 900 biggest are kept)
  const ip: Record<string, [number, number]> = JSON.parse((await env.LIMITS.get('pc:ipeak')) || '{}');
  for (const [code, n] of [...s.top, ...Object.entries(s.epic)]) if (!ip[code] || n > ip[code][0]) ip[code] = [n, Math.round(s.t / 60000)];
  const kept = Object.entries(ip).sort((a, b) => b[1][0] - a[1][0]).slice(0, 900);
  await env.LIMITS.put('pc:ipeak', JSON.stringify(Object.fromEntries(kept)));
}

// ---- when: the cron fires every few minutes; a read happens only when the randomly chosen next time has come, 8 to
// 16 minutes after the last, and starts after a random extra wait, so the reads never fall on a regular beat
export async function tick(env: PcEnv): Promise<string> {
  // the total: Epic's official figures, every tick (public, no login); the page's numbers are rebuilt when a window lands
  let out = '';
  try { const r = await of.sync(env); if (r.added && r.state) { await of.rebuild(env, r.state); out = `count +${r.added} (${r.state.match} in match) `; } }
  catch (e) { out = 'count failed: ' + (e instanceof Error ? e.message : String(e)).slice(0, 120) + ' '; }
  if (!env.EPIC_BOT) return out || 'no_bot';
  const next = Number(await env.LIMITS.get('pc:next') || 0);
  if (Date.now() < next) return out || 'wait';
  await env.LIMITS.put('pc:next', String(Date.now() + (8 + Math.random() * 8) * 60_000));
  await new Promise((r) => setTimeout(r, Math.random() * 75_000));
  const s = await collect(env);
  await store(env, s);
  await daily(env, s).catch((e) => console.log('players: daily figures', e instanceof Error ? e.message : e));
  await base(env);
  return `${out}islands ok (${s.islands})`;
}

// ---- once a day: Epic's published figures for yesterday (the official Fortnite Data API, no login) for the 200 biggest
// islands: plays, unique players, minutes played, peak, favorites, recommendations
export async function daily(env: PcEnv, s: Snapshot): Promise<void> {
  const y = day(s.t - 86400000), k = 'pc:off:' + y;
  if (await env.LIMITS.get(k)) return;
  if (new Date(s.t).getUTCHours() < 3) return; // Epic finishes yesterday's figures a little after midnight UTC
  const out: Record<string, number[]> = {}, codes = s.top.slice(0, 200).map((x) => x[0]);
  const from = y + 'T00:00:00.000Z', to = y + 'T23:59:59.000Z';
  for (let i = 0; i < codes.length; i += 8) {
    await Promise.all(codes.slice(i, i + 8).map(async (code) => {
      try {
        const r = await fetch(DATA_API + code + `/metrics/day?from=${from}&to=${to}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
        if (!r.ok) return; const j: any = await r.json(), v = (m: string) => Number(j[m]?.[0]?.value || 0);
        // [plays, unique players, minutes played, peak, favorites, recommendations]
        out[code] = [v('plays'), v('uniquePlayers'), v('minutesPlayed'), v('peakCCU'), v('favorites'), v('recommendations')];
      } catch { /* a missing island is just left out */ }
    }));
  }
  await env.LIMITS.put(k, JSON.stringify(out), { expirationTtl: 400 * 86400 });
}

// ---- the public view: now, history for the chosen range, daily figures, patterns by weekday and hour, peaks, and the
// islands with their details, creators and genres worked out from them
// The islands side of the page (modes, islands, creators, genres, Discover time, yesterday's figures), worked out after
// each Discovery read and stored, so a visitor's request is two reads, not sixty
export async function base(env: PcEnv): Promise<any> {
  const now = JSON.parse((await env.LIMITS.get('pc:now')) || 'null');
  if (!now) return null;
  const t = Date.now();
  const meta: Record<string, Meta> = now.meta || {}, ip: Record<string, [number, number]> = JSON.parse((await env.LIMITS.get('pc:ipeak')) || '{}');
  // Epic's published figures for the latest finished day
  let offDay = day(t - 86400000), off: Record<string, number[]> | null = JSON.parse((await env.LIMITS.get('pc:off:' + offDay)) || 'null');
  if (!off) { offDay = day(t - 2 * 86400000); off = JSON.parse((await env.LIMITS.get('pc:off:' + offDay)) || 'null'); }
  const island = ([code, n]: [string, number]) => ({ code, players: n, peak: ip[code]?.[0] || n, minutes: off?.[code]?.[2] ?? null, plays: off?.[code]?.[0] ?? null, ...(meta[code] || { title: '', creator: '', tags: [], img: '', published: null }) });
  const islands = now.top.slice(0, 160).map(island);
  // creators: their islands' players added up
  const cr = new Map<string, { name: string; players: number; islands: number; img: string; minutes: number }>();
  for (const i of islands) { if (!i.creator) continue; const c = cr.get(i.creator) || { name: i.creator, players: 0, islands: 0, img: i.img, minutes: 0 }; c.players += i.players; c.islands++; c.minutes += i.minutes || 0; cr.set(i.creator, c); }
  const sum = (ix: number) => off ? Object.values(off).reduce((a, v) => a + (v[ix] || 0), 0) : null;
  // genres: an island's players count toward each of its tags
  const gn = new Map<string, number>();
  for (const i of islands) for (const tag of i.tags || []) gn.set(tag, (gn.get(tag) || 0) + i.players);
  const monthAgo = t - 30 * 86400000;
  const modes = Object.entries(now.epic as Record<string, number>).map(([code, n]) => ({ code, name: meta[code]?.title || EPIC_MODES[code] || code, players: n, peak: ip[code]?.[0] || n, img: meta[code]?.img || '' })).sort((a, b) => b.players - a.players);
  const b = {
    now: { t: now.t, total: now.total, creative: now.creative, islands: now.islands, epic: now.total - now.creative, modes },
    top: islands.slice(0, 50),
    mosaic: [...modes.map((m) => ({ code: m.code, players: m.players, title: m.name, img: m.img, epic: true })), ...islands.slice(0, 120).map((i: any) => ({ code: i.code, players: i.players, title: i.title, img: i.img, creator: i.creator }))],
    creators: [...cr.values()].sort((a, b) => b.players - a.players).slice(0, 15),
    genres: [...gn.entries()].map(([tag, players]) => ({ tag, players })).sort((a, b) => b.players - a.players).slice(0, 14),
    releases: islands.filter((i: any) => i.published && Date.parse(i.published) >= monthAgo).sort((a: any, b: any) => b.players - a.players).slice(0, 12),
    fresh: (now.fresh || []).map((c: string) => island([c, now.top.find((x: [string, number]) => x[0] === c)?.[1] || 0])).filter((i: any) => i.title).sort((a: any, b: any) => b.players - a.players).slice(0, 12),
    discover: await discoverTime(env, t, meta),
    official: off ? { day: offDay, islands: Object.keys(off).length, plays: sum(0), players: sum(1), minutes: sum(2), favorites: sum(4), recommendations: sum(5) } : null,
  };
  await env.LIMITS.put('pc:vbase', JSON.stringify(b));
  return b;
}

// the public view: Epic's official count (now, history for the range, peaks, tables, patterns) and the islands side
export const RANGES = ['1h', '24h', '7d', '30d', '1y', 'all'];
export async function view(env: PcEnv, range: string, v2 = false): Promise<any> {
  let [b, v] = await Promise.all([env.LIMITS.get('pc:vbase'), env.LIMITS.get('po:views')]).then(([x, y]) => [JSON.parse(x || 'null'), JSON.parse(y || 'null')] as [any, of.Views | null]);
  if (!b) b = await base(env);
  if (!v) { const st = JSON.parse((await env.LIMITS.get('po:state')) || 'null'); if (st) v = await of.rebuild(env, st); }
  if (!v && !b) return { now: null };
  const r = RANGES.includes(range) ? range : '24h';
  // Polaris 0.3.x reads the first format: the total as "series" of [minute, total, BR, Reload, creative] (daily
  // [minute, peak, 0, 0, 0, average] for "all"), "peak24", "peak" and "since"; it gets Epic's official total in it
  const legacy = v2 || !v ? {} : {
    series: r === 'all' || r === '1y' ? (v.ranges[r] as number[][]).map((p) => [p[0], p[1], 0, 0, 0, p[3]]) : (v.ranges[r] as number[][]).map((p) => [p[0], p[1], null, null, null]),
    peak24: v.peak24.match, peak: { v: v.state.record.match[0], t: Date.parse(v.state.record.match[1] + 'T12:00:00Z') }, since: v.state.since,
    now: b ? { ...b.now, total: v.state.match } : null,
  };
  return {
    ...(b || {}),
    count: v ? { t: v.state.t, match: v.state.match, online: v.state.online, peak24: v.peak24, record: v.state.record, since: v.state.since, history: v.history || null } : null,
    series: v?.ranges[r] || [], table: v?.table || null, weekdays: v?.weekdays || [], heat: v?.heat || [], hours: v?.hours || [], days: v?.days || [], range: r,
    ...legacy,
  };
}

// minutes each island spent on Discover's home page over the last day, week and month: on the Featured row, and on
// any row
async function discoverTime(env: PcEnv, t: number, meta0: Record<string, Meta>) {
  const meta: Record<string, Meta> = { ...meta0 };
  const out: Record<string, { top: any[]; any: any[] }> = {};
  const acc = { top: new Map<string, number>(), any: new Map<string, number>() };
  const marks: Record<number, string> = { 1: '1d', 7: '7d', 30: '30d' };
  for (let i = 0; i < 30; i++) {
    const d: Record<string, Record<string, number>> = JSON.parse((await env.LIMITS.get('pc:disc:' + day(t - i * 86400000))) || '{}');
    for (const [c, n] of Object.entries(d.top || {})) acc.top.set(c, (acc.top.get(c) || 0) + n);
    for (const [c, n] of Object.entries(d['*'] || {})) acc.any.set(c, (acc.any.get(c) || 0) + n);
    const mk = marks[i + 1];
    if (mk) {
      const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([code, minutes]) => ({ code, minutes, title: meta[code]?.title || EPIC_MODES[code] || '', img: meta[code]?.img || '', creator: meta[code]?.creator || '' }));
      for (const m of [acc.top, acc.any]) for (const [code] of [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) if (!meta[code]) { const c = await env.LIMITS.get('pc:meta:' + code); if (c && c !== '-') meta[code] = JSON.parse(c); }
      out[mk] = { top: top(acc.top), any: top(acc.any) };
    }
  }
  return out;
}

// One island's (or mode's) page: its details, its counts as Polaris read them (the last 14 days), and Epic's own
// published figures for it (the official Fortnite Data API: hourly peaks and daily plays, minutes, favorites and
// retention for the last 7 days; creator islands only)
export async function islandView(env: PcEnv, code: string): Promise<any> {
  if (!isIsland(code) && !/^[a-z0-9_]{3,60}$/.test(code)) return { error: 'bad_code' };
  const t = Date.now(), now = JSON.parse((await env.LIMITS.get('pc:now')) || 'null'), ip = JSON.parse((await env.LIMITS.get('pc:ipeak')) || '{}');
  let meta: Meta | null = now?.meta?.[code] || null;
  if (!meta) meta = await metaOf(env, code, { n: 1 });
  const series: number[][] = [];
  for (let i = 13; i >= 0; i--) { const d = JSON.parse((await env.LIMITS.get('pc:isl:' + day(t - i * 86400000))) || '{}'); if (d[code]) series.push(...d[code]); }
  const players = now ? (now.epic?.[code] ?? now.top?.find((x: [string, number]) => x[0] === code)?.[1] ?? null) : null;
  let official: any = null;
  if (isIsland(code)) {
    const from = new Date(t - 7 * 86400000).toISOString().slice(0, 13) + ':00:00.000Z', to = new Date(t).toISOString();
    const get = async (p: string): Promise<any> => { try { const r = await fetch(DATA_API + code + p, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }); if (!r.ok) console.log("players: data api", r.status, p.split("?")[0], (await r.text()).slice(0, 200)); return r.ok ? r.json() : null; } catch (e) { console.log("players: data api", p.split("?")[0], e instanceof Error ? e.message : e); return null; } };
    const [hour, daily] = await Promise.all([get(`/metrics/hour/peak-ccu?from=${from}&to=${to}`), get(`/metrics/day?from=${from.slice(0, 10)}T00:00:00.000Z&to=${to}`)]);
    if (hour || daily) official = { hourly: (hour?.intervals || []).filter((x: any) => x.value != null).map((x: any) => [Math.round(Date.parse(x.timestamp) / 60000), x.value]), daily };
  }
  return { code, meta, players, peak: ip[code] ? { v: ip[code][0], t: ip[code][1] } : null, series, official, mode: !isIsland(code) ? (EPIC_MODES[code] || code) : null };
}

// Epic's details for a link (an island or a mode): title, creator, tags, images, from the links service
export async function link(env: PcEnv, code: string): Promise<any> {
  const t = await token(env);
  const r = await fetch(`https://links-public-service-live.ol.epicgames.com/links/api/fn/mnemonic/${encodeURIComponent(code)}`, { headers: { 'User-Agent': UA, Authorization: 'bearer ' + t.token }, signal: AbortSignal.timeout(8000) });
  if (r.status !== 200) throw new PcError('link', String(r.status));
  return r.json();
}
