// Guards the two sprite mistakes that were shipped once: older sprites missing from "Current", and a drop shown as
// obtainable hours before Epic switched it on. Checked against the real data at fixed moments, compared with the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spriteStatus, inSeason, reached } from '../src/renderer/lib/sprites.js';

const data = JSON.parse(readFileSync(new URL('../data/sprites/sprites.json', import.meta.url)));
const current = data.seasons[data.seasons.length - 1].key;
const at = (iso) => Date.parse(iso);
const live = (now) => data.sprites.filter(s => spriteStatus(s, data.rotations, now) === 'live');
const names = (list) => list.map(s => s.name).sort();

test('a drop goes live at 14:00 UTC on its day, not at midnight', () => {
  assert.equal(reached('2026-12-12', at('2026-12-12T13:59:00Z')), false);
  assert.equal(reached('2026-12-12', at('2026-12-12T14:00:00Z')), true);
  assert.equal(reached(null, at('2030-01-01T00:00:00Z')), false);
});

test('a sprite whose drop has not started is coming, even when the build has it enabled', () => {
  const rot = { R: { from: '2026-12-12', until: '2027-01-08' } };
  const s = { rotation: 'R', enabled: true };
  assert.equal(spriteStatus(s, rot, at('2026-12-12T05:00:00Z')), 'coming');
  assert.equal(spriteStatus(s, rot, at('2026-12-12T15:00:00Z')), 'live');
  assert.equal(spriteStatus(s, rot, at('2027-01-08T15:00:00Z')), 'vaulted');
  assert.equal(spriteStatus({ rotation: 'R', enabled: false }, rot, at('2026-12-20T00:00:00Z')), 'coming');
  assert.equal(spriteStatus({ rotation: null, enabled: true }, rot), 'vaulted');
});

test('the current season includes older sprites brought back by its drops', () => {
  const pool = data.sprites.filter(s => inSeason(s, current));
  const back = pool.filter(s => s.season !== current);
  assert.ok(back.length > 0, 'no returning sprites counted in the current season');
  for (const s of back) assert.match(s.rotation, new RegExp('^' + current + '_', 'i'));
  // every sprite live right now is in the current season's pool
  for (const s of live(at('2026-12-20T00:00:00Z'))) assert.ok(inSeason(s, current), s.name + ' is live but not in Current');
});

test('obtainable sprites match the game on the morning drop 2 arrives (as fortnite.gg showed it)', () => {
  // 04:40 UTC on Dec 12: drop 2 is not on yet. 13 sprites, 38 variants, like the game
  const morning = live(at('2026-12-12T04:40:00Z'));
  assert.equal(morning.length, 13);
  assert.equal(morning.reduce((n, s) => n + s.variants.length, 0), 38);
  assert.ok(names(morning).includes('Water Sprite') && !names(morning).includes('Zero Point Sprite'));
  // after 14:00 UTC drop 2 adds Zero Point, Aura, Air and Seven
  const after = live(at('2026-12-12T15:00:00Z'));
  assert.deepEqual(names(after).filter(n => !names(morning).includes(n)), ['Air Sprite', 'Aura Sprite', 'Seven Sprite', 'Zero Point Sprite']);
});

test('every drop key names a known drop, and every dated drop has a sane date', () => {
  for (const s of data.sprites) if (s.rotation) assert.ok(data.rotations[s.rotation], 'unknown drop ' + s.rotation + ' on ' + s.name);
  for (const [k, r] of Object.entries(data.rotations)) {
    for (const d of [r.from, r.until]) if (d) assert.match(d, /^\d{4}-\d{2}-\d{2}$/, k);
    if (r.from && r.until) assert.ok(r.from < r.until, k + ' ends before it starts');
  }
});

test('hotfix loot changes reach each variant, for the sprite data build or newer', async () => {
  const { hotfixLoot, hotfixKey } = await import('../src/renderer/lib/sprites.js');
  const upd = { entries: [
    { kind: 'hotfix', version: '44.00', date: '2026-12-10T00:08:00Z', loot: [{ item: 'Nox Sprite (Infinite variant)', source: 'Chest', pool: 'Battle Royale', row: 'LIST_Chest_Sprites_49', before: 0, after: 61.7 }, { item: 'Nox Sprite (Base variant)', source: 'Chest', before: 0, after: 171 }] },
    { kind: 'hotfix', version: '43.40', date: '2026-11-01T00:00:00Z', loot: [{ item: 'Dirk Sprite (Infinite variant)', source: 'Chest', before: 0, after: 90 }] },
    { kind: 'update', version: '44.00', date: '2026-12-09T00:00:00Z', loot: [{ item: 'Fin Sprite (Infinite variant)', source: 'Chest', before: 0, after: 5 }] },
  ] };
  const m = hotfixLoot(upd, '++Fortnite+Release-44.00-CL-61084164');
  const nox = { name: 'Nox' };
  assert.equal(m.get(hotfixKey(nox, { kind: 'Infinite' }))?.added, true);
  assert.equal(m.get(hotfixKey(nox, { kind: 'Infinite' }))?.date, '2026-12-10');
  assert.equal(m.get(hotfixKey(nox, { kind: 'Standard' }))?.after, 171, 'Standard is the Base variant in loot tables');
  assert.equal(m.has(hotfixKey({ name: 'Dirk' }, { kind: 'Infinite' })), false, 'an older build’s hotfix is already in newer files or gone');
  assert.equal(m.has(hotfixKey({ name: 'Fin' }, { kind: 'Infinite' })), false, 'game updates are already in the files');
});
