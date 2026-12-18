// api.polaris.fm
//   POST /v1/auth    { install, code }  -> { pass, expires } | 403 { error: 'not_eligible', why }
//                    code: a one-time Epic exchange code from the Polaris app; see epic.ts and trust.ts
//   POST /v1/ask     { install, pass, page?, messages: [{ role, content, sig? }], stream? } -> { reply, sig, blocked?, remaining }
//                    with stream: true, newline-delimited JSON: progress lines { step, label? } while it works, then the
//                    same answer as one last line { done: true, status, ... }. The answer is checked whole before it is sent.
//   POST /v1/review  { install, pass, match }  -> { reply, remaining }   Match Review's coach, see review.ts
//   GET  /v1/players?range=1h|24h|7d|30d|all -> live Fortnite player counts and history, see players.ts
//   GET  /v1/players/island?code=1234-5678-9012 -> one island's or mode's history and Epic's published figures
//   GET  /v1/status  -> { ok, daily }
//   POST /v1/web/login { install }          -> { code, url, device, interval, expiresAt }   website sign-in, see weblogin.ts
//   POST /v1/web/poll  { install, device, windows? } -> 202 { pending } | { account, ask, athena, common_core, stats }
//   /v1/giveaway, /v1/giveaway/enter, /v1/giveaway/leave, /v1/admin/giveaway/*   giveaways, see giveaway.ts
// Nothing about a conversation is stored: only counters and links keyed by hashes (limits.ts, trust.ts).
import Anthropic from '@anthropic-ai/sdk';
import { quickCheck, checkQuestion, checkReply, REFUSALS, GATE_MODEL, type Block, type Turn } from './guard.ts';
import { answer, MODEL, type Pause } from './assistant.ts';
import { check, count, spend, cost, hash, sign } from './limits.ts';
import { checkAccount, EpicCheckError } from './epic.ts';
import { startLogin, pollLogin, WebLoginError } from './weblogin.ts';
import { judgeAccount, judgeLinks, cooldown, makePass, readPass } from './trust.ts';
import * as gw from './giveaway.ts';
import { readMatch, reviewMatch } from './review.ts';
import * as pc from './players.ts';
import * as of from './official.ts';
import * as share from './share.ts';
import * as live from './live.ts';
import * as hotfix from './hotfix.ts';
import * as shop from './shop.ts';
import * as fb from './feedback.ts';
// cron lines that run the shop's 2-second reset watch (shop.ts burst) instead of the usual work
// (from 23:59, as Cloudflare starts cron runs up to ~40 seconds late and now and then not at all; each run looks for
// 95 s, so they overlap)
const BURST = new Set(['59 23 * * *', '0-4 0 * * *']);

type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };

export interface Env {
  LIMITS: KVNamespace;
  SHOP?: D1Database; // which copy of the Item Shop is current (shop.ts)
  ANTHROPIC_API_KEY: string;   // secret
  SIGNING_SECRET: string;      // secret: signs assistant replies and salts the hashes
  DAILY_LIMIT: string;
  MONTHLY_BUDGET_USD: string;
  DATA_BASE: string;           // where the website publishes data/ (sprites, map, Infinite, patches)
  ALLOWED_ORIGINS: string;
  EPIC_BOT?: string;           // secret: Polaris's own Epic login for live player counts (players.ts)
  DEV?: string;                // '1' only under `wrangler dev`     // comma-separated, for the website; the app calls from its main process
  RL_ASK: Limiter;             // Cloudflare rate limiters, per network (wrangler.toml)
  RL_AUTH: Limiter;
  RL_GIVEAWAY: Limiter;        // entering and leaving giveaways, per network
  RL_FEEDBACK?: Limiter;       // sending feedback, per network
  GIVEAWAY_ADMIN_KEY?: string; // secret: runs giveaways from studio.polaris.fm
}

// Repeated single questions ("what's in the shop today?") are answered from Cloudflare's cache for a while: same
// answer, no model cost. Only first messages are cached, keyed by the page and the question as typed, tidied.
const CACHE_SECONDS = 900;
async function cacheKey(page: string | undefined, q: string): Promise<Request> {
  const norm = q.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${page || ''}|${norm}`)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  return new Request(`https://cache.polaris.fm/ask/${h}`);
}

const ROUTES = new Set(['/v1/ask', '/v1/review', '/v1/auth', '/v1/web/login', '/v1/web/poll', '/v1/share', '/v1/share/delete']);
const MAX_TURNS = 12, MAX_CHARS = 1500, MAX_TOTAL = 9000;
const PAGES = new Set(['shop', 'cosmetics', 'passes', 'map', 'sprites', 'infinite', 'updates', 'account', 'wishlist', 'stats', 'settings']);

function cors(req: Request, env: Env): Record<string, string> {
  const o = req.headers.get('Origin');
  const ok = o && env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).includes(o);
  return ok ? { 'Access-Control-Allow-Origin': o!, 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Vary': 'Origin' } : {};
}
const json = (body: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h } });

type Incoming = { kind?: unknown; data?: unknown; image?: unknown; id?: unknown; del?: unknown; install?: unknown; match?: unknown; page?: unknown; messages?: unknown; pass?: unknown; code?: unknown; device?: unknown; stream?: unknown; windows?: unknown; files?: unknown; resume?: unknown };

// A paused answer (it asked the app to read the game files) travels to the app and back: gzipped, signed and bound to
// this install, account and question, and valid for ten minutes, so it can't be edited, replayed elsewhere or kept.
const PAUSE_TTL = 10 * 60 * 1000;
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
async function packPause(secret: string, bind: string, pause: Pause, now: number) {
  const gz = new Response(new Blob([JSON.stringify({ exp: now + PAUSE_TTL, pause })]).stream().pipeThrough(new CompressionStream('gzip')));
  const state = b64(new Uint8Array(await gz.arrayBuffer()));
  return { state, sig: await sign(secret, `pause:${bind}:${state}`) };
}
async function openPause(secret: string, bind: string, r: any, now: number): Promise<{ pause: Pause; results: { id: string; content: string }[] } | null> {
  if (!r || typeof r.state !== 'string' || typeof r.sig !== 'string' || r.state.length > 500_000) return null;
  if (r.sig !== await sign(secret, `pause:${bind}:${r.state}`)) return null;
  if (!Array.isArray(r.results) || !r.results.length || r.results.length > 5) return null;
  const results = r.results.map((x: any) => ({ id: String(x?.id || '').slice(0, 100), content: String(x?.content ?? '').slice(0, 20_000) }));
  try {
    const bytes = Uint8Array.from(atob(r.state), (c) => c.charCodeAt(0));
    const j = JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
    if (!(j.exp > now)) return null;
    return { pause: j.pause, results };
  } catch { return null; }
}
type Step = { step: 'reading' | 'thinking' | 'tool' | 'checking'; label?: string };

// The conversation as the client sends it: user turns as typed, assistant turns only if their signature checks out.
export async function readTurns(body: Incoming, secret: string): Promise<Turn[] | string> {
  if (!Array.isArray(body.messages) || !body.messages.length) return 'messages missing';
  const raw = body.messages.slice(-MAX_TURNS);
  const turns: Turn[] = [];
  for (const m of raw as any[]) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return 'bad message';
    const content = m.content.replace(/\u0000/g, '').trim();
    if (!content) continue;
    if (content.length > MAX_CHARS) return 'message too long';
    if (m.role === 'assistant' && (typeof m.sig !== 'string' || m.sig !== await sign(secret, content))) continue; // not ours: dropped
    turns.push({ role: m.role, content });
  }
  // the API wants user and assistant to take turns, starting with the user
  const clean: Turn[] = [];
  for (const t of turns) { if (!clean.length && t.role !== 'user') continue; if (clean.length && clean[clean.length - 1].role === t.role) clean[clean.length - 1] = t; else clean.push(t); }
  if (!clean.length || clean[clean.length - 1].role !== 'user') return 'last message must be from the user';
  if (clean.reduce((n, t) => n + t.content.length, 0) > MAX_TOTAL) return 'conversation too long';
  return clean;
}

const gwDeps = (env: Env): gw.Deps => ({ kv: env.LIMITS, secret: env.SIGNING_SECRET, adminKey: env.GIVEAWAY_ADMIN_KEY, checkAccount, hash });
const ADMIN_ACTIONS = new Set(['start', 'update', 'close', 'draw', 'delivered', 'unreachable', 'cancel']);
// giveaways: entering is for the app (its requests carry no Origin), the status is public, running one needs the admin key
export async function giveawayRoute(req: Request, env: Env, url: URL, h: Record<string, string>): Promise<Response> {
  const d = gwDeps(env), ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const reply = (r: gw.Reply) => json(r.body, r.status, h);
  if (url.pathname === '/v1/giveaway' && req.method === 'GET') return reply(await gw.status(d));
  if (url.pathname.startsWith('/v1/admin/giveaway')) {
    if (env.RL_AUTH && !(await env.RL_AUTH.limit({ key: 'admin:' + ip })).success) return json({ error: 'slow_down' }, 429, h);
    if (!env.GIVEAWAY_ADMIN_KEY) return json({ error: 'not_found' }, 404, h);
    if (!(await gw.isAdmin(d, req.headers.get('Authorization')))) return json({ error: 'unauthorized' }, 401, h);
    const action = url.pathname.slice('/v1/admin/giveaway'.length).replace(/^\//, '') || 'state';
    if (action === 'state' && req.method === 'GET') return reply(await gw.admin(d, 'state', {}));
    if (!ADMIN_ACTIONS.has(action) || req.method !== 'POST') return json({ error: 'not_found' }, 404, h);
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { /* actions without a body */ }
    return reply(await gw.admin(d, action, body));
  }
  if ((url.pathname === '/v1/giveaway/enter' || url.pathname === '/v1/giveaway/leave') && req.method === 'POST') {
    if (req.headers.get('Origin')) return json({ error: 'app_only' }, 403, h);
    if (env.RL_GIVEAWAY && !(await env.RL_GIVEAWAY.limit({ key: ip })).success) return json({ error: 'slow_down' }, 429, h);
    if (Number(req.headers.get('Content-Length') || 0) > 4096) return json({ error: 'too_big' }, 413, h);
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, h); }
    const netH = await hash(env.SIGNING_SECRET + new Date().toISOString().slice(0, 10), ip);
    return reply(url.pathname.endsWith('/enter') ? await gw.enter(d, body, netH) : await gw.leave(d, body, netH));
  }
  return json({ error: 'not_found' }, 404, h);
}

// anonymous feedback (feedback.ts): the app sends it from its main process (no Origin), the website from its own address;
// a page on any other site can't. Reading it, and deleting one, needs the admin key.
export async function feedbackRoute(req: Request, env: Env, url: URL, h: Record<string, string>): Promise<Response> {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  if (!env.SHOP) return json({ error: 'unavailable' }, 503, h);
  const store = fb.d1Store(env.SHOP);
  if (url.pathname === '/v1/feedback' && req.method === 'POST') {
    if (req.headers.get('Origin') && !h['Access-Control-Allow-Origin']) return json({ error: 'not_allowed' }, 403, h);
    if (env.RL_FEEDBACK && !(await env.RL_FEEDBACK.limit({ key: ip })).success) return json({ error: 'slow_down' }, 429, h);
    if (Number(req.headers.get('Content-Length') || 0) > 8192) return json({ error: 'too_big' }, 413, h);
    let body: Record<string, unknown>;
    try { const t = await req.text(); if (t.length > 8192) return json({ error: 'too_big' }, 413, h); body = JSON.parse(t); } catch { return json({ error: 'bad_json' }, 400, h); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'bad_json' }, 400, h);
    const day = new Date().toISOString().slice(0, 10);
    const net = await hash(env.SIGNING_SECRET + 'feedback:' + day, ip);
    const r = await fb.submit(store, body, net, day, (t) => hash(env.SIGNING_SECRET + 'feedback-text:' + day, t));
    return json(r.body, r.status, h);
  }
  if (url.pathname.startsWith('/v1/admin/feedback')) {
    if (env.RL_AUTH && !(await env.RL_AUTH.limit({ key: 'admin:' + ip })).success) return json({ error: 'slow_down' }, 429, h);
    if (!env.GIVEAWAY_ADMIN_KEY || !(await gw.isAdmin(gwDeps(env), req.headers.get('Authorization')))) return json({ error: 'unauthorized' }, 401, h);
    if (url.pathname === '/v1/admin/feedback' && req.method === 'GET') return json({ feedback: await store.list(300) }, 200, h);
    if (url.pathname === '/v1/admin/feedback/delete' && req.method === 'POST') {
      let body: Record<string, unknown> = {};
      try { body = await req.json(); } catch { /* none */ }
      const id = Number(body.id);
      return Number.isInteger(id) && id > 0 && await store.remove(id) ? json({ ok: true }, 200, h) : json({ error: 'not_found' }, 404, h);
    }
  }
  return json({ error: 'not_found' }, 404, h);
}

export default {
  // every hour: closes a giveaway at its end time, and handles a winner not reached within 14 days
  async scheduled(e: ScheduledController, env: Env, ctx: ExecutionContext) {
    // hourly: giveaways; every few minutes: player counts (which read only at random 8-16 minute gaps, players.ts)
    // the shop reset: every minute from 00:00 to 00:04 UTC, looking every 2 seconds (shop.ts burst)
    if (BURST.has(e.cron)) { if (env.EPIC_BOT) { const at = Date.now(); ctx.waitUntil(shop.burst(env).catch((err) => 'failed: ' + (err instanceof Error ? err.message : err)).then((r) => { console.log('shop burst', r); return shop.logWatch(env, at, r); })); } return; }
    if (e.cron === '23 * * * *') ctx.waitUntil(gw.tick(gwDeps(env)).then((r) => { if (r !== 'none' && r !== 'nothing') console.log('giveaway', r); }));
    else ctx.waitUntil(pc.tick(env).then((r) => { if (r && r !== 'wait' && r !== 'no_bot') console.log('players', r); }).catch((err) => console.log('players failed', err instanceof Error ? err.message : err)));
    // what Epic has switched on for sprites (live.ts), every 10 minutes
    if (e.cron !== '23 * * * *' && env.EPIC_BOT) ctx.waitUntil(live.refresh(env).catch((err) => console.log('live flags failed', err instanceof Error ? err.message : err)));
    // quest rewards Epic changed by hotfix (hotfix.ts), every 10 minutes
    if (e.cron === '*/2 * * * *' && env.EPIC_BOT && new Date(e.scheduledTime).getUTCMinutes() % 10 === 0) ctx.waitUntil(hotfix.refresh(env).catch((err) => console.log('quest hotfixes failed', err instanceof Error ? err.message : err)));
    // the Item Shop straight from Epic's catalog (shop.ts), every 2 minutes
    if (e.cron !== '23 * * * *' && env.EPIC_BOT) ctx.waitUntil(shop.refresh(env).catch((err) => console.log('shop catalog failed', err instanceof Error ? err.message : err)));
  },
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const h = cors(req, env);
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (url.pathname.startsWith('/v1/giveaway') || url.pathname.startsWith('/v1/admin/giveaway')) return giveawayRoute(req, env, url, h);
    if (url.pathname === '/v1/feedback' || url.pathname.startsWith('/v1/admin/feedback')) return feedbackRoute(req, env, url, h);
    // development only (wrangler dev --var DEV:1): look at what Discovery returns; never deployed with DEV set
    if (env.DEV === '1' && url.pathname === '/v1/dev/discovery') {
      try { return json(await pc.discovery(env, url.searchParams.get('surface') || 'CreativeDiscoverySurface_Browse', JSON.parse(url.searchParams.get('extra') || '{}'), url.searchParams.get('path') || ''), 200, h); }
      catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500, h); }
    }
    if (env.DEV === '1' && url.pathname === '/v1/dev/link') {
      try { return json(await pc.link(env, url.searchParams.get('code') || ''), 200, h); } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500, h); }
    }
    if (env.DEV === '1' && url.pathname === '/v1/dev/official') {
      try { const r = await of.sync(env); const v = r.state ? await of.rebuild(env, r.state) : null; return json({ added: r.added, state: r.state, peak24: v?.peak24, days: v?.days.slice(0, 9) }, 200, h); }
      catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500, h); }
    }
    if (env.DEV === '1' && url.pathname === '/v1/dev/collect') {
      try { const snap = await pc.collect(env); await pc.store(env, snap); return json({ total: snap.total, islands: snap.islands, epic: snap.epic, top: snap.top.slice(0, 10) }, 200, h); }
      catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500, h); }
    }
    // Fortnite player counts, from Epic's Discovery (players.ts): public, the same for everyone, cached for a minute
    if ((url.pathname === '/v1/players' || url.pathname === '/v1/players/island') && req.method === 'GET') {
      // public game data, no login: any page may read it. Kept a minute at the edge (an island's page ten), so many
      // visitors cost one read
      const island = url.pathname.endsWith('/island'), code = (url.searchParams.get('code') || '').trim().toLowerCase().slice(0, 64);
      const range = pc.RANGES.includes(url.searchParams.get('range') || '') ? url.searchParams.get('range')! : '24h';
      const v2 = url.searchParams.get('v') === '2';
      const key = new Request(`https://api.polaris.fm/cache/players${island ? '/island/' + encodeURIComponent(code) : '/' + range + (v2 ? '/v2' : '')}`);
      const cache = (globalThis as any).caches?.default;
      const hit = cache && await cache.match(key);
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${island ? 600 : 60}`, ...h, 'Access-Control-Allow-Origin': '*' };
      if (hit) return new Response(hit.body, { status: 200, headers });
      const data = island ? await pc.islandView(env, code) : await pc.view(env, range, v2);
      const body = JSON.stringify(data);
      // an island whose official figures didn't come back is asked again in a minute, not ten
      const keep = island && (data.official || data.mode) ? 600 : 60;
      if (cache) await cache.put(key, new Response(body, { headers: { 'Cache-Control': `public, max-age=${keep}` } }));
      return new Response(body, { status: 200, headers });
    }
    // a shared locker and its preview card: public, the same for everyone (share.ts); cached a minute (an hour for the
    // card), so a deleted link is gone quickly
    const sm = /^\/v1\/share\/([A-Za-z0-9]{8})(\.jpg)?$/.exec(url.pathname);
    if (sm && (req.method === 'GET' || req.method === 'HEAD')) {
      const pub = { ...h, 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };
      if (sm[2]) { const b = await share.card(env.LIMITS, sm[1]); return b ? new Response(b, { headers: { ...pub, 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' } }) : new Response('Not found', { status: 404, headers: pub }); }
      const d = await share.read(env.LIMITS, sm[1]);
      return d ? new Response(JSON.stringify(d), { headers: { ...pub, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' } }) : json({ error: 'gone' }, 404, pub);
    }
    // the Item Shop as Epic's catalog and its page layout (shop.ts): public, the same for everyone, cached 5 seconds at
    // the edge; a client that already has the current copy (If-None-Match) gets a tiny 304 instead of the megabytes
    if ((url.pathname === '/v1/shop/catalog' || url.pathname === '/v1/shop/layout') && req.method === 'GET') {
      const kind = url.pathname === '/v1/shop/catalog' ? 'catalog' : 'layout';
      const p = await shop.pointer(env, kind);
      if (!p) return json({ error: 'not_yet' }, 503, h);
      const tag = '"' + p.hash + '"';
      const head = { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=5', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Polaris-Changed, ETag', 'X-Polaris-Changed': new Date(p.changed).toISOString(), ETag: tag };
      // compressed replies carry the tag as weak (W/"..."), which clients send back as it is
      if ((req.headers.get('If-None-Match') || '').split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) return new Response(null, { status: 304, headers: head });
      const text = await shop.body(env, kind, p.hash);
      return text ? new Response(text, { headers: head }) : json({ error: 'not_yet' }, 503, h);
    }
    if (url.pathname === '/v1/shop/status' && req.method === 'GET') return new Response(JSON.stringify(await shop.status(env)), { headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
    // early shop: sections on Epic's shop page that aren't selling yet (shop.ts)
    if (url.pathname === '/v1/shop/upcoming' && req.method === 'GET') {
      const d = await shop.upcoming(env);
      return d ? new Response(d, { headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' } }) : json({ error: 'not_yet' }, 503, h);
    }
    // quest rewards Epic changed after the update (hotfix.ts): public, the same for everyone
    if (url.pathname === '/v1/live/quests' && req.method === 'GET') {
      const d = await hotfix.read(env);
      return d ? new Response(JSON.stringify({ at: d.at, changed: d.changed, quests: d.quests }), { headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' } }) : json({ error: 'not_yet' }, 503, h);
    }
    // the sprite rotations Epic has switched on, with their exact times (live.ts): public, the same for everyone
    if (url.pathname === '/v1/live/sprites' && req.method === 'GET') {
      const d = await live.read(env);
      return d ? new Response(JSON.stringify(d), { headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' } }) : json({ error: 'not_yet' }, 503, h);
    }
    if (url.pathname === '/v1/status' && req.method === 'GET') return json({ ok: true, daily: Number(env.DAILY_LIMIT), signIn: 'epic' }, 200, h);
    if (!ROUTES.has(url.pathname) || req.method !== 'POST') return json({ error: 'not_found' }, 404, h);
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    // starting a sign-in is rare; polling one runs every few seconds while the player approves it
    const limiter = url.pathname === '/v1/auth' || url.pathname === '/v1/web/login' ? env.RL_AUTH : env.RL_ASK;
    if (limiter && !(await limiter.limit({ key: ip })).success) return json({ error: 'slow_down' }, 429, h);
    if (Number(req.headers.get('Content-Length') || 0) > (url.pathname === '/v1/ask' ? 600_000 : url.pathname === '/v1/share' ? 2_600_000 : 32_000)) return json({ error: 'too_big' }, 413, h); // a resumed answer carries its game-file results

    let body: Incoming;
    try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, h); }
    if (typeof body.install !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(body.install)) return json({ error: 'bad_install' }, 400, h);
    const now = new Date();
    const installH = await hash(env.SIGNING_SECRET, 'install:' + body.install);
    const netH = await hash(env.SIGNING_SECRET + now.toISOString().slice(0, 10), ip);

    // ---- deleting a share link: the delete key that came with it is all it takes
    if (url.pathname === '/v1/share/delete') return (await share.remove(env.LIMITS, body.id, body.del)) ? json({ ok: true }, 200, h) : json({ error: 'not_yours' }, 403, h);

    // ---- the website's Epic sign-in (weblogin.ts): only from the website itself
    if (url.pathname === '/v1/web/login' || url.pathname === '/v1/web/poll') {
      if (!h['Access-Control-Allow-Origin']) return json({ error: 'not_found' }, 404, h);
      try {
        if (url.pathname === '/v1/web/login') return json(await startLogin(), 200, h);
        if (typeof body.device !== 'string' || !/^[A-Za-z0-9_+/=-]{16,128}$/.test(body.device)) return json({ error: 'bad_device' }, 400, h);
        // Wrapped: up to 38 [from, to] stats windows (unix seconds, 0 to 2100); a request may ask Epic at most 50 times in all
        const ws = body.windows;
        const windows = Array.isArray(ws) && ws.length <= 38 && ws.every((w: unknown) => Array.isArray(w) && w.length === 2 && Number.isInteger(w[0]) && Number.isInteger(w[1]) && w[0] >= 0 && w[0] < w[1] && w[1] <= 4102444800) ? ws as [number, number][] : [];
        const s = await pollLogin(body.device, windows);
        if (!s) return json({ pending: true }, 202, h);
        // the same reads decide whether this account may use Ask, exactly as for the app
        const accountH = await hash(env.SIGNING_SECRET, 'account:' + s.accountId);
        let v = judgeAccount(s.facts, now.getTime());
        if (v.ok) v = await judgeLinks(env.LIMITS, { account: accountH, install: installH, net: netH, now: now.getTime() });
        if (!v.ok && v.why !== 'cooldown') await cooldown(env.LIMITS, installH);
        const ask = v.ok ? { ok: true, ...(await makePass(env.SIGNING_SECRET, accountH, installH, now.getTime())) } : { ok: false, why: v.why };
        // the profiles go to the browser as Epic sent them; nothing is parsed or kept here
        const head = JSON.stringify({ account: { accountId: s.accountId, displayName: s.displayName }, ask });
        const out = head.slice(0, -1) + ',"athena":' + s.athena + ',"common_core":' + (s.commonCore || 'null') + ',"stats":[' + s.stats.map((t) => t || 'null').join(',') + ']}';
        return new Response(out, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h } });
      } catch (e) {
        const code = e instanceof WebLoginError ? e.code : 'epic_down';
        return json({ error: code }, code === 'expired' ? 410 : 503, h);
      }
    }

    // ---- sign-in: prove an established Fortnite account, get a pass for a week
    if (url.pathname === '/v1/auth') {
      if (typeof body.code !== 'string' || !/^[a-f0-9]{32}$/i.test(body.code)) return json({ error: 'bad_code' }, 400, h);
      let facts;
      try { facts = await checkAccount(body.code); }
      catch (e) { return json({ error: e instanceof EpicCheckError ? e.code : 'epic_down' }, e instanceof EpicCheckError && e.code === 'bad_code' ? 400 : 503, h); }
      const accountH = await hash(env.SIGNING_SECRET, 'account:' + facts.accountId);
      let v = judgeAccount(facts, now.getTime());
      if (v.ok) v = await judgeLinks(env.LIMITS, { account: accountH, install: installH, net: netH, now: now.getTime() });
      if (!v.ok) { if (v.why !== 'cooldown') await cooldown(env.LIMITS, installH); return json({ error: 'not_eligible', why: v.why }, 403, h); }
      return json(await makePass(env.SIGNING_SECRET, accountH, installH, now.getTime()), 200, h);
    }

    // ---- a question: only with a pass
    const who = await readPass(env.SIGNING_SECRET, body.pass, installH, now.getTime());
    if (!who) return json({ error: 'sign_in' }, 401, h);

    // ---- making a share link (share.ts): only with a pass, so only from an established Epic account
    if (url.pathname === '/v1/share') {
      const r = await share.create(env.LIMITS, who.account, body.kind, body.data, body.image);
      if ('error' in r) return json(r, r.error === 'too_many' ? 429 : 400, h);
      return json({ id: r.id, url: `https://polaris.fm/l/${r.id}`, del: r.del, reused: !!r.reused }, 200, h);
    }

    // ---- a match review: numbers from a replay, reviewed by the coach; one Ask question from the same daily allowance
    if (url.pathname === '/v1/review') {
      const match = readMatch(body.match);
      if (typeof match === 'string') return json({ error: 'bad_request', detail: match }, 400, h);
      const daily = Number(env.DAILY_LIMIT) || 30, budget = Number(env.MONTHLY_BUDGET_USD) || 25;
      const lim = await check(env.LIMITS, { install: who.account, ip: netH, daily, budget, now });
      if (!lim.ok) return json({ error: lim.why === 'budget' ? 'resting' : 'daily_limit', resetsAt: lim.resetsAt }, lim.why === 'budget' ? 503 : 429, h);
      await count(env.LIMITS, lim.keys);
      let usd = 0;
      try {
        const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 90_000 });
        const r = await reviewMatch(client, match);
        usd += r.usage.reduce((n, u) => n + cost(MODEL, u), 0);
        if (r.refused) return json({ error: 'unavailable', remaining: lim.remaining - 1 }, 200, h);
        return json({ reply: r.text, remaining: lim.remaining - 1 }, 200, h);
      } catch (e) {
        console.error('review failed', e instanceof Error ? e.message : e);
        return json({ error: 'unavailable', remaining: lim.remaining - 1 }, 200, h);
      } finally { await spend(env.LIMITS, now, usd); }
    }
    const turns = await readTurns(body, env.SIGNING_SECRET);
    if (typeof turns === 'string') return json({ error: 'bad_request', detail: turns }, 400, h);
    const page = typeof body.page === 'string' && PAGES.has(body.page) ? body.page : undefined;

    const question = turns[turns.length - 1].content;
    const files = body.files === true;
    const bind = `${installH}:${who.account}:${await hash(env.SIGNING_SECRET, question)}`;
    // carrying on an answer that paused for the game files: no new gate, no new count (the question already paid)
    const resumed = body.resume ? await openPause(env.SIGNING_SECRET, bind, body.resume, now.getTime()) : null;
    if (body.resume && !resumed) return json({ error: 'resume_expired' }, 400, h);

    const daily = Number(env.DAILY_LIMIT) || 30, budget = Number(env.MONTHLY_BUDGET_USD) || 25;
    // the daily limit belongs to the Epic account, so a new install or a cleared PC doesn't reset it
    const lim = await check(env.LIMITS, { install: who.account, ip: netH, daily: resumed ? daily + 1 : daily, budget, now });
    if (!lim.ok) return json({ error: lim.why === 'budget' ? 'resting' : 'daily_limit', resetsAt: lim.resetsAt }, lim.why === 'budget' ? 503 : 429, h);
    if (!resumed) await count(env.LIMITS, lim.keys);
    const remaining = resumed ? Math.max(0, lim.remaining - 1) : lim.remaining - 1;

    // everything from here can take a while: it returns the answer, and reports progress through emit as it goes
    const work = async (emit: (s: Step) => void): Promise<[Record<string, unknown>, number]> => {
      const refuse = async (b: Block): Promise<[Record<string, unknown>, number]> => [{ reply: REFUSALS[b], sig: await sign(env.SIGNING_SECRET, REFUSALS[b]), blocked: b, remaining }, 200];

      // layer 1
      if (quickCheck(question)) return refuse('cheats_exploits');

      // a repeat of a recent first question: the cached answer, at no cost (not when it may read this PC's files)
      const single = turns.length === 1 && !files && !resumed;
      const cache = (globalThis as { caches?: { default: Cache } }).caches?.default;
      const key = single && cache ? await cacheKey(page, question) : null;
      if (key) {
        const hit = await cache?.match(key).catch(() => undefined);
        if (hit) {
          const raw = await hit.text();
          let c: { reply: string; sources?: string[]; links?: { title: string; url: string }[] };
          try { c = JSON.parse(raw); } catch { c = { reply: raw }; }
          return [{ ...c, sig: await sign(env.SIGNING_SECRET, c.reply), remaining, cached: true }, 200];
        }
      }

      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 60_000 });
      let usd = 0;
      try {
        if (!resumed) {
          emit({ step: 'reading' });
          // layer 2: judged with the recent turns, so a request spread over several messages is seen whole
          const gate = await checkQuestion(client, turns.slice(-6));
          usd += cost(GATE_MODEL, gate.usage);
          if (gate.verdict !== 'allow') return refuse(gate.verdict);
        }

        emit({ step: 'thinking' });
        const a = await answer(client, turns, { base: env.DATA_BASE, today: now.toISOString().slice(0, 10), page, files, onStep: (label) => emit({ step: 'tool', label }) }, resumed || undefined);
        usd += a.usage.reduce((n, u) => n + cost(MODEL, u), 0);
        if (a.refused) return refuse('harmful');
        // it wants the game files: the app reads them and sends this back
        if (a.need && a.pause) return [{ need: a.need, resume: await packPause(env.SIGNING_SECRET, bind, a.pause, now.getTime()), remaining }, 200];
        if (a.empty) return refuse('unavailable');

        // layer 3
        emit({ step: 'checking' });
        const out = await checkReply(client, question, a.text);
        usd += cost(GATE_MODEL, out.usage);
        if (!out.ok) return refuse(out.problem === 'unchecked' ? 'unavailable' : out.problem === 'off_topic' ? 'off_topic' : out.problem === 'harmful' ? 'harmful' : out.problem === 'leaks_instructions' ? 'prompt_attack' : 'cheats_exploits');

        const body = { reply: a.text, sources: a.sources, links: a.links };
        if (key && cache) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(body), { headers: { 'Cache-Control': `public, max-age=${CACHE_SECONDS}` } })).catch(() => {}));
        return [{ ...body, sig: await sign(env.SIGNING_SECRET, a.text), remaining }, 200];
      } catch (e) {
        console.error('ask failed', e instanceof Error ? e.message : e);
        return refuse('unavailable');
      } finally {
        await spend(env.LIMITS, now, usd);
      }
    };

    if (body.stream !== true) { const [b, s] = await work(() => {}); return json(b, s, h); }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const w = writable.getWriter(), enc = new TextEncoder();
    const line = (o: unknown) => w.write(enc.encode(JSON.stringify(o) + '\n')).catch(() => {});
    ctx.waitUntil((async () => {
      try { const [b, s] = await work((st) => { line(st); }); await line({ done: true, status: s, ...b }); }
      catch { await line({ done: true, status: 503, error: 'unavailable' }); }
      finally { await w.close().catch(() => {}); }
    })());
    return new Response(readable, { status: 200, headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', ...h } });
  },
};
