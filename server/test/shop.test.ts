// Offline: the Item Shop reader (shop.ts) with Epic's catalog and the layout page stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shop from '../src/shop.ts';

class FakeKV { m = new Map<string, string>(); writes = 0; async get(k: string) { return this.m.get(k) ?? null; } async put(k: string, v: string) { this.writes++; this.m.set(k, v); } async delete(k: string) { this.m.delete(k); } }
const pad = 'x'.repeat(2000);
const cat = (exp: string, offers: string) => JSON.stringify({ refreshIntervalHrs: 1, expiration: exp, storefronts: [{ name: 'BRWeeklyStorefront', catalogEntries: [{ offerId: offers, devName: pad }] }] });
const LAYOUT = JSON.stringify({ shopData: { sections: [] } });
function env() {
  const kv = new FakeKV();
  kv.m.set('pc:tok', JSON.stringify({ token: 't', accountId: 'a', exp: Date.now() + 3600e3 }));
  return { kv, env: { LIMITS: kv as any, EPIC_BOT: '{}' } };
}
// fetch answers: the catalog from the list in turn (the last one repeats), the layout page always the same
function stub(bodies: string[]) {
  let i = 0; const seen: string[] = [];
  globalThis.fetch = (async (url: string) => {
    seen.push(String(url));
    if (String(url).includes('mp-item-shop')) return new Response(LAYOUT);
    return new Response(bodies[Math.min(i++, bodies.length - 1)]);
  }) as any;
  return seen;
}

test('the hourly "expiration" alone is not a new shop; new offers are, and are kept under their own name', async () => {
  const { kv, env: e } = env();
  stub([cat('2026-12-18T01:00:00Z', 'a')]);
  assert.equal(await shop.refresh(e as any, 1000), 'updated');
  const first = await shop.pointer(e as any, 'catalog');
  stub([cat('2026-12-18T02:00:00Z', 'a')]);
  assert.equal(await shop.refresh(e as any, 2000), 'same');
  stub([cat('2026-12-18T02:00:00Z', 'b')]);
  assert.equal(await shop.refresh(e as any, 3000), 'updated');
  const p = await shop.pointer(e as any, 'catalog');
  assert.notEqual(p!.hash, first!.hash);
  assert.equal(p!.changed, 3000);
  assert.match((await shop.body(e as any, 'catalog', p!.hash))!, /"offerId":"b"/);
  assert.ok(kv.m.has('shop:cat:' + first!.hash), 'the old copy stays readable under its own name');
});

test('the reset watch stores the new shop on the first look that differs, then stops', async () => {
  const { env: e } = env();
  stub([cat('2026-12-18T00:00:00Z', 'yesterday')]);
  await shop.refresh(e as any, 1000);
  const seen = stub([cat('2026-12-18T00:00:00Z', 'yesterday'), cat('2026-12-18T00:00:00Z', 'yesterday'), cat('2026-12-18T01:00:00Z', 'today')]);
  const r = await shop.burst(e as any, 5000, 1);
  assert.match(r, /^updated on look 3/);
  assert.match((await shop.body(e as any, 'catalog', (await shop.pointer(e as any, 'catalog'))!.hash))!, /today/);
  assert.equal(seen.filter((u) => u.includes('catalog')).length, 3, 'no more looks after the change');
});

test('the reset watch gives up quietly after its time', async () => {
  const { env: e } = env();
  stub([cat('2026-12-18T00:00:00Z', 'same')]);
  await shop.refresh(e as any, 1000);
  stub([cat('2026-12-18T00:00:00Z', 'same')]);
  assert.match(await shop.burst(e as any, 30, 5), /^no change in \d+ looks$/);
});

test('early shop: sections starting later, or on today\'s page but not selling yet; never yesterday\'s or live ones', () => {
  const now = Date.parse('2026-12-18T20:00:00Z');
  const sec = (id: string, starts: string[], extra: any = {}) => ({ sectionID: id, displayName: id.toUpperCase(), metadata: { stackRanks: starts.map((s) => ({ context: 'battleRoyale', startDate: s, stackRankValue: 1 })), offerGroups: [{ metadata: { textureMetadata: [{ key: 'foreground', value: 'https://cdn2.unrealengine.com/x.png' }, { key: 'titleImage', value: 'https://evil.example/x.png' }], textMetadata: [{ key: 'subtitle', value: '7 Item Bundle' }] } }], ...extra } });
  const layout = { shopData: { sections: [
    sec('tomorrow', ['2026-12-19T00:00:00Z']),
    sec('collab', ['2026-12-18T00:00:00Z']),
    sec('live', ['2026-12-18T00:00:00Z']),
    sec('yesterday', ['2026-12-17T00:00:00Z']),
    sec('ForYou', ['2026-12-19T00:00:00Z']),
  ] } };
  const u = shop.upcomingSections(layout, new Set(['live']), now);
  assert.deepEqual(u.map((s) => s.id), ['tomorrow', 'collab']);
  assert.equal(u[0].starts, '2026-12-19T00:00:00.000Z');
  assert.equal(u[1].starts, null);
  assert.deepEqual(u[0].art, { foreground: 'https://cdn2.unrealengine.com/x.png' }, 'art only from Epic\'s CDN');
  assert.equal(u[0].subtitle, '7 Item Bundle');
});

test('early shop: worked out from the stored copies, first-seen kept, written only on change', async () => {
  const { kv, env: e } = env();
  const layout = { shopData: { sections: [{ sectionID: 'NEW', displayName: 'New', metadata: { stackRanks: [{ context: 'battleRoyale', startDate: '2099-01-01T00:00:00Z' }] } }, { sectionID: 'LIVE', displayName: 'Live', metadata: { stackRanks: [{ context: 'battleRoyale', startDate: '2000-01-01T00:00:00Z' }] } }] } };
  globalThis.fetch = (async (url: string) => new Response(String(url).includes('mp-item-shop') ? JSON.stringify(layout) : JSON.stringify({ expiration: 'x', storefronts: [{ name: 'BRWeeklyStorefront', catalogEntries: [{ offerId: 'o', meta: { LayoutId: 'LIVE.99' }, devName: pad }] }] }))) as any;
  await shop.refresh(e as any, 1000);
  const first = JSON.parse((await shop.upcoming(e as any))!);
  assert.deepEqual(first.sections.map((s: any) => s.id), ['NEW']);
  const writes = kv.writes;
  assert.equal(await shop.refreshUpcoming(e as any, 5000), 'same');
  assert.equal(kv.writes, writes, 'nothing new: no write');
  assert.equal(JSON.parse((await shop.upcoming(e as any))!).sections[0].firstSeen, first.sections[0].firstSeen);
});

test('early shop: a section that goes live at the reset leaves the list on the next check', async () => {
  // 2026-12-20: the reset watch stored the new catalog but nothing worked the list out again, so TFUE, Dune and Cars
  // stayed "coming" for hours after they went on sale
  const { env: e } = env();
  const start = Date.now() - 60_000, before = start - 3 * 3600e3;
  const layout = { shopData: { sections: [{ sectionID: 'tfuenew', displayName: 'TFUE', metadata: { stackRanks: [{ context: 'battleRoyale', startDate: new Date(start).toISOString() }] } }] } };
  let live = false;
  globalThis.fetch = (async (url: string) => new Response(String(url).includes('mp-item-shop') ? JSON.stringify(layout) : JSON.stringify({ expiration: 'x', storefronts: [{ name: 'BRWeeklyStorefront', catalogEntries: [{ offerId: 'o', meta: { LayoutId: (live ? 'tfuenew' : 'other') + '.99' }, devName: pad }] }] }))) as any;
  await shop.refresh(e as any, before);
  assert.deepEqual(JSON.parse((await shop.upcoming(e as any))!).sections.map((s: any) => s.id), ['tfuenew'], 'coming before the reset');
  live = true;
  assert.match(await shop.burst(e as any, 1, 0), /^updated/); // the reset watch: stores the catalog only
  await shop.refresh(e as any, Date.now()); // the next 2-minute check: catalog unchanged since the watch
  assert.deepEqual(JSON.parse((await shop.upcoming(e as any))!).sections.map((s: any) => s.id), [], 'gone once it sells');
});
