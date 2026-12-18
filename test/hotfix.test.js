// Epic's live hotfix applied to mapmine dumps (tools/mapmine/hotfix.cjs), and the sprite odds only taking hotfix rows
// aimed at this season's sprite table (lib/sprites.js lootNow)
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { lootNow } from '../src/renderer/lib/sprites.js';
const { applyHotfix } = createRequire(import.meta.url)('../tools/mapmine/hotfix.cjs');

const dump = () => ({
  'FortniteGame/Plugins/GameFeatures/BrightCalm/Content/Gameplay/Loot/MysteryBox/DT_BrightCalm_ExoticLootPackage.uasset': [{ Rows: {
    Exotics_WL1_Crownholder: { LootPackageID: 'BrightCalm_Exotics_WL1_Package', Weight: 1, LootPackageCall: 'LIST_Item_WID_Crownholder_X', ItemDefinition: { AssetPathName: '' } },
  } }],
  'FortniteGame/Plugins/GameFeatures/BrightCalmCoreUI/Content/Data/DT_UI_BrightCalm_InfiniteLevelModifiers.uasset': [{ Rows: { 1: { ModifierTags: [{ TagName: 'A' }] } } }],
  'FortniteGame/Plugins/GameFeatures/BrightCalm/Content/DataTables/ChampionRewards/BrightCalmChampionRewards.uasset': [{ Rows: { 'ChampionArrivial.RegeneratingOvershieldAmount': { Keys: [{ Time: 0, Value: 0 }, { Time: 2, Value: 10 }] } } }],
});

test('hotfix rows land in the right table, in the shape the dump has', () => {
  const d = dump();
  const n = applyHotfix(d, {
    'DataTable|/BrightCalm/Gameplay/Loot/MysteryBox/DT_BrightCalm_ExoticLootPackage|Exotics_WL1_Crownholder|LootPackageCall': 'LIST_Item_WID_FastAR_X_EMP',
    'DataTable|/BrightCalm/Gameplay/Loot/MysteryBox/DT_BrightCalm_ExoticLootPackage|Exotics_WL1_Crownholder|Weight': '0.5',
    'DataTable|/BrightCalm/Gameplay/Loot/MysteryBox/DT_BrightCalm_ExoticLootPackage|Exotics_WL1_Crownholder|ItemDefinition': '/RunSaver_Gizmo/Gameplay/WID_RunSaver_Consume.WID_RunSaver_Consume',
    'DataTable|/BrightCalmCoreUI/Data/DT_UI_BrightCalm_InfiniteLevelModifiers|1|ModifierTags': '((TagName="X.Towers.3"),(TagName="X.Sprites.Bookwyrm"))',
    // the table named as Path.Name, the way some hotfix lines spell it
    'CurveTable|/BrightCalm/DataTables/ChampionRewards/BrightCalmChampionRewards.BrightCalmChampionRewards|ChampionArrivial.RegeneratingOvershieldAmount|2': '5',
    'CurveTable|/BrightCalm/DataTables/ChampionRewards/BrightCalmChampionRewards.BrightCalmChampionRewards|ChampionArrivial.RegeneratingOvershieldAmount|3': '10',
  });
  assert.equal(n, 6);
  const pk = Object.values(d)[0][0].Rows.Exotics_WL1_Crownholder;
  assert.equal(pk.LootPackageCall, 'LIST_Item_WID_FastAR_X_EMP');
  assert.strictEqual(pk.Weight, 0.5);
  assert.equal(pk.ItemDefinition.AssetPathName, '/RunSaver_Gizmo/Gameplay/WID_RunSaver_Consume.WID_RunSaver_Consume');
  assert.deepEqual(Object.values(d)[1][0].Rows[1].ModifierTags, [{ TagName: 'X.Towers.3' }, { TagName: 'X.Sprites.Bookwyrm' }]);
  assert.deepEqual(Object.values(d)[2][0].Rows['ChampionArrivial.RegeneratingOvershieldAmount'].Keys.map(k => [k.Time, k.Value]), [[0, 0], [2, 5], [3, 10]]);
});

test('a hotfix row the table does not have changes nothing (the game skips it too)', () => {
  const d = dump();
  const n = applyHotfix(d, {
    'DataTable|/BrightCalm/Gameplay/Loot/MysteryBox/DT_BrightCalm_ExoticLootPackage|NoSuchRow|DmgPB': '23',
    'DataTable|/OtherPlugin/Gameplay/Loot/MysteryBox/DT_BrightCalm_ExoticLootPackage|Exotics_WL1_Crownholder|Weight': '9',
  });
  assert.equal(n, 0);
  assert.ok(!('NoSuchRow' in Object.values(d)[0][0].Rows));
  assert.equal(Object.values(d)[0][0].Rows.Exotics_WL1_Crownholder.Weight, 1, 'another plugin with the same table name is not this table');
});

test("sprite odds ignore hotfix rows on an older season's sprite table", () => {
  const data = { build: '++Fortnite+Release-44.10-CL-1', seasons: [{ key: 'ch7s4' }, { key: 'ch8s1' }], sprites: [{ id: 'Burdee', name: 'Burdie', variants: [{ id: 'Burdee_Variant_Base', kind: 'Standard', loot: { chest: 10, sprite_chest: 13.5 } }] }] };
  const row = (from) => ({ table: 'SpriteLibrary_LootPackages', from, row: 'LIST_Chest_Sprites_16', item: 'Burdie Sprite (Base variant)', col: 'Weight', before: 175, after: 1000 });
  const updates = (from) => ({ entries: [{ kind: 'hotfix', version: '44.10', date: '2026-12-18T00:00:00Z', loot: [row(from)] }] });
  assert.equal(lootNow(data, updates('SpriteLibrary_Ch7S4')).size, 0);
  assert.ok(lootNow(data, updates('SpriteLibrary_Ch8S1')).has('Burdee_Variant_Base'));
});
