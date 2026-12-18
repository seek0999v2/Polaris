// Offline: quest reward hotfixes (hotfix.ts) read from a DefaultGame.ini shaped like Epic's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questFixes } from '../src/hotfix.ts';

const fix = (id: string, rewards: object[]) => `+HotfixedQuestData=(QuestTemplateId="Quest:${id}",QuestHotfixSyntax="${JSON.stringify({ QuestComponentsToApply: [{ Type: '/Script/FortniteGame.FortQuestDefinitionComponent_Rewards', Data: { QuestRewards: rewards } }] }).replace(/"/g, '\\"')}",QuestDisplayDataHotfixSyntax="{\\"QuestDisplayExtensionsToApply\\":[{\\"Data\\":{\\"rewardInfo\\":{\\"standardRewards\\":[{\\"itemPrimaryAssetId\\":\\"X:Y\\"}]}}}]}")`;
const INI = [
  '[/Script/FortniteGame.FortGameData]', '+Something=(Unrelated="1")',
  fix('quest_s44_progressiontrack_p01_q03', [
    { Type: '/Script/FortniteGame.FortEventReaction_VariantTokenReward', Data: { variantTokenRewards: [{ variantTokenDefinition: '/BRCosmetics/Athena/Items/CosmeticVariantTokens/VTID_Backbling_RoseScour_StyleB.VTID_Backbling_RoseScour_StyleB' }] } },
    { Type: '/Script/FortniteGame.FortEventReaction_CosmeticReward', Data: { cosmeticRewards: [{ _structType: 'x', cosmeticDefinition: '/BRCosmetics/Athena/Items/Cosmetics/Backpacks/Backpack_RoseScour.Backpack_RoseScour' }] } },
  ]),
  fix('Quest_S44_X', [{ Type: 'ItemReward', Data: { itemRewards: [{ itemDefinition: '/Mod/Items/Anchor.Anchor', itemCount: 2 }] } }]),
  '+HotfixedQuestData=(QuestTemplateId="Quest:broken",QuestHotfixSyntax="{not json")',
].join('\r\n');

test('reward hotfixes: styles, cosmetics and items, by quest; display data and broken lines ignored', () => {
  const q = questFixes(INI);
  assert.deepEqual(Object.keys(q).sort(), ['quest_s44_progressiontrack_p01_q03', 'quest_s44_x']);
  assert.deepEqual(q.quest_s44_progressiontrack_p01_q03.rewards, [{ kind: 'style', id: 'VTID_Backbling_RoseScour_StyleB' }, { kind: 'cosmetic', id: 'Backpack_RoseScour' }]);
  assert.deepEqual(q.quest_s44_x.rewards, [{ kind: 'item', id: 'Anchor', count: 2 }]);
});
