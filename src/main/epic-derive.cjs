// What an account's Fortnite profiles say, in Polaris terms: the locker, styles, quests, seasons, passes, V-Bucks and
// mastered sprites. Pure: no network, no files. The app runs it on the PC (epic.cjs); the website runs the same code in
// the browser (tools/web/build.cjs wraps it), so both read a profile the same way.
const { mapSprites } = require('./epic-sprites.cjs');
const { derivePasses } = require('./passes-lib.cjs');
const winterfest = require('./winterfest-lib.cjs');

// What the profiles say, in Polaris terms. Sprite ownership lives in profile items whose template ids name the
// sprite; the exact family is recorded in spriteCandidates on each sync so the mapping can be checked against the dataset.
function derive(profiles, dataset) {
  const athena = profiles.athena || { items: {}, stats: { attributes: {} } };
  const items = Object.values(athena.items || {});
  const attrs = athena.stats?.attributes || {};
  const locker = [], lockerMeta = {}, styles = {};
  const spriteCandidates = {};
  for (const it of items) {
    const tid = String(it.templateId || ''); const [kind, rawId] = tid.split(':');
    if (!rawId) continue;
    // everything the locker holds: sidekicks are CosmeticMimosa, Festival items Sparks*, cars VehicleCosmetics_*, LEGO Juno*
    if (/^(Athena(Character|Backpack|Pickaxe|Glider|Dance|ItemWrap|LoadingScreen|MusicPack|Skydive|SkyDiveContrail|Pet|PetCarrier|Toy|Spray|Emoji|Sidekick|Shoe|Shoes|VehicleCosmetic)|CosmeticShoes|CosmeticMimosaC?|Sparks(Song|Guitar|Bass|Drums|Keyboard|Microphone|Aura)|VehicleCosmetics_\w+|JunoBuilding(Set|Prop))$/i.test(kind) && !/coldtrophy|sprite/i.test(rawId)) {
      const id = rawId.toLowerCase(); const a = it.attributes || {};
      const vs = (a.variants || []).filter(v => v && v.channel && v.owned?.length).map(v => [v.channel, v.owned]);
      if (vs.length) styles[id] = vs;
      locker.push(id); lockerMeta[id] = [Date.parse(a.creation_time || '') || 0, a.favorite ? 1 : 0, a.giftFromAccountId ? 1 : 0, a.item_seen === false ? 0 : 1, a.archived ? 1 : 0];
    }
    if (/sprite|extract|coldtrophy|relic|esd_|boon/i.test(tid) || /sprite|extract|relic/i.test(JSON.stringify(Object.keys(it.attributes || {})))) {
      (spriteCandidates[kind] ||= []).push({ id: rawId, q: it.quantity, a: compact(it.attributes) });
    }
  }
  for (const [k, v] of Object.entries(attrs)) if (/sprite|extract|relic|dex|creature/i.test(k)) spriteCandidates['stats.' + k] = typeof v === 'object' ? JSON.stringify(v).slice(0, 4000) : v;
  for (const [pid, p] of Object.entries(profiles)) if (pid !== 'athena') for (const it of Object.values(p.items || {})) { const tid = String(it.templateId || ''); if (/sprite|extract|coldtrophy|relic|esd_|creature/i.test(tid)) (spriteCandidates[pid + ':' + tid.split(':')[0]] ||= []).push({ id: tid.split(':')[1], q: it.quantity, a: compact(it.attributes) }); }
  const vb = Object.values((profiles.common_core || {}).items || {}).filter(i => /^Currency:Mtx/i.test(i.templateId || '')).reduce((n, i) => n + (i.quantity || 0), 0);
  const tokens = items.filter(i => /^Token:athena_s\d+_spritemastery_token_/i.test(i.templateId || ''));
  const sprites = dataset ? mapSprites(tokens, dataset) : { owned: {}, unknown: [], counts: { owned: 0, sprites: 0, unknown: 0 }, unmapped: true };
  sprites.tokens = tokens.length;
  const guidOf = new Map(Object.entries(athena.items || {}).map(([g, it]) => [it, g]));
  const quests = [];
  for (const it of items) {
    const tid = String(it.templateId || ''); if (!/^Quest:/i.test(tid)) continue;
    const a = it.attributes || {}; const id = tid.split(':')[1];
    const progress = {}; for (const [k, v] of Object.entries(a)) if (k.startsWith('completion_')) progress[k.slice(11)] = v;
    quests.push({ g: guidOf.get(it), id, state: a.quest_state || '', bucket: a.bucket || '', bundle: a.challenge_bundle_id || '', created: a.creation_time || null, changed: a.last_state_change_time || null, expires: a.expiry_time && a.expiry_time !== 'max' ? a.expiry_time : null, progress });
  }
  const bundles = [];
  for (const [g, it] of Object.entries(athena.items || {})) { const tid = String(it.templateId || ''); if (/^ChallengeBundle:/i.test(tid)) bundles.push({ g, id: tid.split(':')[1], quests: it.attributes?.grantedquestinstanceids || [] }); }
  const cc = (profiles.common_core || {}).stats?.attributes || {};
  const crew = (cc.subscriptions || []).map(x => x.subscriptionEndDate || x.endDate).filter(Boolean).sort().pop() || null;
  const career = (attrs.past_seasons || []).map(x => ({ season: x.seasonNumber, level: x.seasonLevel, book: x.bookLevel, xp: x.seasonXp, bought: !!x.purchasedVIP })).filter(x => x.season).sort((a, b) => a.season - b.season);
  const passes = derivePasses(items, attrs);
  const questInfo = { pinned: attrs.pinned_quest || null, rerolls: attrs.quest_manager?.dailyQuestRerolls ?? null, quests, bundles };
  const presents = winterfest.presents(athena, winterfest.winterOf(new Date().toISOString()));
  return { presents, locker: [...new Set(locker)], lockerMeta, styles, questInfo, career, passes, crew, lifetimeWins: attrs.lifetime_wins ?? null, bookLevel: attrs.book_level ?? null, season: attrs.season_num ?? null, level: attrs.accountLevel ?? attrs.level ?? null, seasonLevel: attrs.level ?? null, vbucks: vb, sprites, spriteCandidates: trim(spriteCandidates) };
}
const compact = (a) => { if (!a) return undefined; const o = {}; for (const [k, v] of Object.entries(a)) { if (['item_seen', 'favorite', 'archived'].includes(k)) continue; o[k] = typeof v === 'object' ? JSON.stringify(v).slice(0, 600) : v; } return o; };
const trim = (c) => { const o = {}; for (const [k, v] of Object.entries(c)) o[k] = Array.isArray(v) ? { count: v.length, sample: v.slice(0, 12) } : v; return o; };

module.exports = { derive, compact };
