// Live Fortnite player counts, straight from Epic's Discovery service: the same "X playing" numbers the Fortnite lobby
// shows, for Epic's own modes and creator islands. Read with Polaris's own Epic login (the EPIC_BOT secret, made once
// by polaris-admin/tools/epic-bot/login.cjs; never logged or returned). Only public game data is read and stored:
// island codes, titles and player counts. No player's data.

export type Bot = { client: { id: string; secret: string }; accountId: string; deviceId: string; secret: string };
type KV = { get(k: string): Promise<string | null>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void> };
export type PcEnv = { EPIC_BOT?: string; LIMITS: KV };

const ACCOUNT = 'https://account-public-service-prod.ol.epicgames.com/account/api';
const DISCOVERY = 'https://fn-service-discovery-live-public.ogs.live.on.epicgames.com/api/v2/discovery/surface';
const VERSION = 'https://fortnite-public-service-prod11.ol.epicgames.com/fortnite/api/version';
const UA = 'polaris-api';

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

export type Snapshot = { t: number; total: number; epic: Record<string, number>; creative: number; islands: number; top: [string, number][]; fresh: string[] };
export async function collect(env: PcEnv): Promise<Snapshot> {
  const browse = await discovery(env, 'CreativeDiscoverySurface_Browse');
  const all = countsOf(browse), fresh = new Set<string>();
  const noteFresh = (sur: any) => { for (const p of sur?.panels || []) if (/new/i.test(p.panelName || '')) for (const r of p.firstPage?.results || []) if (isIsland(r.linkCode)) fresh.add(r.linkCode); };
  noteFresh(browse);
  // the category and collab pages Browse links to rotate, so the known ones are always read, plus any new ones it links to
  const KNOWN = ['category_br', 'category_combat', 'category_roleplay', 'category_survival', 'category_tycoon', 'category_platformer', 'category_driving', 'category_rhythmparty', 'collab_twd', 'collab_tmnt', 'collab_lego', 'collab_fallguys'].map((x) => 'reference_surface_' + x);
  const refs = [...new Set([...KNOWN, ...[...all.keys()].filter((k) => k.startsWith('reference_surface_'))])];
  for (const ref of refs) {
    const name = surfaceFor(ref); if (!name) continue;
    try { const sur = await discovery(env, name); noteFresh(sur); for (const [k, v] of countsOf(sur)) all.set(k, Math.max(all.get(k) || 0, v)); }
    catch (e) { console.log('players: surface', name, e instanceof Error ? e.message : e); }
    // a short, uneven pause between pages, like someone scrolling
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 1600));
  }
  const epic: Record<string, number> = {}; let creative = 0, islands = 0; const top: [string, number][] = [];
  for (const [code, n] of all) {
    if (code.startsWith('reference_')) continue;
    if (isIsland(code)) { creative += n; islands++; top.push([code, n]); } else epic[code] = n;
  }
  top.sort((a, b) => b[1] - a[1]);
  const total = creative + Object.values(epic).reduce((a, b) => a + b, 0);
  return { t: Date.now(), total, epic, creative, islands, top: top.slice(0, 220), fresh: [...fresh] };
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
  const want = [...Object.keys(s.epic), ...s.top.slice(0, 160).map((x) => x[0]), ...s.fresh.slice(0, 40)];
  for (const code of [...new Set(want)]) { const m = await metaOf(env, code, budget); if (m) meta[code] = m; }
  await env.LIMITS.put('pc:now', JSON.stringify({ ...s, meta }));
  const dk = 'pc:day:' + day(s.t), d: number[][] = JSON.parse((await env.LIMITS.get(dk)) || '[]');
  d.push([Math.round(s.t / 60000), s.total, s.epic.experience_br || 0, s.epic.experience_reload || 0, s.creative]);
  await env.LIMITS.put(dk, JSON.stringify(d), { expirationTtl: 400 * 86400 });
  const days: { d: string; peak: number; avg: number; n: number }[] = JSON.parse((await env.LIMITS.get('pc:days')) || '[]');
  let today = days.find((x) => x.d === day(s.t)); if (!today) { today = { d: day(s.t), peak: 0, avg: 0, n: 0 }; days.push(today); }
  today.peak = Math.max(today.peak, s.total); today.avg = Math.round((today.avg * today.n + s.total) / (today.n + 1)); today.n++;
  await env.LIMITS.put('pc:days', JSON.stringify(days.slice(-800)));
  const peak = JSON.parse((await env.LIMITS.get('pc:peak')) || '{"v":0,"t":0}');
  if (s.total > peak.v) await env.LIMITS.put('pc:peak', JSON.stringify({ v: s.total, t: s.t }));
  // each island's and mode's own peak since counting began (the 900 biggest are kept)
  const ip: Record<string, [number, number]> = JSON.parse((await env.LIMITS.get('pc:ipeak')) || '{}');
  for (const [code, n] of [...s.top, ...Object.entries(s.epic)]) if (!ip[code] || n > ip[code][0]) ip[code] = [n, Math.round(s.t / 60000)];
  const kept = Object.entries(ip).sort((a, b) => b[1][0] - a[1][0]).slice(0, 900);
  await env.LIMITS.put('pc:ipeak', JSON.stringify(Object.fromEntries(kept)));
}

// ---- when: the cron fires every few minutes; a read happens only when the randomly chosen next time has come, 8 to
// 16 minutes after the last, and starts after a random extra wait, so the reads never fall on a regular beat
export async function tick(env: PcEnv): Promise<string> {
  if (!env.EPIC_BOT) return 'no_bot';
  const next = Number(await env.LIMITS.get('pc:next') || 0);
  if (Date.now() < next) return 'wait';
  await env.LIMITS.put('pc:next', String(Date.now() + (8 + Math.random() * 8) * 60_000));
  await new Promise((r) => setTimeout(r, Math.random() * 75_000));
  const s = await collect(env);
  await store(env, s);
  return `ok ${s.total} (${s.islands} islands)`;
}

// ---- the public view: now, history for the chosen range, daily figures, patterns by weekday and hour, peaks, and the
// islands with their details, creators and genres worked out from them
export async function view(env: PcEnv, range: string): Promise<any> {
  const now = JSON.parse((await env.LIMITS.get('pc:now')) || 'null');
  if (!now) return { now: null };
  const t = Date.now(), want = range === '7d' ? 7 : range === '30d' ? 30 : 1;
  const meta: Record<string, Meta> = now.meta || {}, ip: Record<string, [number, number]> = JSON.parse((await env.LIMITS.get('pc:ipeak')) || '{}');
  // samples for the range (or daily peaks for "all"), and the last 28 days for the weekday/hour patterns
  const series: number[][] = [], recent: number[][] = [];
  const days = JSON.parse((await env.LIMITS.get('pc:days')) || '[]');
  for (let i = 27; i >= 0; i--) {
    const d: number[][] = JSON.parse((await env.LIMITS.get('pc:day:' + day(t - i * 86400000))) || '[]');
    for (const p of d) { recent.push(p); if (range !== 'all' && p[0] * 60000 >= t - want * 86400000) series.push(p); }
  }
  if (range === 'all') for (const x of days) series.push([Math.round(Date.parse(x.d) / 60000), x.peak, 0, 0, 0, x.avg]);
  const peak24 = recent.filter((p) => p[0] * 60000 >= t - 86400000).reduce((m, p) => Math.max(m, p[1]), now.total);
  // average by weekday and by weekday x hour (UTC), from whatever history there is
  const byDay = Array.from({ length: 7 }, () => [0, 0]), grid = Array.from({ length: 7 * 24 }, () => [0, 0]);
  for (const p of recent) { const dt = new Date(p[0] * 60000), wd = dt.getUTCDay(), h = dt.getUTCHours(); byDay[wd][0] += p[1]; byDay[wd][1]++; grid[wd * 24 + h][0] += p[1]; grid[wd * 24 + h][1]++; }
  const island = ([code, n]: [string, number]) => ({ code, players: n, peak: ip[code]?.[0] || n, ...(meta[code] || { title: '', creator: '', tags: [], img: '', published: null }) });
  const islands = now.top.slice(0, 160).map(island);
  // creators: their islands' players added up
  const cr = new Map<string, { name: string; players: number; islands: number; img: string }>();
  for (const i of islands) { if (!i.creator) continue; const c = cr.get(i.creator) || { name: i.creator, players: 0, islands: 0, img: i.img }; c.players += i.players; c.islands++; cr.set(i.creator, c); }
  // genres: an island's players count toward each of its tags
  const gn = new Map<string, number>();
  for (const i of islands) for (const tag of i.tags || []) gn.set(tag, (gn.get(tag) || 0) + i.players);
  const monthAgo = t - 30 * 86400000;
  const modes = Object.entries(now.epic as Record<string, number>).map(([code, n]) => ({ code, name: meta[code]?.title || EPIC_MODES[code] || code, players: n, peak: ip[code]?.[0] || n, img: meta[code]?.img || '' })).sort((a, b) => b.players - a.players);
  return {
    now: { t: now.t, total: now.total, creative: now.creative, islands: now.islands, epic: now.total - now.creative, modes },
    top: islands.slice(0, 50),
    mosaic: [...modes.map((m) => ({ code: m.code, players: m.players, title: m.name, img: m.img, epic: true })), ...islands.slice(0, 120).map((i: any) => ({ code: i.code, players: i.players, title: i.title, img: i.img, creator: i.creator }))],
    creators: [...cr.values()].sort((a, b) => b.players - a.players).slice(0, 15),
    genres: [...gn.entries()].map(([tag, players]) => ({ tag, players })).sort((a, b) => b.players - a.players).slice(0, 14),
    releases: islands.filter((i: any) => i.published && Date.parse(i.published) >= monthAgo).sort((a: any, b: any) => b.players - a.players).slice(0, 12),
    fresh: (now.fresh || []).map((c: string) => island([c, now.top.find((x: [string, number]) => x[0] === c)?.[1] || 0])).filter((i: any) => i.title).sort((a: any, b: any) => b.players - a.players).slice(0, 12),
    weekdays: byDay.map(([sum, n], i) => ({ day: i, avg: n ? Math.round(sum / n) : null })),
    heat: grid.map(([sum, n]) => (n ? Math.round(sum / n) : null)),
    days: days.slice(-60).reverse(),
    peak24, peak: JSON.parse((await env.LIMITS.get('pc:peak')) || 'null'), since: days[0]?.d || null, series, range: range || '24h',
  };
}

// Epic's details for a link (an island or a mode): title, creator, tags, images, from the links service
export async function link(env: PcEnv, code: string): Promise<any> {
  const t = await token(env);
  const r = await fetch(`https://links-public-service-live.ol.epicgames.com/links/api/fn/mnemonic/${encodeURIComponent(code)}`, { headers: { 'User-Agent': UA, Authorization: 'bearer ' + t.token }, signal: AbortSignal.timeout(8000) });
  if (r.status !== 200) throw new PcError('link', String(r.status));
  return r.json();
}
