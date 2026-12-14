// Giveaways: one entry per account, nothing about the account stored, the contact encrypted, everything deleted on time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as gw from '../src/giveaway.ts';
import { hash } from '../src/limits.ts';
import { EpicCheckError, type Facts } from '../src/epic.ts';
import { giveawayRoute } from '../src/index.ts';

class KV {
  m = new Map<string, string>();
  async get(k: string) { return this.m.get(k) ?? null; }
  async put(k: string, v: string) { this.m.set(k, v); }
  async delete(k: string) { this.m.delete(k); }
  async list({ prefix = '' }: { prefix?: string; cursor?: string }) { return { keys: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true, cursor: '' }; }
}
const DAY = 86400_000;
const T0 = Date.parse('2026-12-14T12:00:00Z');
const facts = (id: string, o: Partial<Facts> = {}): Facts => ({ accountId: id, emailVerified: true, twoFactor: true, profileCreated: '2020-01-01T00:00:00Z', accountLevel: 500, seasonsPlayed: 20, lifetimeWins: 50, outfits: 300, items: 2000, ...o });
const SECRET = 'test-secret-abcdefghijklmnopqrstuvwxyz';
const ADMIN = 'admin-key-0123456789abcdefghij';
function deps(o: { now?: number; accounts?: Record<string, Facts> } = {}) {
  const kv = new KV();
  let now = o.now ?? T0;
  const accounts = o.accounts ?? {};
  const d: gw.Deps & { kv: KV; setNow: (t: number) => void } = {
    kv: kv as unknown as KVNamespace & KV, secret: SECRET, adminKey: ADMIN, hash, now: () => now, setNow: (t: number) => { now = t; },
    checkAccount: async (code: string) => { const f = accounts[code]; if (!f) throw new EpicCheckError('bad_code'); return f; },
  } as never;
  return d;
}
const code = (n: number) => n.toString(16).padStart(32, '0');
const install = (n: number) => '1234567890abcdef' + String(n).padStart(4, '0');
const start = (d: gw.Deps, rule = 'reroll', extra = {}) => gw.admin(d, 'start', { title: 'Win 1,000 V-Bucks', prize: 'A 1,000 V-Bucks code', value: 'About $9', prizeType: 'vbucks_code', delivery: 'The code is sent to you privately within 3 days.', regions: 'Worldwide', endsAt: new Date(T0 + 3 * DAY).toISOString(), rule, ...extra });
const entry = (gid: string, n: number, contact = { type: 'x', value: '@player' + n }) => ({ install: install(n), code: code(n), giveaway: gid, contact, age: true });

test('contacts: handles and emails are checked and tidied; bad ones refused', () => {
  assert.deepEqual(gw.cleanContact({ type: 'x', value: ' @Polaris_FN ' }), { type: 'x', value: '@Polaris_FN' });
  assert.deepEqual(gw.cleanContact({ type: 'instagram', value: 'polaris.fn' }), { type: 'instagram', value: '@polaris.fn' });
  assert.deepEqual(gw.cleanContact({ type: 'email', value: ' Me@Example.COM ' }), { type: 'email', value: 'me@example.com' });
  for (const bad of [{ type: 'x', value: 'has space' }, { type: 'x', value: '@waytoolonghandle123' }, { type: 'instagram', value: '.dot' }, { type: 'instagram', value: 'a..b' }, { type: 'email', value: 'nope' }, { type: 'email', value: 'a@b' }, { type: 'phone', value: '123' }, null, 'x'])
    assert.equal(gw.cleanContact(bad), null, JSON.stringify(bad));
  assert.equal(gw.maskContact({ type: 'x', value: '@polarisfn' }), '@po***n');
  assert.equal(gw.maskContact({ type: 'email', value: 'someone@gmail.com' }), 'so***@gmail.com');
});

test('one entry per account; nothing about the account is stored; the contact is encrypted', async () => {
  const d = deps({ accounts: { [code(1)]: facts('acc-1'), [code(2)]: facts('acc-2') } });
  const g = (await start(d)).body.giveaway as gw.Giveaway;
  const r1 = await gw.enter(d, entry(g.id, 1), 'net');
  assert.equal(r1.status, 200); assert.equal(r1.body.contact, '@pl***1');
  const again = await gw.enter(d, entry(g.id, 1, { type: 'email', value: 'other@mail.com' }), 'net');
  assert.equal(again.status, 409); assert.equal(again.body.error, 'already_entered');
  assert.equal((await gw.enter(d, entry(g.id, 2), 'net')).status, 200);
  const stored = [...(d.kv as unknown as KV).m.entries()].filter(([k]) => k.startsWith('gw:e:'));
  assert.equal(stored.length, 2);
  const all = JSON.stringify([...(d.kv as unknown as KV).m.entries()]);
  assert.ok(!all.includes('acc-1') && !all.includes('acc-2'), 'account IDs never stored');
  assert.ok(!all.includes('player1') && !all.includes('player2'), 'contacts never stored in the clear');
  assert.deepEqual(await gw.open(SECRET, stored[0][1]).then((c: any) => c.value), '@player1');
});

test('refusals have clear codes', async () => {
  const d = deps({ accounts: { [code(1)]: facts('acc-1'), [code(3)]: facts('new', { profileCreated: new Date(T0 - 5 * DAY).toISOString() }) } });
  assert.equal((await gw.enter(d, entry('x', 1), 'net')).body.error, 'no_giveaway');
  const g = (await start(d)).body.giveaway as gw.Giveaway;
  assert.equal((await gw.enter(d, entry('old-id', 1), 'net')).body.error, 'giveaway_changed');
  assert.equal((await gw.enter(d, { ...entry(g.id, 1), age: false }, 'net')).body.error, 'age_required');
  assert.equal((await gw.enter(d, entry(g.id, 1, { type: 'x', value: 'bad handle!' }), 'net')).body.error, 'bad_contact');
  assert.equal((await gw.enter(d, { ...entry(g.id, 1), code: 'nope' }, 'net')).body.error, 'bad_code');
  const young = await gw.enter(d, entry(g.id, 3), 'net');
  assert.equal(young.status, 403); assert.equal(young.body.error, 'not_eligible'); assert.equal(young.body.why, 'new_account');
  d.setNow(T0 + 4 * DAY);
  assert.equal((await gw.enter(d, entry(g.id, 1), 'net')).body.error, 'giveaway_closed');
});

test('leaving removes the entry, only for that account', async () => {
  const d = deps({ accounts: { [code(1)]: facts('acc-1') } });
  const g = (await start(d)).body.giveaway as gw.Giveaway;
  await gw.enter(d, entry(g.id, 1), 'net');
  assert.equal((await gw.leave(d, entry(g.id, 1), 'net')).status, 200);
  assert.equal((await gw.leave(d, entry(g.id, 1), 'net')).body.error, 'not_entered');
});

test('draw, deliver: every entry deleted, only the count kept', async () => {
  const accounts: Record<string, Facts> = {}; for (let i = 1; i <= 5; i++) accounts[code(i)] = facts('acc-' + i);
  const d = deps({ accounts });
  const g = (await start(d)).body.giveaway as gw.Giveaway;
  // different PCs and networks, as real players
  for (let i = 1; i <= 5; i++) assert.equal((await gw.enter(d, entry(g.id, i), 'net' + i)).status, 200);
  const drawn = await gw.admin(d, 'draw', {});
  assert.equal(drawn.status, 200); assert.match((drawn.body.winner as any).value, /^@player[1-5]$/);
  const state = await gw.admin(d, 'state', {});
  assert.equal((state.body.winner as any).value, (drawn.body.winner as any).value);
  const done = await gw.admin(d, 'delivered', {});
  assert.equal(done.body.deleted, 5);
  assert.equal([...(d.kv as unknown as KV).m.keys()].filter((k) => k.startsWith('gw:e:')).length, 0);
  const pub = await gw.status(d);
  assert.equal((pub.body.giveaway as any).entries, 5); assert.equal((pub.body.giveaway as any).status, 'delivered');
  assert.equal((await start(d)).status, 200, 'a new one can start after');
});

test('unreached winner: reroll draws someone else; cancel deletes everything', async () => {
  for (const rule of ['reroll', 'cancel']) {
    const accounts: Record<string, Facts> = {}; for (let i = 1; i <= 3; i++) accounts[code(i)] = facts('acc-' + i);
    const d = deps({ accounts });
    const g = (await start(d, rule)).body.giveaway as gw.Giveaway;
    for (let i = 1; i <= 3; i++) await gw.enter(d, entry(g.id, i), 'n' + i);
    d.setNow(T0 + 3 * DAY + 1000);
    assert.equal(await gw.tick(d), 'closed');
    const first = (await gw.admin(d, 'draw', {})).body.winner as any;
    d.setNow(T0 + 3 * DAY + 15 * DAY);
    assert.equal(await gw.tick(d), 'unclaimed');
    const left = [...(d.kv as unknown as KV).m.keys()].filter((k) => k.startsWith('gw:e:')).length;
    const st = await gw.admin(d, 'state', {});
    if (rule === 'reroll') { assert.equal(left, 2); assert.equal((st.body.giveaway as any).status, 'drawn'); assert.notEqual((st.body.winner as any).value, first.value); }
    else { assert.equal(left, 0); assert.equal((st.body.giveaway as any).status, 'ended'); assert.equal((await gw.status(d)).body.giveaway && ((await gw.status(d)).body.giveaway as any).entries, 3); }
  }
});

test('fair draw: every index comes up', () => {
  const seen = new Set<number>(); for (let i = 0; i < 2000; i++) seen.add(gw.pick(7));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4, 5, 6]);
});

test('route: browsers can\'t enter, admin needs the key, rate limits apply', async () => {
  const kv = new KV();
  let allowed = true;
  const env: any = { LIMITS: kv, SIGNING_SECRET: SECRET, GIVEAWAY_ADMIN_KEY: ADMIN, ALLOWED_ORIGINS: 'https://studio.polaris.fm', RL_AUTH: { limit: async () => ({ success: true }) }, RL_GIVEAWAY: { limit: async () => ({ success: allowed }) } };
  const call = (path: string, init: RequestInit = {}) => giveawayRoute(new Request('https://api.polaris.fm' + path, init), env, new URL('https://api.polaris.fm' + path), {});
  assert.equal((await call('/v1/giveaway/enter', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' })).status, 403);
  allowed = false;
  assert.equal((await call('/v1/giveaway/enter', { method: 'POST', body: '{}' })).status, 429);
  allowed = true;
  assert.equal((await call('/v1/admin/giveaway')).status, 401);
  assert.equal((await call('/v1/admin/giveaway', { headers: { Authorization: 'Bearer wrong-key-wrong-key-wrong-key' } })).status, 401);
  const ok = await call('/v1/admin/giveaway', { headers: { Authorization: 'Bearer ' + ADMIN } });
  assert.equal(ok.status, 200);
  assert.equal((await call('/v1/giveaway')).status, 200);
  env.GIVEAWAY_ADMIN_KEY = undefined;
  assert.equal((await call('/v1/admin/giveaway', { headers: { Authorization: 'Bearer ' + ADMIN } })).status, 404, 'no key set: admin is off');
});

test('scheduled start, edits while running, and the prize details are public', async () => {
  const d = deps({ accounts: { [code(1)]: facts('acc-1') } });
  const later = await start(d, 'reroll', { startsAt: new Date(T0 + DAY).toISOString(), endsAt: new Date(T0 + 4 * DAY).toISOString() });
  assert.equal(later.status, 200);
  const g = later.body.giveaway as gw.Giveaway;
  const early = await gw.enter(d, entry(g.id, 1), 'net');
  assert.equal(early.status, 425); assert.equal(early.body.error, 'not_started');
  const pub = (await gw.status(d)).body.giveaway as any;
  assert.equal(pub.prizeType, 'vbucks_code'); assert.equal(pub.regions, 'Worldwide'); assert.match(pub.delivery, /privately/);
  const fixed = await gw.admin(d, 'update', { title: 'Win 1,000 V-Bucks!', regions: 'United States' });
  assert.equal(fixed.status, 200); assert.equal((fixed.body.giveaway as any).regions, 'United States');
  assert.equal((await gw.admin(d, 'update', { title: '' })).body.error, 'missing_fields');
  assert.equal((await gw.admin(d, 'update', { image: 'http://insecure' })).body.error, 'bad_image');
  d.setNow(T0 + DAY + 1000);
  assert.equal((await gw.enter(d, entry(g.id, 1), 'net')).status, 200);
  assert.equal((await start(d)).body.error, 'giveaway_running');
});
