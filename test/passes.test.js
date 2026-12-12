import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { passOf, buildCatalog, allPasses, styleCount, cover } from '../src/renderer/lib/passes.js';
const require = createRequire(import.meta.url);
const { derivePasses } = require('../src/main/passes-lib.cjs');

test('profile pass ids map to the right pass', () => {
  assert.deepEqual(passOf('athenaseason44'), { family: 'battle', n: 44 });
  assert.deepEqual(passOf('musicpasss16_seasonasset'), { family: 'music', n: 16 });
  assert.deepEqual(passOf('sparks_season07_seasonasset'), { family: 'music', n: 7 });
  assert.deepEqual(passOf('junoseason08pass_seasonasset'), { family: 'lego', n: 8 });
  assert.deepEqual(passOf('junoseason1pass'), { family: 'lego', n: 1 });
  assert.deepEqual(passOf('figmentpass_s02'), { family: 'og', n: 2 });
  assert.deepEqual(passOf('figment_s10_passdata_seasonasset'), { family: 'og', n: 10 });
  assert.equal(passOf('s04pass_seasonasset').family, 'other');
});

const item = (id, tags, extra = {}) => ({ id, name: id, type: { value: 'outfit' }, rarity: { value: 'epic' }, images: { icon: `${id}.png` }, gameplayTags: tags, introduction: { chapter: '8', season: '1' }, ...extra });
const CAT = [
  item('Free1', ['Cosmetics.Source.Season44.BattlePass.Free'], { type: { value: 'emote' } }),
  item('Paid1', ['Cosmetics.Source.Season44.BattlePass.Paid'], { rarity: { value: 'legendary' } }),
  item('Bonus1', ['Cosmetics.Source.Season44.BattlePass.Paid.Additional']),
  item('Old1', ['Cosmetics.Source.Season2.BattlePass'], { introduction: { chapter: '1', season: '2' } }),
  item('Song1', ['Cosmetics.Source.SparksPass', 'Cosmetics.Filter.Sparks.Season.15']),
  item('Shop1', ['Cosmetics.Source.ItemShop']),
];

test('the catalogue groups rewards by pass and tier, and names seasons', () => {
  const c = buildCatalog(CAT);
  const s44 = c.get('battle:44');
  assert.equal(s44.label, 'Chapter 8 Season 1');
  assert.deepEqual(s44.items.map((x) => [x.c.id, x.tier]), [['Free1', 'free'], ['Paid1', 'paid'], ['Bonus1', 'bonus']]);
  assert.equal(c.get('battle:2').label, 'Chapter 1 Season 2');
  assert.deepEqual(c.get('music:15').items.map((x) => x.c.id), ['Song1']);
  assert.ok(![...c.values()].some((p) => p.items.some((x) => x.c.id === 'Shop1')));
  assert.equal(cover(s44.items), 'Paid1.png');
});

test('the account adds levels, purchases and claimed rewards; a running pass lists what was claimed', () => {
  const items = [
    { templateId: 'AthenaSeason:athenaseason44', attributes: { level: 120, purchased: true, purchased_offers: [
      { purchaseDate: '2026-12-05T10:00:00Z', bIsFreePassReward: false, lootResult: [{ itemType: 'AthenaCharacter:Untagged1' }] },
      { purchaseDate: '2026-12-06T10:00:00Z', bIsFreePassReward: true, lootResult: [{ itemType: 'AthenaDance:Free1' }] },
    ] } },
    { templateId: 'AthenaCharacter:Paid1', attributes: {} },
  ];
  const attrs = { past_season_passes: [{ seasonTemplateId: 'AthenaSeason:junoseason1pass', level: 100, purchased: true }] };
  const passes = derivePasses(items, attrs);
  assert.deepEqual(passes.current[0], { id: 'athenaseason44', level: 120, bought: true, complete: false, claimed: [
    { at: '2026-12-05T10:00:00Z', free: false, items: ['untagged1'] }, { at: '2026-12-06T10:00:00Z', free: true, items: ['free1'] }] });
  const cat = buildCatalog(CAT);
  const byId = new Map([...CAT, item('Untagged1', [])].map((c) => [c.id.toLowerCase(), c]));
  const all = allPasses(cat, { career: [{ season: 2, book: 70, bought: true }], passes }, byId);
  const s44 = all.find((p) => p.key === 'battle:44');
  assert.equal(s44.current, true); assert.equal(s44.mine.level, 120);
  assert.ok(s44.items.some((x) => x.c.id === 'Untagged1'), 'claimed but untagged reward is listed');
  assert.equal(all.find((p) => p.key === 'battle:2').mine.level, 70);
  const lego = all.find((p) => p.key === 'lego:1');
  assert.deepEqual(lego.mine, { level: 100, bought: true }); assert.equal(lego.items.length, 0);
  // battle passes come first, newest first
  assert.equal(all[0].key, 'battle:44');
});

test('styles: owned of total', () => {
  const c = { variants: [{ options: [{}, {}, {}] }, { options: [{}, {}] }] };
  assert.deepEqual(styleCount(c, [['Material', ['a', 'b']], ['Parts', ['x']]]), [3, 5]);
  assert.equal(styleCount({ variants: [] }, []), null);
});
