import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The shipped datasets are what the Map and Sprites pages trust; these checks keep a bad regeneration out of a build.
const read = (p) => JSON.parse(fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const markers = read('data/map/markers.json');
const sprites = read('data/sprites/sprites.json');
const exists = (p) => fs.existsSync(new URL('../' + p, import.meta.url));

test('markers: frame and every category present with counts that match the points', () => {
  const F = markers.frame;
  assert.ok(F && F.size === 2048 && F.margin > 0 && F.span > 0, 'frame missing');
  assert.ok(exists('data/map/' + F.image), 'island image missing');
  let n = 0;
  for (const g of markers.groups) for (const c of g.cats) {
    assert.equal(c.count, c.points.length, `${c.key}: count differs from points`);
    // spawn: guaranteed | chance | undefined (fixed prop). A chance layer may have no percentage when the game tables give none (sprite chests, possible cars).
    assert.ok(['guaranteed', 'chance', undefined].includes(c.spawn), `${c.key}: spawn kind "${c.spawn}"`);
    if (c.chance != null) assert.ok(c.spawn === 'chance' || c.spawn === 'guaranteed', `${c.key}: chance on a fixed prop`);
    if (c.icon && !c.icon.startsWith('data:')) assert.ok(exists('data/map/icons/' + path.basename(c.icon)), `${c.key}: icon ${c.icon} missing`);
    n += c.count;
  }
  assert.ok(n >= 4000, `only ${n} markers`);
});

test('markers: every point lands on the map image, except props on the warm-up island', () => {
  const F = markers.frame, IMG = F.size + 2 * F.margin;
  const px = (v, c) => F.margin + (v - c + F.span / 2) / F.span * F.size;
  const island = markers.pois.find(p => p.kind === 'island');
  assert.ok(markers.pois.length >= 40 && island, 'spawn island POI missing');
  let offIsland = 0;
  for (const g of markers.groups) for (const c of g.cats) for (const [x, y] of c.points) {
    const X = px(x, F.cx), Y = px(y, F.cy);
    if (X >= 0 && Y >= 0 && X <= IMG && Y <= IMG) continue;
    // the warm-up island sits beyond the texture; anything else off the image is a projection bug
    assert.ok(Math.hypot(x - island.x, y - island.y) < 40000, `${c.key}: (${x}, ${y}) is off the image and not on the spawn island`);
    offIsland++;
  }
  assert.ok(offIsland < 400, `${offIsland} markers off the image`);
});

test('sprites: counts, ids, live status and icons are consistent', () => {
  assert.equal(sprites.counts.sprites, sprites.sprites.length);
  const variants = sprites.sprites.flatMap(s => s.variants);
  assert.equal(sprites.counts.variants, variants.length);
  assert.equal(new Set(variants.map(v => v.id)).size, variants.length, 'duplicate variant ids');
  const live = sprites.sprites.filter(s => s.enabled && s.rotation);
  assert.equal(sprites.counts.live, live.length);
  assert.ok(live.length >= 10, 'no live sprites');
  for (const s of sprites.sprites) {
    assert.ok(s.name && s.rarity && s.season, `${s.id}: missing name/rarity/season`);
    assert.ok(sprites.seasons.some(x => x.key === s.season), `${s.id}: unknown season ${s.season}`);
    if (s.rotation) assert.ok(sprites.rotations[s.rotation], `${s.id}: unknown rotation ${s.rotation}`);
    if (s.icon) assert.ok(exists('data/sprites/icons/' + s.icon + '.png'), `${s.id}: icon missing`);
    for (const v of s.variants) {
      assert.ok(v.kind && v.name, `${v.id}: missing kind/name`);
      if (v.chance != null) assert.ok(v.chance >= 0 && v.chance <= 100, `${v.id}: chance ${v.chance}`);
      if (v.loot) for (const p of Object.values(v.loot)) assert.ok(p > 0 && p <= 100, `${v.id}: loot share ${p}`);
    }
  }
  const ch8 = sprites.sprites.filter(s => s.season === 'ch8s1');
  assert.equal(ch8.length, 14, 'Chapter 8 Season 1: ten at launch, four more for Winterfest in v44.10');
  assert.ok(ch8.every(s => s.enabled), 'every Chapter 8 sprite is obtainable all season');
});

test('installer never ships the mining tools or keys', () => {
  const pkg = read('package.json');
  assert.ok(!pkg.build.files.some(f => f.startsWith('tools')), 'tools/ must stay out of the installer');
  assert.equal(pkg.build.productName, 'Polaris');
  assert.ok(fs.readFileSync(new URL('../build/license.txt', import.meta.url), 'utf8').includes('not endorsed by Epic'));
});

test('infinite: levels, weapons, odds and places are consistent', () => {
  const inf = read('data/infinite/infinite.json');
  assert.equal(inf.levels.length, 10);
  assert.equal(inf.perLevel.length, 10);
  assert.equal(inf.weapons.length, 14, 'twelve Infinite items at launch, plus the Hailstorm and the Toy Car in v44.10');
  const ids = new Set(inf.weapons.map(w => w.id));
  for (const [i, l] of inf.levels.entries()) {
    assert.equal(l.level, i + 1);
    assert.ok(l.maxShield >= 20 && l.maxShield <= 100, `L${l.level}: shield ${l.maxShield}`);
    assert.ok(l.towersOpen >= 1 && l.towersOpen <= 8 && l.templesOpen >= 1 && l.templesOpen <= 7, `L${l.level}: towers ${l.towersOpen} temples ${l.templesOpen}`);
    for (const w of l.weapons) assert.ok(ids.has(w), `L${l.level}: unknown weapon ${w}`);
    for (const s of l.sprites) { assert.ok(s.name && s.icon, `L${l.level}: sprite without name/icon`); assert.ok(exists('data/sprites/icons/' + s.icon + '.png'), `${s.id}: icon missing`); }
    const p = inf.perLevel[i];
    assert.equal(p.level, l.level);
    const sum = p.pedestal.reduce((a, x) => a + x.pct, 0);
    if (l.weapons.length) assert.ok(Math.abs(sum - 100) < 0.6, `L${l.level}: pedestal shares sum to ${sum}`);
    // the tower's pickup rolls BrightCalm_EpicWeapons_WL<n>, whose Epic row weighs 0: always an Infinite weapon
    assert.equal(p.towerInfinite, 100, `L${l.level}: tower odds ${p.towerInfinite}`);
    // the locked Infinite chests roll BrightCalm_Reward_L<n>: Rare to boss-item weapons, never an Infinite one
    const rar = Object.values(p.lockedChest.rarity).reduce((a, x) => a + x, 0);
    assert.ok(Math.abs(rar - 100) < 1, `L${l.level}: locked chest rarity sums to ${rar}`);
    assert.equal(p.lockedChest.anyInfinite, 0, `L${l.level}: locked chest Infinite odds ${p.lockedChest.anyInfinite}`);
    assert.ok(p.lockedChest.extras.every(x => !/^(WID|AGID|LIST)_/.test(x)), `L${l.level}: unnamed chest item in ${p.lockedChest.extras}`);
    assert.ok(p.floorLoot.infinitePct > 0 && p.floorLoot.infinitePct < 5, `L${l.level}: floor odds ${p.floorLoot.infinitePct}`);
  }
  // the ladder only goes up
  for (let i = 1; i < 10; i++) { assert.ok(inf.levels[i].maxShield >= inf.levels[i - 1].maxShield); assert.ok(inf.levels[i].towersOpen >= inf.levels[i - 1].towersOpen); assert.ok(inf.levels[i].templesOpen >= inf.levels[i - 1].templesOpen); }
  assert.equal(inf.levels[9].towersOpen, 8); assert.equal(inf.levels[9].templesOpen, 7); // v44.10 added a temple (11 vault doors on the map, was 10)
  for (const w of inf.weapons) {
    assert.ok(w.name.startsWith('Infinite '), `${w.id}: name ${w.name}`);
    assert.ok(w.unlockLevel >= 1 && w.unlockLevel <= 10, `${w.id}: no unlock level`);
    if (w.icon) assert.ok(exists('data/infinite/icons/' + w.icon), `${w.id}: icon ${w.icon} missing`);
    if (w.class !== 'Gadget') { assert.ok(w.stats && w.stats.dps > 0, `${w.id}: no stats`); assert.ok(w.legendary.stats && w.legendary.name, `${w.id}: no Legendary twin`); }
  }
  assert.equal(inf.places.towers.length, 8); assert.equal(inf.places.infinitePois.length, 7);
  // 6 temples at launch, a seventh in v44.10 (no landmark of its own yet: found from its vault door); never fewer than a level opens
  assert.equal(inf.places.temples.length, 7); assert.ok(inf.places.temples.length >= Math.max(...inf.levels.map(l => l.templesOpen)));
  assert.ok(inf.places.lockedChests.length >= 50);
  const F = inf.places.frame, IMG = F.size + 2 * F.margin, px = (v, c) => F.margin + (v - c + F.span / 2) / F.span * F.size;
  for (const q of [...inf.places.towers, ...inf.places.temples, ...inf.places.infinitePois]) { const X = px(q.x, F.cx), Y = px(q.y, F.cy); assert.ok(X > 0 && Y > 0 && X < IMG && Y < IMG, `${q.name || 'place'} off the island image`); }
  for (const q of inf.places.infinitePois) assert.ok(q.effect && q.fromLevel >= 1, `${q.name}: effect/level missing`);
  assert.equal(inf.press.rewards.length, 10);
  assert.ok(inf.mechanics.invadersPerLobby.solo >= 1 && inf.mechanics.superAuraLevel === 10);
});
