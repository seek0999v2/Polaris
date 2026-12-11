import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../tools/mapmine/pipeline.cjs');
const G = require('../src/main/game.cjs');

test('every builder input group is matched by the single find regex', () => {
  const re = new RegExp(P.FIND_RE);
  const samples = {
    esd: 'FortniteGame/Plugins/GameFeatures/SpriteLibrary_CH7S3/Content/SpriteDefinitions/Fuzz/ESD_Fuzz.uasset',
    season: 'FortniteGame/Plugins/GameFeatures/SpriteLibrary_CH7S3/Content/Tables/DT_SpriteAssetRegistry.uasset',
    tables: 'FortniteGame/Plugins/GameFeatures/SpriteLibrary/Content/Tables/DT_ExtractionPoints.uasset',
    boons: 'FortniteGame/Plugins/GameFeatures/SpriteLibrary/Content/Tables/ST_SpriteBoons.uasset',
    spritechest: 'FortniteGame/Plugins/GameFeatures/SpriteChest_Variants/Content/StreamingObject_Chests.uasset',
    wids: 'FortniteGame/Plugins/GameFeatures/TurtlePecanExoticGameplay/Content/Weapons/WID_Rifle_X.uasset',
    stats: 'FortniteGame/Content/Athena/Items/Weapons/TurtlePecanRangedWeapons.uasset',
    athena: 'FortniteGame/Content/Athena/Items/Weapons/AthenaRangedWeapons.uasset',
    bc: 'FortniteGame/Plugins/GameFeatures/BrightCalm/Content/Tables/DT_BrightCalm_ExoticLootPackage.uasset',
  };
  for (const [g, p] of Object.entries(samples)) {
    assert.ok(re.test(p), `${g} sample not found by FIND_RE`);
    assert.strictEqual(Object.keys(P.GROUPS).find(k => P.GROUPS[k].test(p)), g, `${p} sorted into the wrong group`);
  }
});

test('splitDump splits a mapmine json dump into sections by path', () => {
  const d = P.splitDump('## A/B.uasset\n[1,\n2]\n## C/D.uasset\n{"x":1}\n');
  assert.deepStrictEqual(Object.keys(d), ['A/B.uasset', 'C/D.uasset']);
  assert.deepStrictEqual(JSON.parse(d['A/B.uasset']), [1, 2]);
});

test('normalizeGameDir accepts the game root, FortniteGame or the Paks folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-game-'));
  const paks = path.join(root, 'FortniteGame', 'Content', 'Paks');
  fs.mkdirSync(paks, { recursive: true });
  fs.writeFileSync(path.join(paks, 'pakchunk0-WindowsClient.utoc'), '');
  for (const d of [root, path.join(root, 'FortniteGame'), paks]) assert.strictEqual(path.resolve(G.normalizeGameDir(d)), path.resolve(root));
  assert.strictEqual(G.normalizeGameDir(path.join(os.tmpdir(), 'polaris-not-a-game-' + Date.now())), null);
  fs.rmSync(root, { recursive: true, force: true });
});

test('the running-game check accepts the name as tasklist prints it (cut at 25 characters) and in CSV', () => {
  assert.ok(G.tasklistSaysRunning('FortniteClient-Win64-Ship    55668 Console                    1  6,255,524 K'));
  assert.ok(G.tasklistSaysRunning('"FortniteClient-Win64-Shipping.exe","55668","Console","1","6,255,524 K"'));
  assert.ok(!G.tasklistSaysRunning('INFO: No tasks are running which match the specified criteria.'));
  assert.ok(!G.tasklistSaysRunning(''));
});

test('parseQuestDump reads name, objectives with counts and XP', async () => {
  const { parseQuestDump } = require('../tools/mapmine/pipeline.cjs');
  const sec = { 'FortniteGame/Plugins/X/Quests/Quest_S44_Daily_Elim.uasset': JSON.stringify([{ Type: 'FortQuestItemDefinition', Name: 'Quest_S44_Daily_Elim', Properties: {
    DisplayName: { Namespace: '', Key: 'k', SourceString: 'Eliminate opponents', LocalizedString: 'Eliminate opponents' },
    Objectives: [{ BackendName: 'Quest_S44_Daily_Elim_Obj0', Count: 5, Description: { SourceString: 'Eliminate opponents' } }],
    Rewards: [{ ItemPrimaryAssetId: { PrimaryAssetType: { Name: 'AccountResource' }, PrimaryAssetName: 'AthenaSeasonalXP' }, Quantity: 15000 }] } }]) };
  const q = parseQuestDump(sec)['quest_s44_daily_elim'];
  assert.equal(q.name, 'Eliminate opponents');
  assert.deepEqual(q.objectives, [{ key: 'quest_s44_daily_elim_obj0', count: 5, text: 'Eliminate opponents' }]);
  assert.equal(q.xp, 15000);
});
