// Guards the two sprite mistakes that were shipped once: older sprites missing from "Current", and a drop shown as
// obtainable hours before Epic switched it on. Checked against the real data at fixed moments, compared with the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spriteStatus, variantLive, inSeason, reached, seasonDrops, applyLive } from '../src/renderer/lib/sprites.js';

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
  // variants on a rotation of their own (Winterfest's Frozen ones) only count once that rotation starts
  assert.equal(morning.reduce((n, s) => n + s.variants.filter((v) => variantLive(v, s, data.rotations, at('2026-12-12T04:40:00Z'))).length, 0), 38);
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

test('odds after hotfixes: the chest list is re-sized, new variants get their share, and it adds up to 100%', async () => {
  const { lootNow } = await import('../src/renderer/lib/sprites.js');
  const d = { build: '++Fortnite+Release-44.00-CL-1', sprites: [
    { name: 'Alpha', variants: [{ id: 'A', kind: 'Standard', loot: { chest: 60 } }, { id: 'AI', kind: 'Infinite', loot: null }] },
    { name: 'Beta', variants: [{ id: 'B', kind: 'Standard', loot: { chest: 40, sprite_chest: 50 } }] },
  ] };
  const upd = { entries: [
    { kind: 'hotfix', version: '44.00', date: '2026-12-10T00:08:00Z', loot: [
      { item: 'Alpha Sprite (Base variant)', row: 'LIST_Chest_Sprites_01', before: 600, after: 100 },
      { item: 'Alpha Sprite (Infinite variant)', row: 'LIST_Chest_Sprites_02', before: 0, after: 100 }] },
    { kind: 'hotfix', version: '43.40', date: '2026-11-01T00:00:00Z', loot: [{ item: 'Beta Sprite (Base variant)', row: 'LIST_Chest_Sprites_03', before: 400, after: 0 }] },
    { kind: 'update', version: '44.00', date: '2026-12-09T00:00:00Z', loot: [{ item: 'Beta Sprite (Base variant)', row: 'LIST_Chest_Sprites_03', before: 400, after: 0 }] },
  ] };
  const m = lootNow(d, upd);
  // list was 1000 (600 + 400); now 100 + 100 + 400 = 600
  assert.equal(m.get('A').now.chest, 16.7);
  assert.equal(m.get('AI').now.chest, 16.7);
  assert.equal(m.get('B').now.chest, 66.7, 'untouched rows grow when the list shrinks');
  assert.equal(m.get('B').now.sprite_chest, 50, 'other sources are left alone');
  assert.equal(m.get('A').was.chest, 60);
  assert.equal(m.get('A').date, '2026-12-10');
  const real = JSON.parse(readFileSync(new URL('../data/sprites/sprites.json', import.meta.url)));
  const ru = JSON.parse(readFileSync(new URL('../data/updates/updates.json', import.meta.url)));
  const rm = lootNow(real, ru);
  let sum = 0; for (const s of real.sprites) for (const v of s.variants) sum += (rm.get(v.id)?.now.chest ?? v.loot?.chest) || 0;
  assert.ok(Math.abs(sum - 100) < 1, `chest odds add up to ${sum}`);
});

test('seasonDrops: placeholders for new sprites and the known sprites coming back, in drop order, with their state', () => {
  const data = {
    rotations: { R2: { from: '2027-01-08' }, R3: { from: null } },
    drops: { Ch8S1_Sprites_Drop02_CS: { label: 'Drop 2', date: '2026-12-17', update: '44.10', newSprites: 4, newVariants: 0 }, Ch8S1_Sprites_Drop04_CS: { label: 'Drop 4', date: '2027-01-08', update: '44.20', newSprites: 3, newVariants: 0 } },
    sprites: [{ id: 'a', soon: 'Ch8S1_Sprites_Drop04_CS', rotation: 'R2' }, { id: 'b', soon: 'Ch8S1_Sprites_Drop07_CS', rotation: 'R3' }, { id: 'c', soon: 'None' }],
  };
  const d = seasonDrops(data, Date.parse('2026-12-16T12:00:00Z'));
  assert.deepEqual(d.map((x) => [x.n, x.state, x.newSprites, x.known.map((k) => k.id).join()]), [[2, 'coming', 4, ''], [4, 'coming', 3, 'a'], [7, 'tba', 0, 'b']]);
  assert.equal(d[0].update, '44.10');
  // the next day, after 14:00 UTC, drop 2 is out
  assert.equal(seasonDrops(data, Date.parse('2026-12-17T15:00:00Z'))[0].state, 'done');
});

test('the shipped sprite data has the season calendar, with the v44.10 drop', () => {
  const data = JSON.parse(readFileSync(new URL('../data/sprites/sprites.json', import.meta.url), 'utf8'));
  const d = seasonDrops(data, Date.parse('2026-12-16T12:00:00Z'));
  const two = d.find((x) => x.n === 2);
  // before v44.10 the calendar held 4 placeholders; v44.10 named them (Pepp, Chiri, Snowbud, Glitch)
  assert.ok(two && two.newSprites + two.known.length === 4 && two.date === '2026-12-17', 'v44.10 brings 4 new sprites on Dec 17');
  assert.ok(d.find((x) => x.n === 4).known.length >= 7, '8-Bit and the rest come back in drop 4');
});

test('Winterfest: the new sprites arrive with drop 2, the Frozen variants wait for their own date', () => {
  const winter = data.sprites.filter((s) => s.rotation === 'Ch8S1_Sprites_Seasonal00');
  assert.deepEqual(names(winter), ['Chiri', 'Glitch', 'Pepp', 'Snowbud']);
  assert.ok(winter.every((s) => spriteStatus(s, data.rotations, at('2026-12-17T13:00:00Z')) === 'coming'));
  assert.ok(winter.every((s) => spriteStatus(s, data.rotations, at('2026-12-17T15:00:00Z')) === 'live'));
  const frozen = data.sprites.flatMap((s) => s.variants.filter((v) => v.kind === 'Frozen').map((v) => [v, s]));
  assert.ok(frozen.length >= 10);
  assert.ok(frozen.every(([v, s]) => !variantLive(v, s, data.rotations, at('2026-12-20T15:00:00Z'))), 'no Frozen variant is obtainable before its rotation has a date');
});

test("Epic's live calendar decides: a drop is obtainable from the moment Epic turns it on, unscheduled ones are not", () => {
  const live = { at: '2026-12-17T10:00:00Z', flags: {
    Ch8S1_Sprites_SeasonStartEnd: { since: '2026-11-29T08:00:00.000Z', until: null },
    Ch8S1_Sprites_Rotating00: { since: '2026-12-05T14:00:00.000Z', until: '2027-01-08T14:00:00.000Z' },
    Ch8S1_Sprites_Rotating01: { since: '2026-12-12T14:00:00.000Z', until: '2027-01-08T14:00:00.000Z' },
    Ch8S1_Sprites_Seasonal00: { since: '2026-12-17T09:30:00.000Z', until: '2027-01-08T14:00:00.000Z' },
  } };
  const d = applyLive(data, live), winter = d.sprites.filter((s) => s.rotation === 'Ch8S1_Sprites_Seasonal00');
  assert.ok(winter.length === 4 && winter.every((s) => spriteStatus(s, d.rotations, at('2026-12-17T10:00:00Z')) === 'live'), 'live at 10:00, not 14:00');
  assert.ok(winter.every((s) => spriteStatus(s, d.rotations, at('2026-12-17T09:00:00Z')) === 'coming'));
  assert.ok(winter.every((s) => spriteStatus(s, d.rotations, at('2027-01-08T15:00:00Z')) === 'vaulted'), 'ends when Epic ends it');
  const frozen = d.sprites.flatMap((s) => s.variants.filter((v) => v.kind === 'Frozen').map((v) => [v, s]));
  assert.ok(frozen.every(([v, s]) => !variantLive(v, s, d.rotations, at('2026-12-20T15:00:00Z'))), 'Seasonal01 isn\'t scheduled: no Frozen variant is out');
  const later = applyLive(data, { at: live.at, flags: { ...live.flags, Ch8S1_Sprites_Seasonal01: { since: '2026-12-24T14:00:00.000Z', until: null } } });
  assert.ok(frozen.some(([v, s]) => variantLive(v, s, later.rotations, at('2026-12-24T15:00:00Z'))), 'once Epic schedules them they turn on');
  assert.equal(applyLive(data, { at: 'x', flags: { SomethingElse: { since: '2026-12-01T00:00:00Z', until: null } } }), data, 'no matching flag: the typed dates stay');
  assert.equal(applyLive(data, null), data);
  const dated = applyLive(data, { at: live.at, flags: { ...live.flags, Ch8S1_Sprites_Drop05_CS: { since: '2026-12-05T20:00:00.000Z', until: '2027-01-14T15:00:00.000Z' } } });
  assert.equal(dated.drops.Ch8S1_Sprites_Drop05_CS.date, '2027-01-14', 'a drop\'s date comes from when its coming-soon flag ends');
});
