import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../src/main/alerts.cjs');

const data = {
  rotations: { R1: { from: '2026-12-05', until: '2027-01-08' }, R2: { from: '2027-01-08', until: null } },
  drops: { Ch8S1_Sprites_Drop02_CS: { date: '2026-12-17', update: '44.10', newSprites: 4, newVariants: 0 } },
  sprites: [
    { id: 'water', name: 'Water Sprite', rotation: 'R1', soon: 'Drop01', variants: [{ id: 'w1' }, { id: 'w2' }] },
    { id: 'bit', name: '8-Bit Sprite', rotation: 'R2', soon: 'Drop04', variants: [{ id: 'b1' }] },
  ],
};

test('settings: defaults, saved values over them, the old switches carried over', () => {
  assert.equal(A.settings(null).shop.returnDays, 365);
  assert.equal(A.settings(null, { notifyBuilds: false }).game.build, false);
  const s = A.settings({ sprites: { lead: 60 }, hold: 'game' });
  assert.equal(s.sprites.lead, 60); assert.equal(s.sprites.drops, true); assert.equal(s.hold, 'game');
  assert.equal(A.enabled(A.settings({ shop: { daily: false } }), 'shop.daily'), false);
  assert.equal(A.enabled(A.settings(null), 'game.build'), true);
});

test('quiet hours, including a window past midnight', () => {
  const at = (h, m = 0) => new Date(2026, 11, 16, h, m);
  const q = { on: true, from: '23:00', to: '09:00' };
  assert.equal(A.inQuiet(q, at(23, 30)), true); assert.equal(A.inQuiet(q, at(3)), true); assert.equal(A.inQuiet(q, at(9)), false); assert.equal(A.inQuiet(q, at(15)), false);
  assert.equal(A.inQuiet({ on: true, from: '13:00', to: '15:00' }, at(14)), true);
  assert.equal(A.inQuiet({ ...q, on: false }, at(3)), false);
});

test('sprite events: new-sprite drops at 14:00 UTC, early warnings, wishlist, leaving tomorrow', () => {
  const ev = A.spriteEvents(data, { owned: { w1: {} }, want: [] }, A.settings({ sprites: { lead: 60 } }));
  const drop = ev.find((e) => e.id === 'sprites.drops:2026-12-17');
  assert.equal(drop.at, Date.parse('2026-12-17T14:00:00Z'));
  assert.match(drop.title, /4 new sprites just dropped/); assert.match(drop.body, /v44\.10/);
  assert.equal(ev.find((e) => e.id === 'sprites.drops:2026-12-17:early').at, Date.parse('2026-12-17T13:00:00Z'));
  const leave = ev.find((e) => e.kind === 'sprites.leaving');
  assert.equal(leave.at, Date.parse('2027-01-07T14:00:00Z')); assert.match(leave.body, /missing 1 variant/);
  // owning everything that leaves means no leaving alert
  assert.ok(!A.spriteEvents(data, { owned: { w1: {}, w2: {} } }).some((e) => e.kind === 'sprites.leaving'));
  // a wishlisted sprite replaces the plain drop alert for its day
  const w = A.spriteEvents(data, { want: ['b1'] });
  assert.ok(w.some((e) => e.id === 'sprites.wanted:2027-01-08' && /8-Bit is back/.test(e.title)));
  assert.ok(!w.some((e) => e.id === 'sprites.drops:2027-01-08'));
});

test('due: reached, not fired, not stale, and no early warning after the drop started', () => {
  const ev = A.spriteEvents(data, {}, A.settings({ sprites: { lead: 60 } }));
  const at = (iso) => Date.parse(iso);
  assert.deepEqual(A.due(ev, {}, at('2026-12-17T13:30:00Z')).map((e) => e.id), ['sprites.drops:2026-12-17:early']);
  assert.deepEqual(A.due(ev, {}, at('2026-12-17T14:05:00Z')).map((e) => e.id), ['sprites.drops:2026-12-17']);
  assert.deepEqual(A.due(ev, { 'sprites.drops:2026-12-17': 1 }, at('2026-12-17T14:05:00Z')), []);
  assert.deepEqual(A.due(ev, {}, at('2026-12-17T19:00:00Z')), []);
});

test('shop returns: items last sold long ago, longest first', () => {
  const entries = [{ brItems: [
    { id: 'a', name: 'Old', shopHistory: ['2024-01-01T00:00:00Z', '2026-12-16T00:00:00Z'] },
    { id: 'b', name: 'Recent', shopHistory: ['2026-12-01T00:00:00Z', '2026-12-16T00:00:00Z'] },
    { id: 'c', name: 'Brand new', shopHistory: ['2026-12-16T00:00:00Z'] },
    { id: 'd', name: 'Older', shopHistory: ['2021-03-07T00:00:00Z'] },
  ] }];
  const r = A.shopReturns(entries, '2026-12-16T00:00:00Z', 365);
  assert.deepEqual(r.map((x) => x.name), ['Older', 'Old']);
  assert.equal(A.ago(r[1].days), '3 years');
});

test('the engine: switches, quiet hours hold alerts back and flush them later, history', async () => {
  const store = {}; const shown = [];
  const get = (k, d) => (k in store ? store[k] : d), set = (k, v) => { store[k] = v; };
  let busy = 'game';
  const al = A.createAlerts({ get, set, show: (t, b, n) => shown.push(t), held: async () => busy });
  store.alerts = { game: { build: false }, hold: 'game' };
  assert.equal(await al.send('game.build', 'x', 'y'), 'off');
  assert.equal(await al.send('shop.wishlist', 'Wanted', 'in shop', 'shop'), 'held');
  assert.equal(shown.length, 0); assert.equal(al.history()[0].held, 'game');
  busy = null; await al.flush();
  assert.deepEqual(shown, ['Wanted']); assert.equal(al.history()[0].late, true);
  assert.equal(await al.send('game.build', 'Test', 'y', null, { force: true }), 'shown');
});

test('leaving alerts do not claim missing variants for someone who never tracked their sprites', () => {
  const ev = A.spriteEvents(data, {}).find((e) => e.kind === 'sprites.leaving');
  assert.ok(ev); assert.doesNotMatch(ev.body, /missing/); assert.match(ev.body, /back in the vault in 24 hours/);
});

test('every alert reaches the inbox, and held ones summarise into it', async () => {
  const { createAlerts } = require('../src/main/alerts.cjs');
  const store = { alerts: { hold: 'game' } }, shown = [], logged = [];
  const a = createAlerts({ get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; }, show: (t, b, nav) => shown.push({ t, nav }), held: async () => 'game', onLog: (x) => logged.push(x) });
  for (let i = 0; i < 3; i++) await a.send('game.build', `t${i}`, 'b', 'updates');
  assert.equal(shown.length, 0); assert.equal(a.history().length, 3); assert.equal(logged.length, 3);
  store.alerts = { hold: 'never' };
  await a.flush();
  assert.equal(shown.length, 1); assert.equal(shown[0].nav, 'inbox');
  assert.ok(a.history().every((x) => !x.held && x.late));
});
