// Epic account link: sprite ownership from mastery tokens, and repository-free module construction.
import test from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mapSprites, TOKEN_RE } = require('../src/main/epic-sprites.cjs');
const dataset = require('../data/sprites/sprites.json');
const tok = (id) => ({ templateId: id, quantity: 1, attributes: { level: 1 } });

test('TOKEN_RE splits season, chain and variant or step', () => {
  assert.deepEqual(TOKEN_RE.exec('Token:athena_s44_spritemastery_token_ghostsprite_gummy').slice(1), ['44', 'ghostsprite', 'gummy']);
  assert.deepEqual(TOKEN_RE.exec('Token:athena_s42_spritemastery_token_crown_07').slice(1), ['42', 'crown', '07']);
  assert.deepEqual(TOKEN_RE.exec('Token:athena_s43_spritemastery_token_whitetiger').slice(1), ['43', 'whitetiger', undefined]);
  assert.equal(TOKEN_RE.exec('Token:athena_s42_spritemastery_token_generic')[2], 'generic');
  assert.equal(TOKEN_RE.exec('Token:athena_s44_something_else'), null);
});

test('this season: the token names the exact variant', () => {
  const r = mapSprites([tok('Token:athena_s44_spritemastery_token_ghostsprite_gummy'), tok('Token:athena_s44_spritemastery_token_ghostsprite_gold'), tok('Token:athena_s44_spritemastery_token_burdeesprite_base'), tok('Token:athena_s44_spritemastery_token_watersprite_galaxy'), tok('Token:athena_s44_spritemastery_token_drspritemdsprite_infinite'), tok('Token:athena_s44_spritemastery_token_durrsprite_base')], dataset);
  assert.deepEqual(Object.keys(r.owned).sort(), ['Burdee_Variant_Base', 'Forageable_Variant_Base', 'GhostSprite_Variant_Candy', 'GhostSprite_Variant_Gold', 'Triage_Variant_I', 'Water_Variant_Galaxy']);
  assert.equal(r.unknown.length, 0);
  assert.equal(r.counts.sprites, 5);
});

test('older seasons: numbered steps resolve to the variant the game rewards for that step', () => {
  const r = mapSprites([tok('Token:athena_s42_spritemastery_token_crown'), tok('Token:athena_s42_spritemastery_token_crown_01'), tok('Token:athena_s42_spritemastery_token_crown_07'), tok('Token:athena_s43_spritemastery_token_peelybones_03'), tok('Token:athena_s43_spritemastery_token_starlight')], dataset);
  assert.deepEqual(Object.keys(r.owned).sort(), ['CrownSprite_Variant_A', 'CrownSprite_Variant_CheatMaster', 'CrownSprite_Variant_TrickTreat', 'PeelyBones_Variant_A', 'StarLight_Variant_A']);
  for (const v of Object.values(r.owned)) assert.equal(v.src, 'epic');
});

test('generic tokens are ignored and unknown chains are reported, not guessed', () => {
  const r = mapSprites([tok('Token:athena_s42_spritemastery_token_generic'), tok('Token:athena_s42_spritemastery_token_obsession_02'), tok('Token:athena_s42_spritemastery_token_obsession_06')], dataset);
  assert.deepEqual(Object.keys(r.owned), []);
  assert.equal(r.unknown.length, 1);
  assert.equal(r.unknown[0].chain, 'obsession');
  assert.equal(r.unknown[0].tokens, 2);
});

test('epic module builds without a keychain and reports disconnected', () => {
  const create = require('../src/main/epic.cjs');
  const e = create({ app: { getVersion: () => '0.3.0', getPath: () => 'C:/nonexistent/polaris-test' }, get: () => null, set: () => {}, send: () => {}, notify: () => {}, safeStorage: null, openExternal: () => {}, loadSprites: async () => dataset });
  assert.deepEqual(e.state(), { connected: false, account: null, login: null, syncing: false, encrypted: false, syncError: null });
});

test('numbered mastery steps resolve through the dataset table when it has one', () => {
  const ds = { ...dataset, mastery: { crown: { '': 'CrownSprite_Variant_A', '02': 'CrownSprite_Variant_Gold' } } };
  const r = mapSprites([tok('Token:athena_s42_spritemastery_token_crown'), tok('Token:athena_s42_spritemastery_token_crown_02')], ds);
  assert.deepEqual(Object.keys(r.owned).sort(), ['CrownSprite_Variant_A', 'CrownSprite_Variant_Gold']);
});
