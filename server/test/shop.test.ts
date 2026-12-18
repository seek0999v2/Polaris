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
