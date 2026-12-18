// Turns mapmine JSON dumps of the sprite (extractable) tables into data/sprites/sprites.json for the Sprites page.
//   node tools/mapmine/build-sprites.cjs <esd.json> <season-tables.json> <boons.json> <sprite-tables.json> [aes.json]
// esd.json          = every ESD_*.uasset (mapmine json mode)                 season-tables.json = DT_SpriteAssetRegistry*, DT_*RelicsBackendData,
// boons.json        = ST_SpriteBoons + PAID stubs + level-up rates             DT_VariantWeights*, DT_SpriteMappingActivation_Ch8S1, LET_Sprites_*
// sprite-tables.json = Ch8S1 DT_ExtractionPoints, GameData, ScalablePerks.   Icons come from tools/mapmine/icons-raw/sprites (mapmine tex mode).
const fs = require('fs'), path = require('path');
const [,, esdFile, seasonFile, boonFile, tableFile, aesPath = 'tools/mapmine/aes.json'] = process.argv;
// the installed build (the pipeline knows it); the keys' build can lag a patch by hours
const build = process.env.POLARIS_BUILD || (fs.existsSync(aesPath) ? JSON.parse(fs.readFileSync(aesPath, 'utf8')).data.build : '');
const sections = (f) => fs.readFileSync(f, 'utf8').split(/^## /m).slice(1).map(s => { const h = s.split('\n')[0].trim(); let j = null; try { j = JSON.parse(s.slice(s.indexOf('\n') + 1)); } catch { } return { path: h, name: h.split('/').pop().replace('.uasset', ''), j }; }).filter(s => s.j);
const rowsOf = (sec) => (sec.j.find(e => e.Rows) || {}).Rows || {};
const txt = (t) => t ? (t.SourceString || t.LocalizedString || t.CultureInvariantString || '') : '';
const assetName = (p) => (p || '').split('.').pop();

const SEASONS = {
  SpriteLibrary_CH7S3: { key: 'ch7s3', name: 'Chapter 7 Season 3', short: 'C7S3' },
  SpriteLibrary_Ch7S4: { key: 'ch7s4', name: 'Chapter 7 Season 4', short: 'C7S4' },
  SpriteLibrary_Ch7MS: { key: 'ch7ms', name: 'Chapter 7 Mini Season (Pirates)', short: 'C7MS' },
  SpriteLibrary_Ch8S1: { key: 'ch8s1', name: 'Chapter 8 Season 1', short: 'C8S1' },
};
// Calendar flags from DT_SpriteMappingActivation_Ch8S1. The flags are switched by Epic's backend calendar; the dates we know
// come from Epic's in-game release calendar for this season (unknown ones are left null and shown as "date to be announced").
const ROTATIONS = {
  Ch8S1_Sprites_SeasonStartEnd: { label: 'All season', from: '2026-11-29', until: null, order: 0 },
  Ch8S1_Sprites_Rotating00: { label: 'Unvault drop 1', from: '2026-12-05', until: '2027-01-08', order: 1 },
  Ch8S1_Sprites_Rotating01: { label: 'Unvault drop 2', from: '2026-12-12', until: '2027-01-08', order: 2 },
  // Winterfest's seasonal sprites (Pepp, Chiri, Snowbud, Glitch), new in v44.10 with drop 2; the end date isn't announced
  Ch8S1_Sprites_Seasonal00: { label: 'Winterfest', from: '2026-12-17', until: null, order: 2.5 },
  // the Frozen variants of the Chapter 8 sprites: a Winterfest rotation of their own, drop 3 on Dec 24 (Epic's
  // Ch8S1_Sprites_Drop03_CS "coming soon" flag runs until then; fortnite.gg shows the same date)
  Ch8S1_Sprites_Seasonal01: { label: 'Frozen variants', from: '2026-12-24', until: null, order: 2.6 },
  Ch8S1_Sprites_Rotating02: { label: 'Unvault drop 3', from: '2027-01-08', until: null, order: 3 },
  Ch8S1_Sprites_Rotating03: { label: 'Unvault drop 4', from: null, until: null, order: 4 },
  Ch8S1_Sprites_Rotating04: { label: 'Unvault drop 5', from: null, until: null, order: 5 },
};
// The in-game Sprite Release Calendar's drops (DT_SpriteReleaseCalendar_Ch8S1 "ComingSoon" flags). A drop's sprites are
// either known ones coming back, or placeholders for sprites a later update adds (NewBaseSprite_44-10_00: a new sprite in
// v44.10), shown as "new sprite" until that update names them. Dates: the day Epic's calendar shows for the drop, or the
// update's published target date for drops that ship with an update; unknown ones stay null ("date to be announced").
const DROPS = {
  Ch8S1_Sprites_Drop01_CS: { label: 'Drop 1', date: '2026-12-12' },
  Ch8S1_Sprites_Drop02_CS: { label: 'Drop 2', date: '2026-12-17', update: '44.10' },
  Ch8S1_Sprites_Drop03_CS: { label: 'Drop 3', date: null, update: '44.10' },
  Ch8S1_Sprites_Drop04_CS: { label: 'Drop 4', date: '2027-01-08', update: '44.20' },
  Ch8S1_Sprites_Drop05_CS: { label: 'Drop 5', date: null }, Ch8S1_Sprites_Drop06_CS: { label: 'Drop 6', date: null },
  Ch8S1_Sprites_Drop07_CS: { label: 'Drop 7', date: null }, Ch8S1_Sprites_Drop08_CS: { label: 'Drop 8', date: null },
  Ch8S1_Sprites_Drop09_CS: { label: 'Drop 9', date: null },
};
// Every rotation the game files use, not only the ones typed above: a new season or event (Winterfest's Seasonal00 came
// with v44.10) gets an entry named from its key, with no dates. Polaris takes the real on/off times from Epic's live
// calendar (server live.ts, lib/sprites.js applyLive), so a new rotation needs no code change to show up right.
function autoLabel(k) {
  const m = /_Sprites_([A-Za-z]+?)(\d+)$/.exec(k); if (!m) return k.replace(/_/g, ' ');
  const n = +m[2] + 1, kind = m[1];
  return kind === 'Rotating' ? `Unvault drop ${n}` : kind === 'Seasonal' ? `Seasonal event ${n}` : `${kind.replace(/([a-z])([A-Z])/g, '$1 $2')} ${n}`;
}
function allRotations() {
  const out = { ...ROTATIONS }; let order = Math.max(0, ...Object.values(ROTATIONS).map((r) => r.order || 0));
  for (const sp of sprites) for (const k of [sp.rotation, ...(sp.variants || []).map((v) => v.rotation)]) if (k && !out[k]) out[k] = { label: autoLabel(k), from: null, until: null, order: ++order };
  return out;
}
// calendar rows -> { flag: { label, date, update, sprites: [mapping ids of known sprites], newSprites, newVariants, versions } }
function calendarDrops(rows) {
  const out = {};
  for (const r of Object.values(rows || {})) {
    const f = r.ComingSoonCalendarEventFlag; if (!f || f === 'None') continue;
    const d = (out[f] ||= { ...(DROPS[f] || { label: f.replace(/^.*_(Drop\d+)_CS$/, '$1'), date: null }), flag: f, sprites: [], newSprites: 0, newVariants: 0, versions: [] });
    const m = /^New(BaseSprite|Variant)_(\d+)-(\d+)_\d+$/.exec(r.MappingID || '');
    if (m) { if (m[1] === 'Variant') d.newVariants++; else d.newSprites++; const v = `${m[2]}.${m[3]}`; if (!d.versions.includes(v)) d.versions.push(v); }
    else if (r.MappingID && !r.bDisplayAsVariant) d.sprites.push(r.MappingID);
  }
  return out;
}
const VARIANT_KIND = { Base: 'Standard', A: 'Standard', I: 'Infinite', Gold: 'Gold', Candy: 'Gummy', Galaxy: 'Galaxy', Galactic: 'Galaxy', Gem: 'Gem', Holofoil: 'Holofoil', Holo: 'Holofoil', Quack: 'Quack', Cube: 'Cube', CheatMaster: 'Cheat Master', CM: 'Cheat Master', LootHacker: 'Loot Hacker', Reaper: 'Reaper', TrickTreat: 'Trick or Treat', Cursed: 'Cursed', Jeweled: 'Fortune', LiquidGold: 'Liquid Gold', Special: 'Special' };

const esd = sections(esdFile), season = sections(seasonFile), boons = sections(boonFile), tables = sections(tableFile);
// --- string table + perk stubs
const strings = {};
for (const s of boons) for (const e of s.j) if (e.StringTable) Object.assign(strings, e.StringTable.KeysToEntries || e.StringTable.KeysToMetaData || {});
const stubs = {};
for (const s of boons) for (const e of s.j) if (e.Type === 'FortPlayerAugmentItemDefinition') stubs[s.name] = { name: txt(e.Properties.ItemName), desc: txt(e.Properties.ItemDescription) };
const perkOf = (augObj) => {
  if (!augObj) return null;
  const obj = ((augObj.ObjectName || '').match(/'([^']+)'/) || [, assetName(augObj.ObjectName)])[1];
  const key = obj.replace(/^Stub_/, '');
  const name = strings[key + '.PerkName'] || strings[key + '.ItemName'] || stubs[obj]?.name || stubs[key]?.name || null;
  const desc = strings[key + '.ItemDescription'] || stubs[obj]?.desc || stubs[key]?.desc || null;
  return name || desc ? { key, name, desc } : { key, name: null, desc: null };
};
// --- per-season tables
const registry = new Map(); // asset path (no ext) -> { mappingId, parent, plugin }
const backend = new Map(), weights = new Map(), activation = new Map(), releaseRows = {};
for (const s of season) {
  const plugin = (s.path.match(/GameFeatures\/([^/]+)/) || [])[1];
  if (/DT_SpriteAssetRegistry/.test(s.name)) for (const r of Object.values(rowsOf(s))) registry.set(r.Asset.AssetPathName.split('.')[0], { mappingId: r.MappingID, parent: r.ParentMappingID === 'None' ? null : r.ParentMappingID, plugin });
  if (/RelicsBackendData/.test(s.name)) for (const [k, r] of Object.entries(rowsOf(s))) backend.set(k, { cost: r.SummonCost, starter: !!r.bIsStarter, seasonalDex: r.SeasonalDexNumber >= 0 ? r.SeasonalDexNumber : null });
  if (/DT_VariantWeights/.test(s.name)) for (const r of Object.values(rowsOf(s))) weights.set(r.VariantDefinition.AssetPathName.split('.')[0], r.Weight);
  if (/ReleaseCalendar/.test(s.name)) Object.assign(releaseRows, rowsOf(s));
  if (/MappingActivation/.test(s.name)) for (const r of Object.values(rowsOf(s))) activation.set(r.MappingID, { flag: r.ActivationCalendarEventFlag, soon: r.ComingSoonCalendarEventFlag, leaving: r.LeavingSoonCalendarEventFlag, enabled: !!r.bIsEnabledForCurrentRelease });
}
// roaming spawn tiers (Ch8S1 Lager table) + tier weights. A wild sprite's weight is its own Value times its tier's curve
// (Stitchup 20 x common 1, Durrry 12 x uncommon 0.5, Glitch 1 x rare 0.1, Fin 0.00001 x common 1): the tier alone is not it
const roam = new Map(); let tierW = {};
for (const s of tables) if (/SpriteLibrary_GameData_Ch8S1/.test(s.name)) for (const [k, r] of Object.entries(rowsOf(s))) { const m = k.match(/RoamingSprites\.(\w+)$/); if (m) tierW[m[1]] = r.Keys[0].Value; }
for (const s of season) if (/LET_Sprites_Ch8S1$/.test(s.name)) for (const e of (rowsOf(s).RoamingSprites || {}).EventDatas || []) { const sprite = assetName(e.EventData.AssetPathName).replace(/^LagerEventData_CH8S1Sprites_/, '').replace(/_Roaming$/, ''); const tier = (e.Weight.Curve?.RowName || '').split('.').pop() || null; roam.set(sprite, { tier, weight: e.Weight.Value * (tier ? tierW[tier] ?? 1 : 1) }); }
// loot lists (SpriteLibrary_LootPackages): which chest kinds can drop each variant, as a share of that list
const LOOT = { LIST_Chest_Sprites: 'chest', LIST_Rotating_Chest_Sprites: 'chest_rotating', LIST_SpriteChest: 'sprite_chest', LIST_AncientSpriteChest: 'ancient_chest', LIST_Meteor: 'meteor' };
const lootLists = {};
for (const s of season) if (/SpriteLibrary_LootPackages/.test(s.name)) for (const r of Object.values(rowsOf(s))) { const kind = LOOT[r.LootPackageID]; const item = r.ItemDefinition?.AssetPathName?.split('.')[0]; if (kind && item && r.Weight > 0) (lootLists[kind] = lootLists[kind] || []).push([item, r.Weight]); }
const lootShare = (asset) => { const o = {}; for (const [kind, rows] of Object.entries(lootLists)) { const tot = rows.reduce((n, r) => n + r[1], 0); const w = rows.filter(r => r[0] === asset).reduce((n, r) => n + r[1], 0); if (w) { const pct = w / tot * 100; o[kind] = pct >= 1 ? Math.round(pct * 10) / 10 : +pct.toPrecision(2); } } return Object.keys(o).length ? o : null; };
const points = new Map(); for (const s of tables) if (/DT_ExtractionPoints/.test(s.name)) for (const [k, r] of Object.entries(rowsOf(s))) points.set(k, r.Keys.map(x => x.Value));
const perks = {}; for (const s of tables) if (/ScalablePerks/.test(s.name)) for (const [k, r] of Object.entries(rowsOf(s))) perks[k.replace(/^SpriteBoons\./, '')] = r.Keys.map(x => [x.Time, x.Value]);
let levelXp = null; for (const s of boons) if (/LevelUpRates/.test(s.name)) { const r = rowsOf(s)['ExtractableSprite.DefaultRates']; if (r) levelXp = r.Keys.filter(k => k.Time <= 5).map(k => k.Value); }

// A variant's name as the game shows it: some variant definitions spell their sprite differently from the sprite itself
// (v44.10: "Infinite Glytch", "Frozen Burdee" for Glitch and Burdie); the game, and fortnite.gg, say "Infinite Glitch"
const variantName = (name, kind, sprite) => {
  if (!name) return sprite;
  const base = sprite.replace(/ Sprite$/, '');
  return kind !== 'Standard' && name.startsWith(kind + ' ') && !name.toLowerCase().includes(base.toLowerCase()) ? `${kind} ${sprite}` : name;
};

// --- sprites
const iconsDir = process.env.POLARIS_SPRITE_ICONS_RAW || 'tools/mapmine/icons-raw/sprites';
const OUT_FILE = process.env.POLARIS_OUT ? path.join(process.env.POLARIS_OUT, 'sprites', 'sprites.json') : 'data/sprites/sprites.json';
const iconFile = (p) => { const n = assetName(p); for (const c of [n, n + '_L', n.replace(/_L$/, '')]) if (n && fs.existsSync(path.join(iconsDir, c + '.png'))) return c; return null; };
const defs = new Map();
for (const s of esd) {
  const e = s.j.find(x => x.Properties && (x.Properties.ItemName || x.Properties.DexNumber != null)); if (!e) continue;
  const p = e.Properties, plugin = (s.path.match(/GameFeatures\/([^/]+)/) || [])[1];
  const assetPath = '/' + plugin.replace(/^SpriteLibrary_/, 'SpriteLibrary_') + '/' + s.path.split('/Content/')[1].replace('.uasset', '');
  const dl = p.DataList || [];
  const icons = dl.map(d => d.LargeIcon?.AssetPathName).filter(Boolean), smallIcons = dl.map(d => d.Icon?.AssetPathName).filter(Boolean);
  defs.set(assetPath, {
    asset: assetPath, file: s.name, plugin, parentAsset: p.ParentExtractableDefinition?.AssetPathName?.split('.')[0] || null,
    name: txt(p.ItemName), desc: txt(p.ItemDescription), hint: txt(p.AcquisitionHintText), dex: p.DexNumber ?? null, secret: !!p.bIsSecret,
    rarity: (dl.map(d => d.Rarity).find(Boolean) || 'EFortRarity::Common').split('::').pop(),
    acquisition: (p.AcquisitionType || '').split('::').pop() || 'Extraction',
    perk: perkOf(p.PossibleAugments?.[0]?.Augment), pointsRow: p.RelicPointsOnExtraction?.RowName || null,
    icon: iconFile(icons[0]) || iconFile(smallIcons[0]), tags: dl.flatMap(d => d.Tags || []).filter(t => /^Sprites\.Extractable\./.test(t)),
  });
}
// registry rows are the authoritative list; an ESD without a registry row is unused by the game and skipped
const sprites = [];
const byMapping = new Map();
for (const [asset, reg] of registry) {
  const d = defs.get(asset); if (!d) { console.warn('registry asset without ESD dump: ' + asset); continue; }
  d.mappingId = reg.mappingId; d.parentMapping = reg.parent; byMapping.set(reg.mappingId, d);
}
for (const d of byMapping.values()) if (!d.parentMapping) {
  const sz = SEASONS[d.plugin] || { key: d.plugin, name: d.plugin, short: d.plugin };
  const act = activation.get(d.mappingId) || null;
  const codename = d.file.replace(/^ESD_/, '').replace(/Sprite$/, '');
  const spawn = roam.get(d.file.replace(/^ESD_/, '')) || null;
  sprites.push({
    id: d.mappingId, codename, name: d.name, season: sz.key, rarity: d.rarity, dex: d.dex, desc: d.desc, hint: d.hint || null,
    perk: d.perk, icon: d.icon, acquisition: d.acquisition, secret: d.secret,
    rotation: act ? act.flag : null, enabled: act ? act.enabled : false, leaving: act?.leaving || null, soon: act?.soon || null,
    spawn, variants: [],
  });
}
const parentOf = new Map(sprites.map(s => [s.id, s]));
for (const d of byMapping.values()) if (d.parentMapping) {
  const sp = parentOf.get(d.parentMapping); if (!sp) { console.warn('variant without parent: ' + d.mappingId); continue; }
  const suffix = (d.file.match(/_Variant_(\w+)$|_Variation_(\w+)$/) || [])[1] || (d.file.match(/_Variation_(\w+)$/) || [])[1] || 'Base';
  const be = backend.get(d.mappingId) || backend.get(d.file.replace(/^ESD_/, '')) || null;
  const act = activation.get(d.mappingId) || activation.get(sp.id) || null;
  const pts = points.get(d.mappingId) || points.get(d.file.replace(/^ESD_/, '')) || null;
  sp.variants.push({
    id: d.mappingId, kind: VARIANT_KIND[suffix] || suffix, name: variantName(d.name, VARIANT_KIND[suffix] || suffix, sp.name), rarity: d.rarity, icon: d.icon || sp.icon, secret: d.secret || sp.secret,
    cost: be?.cost ?? null, starter: be?.starter || false, seasonalDex: be?.seasonalDex ?? null, weight: weights.get(d.asset) ?? null,
    dust: pts ? { base: pts[0], max: pts[pts.length - 1] } : null, perk: d.perk && d.perk.key !== sp.perk?.key ? d.perk : null,
    enabled: act ? act.enabled : sp.enabled, rotation: act ? act.flag : sp.rotation, loot: lootShare(d.asset),
  });
}
for (const s of sprites) {
  const order = { Standard: 0, Infinite: 1 };
  s.variants.sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2) || a.kind.localeCompare(b.kind));
  const tot = s.variants.reduce((n, v) => n + (v.weight || 0), 0);
  if (tot) for (const v of s.variants) if (v.weight != null) v.chance = Math.round(v.weight / tot * 1000) / 10;
}
sprites.sort((a, b) => (a.enabled === b.enabled ? 0 : a.enabled ? -1 : 1) || (ROTATIONS[a.rotation]?.order ?? 9) - (ROTATIONS[b.rotation]?.order ?? 9) || (a.dex ?? 999) - (b.dex ?? 999));

const out = {
  build, extracted: new Date().toISOString(),
  source: 'Extractable definitions, registries, variant weights, backend costs, spawn tables and the mapping activation calendar read from the installed game files.',
  seasons: Object.values(SEASONS), rotations: allRotations(), drops: calendarDrops(releaseRows), roamingTiers: tierW, levelXp, lootLists: Object.fromEntries(Object.entries(lootLists).map(([k, v]) => [k, v.length])), perkScaling: perks,
  counts: { sprites: sprites.length, variants: sprites.reduce((n, s) => n + s.variants.length, 0), live: sprites.filter(s => s.enabled).length },
  sprites,
};
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(out));
fs.writeFileSync(path.join(process.env.SPRITE_ICON_LIST || 'tools/mapmine', 'sprite-icons-needed.txt'), [...new Set(sprites.flatMap(s => [s.icon, ...s.variants.map(v => v.icon)]).filter(Boolean))].join('\n'));
console.log(`build ${build}: ${out.counts.sprites} sprites, ${out.counts.variants} variants, ${out.counts.live} live now (${(fs.statSync(OUT_FILE).size / 1024).toFixed(0)} KB)`);
const noIcon = sprites.flatMap(s => [s, ...s.variants]).filter(x => !x.icon).map(x => x.id); if (noIcon.length) console.log('no icon: ' + noIcon.join(', '));
const noPerk = sprites.filter(s => !s.perk?.name).map(s => s.id + '(' + s.perk?.key + ')'); if (noPerk.length) console.log('no perk name: ' + noPerk.join(', '));
for (const s of sprites) console.log(`  ${s.enabled ? 'LIVE ' : '     '} ${String(s.dex).padStart(3)} ${s.season} ${s.rarity.padEnd(9)} ${s.name.padEnd(28)} ${(s.rotation || '-').replace('Ch8S1_Sprites_', '').padEnd(15)} ${s.spawn ? s.spawn.tier : ''} perk=${s.perk?.name || '?'}  variants: ${s.variants.map(v => v.kind + (v.cost ? '/' + v.cost : '') + (v.chance != null ? '/' + v.chance + '%' : '')).join(' ')}`);
