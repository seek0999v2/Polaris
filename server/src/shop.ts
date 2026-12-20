// The Item Shop straight from Epic: the storefront catalog the game itself reads, fetched with Polaris's own Epic login
// (the same one as player counts and the sprite calendar), so the shop no longer depends on a third-party API being up.
// It changes at 00:00 UTC and when Epic adds a section during the day; it's read every 2 minutes and kept as Epic sent
// it (no parsing here: the Workers plan allows 10 ms of CPU, and the catalog is megabytes), and the app and the site
// turn it into the Shop page (src/renderer/lib/catalog.js).
//   GET /v1/shop/catalog -> Epic's catalog, as JSON; X-Polaris-Changed says when its offers last changed
//   GET /v1/shop/layout  -> Epic's shop page layout (section names and order), as JSON
import { token, type PcEnv as BaseEnv } from './players.ts';
// SHOP: a small D1 database holding which copy is current (see "where the shop is kept" below)
export type PcEnv = BaseEnv & { SHOP?: D1Database };

const CATALOG = 'https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/storefront/v2/catalog';
// the shop's sections (names, order): a public page of Epic's website content, no login
const LAYOUT = 'https://fortnitecontent-website-prod07.ol.epicgames.com/content/api/pages/fortnite-game/mp-item-shop?lang=en';
const HEADERS = (t: string) => ({ Authorization: `bearer ${t}`, 'User-Agent': 'polaris-api', 'X-Epic-Locale': 'en' });
const hex8 = async (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
// The catalog opens with "expiration", which Epic moves on every hour whether the shop changed or not: the fingerprint
// is taken from "storefronts" on, so it only changes when the offers do.
const offersPart = (text: string) => text.slice(Math.max(0, text.indexOf('"storefronts"')));
type Meta = { hash?: string; changed?: number; bytes?: number };
const readMeta = async (env: PcEnv, key: string): Promise<Meta> => { try { return JSON.parse((await env.LIMITS.get(key)) || '{}'); } catch { return {}; } };

// ---- where the shop is kept ----
// The catalog (megabytes) is kept in KV under a name made from its own fingerprint, so a copy cached anywhere is never
// out of date: a new shop is a new name. Which name is current is a single row in D1, which always answers with the
// latest write; KV alone can keep serving the old copy for up to a minute after a change, and that minute is exactly
// when everyone is waiting for the new shop. Without the database (tests, local runs) KV's own record is used.
// Cloudflare's free plan allows about 1,000 KV writes a day, shared with player counts and the sprite calendar: these
// happen only when the shop actually changed (a few times a day), never just to say it looked.
type Ptr = { hash: string; changed: number; bytes: number; kv?: true }; // kv: read from KV's record, the database had none
const KIND = { catalog: { meta: 'shop:meta', body: 'shop:cat:' }, layout: { meta: 'shop:layoutmeta', body: 'shop:lay:' } } as const;
type Kind = keyof typeof KIND;
let tableReady = false;
async function table(db: D1Database) {
  if (!tableReady) {
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS ptr (k TEXT PRIMARY KEY, hash TEXT NOT NULL, changed INTEGER NOT NULL, bytes INTEGER NOT NULL)'),
      db.prepare('CREATE TABLE IF NOT EXISTS watch (at INTEGER NOT NULL, note TEXT NOT NULL)'),
    ]);
    tableReady = true;
  }
}
export async function pointer(env: PcEnv, kind: Kind): Promise<Ptr | null> {
  if (env.SHOP) {
    try { await table(env.SHOP); const r = await env.SHOP.prepare('SELECT hash, changed, bytes FROM ptr WHERE k = ?').bind(kind).first<Ptr>(); if (r) return r; }
    catch (e) { console.log('shop pointer read failed', e instanceof Error ? e.message : e); }
  }
  const m = await readMeta(env, KIND[kind].meta);
  return m.hash ? { hash: m.hash, changed: m.changed || 0, bytes: m.bytes || 0, kv: true } : null;
}
export async function body(env: PcEnv, kind: Kind, hash: string): Promise<string | null> {
  return (await env.LIMITS.get(KIND[kind].body + hash)) || (kind === 'catalog' ? env.LIMITS.get('shop:catalog') : env.LIMITS.get('shop:layout'));
}
async function writePtr(env: PcEnv, kind: Kind, p: Ptr) {
  if (!env.SHOP) return;
  try { await table(env.SHOP); await env.SHOP.prepare('INSERT INTO ptr (k, hash, changed, bytes) VALUES (?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET hash = excluded.hash, changed = excluded.changed, bytes = excluded.bytes').bind(kind, p.hash, p.changed, p.bytes).run(); }
  catch (e) { console.log('shop pointer write failed', e instanceof Error ? e.message : e); }
}
async function keep(env: PcEnv, kind: Kind, text: string, hash: string, now: number): Promise<'same' | 'updated'> {
  const cur = await pointer(env, kind);
  if (cur?.hash === hash) {
    // same shop, but the database had no row yet (it came after the copy): fill it in, and make sure the copy is there
    if (cur.kv && env.SHOP) { if (!(await env.LIMITS.get(KIND[kind].body + hash))) await env.LIMITS.put(KIND[kind].body + hash, text, { expirationTtl: 3 * 86400 }); await writePtr(env, kind, cur); }
    return 'same';
  }
  const p: Ptr = { hash, changed: now, bytes: text.length };
  await env.LIMITS.put(KIND[kind].body + hash, text, { expirationTtl: 3 * 86400 });
  await writePtr(env, kind, p);
  await env.LIMITS.put(KIND[kind].meta, JSON.stringify(p), { expirationTtl: 7 * 86400 });
  return 'updated';
}
async function store(env: PcEnv, text: string, now: number): Promise<'same' | 'updated'> {
  if (text.length < 1000 || !text.includes('"storefronts"')) throw new Error('catalog looks wrong (' + text.length + ' bytes)');
  return keep(env, 'catalog', text, await hex8(new TextEncoder().encode(offersPart(text))), now);
}
async function getCatalog(t: string, ms = 20000): Promise<Response> {
  const r = await fetch(CATALOG, { headers: HEADERS(t), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('catalog ' + r.status);
  return r;
}
export async function refresh(env: PcEnv, now = Date.now(), tok?: string): Promise<'same' | 'updated'> {
  const t = tok || (await token(env)).token;
  const r = await store(env, await (await getCatalog(t)).text(), now);
  const l = await refreshLayout(env, now).catch((e) => { console.log('shop layout failed', e instanceof Error ? e.message : e); return 'same' as const; });
  if (r === 'updated' || l === 'updated' || (await upcomingStale(env, now))) await refreshUpcoming(env, now).catch((e) => console.log('upcoming failed', e instanceof Error ? e.message : e));
  return r;
}
// the coming list is out of date when the catalog or the page changed after it was worked out (the reset watch stores
// the new catalog without working it out again), or when one of its sections' start time has passed
async function upcomingStale(env: PcEnv, now: number): Promise<boolean> {
  const raw = await env.LIMITS.get('shop:upcoming'); if (!raw) return true;
  let up: { at?: string; sections?: Upcoming[] }; try { up = JSON.parse(raw); } catch { return true; }
  if ((up.sections || []).some((s) => s.starts && Date.parse(s.starts) <= now)) return true;
  const [cp, lp] = await Promise.all([pointer(env, 'catalog'), pointer(env, 'layout')]);
  return Math.max(cp?.changed || 0, lp?.changed || 0) > (Date.parse(up.at || '') || 0);
}
// the layout, also written only when it changed (Epic edits it a few times a day, sometimes minutes after the reset)
export async function refreshLayout(env: PcEnv, now = Date.now()): Promise<'same' | 'updated'> {
  const r = await fetch(LAYOUT, { headers: { 'User-Agent': 'polaris-api' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('layout ' + r.status);
  const text = await r.text();
  if (!text.includes('"shopData"')) throw new Error('layout looks wrong');
  return keep(env, 'layout', text, await hex8(new TextEncoder().encode(text)), now);
}

// ---- early shop: sections Epic has put on the shop page that aren't selling yet ----
// The shop page (LAYOUT) gets each section, with its name, art and the time it starts ranking, before the offers go
// on sale: the next day's sections show up there hours before the reset, and collab sections often before they drop.
// A section counts as coming when it has a start time still ahead, or it's on the page for today but none of the
// catalog's offers sell in it yet. Worked out when the catalog or the page changes (every 2-minute check that saw a
// change), written only when the list changes, with when Polaris first saw each section.
//   GET /v1/shop/upcoming -> { at, sections: [{ id, name, starts, firstSeen, subtitle, art: { background, foreground, title, banner, body }, rows }] }
export type Upcoming = { id: string; name: string; starts: string | null; firstSeen: string; subtitle: string | null; art: Record<string, string>; rows: number };
const DYNAMIC = /^(BestSellers|ForYou|TestLimitedTime|LimitedTime|BattlePassCrew)$/i; // personal or always-there rows, never "coming"
const lastReset = (now: number) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
export function upcomingSections(layout: any, live: Set<string>, now: number): Omit<Upcoming, 'firstSeen'>[] {
  const out: Omit<Upcoming, 'firstSeen'>[] = [];
  for (const s of layout?.shopData?.sections || []) {
    const id = String(s?.sectionID || ''); if (!id || DYNAMIC.test(id) || live.has(id)) continue;
    const starts = (s.metadata?.stackRanks || []).filter((r: any) => r?.context === 'battleRoyale').map((r: any) => Date.parse(r.startDate)).filter(Number.isFinite);
    if (!starts.length) continue;
    const ahead = starts.filter((t: number) => t > now).sort((a: number, b: number) => a - b)[0];
    const today = starts.some((t: number) => t >= lastReset(now) && t <= now);
    if (!ahead && !today) continue; // yesterday's section, still listed
    const art: Record<string, string> = {}; let subtitle: string | null = null;
    const bg = s.metadata?.background?.customTexture; if (typeof bg === 'string' && /^https:\/\/cdn\d*\.unrealengine\.com\//.test(bg)) art.background = bg;
    for (const g of s.metadata?.offerGroups || []) {
      for (const tx of g?.metadata?.textureMetadata || []) {
        const key = ({ titleImage: 'title', bodyImage: 'body' } as Record<string, string>)[tx?.key] || tx?.key;
        if (['background', 'foreground', 'title', 'banner', 'body'].includes(key) && !art[key] && typeof tx.value === 'string' && /^https:\/\/cdn\d*\.unrealengine\.com\//.test(tx.value)) art[key] = tx.value;
      }
      for (const tm of g?.metadata?.textMetadata || []) if (!subtitle && tm?.key === 'subtitle' && typeof tm.value === 'string') subtitle = tm.value.slice(0, 80);
    }
    out.push({ id, name: String(s.displayName || '').trim() || id, starts: ahead ? new Date(ahead).toISOString() : null, subtitle, art, rows: (s.metadata?.offerGroups || []).length });
  }
  return out;
}
export async function refreshUpcoming(env: PcEnv, now = Date.now()): Promise<'same' | 'updated'> {
  const [cp, lp] = await Promise.all([pointer(env, 'catalog'), pointer(env, 'layout')]);
  if (!cp || !lp) return 'same';
  const [ct, lt] = await Promise.all([body(env, 'catalog', cp.hash), body(env, 'layout', lp.hash)]);
  if (!ct || !lt) return 'same';
  // the sections the catalog's offers sell in: the part of each LayoutId before the dot (no full parse of the megabytes)
  const live = new Set<string>(); for (const m of ct.matchAll(/"LayoutId"\s*(?::|,\s*"value"\s*:)\s*"([^".]+)/g)) live.add(m[1]);
  const list = upcomingSections(JSON.parse(lt), live, now);
  let prev: { at?: string; sections?: Upcoming[] } = {}; try { prev = JSON.parse((await env.LIMITS.get('shop:upcoming')) || '{}'); } catch { /* none */ }
  const seen = new Map((prev.sections || []).map((s) => [s.id, s.firstSeen]));
  const sections: Upcoming[] = list.map((s) => ({ ...s, firstSeen: seen.get(s.id) || new Date(now).toISOString() }));
  const strip = (a: Upcoming[]) => JSON.stringify(a.map(({ firstSeen, ...s }) => s));
  // the same list is written again only to move its time past the change it was worked out for (once per change)
  if (prev.sections && strip(prev.sections) === strip(sections) && (Date.parse(prev.at || '') || 0) >= Math.max(cp.changed, lp.changed)) return 'same';
  await env.LIMITS.put('shop:upcoming', JSON.stringify({ at: new Date(now).toISOString(), sections }), { expirationTtl: 7 * 86400 });
  return 'updated';
}
export async function upcoming(env: PcEnv): Promise<string | null> { return env.LIMITS.get('shop:upcoming'); }

// ---- the reset: from 00:00 UTC, look every 2 seconds until the new shop is there ----
// The first look is a full read (stored if the shop already changed). After that, a look only compares the download's
// size and a sample of its bytes with the look before, which costs a fraction of a millisecond; the full read and the
// store happen once, when they differ. Cron runs this every minute from 23:59 to 00:04 UTC, each run looking for 95
// seconds: Cloudflare starts runs up to ~40 s late (and now and then skips one), so they still overlap (Workers allow
// 50 requests a run on the free plan: 45 looks fit).
function quickPrint(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf); let h = 2166136261;
  for (let i = 256; i < b.length; i += 61) h = Math.imul(h ^ b[i], 16777619);
  return b.length + ':' + (h >>> 0).toString(16);
}
export async function burst(env: PcEnv, ms = 95_000, every = 2000): Promise<string> {
  const t0 = Date.now(), end = t0 + ms;
  const { token: t } = await token(env);
  let looks = 0, last = '';
  while (Date.now() < end && looks < 45) {
    const at = Date.now(); looks++;
    try {
      const buf = await (await getCatalog(t, 8000)).arrayBuffer();
      const print = quickPrint(buf);
      if (print !== last) {
        const r = await store(env, new TextDecoder().decode(buf), Date.now());
        if (r === 'updated') { await refreshLayout(env).catch(() => {}); return `updated on look ${looks}, ${Math.round((Date.now() - t0) / 1000)} s in`; }
        last = print;
      }
    } catch (e) { console.log('shop burst look failed', e instanceof Error ? e.message : e); }
    await new Promise((res) => setTimeout(res, Math.max(0, every - (Date.now() - at))));
  }
  return `no change in ${looks} looks`;
}

// what each reset watch saw (kept a week), so how fast the new shop was caught can be checked afterwards:
//   GET /v1/shop/status -> { catalog, layout, watch: [{ at, note }] }
export async function logWatch(env: PcEnv, started: number, note: string) {
  if (!env.SHOP) return;
  try { await table(env.SHOP); await env.SHOP.batch([env.SHOP.prepare('INSERT INTO watch (at, note) VALUES (?, ?)').bind(started, note), env.SHOP.prepare('DELETE FROM watch WHERE at < ?').bind(Date.now() - 7 * 86400e3)]); }
  catch (e) { console.log('shop watch log failed', e instanceof Error ? e.message : e); }
}
export async function status(env: PcEnv) {
  const [catalogPtr, layoutPtr] = await Promise.all([pointer(env, 'catalog'), pointer(env, 'layout')]);
  let watch: { at: number; note: string }[] = [];
  if (env.SHOP) { try { await table(env.SHOP); watch = (await env.SHOP.prepare('SELECT at, note FROM watch ORDER BY at DESC LIMIT 20').all<{ at: number; note: string }>()).results; } catch { /* none */ } }
  const iso = (t?: number) => (t ? new Date(t).toISOString() : null);
  return { catalog: catalogPtr && { changed: iso(catalogPtr.changed), bytes: catalogPtr.bytes }, layout: layoutPtr && { changed: iso(layoutPtr.changed), bytes: layoutPtr.bytes }, watch: watch.map((w) => ({ at: iso(w.at), note: w.note })) };
}
