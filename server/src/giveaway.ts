// Giveaways, run from the Polaris app. What is stored, and for how long, is in PRIVACY.md (Giveaways):
//   - an entry is keyed by a one-way hash of the Epic account ID (one entry per account); the ID itself is never kept
//   - the contact (an X handle, Instagram handle or email) is stored encrypted with a key only this server has
//   - when the prize is delivered every entry is deleted and only the number of entries is kept; a winner who can't be
//     reached within 14 days is deleted, then the prize is drawn again or the giveaway ends, as its rule says
//
// Public:  GET  /v1/giveaway                                   -> { giveaway | null }
//          POST /v1/giveaway/enter  { install, code, giveaway, contact: { type, value }, age: true } -> { ok, entries }
//          POST /v1/giveaway/leave  { install, code, giveaway }                                     -> { ok }
//          (entering and leaving are for the app only: a browser request is refused)
// Admin:   GET  /v1/admin/giveaway, POST /v1/admin/giveaway/{start|close|draw|delivered|unreachable|cancel}
//          with Authorization: Bearer <GIVEAWAY_ADMIN_KEY>
import type { Facts } from './epic.ts';
import { EpicCheckError } from './epic.ts';
import { judgeAccount, judgeLinks, cooldown } from './trust.ts';

const DAY = 86400_000;
export const CLAIM_DAYS = 14;

export type ContactType = 'x' | 'instagram' | 'email';
export type PrizeType = 'vbucks_code' | 'epic_giftcard' | 'item_gift' | 'other';
const PRIZE_TYPES = new Set(['vbucks_code', 'epic_giftcard', 'item_gift', 'other']);
export type Giveaway = {
  id: string;
  title: string;          // "Win the Snow Day emote"
  prize: string;          // what the winner gets, in one line
  image: string;          // a picture of the prize (https)
  value: string;          // approximate value, e.g. "1,000 V-Bucks (about $9)"
  prizeType: PrizeType;   // how the prize is given (a code sent privately is the quickest and works for most)
  delivery: string;       // what the winner is told about getting it, e.g. "The code is sent to you privately within 3 days."
  regions: string;        // who can enter, e.g. "Worldwide" or "United States" (a V-Bucks card only works where it's sold)
  startsAt: string;       // entries open (now, or a set time)
  endsAt: string;
  rule: 'reroll' | 'cancel'; // a winner who can't be reached in 14 days: draw again, or end with no winner
  status: 'open' | 'closed' | 'drawn' | 'delivered' | 'ended';
  entries?: number;       // kept after the entries are deleted
  draws?: number;         // how many times a winner was drawn
  winner?: { key: string; drawnAt: string } | null;
  endedAt?: string;
};
export type Deps = {
  kv: KVNamespace;
  secret: string;                         // SIGNING_SECRET: hashes the account, and the contact key comes from it
  adminKey?: string;                      // GIVEAWAY_ADMIN_KEY
  checkAccount: (code: string) => Promise<Facts>;
  hash: (salt: string, value: string) => Promise<string>;
  now?: () => number;
};

type Json = Record<string, unknown>;
export type Reply = { status: number; body: Json };
const ok = (body: Json = {}, status = 200): Reply => ({ status, body: { ok: true, ...body } });
const fail = (status: number, error: string, extra: Json = {}): Reply => ({ status, body: { error, ...extra } });

// ---- contacts: checked, tidied, encrypted
const HANDLE = { x: /^[A-Za-z0-9_]{1,15}$/, instagram: /^(?!.*\.\.)(?!\.)[A-Za-z0-9._]{1,30}(?<!\.)$/ };
const EMAIL = /^[^\s@<>()",;:\\]{1,64}@(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
export function cleanContact(c: unknown): { type: ContactType; value: string } | null {
  if (!c || typeof c !== 'object') return null;
  const { type, value } = c as { type?: unknown; value?: unknown };
  if (typeof value !== 'string' || value.length > 254) return null;
  const v = value.trim();
  if (type === 'x' || type === 'instagram') { const h = v.replace(/^@/, ''); return HANDLE[type].test(h) ? { type, value: '@' + h } : null; }
  if (type === 'email') { const e = v.toLowerCase(); return EMAIL.test(e) ? { type, value: e } : null; }
  return null;
}
// "@ab***yz", "jo***@gmail.com": what the app shows back, so a typo is easy to spot without showing the whole thing
export function maskContact(c: { type: ContactType; value: string }): string {
  if (c.type === 'email') { const [u, d] = c.value.split('@'); return (u.length <= 2 ? u[0] + '*' : u.slice(0, 2) + '***') + '@' + d; }
  const h = c.value.slice(1); return '@' + (h.length <= 3 ? h[0] + '**' : h.slice(0, 2) + '***' + h.slice(-1));
}
async function contactKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('polaris-giveaway'), info: new TextEncoder().encode('contact-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function seal(secret: string, data: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await contactKey(secret), new TextEncoder().encode(JSON.stringify(data))));
  return b64(iv) + '.' + b64(ct);
}
export async function open<T>(secret: string, sealed: string): Promise<T> {
  const [iv, ct] = sealed.split('.');
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await contactKey(secret), unb64(ct))));
}

// ---- storage
const CUR = 'gw:current';
const entryPrefix = (id: string) => `gw:e:${id}:`;
async function current(kv: KVNamespace): Promise<Giveaway | null> { try { return JSON.parse((await kv.get(CUR)) || 'null'); } catch { return null; } }
const saveGw = (kv: KVNamespace, g: Giveaway) => kv.put(CUR, JSON.stringify(g));
async function entryKeys(kv: KVNamespace, id: string): Promise<string[]> {
  const keys: string[] = []; let cursor: string | undefined;
  do { const r = await kv.list({ prefix: entryPrefix(id), cursor }); keys.push(...r.keys.map((k) => k.name)); cursor = r.list_complete ? undefined : r.cursor; } while (cursor);
  return keys;
}
async function deleteAll(kv: KVNamespace, id: string): Promise<number> {
  const keys = await entryKeys(kv, id);
  for (let i = 0; i < keys.length; i += 50) await Promise.all(keys.slice(i, i + 50).map((k) => kv.delete(k)));
  return keys.length;
}
// unbiased pick: rejection sampling over 32-bit random numbers
export function pick(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n, u = new Uint32Array(1);
  do crypto.getRandomValues(u); while (u[0] >= limit);
  return u[0] % n;
}
// a count for the app, refreshed at most every 5 minutes so entering stays cheap
async function entryCount(kv: KVNamespace, g: Giveaway, now: number): Promise<number> {
  if (g.entries != null && g.status !== 'open' && g.status !== 'closed') return g.entries;
  try { const c = JSON.parse((await kv.get(`gw:count:${g.id}`)) || 'null'); if (c && now - c.at < 300_000) return c.n; } catch { /* count again */ }
  const n = (await entryKeys(kv, g.id)).length;
  await kv.put(`gw:count:${g.id}`, JSON.stringify({ n, at: now }), { expirationTtl: 3600 });
  return n;
}
const publicView = (g: Giveaway, entries: number) => ({ id: g.id, title: g.title, prize: g.prize, image: g.image, value: g.value, prizeType: g.prizeType || 'other', delivery: g.delivery || '', regions: g.regions || 'Worldwide', startsAt: g.startsAt, endsAt: g.endsAt, rule: g.rule, status: g.status, entries, claimDays: CLAIM_DAYS, drawnAt: g.winner?.drawnAt || null, endedAt: g.endedAt || null });

// ---- public
export async function status(d: Deps): Promise<Reply> {
  const now = (d.now || Date.now)();
  const g = await current(d.kv);
  if (!g) return ok({ giveaway: null });
  return ok({ giveaway: publicView(g, await entryCount(d.kv, g, now)) });
}

const INSTALL = /^[a-f0-9-]{16,64}$/i, CODE = /^[a-f0-9]{32}$/i;
async function provenAccount(d: Deps, body: Json, netH: string): Promise<{ account: string; installH: string } | Reply> {
  if (typeof body.install !== 'string' || !INSTALL.test(body.install)) return fail(400, 'bad_install');
  if (typeof body.code !== 'string' || !CODE.test(body.code)) return fail(400, 'bad_code');
  const installH = await d.hash(d.secret, 'install:' + body.install);
  let facts: Facts;
  try { facts = await d.checkAccount(body.code); }
  catch (e) { return e instanceof EpicCheckError && e.code === 'bad_code' ? fail(400, 'bad_code') : fail(503, 'epic_down'); }
  // the same "is this a real, established player" check as Ask; nothing from the account is kept
  let v = judgeAccount(facts, (d.now || Date.now)());
  const accountH = await d.hash(d.secret, 'account:' + facts.accountId);
  if (v.ok) v = await judgeLinks(d.kv, { account: accountH, install: installH, net: netH, now: (d.now || Date.now)() });
  if (!v.ok) { if (v.why !== 'cooldown') await cooldown(d.kv, installH); return fail(403, 'not_eligible', { why: v.why }); }
  return { account: await d.hash(d.secret, 'gw-account:' + facts.accountId), installH };
}

export async function enter(d: Deps, body: Json, netH: string): Promise<Reply> {
  const now = (d.now || Date.now)();
  const g = await current(d.kv);
  if (!g) return fail(404, 'no_giveaway');
  if (body.giveaway !== g.id) return fail(409, 'giveaway_changed');
  if (g.status !== 'open' || now >= Date.parse(g.endsAt)) return fail(410, 'giveaway_closed');
  if (now < Date.parse(g.startsAt)) return fail(425, 'not_started', { startsAt: g.startsAt });
  if (body.age !== true) return fail(400, 'age_required');
  const contact = cleanContact(body.contact);
  if (!contact) return fail(400, 'bad_contact');
  const who = await provenAccount(d, body, netH);
  if ('status' in who) return who;
  const key = entryPrefix(g.id) + who.account;
  if (await d.kv.get(key)) return fail(409, 'already_entered');
  await d.kv.put(key, await seal(d.secret, { ...contact, at: new Date(now).toISOString() }), { expirationTtl: 120 * 86400 });
  return ok({ entered: true, contact: maskContact(contact), entries: await entryCount(d.kv, g, now) });
}

export async function leave(d: Deps, body: Json, netH: string): Promise<Reply> {
  const g = await current(d.kv);
  if (!g) return fail(404, 'no_giveaway');
  if (body.giveaway !== g.id) return fail(409, 'giveaway_changed');
  if (g.status === 'drawn' || g.status === 'delivered' || g.status === 'ended') return fail(410, 'giveaway_closed');
  const who = await provenAccount(d, body, netH);
  if ('status' in who) return who;
  const key = entryPrefix(g.id) + who.account;
  if (!(await d.kv.get(key))) return fail(404, 'not_entered');
  await d.kv.delete(key);
  return ok({ left: true });
}

// ---- admin
const enc = new TextEncoder();
async function same(a: string, b: string): Promise<boolean> {
  // compares digests, so the time taken says nothing about the key
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const p = new Uint8Array(x), q = new Uint8Array(y); let diff = 0; for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i]; return diff === 0;
}
export async function isAdmin(d: Deps, auth: string | null): Promise<boolean> {
  if (!d.adminKey || d.adminKey.length < 24 || !auth?.startsWith('Bearer ')) return false;
  return same(auth.slice(7), d.adminKey);
}
const CLEAN = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '');

async function drawWinner(d: Deps, g: Giveaway, now: number): Promise<Reply> {
  const keys = await entryKeys(d.kv, g.id);
  if (!keys.length) { g.status = 'ended'; g.entries = g.entries ?? 0; g.winner = null; g.endedAt = new Date(now).toISOString(); await saveGw(d.kv, g); return ok({ giveaway: g, winner: null, note: 'no_entries' }); }
  const key = keys[pick(keys.length)];
  const sealed = await d.kv.get(key);
  const contact = sealed ? await open<{ type: ContactType; value: string }>(d.secret, sealed) : null;
  g.status = 'drawn'; g.winner = { key, drawnAt: new Date(now).toISOString() }; g.draws = (g.draws || 0) + 1; g.entries = Math.max(g.entries || 0, keys.length);
  await saveGw(d.kv, g);
  return ok({ giveaway: g, winner: contact ? { type: contact.type, value: contact.value, deadline: new Date(now + CLAIM_DAYS * DAY).toISOString() } : null });
}

export async function admin(d: Deps, action: string, body: Json): Promise<Reply> {
  const now = (d.now || Date.now)();
  let g = await current(d.kv);
  if (action === 'state') {
    if (!g) return ok({ giveaway: null });
    const entries = g.status === 'open' || g.status === 'closed' || g.status === 'drawn' ? (await entryKeys(d.kv, g.id)).length : g.entries ?? 0;
    let winner = null;
    if (g.status === 'drawn' && g.winner) { const s = await d.kv.get(g.winner.key); if (s) { const c = await open<{ type: ContactType; value: string }>(d.secret, s); winner = { type: c.type, value: c.value, deadline: new Date(Date.parse(g.winner.drawnAt) + CLAIM_DAYS * DAY).toISOString() }; } }
    return ok({ giveaway: { ...g, winner: g.winner ? { drawnAt: g.winner.drawnAt } : null }, entries, winner });
  }
  if (action === 'start') {
    if (g && (g.status === 'open' || g.status === 'closed' || g.status === 'drawn')) return fail(409, 'giveaway_running');
    const f = details(body, now);
    if ('status' in f) return f;
    const startsAt = body.startsAt ? Date.parse(String(body.startsAt)) : now;
    if (!(startsAt >= now - 60_000) || startsAt > now + 30 * DAY) return fail(400, 'bad_start');
    if (!(Date.parse(f.endsAt) > Math.max(now, startsAt) + 3600_000)) return fail(400, 'bad_end');
    const rule = body.rule === 'cancel' ? 'cancel' : 'reroll';
    g = { id: crypto.randomUUID().slice(0, 8), ...f, startsAt: new Date(Math.max(now, startsAt)).toISOString(), rule, status: 'open', entries: 0, draws: 0, winner: null };
    await saveGw(d.kv, g);
    return ok({ giveaway: g });
  }
  if (!g) return fail(404, 'no_giveaway');
  // fixing a typo or moving the end while it runs; the rule and the start stay as announced
  if (action === 'update') {
    if (g.status !== 'open' && g.status !== 'closed') return fail(409, 'not_running');
    const f = details({ ...g, ...body }, now);
    if ('status' in f) return f;
    if (g.status === 'open' && !(Date.parse(f.endsAt) > Math.max(now, Date.parse(g.startsAt)) + 600_000)) return fail(400, 'bad_end');
    g = { ...g, ...f, endsAt: g.status === 'closed' ? g.endsAt : f.endsAt };
    await saveGw(d.kv, g); return ok({ giveaway: g });
  }
  if (action === 'close') { if (g.status !== 'open') return fail(409, 'not_open'); g.status = 'closed'; g.entries = (await entryKeys(d.kv, g.id)).length; await saveGw(d.kv, g); return ok({ giveaway: g }); }
  if (action === 'draw') {
    if (g.status === 'open') { g.status = 'closed'; }
    if (g.status !== 'closed') return fail(409, 'not_closed');
    return drawWinner(d, g, now);
  }
  if (action === 'delivered') {
    if (g.status !== 'drawn') return fail(409, 'no_winner');
    const n = await deleteAll(d.kv, g.id);
    g.entries = Math.max(g.entries || 0, n); g.status = 'delivered'; g.winner = null; g.endedAt = new Date(now).toISOString();
    await saveGw(d.kv, g); await d.kv.delete(`gw:count:${g.id}`);
    return ok({ giveaway: g, deleted: n });
  }
  if (action === 'unreachable') return unreachable(d, g, now);
  if (action === 'cancel') {
    const n = await deleteAll(d.kv, g.id);
    g.entries = Math.max(g.entries || 0, n); g.status = 'ended'; g.winner = null; g.endedAt = new Date(now).toISOString();
    await saveGw(d.kv, g); await d.kv.delete(`gw:count:${g.id}`);
    return ok({ giveaway: g, deleted: n });
  }
  return fail(404, 'not_found');
}

// the fields of a giveaway, checked and tidied
function details(body: Json, now: number): Pick<Giveaway, 'title' | 'prize' | 'image' | 'value' | 'prizeType' | 'delivery' | 'regions' | 'endsAt'> | Reply {
  const title = CLEAN(body.title, 80), prize = CLEAN(body.prize, 140), value = CLEAN(body.value, 60), image = CLEAN(body.image, 500);
  const delivery = CLEAN(body.delivery, 200), regions = CLEAN(body.regions, 80) || 'Worldwide';
  const prizeType = (PRIZE_TYPES.has(String(body.prizeType)) ? body.prizeType : 'other') as PrizeType;
  const endsAt = Date.parse(String(body.endsAt || ''));
  if (!title || !prize || !value || !delivery) return fail(400, 'missing_fields');
  if (image && !/^https:\/\//.test(image)) return fail(400, 'bad_image');
  if (!(endsAt > now) || endsAt > now + 90 * DAY) return fail(400, 'bad_end');
  return { title, prize, image, value, prizeType, delivery, regions, endsAt: new Date(endsAt).toISOString() };
}

// the winner didn't answer: their entry goes; then draw again or end, as the giveaway's rule says
async function unreachable(d: Deps, g: Giveaway, now: number): Promise<Reply> {
  if (g.status !== 'drawn' || !g.winner) return fail(409, 'no_winner');
  await d.kv.delete(g.winner.key);
  g.winner = null;
  if (g.rule === 'reroll') { g.status = 'closed'; return drawWinner(d, g, now); }
  const n = await deleteAll(d.kv, g.id);
  g.entries = Math.max(g.entries || 0, n + 1); g.status = 'ended'; g.endedAt = new Date(now).toISOString();
  await saveGw(d.kv, g); await d.kv.delete(`gw:count:${g.id}`);
  return ok({ giveaway: g, winner: null });
}

// every hour: entries close at the end time, and a winner not reached within 14 days is handled by the rule
export async function tick(d: Deps): Promise<string> {
  const now = (d.now || Date.now)();
  const g = await current(d.kv);
  if (!g) return 'none';
  if (g.status === 'open' && now >= Date.parse(g.endsAt)) { g.status = 'closed'; g.entries = (await entryKeys(d.kv, g.id)).length; await saveGw(d.kv, g); return 'closed'; }
  if (g.status === 'drawn' && g.winner && now - Date.parse(g.winner.drawnAt) >= CLAIM_DAYS * DAY) { await unreachable(d, g, now); return 'unclaimed'; }
  return 'nothing';
}
