// Turns mapmine dumps of the Chapter 8 Season 1 "Infinite" system (plugin codename BrightCalm) into data/infinite/infinite.json.
//   node tools/mapmine/build-infinite.cjs <dumpDir> [iconDir]
// dumpDir holds, each written by `mapmine json` (see tools/mapmine/README.md, "Infinite"):
//   bc-dump.json    the BrightCalm tables: DT_UI_BrightCalm_InfiniteLevelModifiers, DT_UI_BrightCalm_WorldModifiers(+Items, Categories),
//                   DT_BrightCalm_WorldModifierData, DT_BrightCalm_ExoticLootTier, DT_BrightCalm_ExoticLootPackage, BrightCalmGameData,
//                   BrightCalmChampionRewards, DT_BrightCalm_ChampionArrivalData, BrightCalmGameData_Override_{Solo,Duo,Squad},
//                   LegendaryPOIGameData, LegendaryPOITagsTable, InfinitePOITags_Staggered_Table, ST_UI_BrightCalm_Gameplay, StrTable_BrightCalm_InfiniteWeapons
//   wids.json       the 12 Infinite item definitions and their Legendary (SR) counterparts
//   pkgitems.json   every item the loot packages reference (names for consumables)
//   stats.json      TurtlePecanRangedWeapons(.uasset|_B.uasset)      athena-rw.json  Athena/Items/Weapons/AthenaRangedWeapons.uasset
// iconDir holds the PNGs from `mapmine tex` (weapon icons + the BrightCalm UI icons); they are copied to data/infinite/icons.
// Positions come from data/map/markers.json (tower doors, vault doors, vault chests, Infinite chests) and tools/mapmine/pois.json.
const fs = require('fs'), path = require('path');
const [, , dumpDir, iconDir] = process.argv;
if (!dumpDir) { console.error('usage: node build-infinite.cjs <dumpDir> [iconDir]'); process.exit(1); }
const ROOT = path.join(__dirname, '..', '..');
const OUT = process.env.POLARIS_OUT ? path.join(process.env.POLARIS_OUT, 'infinite') : path.join(ROOT, 'data', 'infinite');
const aesPath = process.env.POLARIS_AES || path.join(__dirname, 'aes.json');
// inputs built earlier in the same run win over the app's bundled copies
const firstOf = (...c) => c.find(f => f && fs.existsSync(f));
const BUNDLED = process.env.POLARIS_BUNDLED || path.join(ROOT, 'data');
const SPRITES_FILE = firstOf(process.env.POLARIS_OUT && path.join(process.env.POLARIS_OUT, 'sprites', 'sprites.json'), path.join(BUNDLED, 'sprites', 'sprites.json'));
const MARKERS_FILE = firstOf(process.env.POLARIS_OUT && path.join(process.env.POLARIS_OUT, 'map', 'markers.json'), path.join(BUNDLED, 'map', 'markers.json'));
const POIS_FILE = process.env.POLARIS_POIS || path.join(__dirname, 'pois.json');
// the installed build (the pipeline knows it); the keys' build can lag a patch by hours
const build = process.env.POLARIS_BUILD || (fs.existsSync(aesPath) ? JSON.parse(fs.readFileSync(aesPath, 'utf8')).data.build : '');

// ---- helpers over mapmine json dumps ("## path" headers between JSON export arrays)
const load = (file) => { const out = {}; let cur = null, buf = []; for (const line of fs.readFileSync(path.join(dumpDir, file), 'utf8').split('\n')) { if (line.startsWith('## ')) { if (cur) out[cur] = parse(buf); cur = line.slice(3).trim(); buf = []; } else buf.push(line); } if (cur) out[cur] = parse(buf); return out; };
const parse = (buf) => { const t = buf.join('\n').trim(); if (!t || t.includes(' FAIL ')) return null; try { return JSON.parse(t); } catch { return null; } };
const rowsOf = (exps) => { const dt = (exps || []).find(e => e.Rows); return dt ? dt.Rows : {}; };
const curves = (exps) => { const o = {}; for (const e of exps || []) for (const [k, v] of Object.entries(e.Rows || {})) o[k] = v.Keys ? v.Keys.map(x => [x.Time, x.Value]) : v; return o; };
const strings = (exps) => { const o = {}; for (const e of exps || []) if (e.StringTable) Object.assign(o, e.StringTable.KeysToEntries || {}); return o; };
const txt = (v) => v == null ? '' : typeof v === 'string' ? v : (v.SourceString ?? v.LocalizedString ?? v.CultureInvariantString ?? '');
const clean = (s) => String(s || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
const assetName = (p) => (p || '').split('/').pop().split('.')[0];
const at0 = (curve) => Array.isArray(curve) ? curve[0]?.[1] : curve;
const r1 = (n) => Math.round(n * 10) / 10, r2 = (n) => Math.round(n * 100) / 100;
const pct = (n) => Math.round(n * 1000) / 10;

const dump = load('bc-dump.json'), wids = Object.assign(load('wids.json'), load('pkgitems.json'));
const stats = Object.assign(load('stats.json'), fs.existsSync(path.join(dumpDir, 'athena-rw.json')) ? load('athena-rw.json') : {}, fs.existsSync(path.join(dumpDir, 'stats-extra.json')) ? load('stats-extra.json') : {});
// Epic's live hotfix over every table read here (loot, level modifiers, vault counts, overshield, weapon stats): the page
// shows what players get today, not what shipped with the update
const { readHotfix, applyHotfix } = require('./hotfix.cjs');
const HOT = readHotfix([process.env.POLARIS_OUT && path.join(process.env.POLARIS_OUT, 'updates', 'state.json'), path.join(BUNDLED, 'updates', 'state.json')].filter(Boolean));
const hotCells = applyHotfix(dump, HOT.rows) + applyHotfix(stats, HOT.rows) + applyHotfix(wids, HOT.rows);
const table = (re) => { const k = Object.keys(dump).find(p => re.test(p)); if (!k) throw new Error('missing table ' + re); return dump[k]; };
const statTables = {}; for (const [p, exps] of Object.entries(stats)) statTables[assetName(p)] = rowsOf(exps);
// the season's Battle Royale playlist (BrotherBouquet) builds its weapon table from TurtlePecanRangedWeapons_B with
// BrotherBouquetRangedWeaponsOverrides on top (COMP_BrotherBouquetRangedWeaponsOverrides_TurtlePecan): its rows win
const OVERRIDE = statTables.BrotherBouquetRangedWeaponsOverrides || {};
const statRow = (tbl, row) => OVERRIDE[row] || (statTables[tbl] || {})[row] || Object.values(statTables).map(t => t[row]).find(Boolean) || null;

// ---- items: every WID/AGID we know about, keyed by asset name
const items = {};
for (const [p, exps] of Object.entries(wids)) {
  if (!exps) continue;
  const e = exps.find(x => x.Properties && x.Properties.ItemName); if (!e) continue;
  const pr = e.Properties;
  const id = assetName(p);
  const dl = pr.DataList || [];
  const iconRef = (dl.find(d => d.Icon)?.Icon?.AssetPathName) || '';
  items[id] = {
    id, name: clean(txt(pr.ItemName)), desc: clean(txt(pr.ItemDescription)), short: clean(txt(pr.ItemShortDescription)),
    statRow: pr.WeaponStatHandle?.RowName || pr.DamageStatHandle?.RowName || null, statTable: ((pr.WeaponStatHandle || pr.DamageStatHandle)?.DataTable?.ObjectName || '').replace(/.*'(.*)'/, '$1'),
    ammo: assetName(pr.AmmoData?.AssetPathName || '').replace('AthenaAmmoData', ''),
    iconAsset: assetName(iconRef), type: e.Type,
  };
}
// explicit icon files for the Infinite items (the X variants carry no DataList icon; their Legendary twins do)
const ICON = {
  WID_Assault_TurtlePecan_Crownholder_Athena_X_mark: 'T_Icon_Weapons_Rifle_Crownholder_ui',
  WID_Assault_TurtlePecan_FeralCorgi_Striker_DPS_Athena_X: 'T-Icon-Weapons-Rifle-AssaultPaprika',
  WID_TurtlePecan_FastAR_X_EMP: 'T_Icon_Weapons_Rifle_FirstStrike_ui',
  WID_DMR_TurtlePecan_Thermal_Athena_X: 'T_Icon_Weapons_Rifle_WallWarden_ui',
  WID_TurtlePecan_Fang_Pistol_X: 'T_Icon_Weapons_Pistol_FillerGrunt',
  WID_TurtlePecan_LastGaspPistol_EX: 'T_Icon_Weapons_Pistol_LastGaspPistol_ui',
  WID_TurtlePecan_HammerDownSMG_Athena_X: 'T_Icon_Weapons_SMG_HammerDown_ui',
  WID_Shotgun_LoopSiphon_Athena_X: 'T_Icon_Weapons_Shotgun_LoopSiphon_ui',
  WID_Shotgun_TurtlePecan_ThunderPump_Athena_X: 'T-Icon-Weapons-CoreS23PumpShotgun',
  WID_TurtlePecan_RicochetSlugShotgun_Athena_X: 'T_Icon_Weapons_Shotgun_TheGambit_RicochetSlug_ui',
  WID_SMG_FirePetal_Athena_IX: 'T_Icon_Weapons_SMG_FirePetal',
  AGID_SuingClock_X: 'T_UI_BloomingPledge_Suingclock_Main',
};
// Infinite item -> its Legendary counterpart (for the stat comparison)
const TWIN = {
  WID_Assault_TurtlePecan_Crownholder_Athena_X_mark: 'WID_Assault_TurtlePecan_Crownholder_Athena_SR',
  WID_Assault_TurtlePecan_FeralCorgi_Striker_DPS_Athena_X: 'WID_Assault_TurtlePecan_FeralCorgi_Striker_DPS_Athena_SR',
  WID_TurtlePecan_FastAR_X_EMP: 'WID_TurtlePecan_FastAR_SR',
  WID_DMR_TurtlePecan_Thermal_Athena_X: 'WID_DMR_TurtlePecan_Thermal_Athena_SR',
  WID_TurtlePecan_Fang_Pistol_X: 'WID_TurtlePecan_Fang_Pistol_SR',
  WID_TurtlePecan_LastGaspPistol_EX: 'WID_TurtlePecan_LastGaspPistol_SR',
  WID_TurtlePecan_HammerDownSMG_Athena_X: 'WID_TurtlePecan_HammerDownSMG_Athena_SR',
  WID_Shotgun_LoopSiphon_Athena_X: 'WID_Shotgun_LoopSiphon_Athena_SR',
  WID_Shotgun_TurtlePecan_ThunderPump_Athena_X: 'WID_Shotgun_TurtlePecan_ThunderPump_Athena_SR',
  WID_TurtlePecan_RicochetSlugShotgun_Athena_X: 'WID_TurtlePecan_RicochetSlugShotgun_Athena_SR',
  WID_SMG_FirePetal_Athena_IX: 'WID_SMG_FirePetal_Athena_SR',
  AGID_SuingClock_X: 'AGID_SuingClock_SR',
};
const CLASS = (id) => /Crossbow|Bow_/.test(id) ? 'Bow' : /Assault|FastAR/.test(id) ? 'Assault rifle' : /DMR/.test(id) ? 'DMR' : /Pistol/.test(id) ? 'Pistol' : /SMG/.test(id) ? 'SMG' : /Shotgun/.test(id) ? 'Shotgun' : /SuingClock|RemoteCar/.test(id) ? 'Gadget' : 'Weapon';
const statsOf = (it) => {
  const r = it && it.statRow ? statRow(it.statTable, it.statRow) : null; if (!r || !(r.DmgPB > 0 || r.FiringRate > 0)) return null; // gadgets: a non-damaging row
  const pellets = r.BulletsPerCartridge || 1;
  return { damage: r.DmgPB, pellets, headshot: r.DamageZone_Critical, fireRate: r.FiringRate, magazine: r.ClipSize, reload: r2(r.ReloadTime), ammoPerShot: r.AmmoCostPerFire || 1, dps: r1(r.DmgPB * pellets * r.FiringRate), perShot: r1(r.DmgPB * pellets), structure: r.EnvDmgPB };
};

// ---- level table (DT_UI_BrightCalm_InfiniteLevelModifiers + WorldModifiers + WorldModifierItems)
const modifiers = rowsOf(table(/UI_BrightCalm_WorldModifiers\.uasset/));
const modItems = rowsOf(table(/BrightCalmGameplay_WorldModifierItems\.uasset/));
const byTag = {}; for (const [k, r] of Object.entries(modifiers)) byTag[r.ModifierTag.TagName] = { key: k, text: clean(txt(r.ModifierDescription)) };
const itemsByTag = {}; for (const r of Object.values(modItems)) (itemsByTag[r.ModifierTag.TagName] ||= []).push(r.ItemDefinitionId.PrimaryAssetName);
const sprites = JSON.parse(fs.readFileSync(SPRITES_FILE, 'utf8'));
const variantOf = (primaryName) => { const want = primaryName.replace(/Sprite_Variant_I$/, '_Variant_I'); for (const s of sprites.sprites) for (const v of s.variants) if (v.id === want) return { id: v.id, sprite: s.name, name: v.name || `${s.name} (Infinite)`, icon: v.icon, rarity: v.rarity || s.rarity, perk: v.perk?.name || s.perk?.name || null, perkDesc: v.perk?.desc || s.perk?.desc || null, dex: s.dex }; return { id: want, sprite: want, name: want, icon: null }; };
const overshield = curves(table(/BrightCalmChampionRewards/))['ChampionArrivial.RegeneratingOvershieldAmount'];
const levelRows = rowsOf(table(/InfiniteLevelModifiers/));
const ladder = rowsOf(table(/BrightCalm_WorldModifierData/));
const levels = Object.values(levelRows).sort((a, b) => a.InfiniteLevel - b.InfiniteLevel).map(r => {
  const L = r.InfiniteLevel;
  const tags = r.ModifierTags.map(t => t.TagName);
  const pick = (cat) => tags.filter(t => t.includes(`.WorldModifier.${cat}.`));
  const towers = ladder[L]?.ChampionVaultCount ?? Number((byTag[pick('Towers')[0]]?.text || '0').match(/\d+/)?.[0] || 0);
  const temples = ladder[L]?.ChampionPOICount ?? Number((byTag[pick('InfiniteTemples')[0]]?.text || '0').match(/\d+/)?.[0] || 0);
  const weaponTags = pick('Weapons'), spriteTags = pick('Sprites');
  return {
    level: L, maxShield: r.MaxShieldAmount, overshield: overshield.find(([t]) => t === L)?.[1] ?? null,
    towersOpen: towers, templesOpen: temples, towersText: byTag[pick('Towers')[0]]?.text || '', templesText: byTag[pick('InfiniteTemples')[0]]?.text || '',
    weapons: weaponTags.flatMap(t => itemsByTag[t] || []), weaponsText: weaponTags.map(t => byTag[t]?.text).filter(Boolean).join(', '),
    sprites: spriteTags.flatMap(t => (itemsByTag[t] || []).map(variantOf)),
  };
});

// ---- weapons: the 12 Infinite items with stats and their Legendary twins
const unlockLevel = (id) => levels.find(l => l.weapons.includes(id))?.level ?? null;
// the typed list, plus anything a level hands out that it doesn't know yet (a new update's Infinite item: its Legendary
// twin is the same name with _SR, its picture the twin's own icon)
const twinOf = (id) => TWIN[id] || id.replace(/_X_mark$|_X_EMP$|_EX$|_IX$|_X$/, '_SR');
const weaponIds = [...new Set([...Object.keys(TWIN), ...levels.flatMap(l => l.weapons)])];
const weapons = weaponIds.map(id => {
  const it = items[id] || { id, name: id, desc: '' }; const twin = items[twinOf(id)] || {};
  const icon = ICON[id] ? ICON[id] + '.png' : twin.iconAsset ? twin.iconAsset + '.png' : it.iconAsset ? it.iconAsset + '.png' : null;
  const w = { id, name: it.name, baseName: twin.name || it.name.replace(/^Infinite /, ''), class: CLASS(id), ammo: it.ammo || null, desc: it.desc, short: it.short || null, perk: it.desc, icon, unlockLevel: unlockLevel(id), uiText: levels.find(l => l.weapons.includes(id))?.weaponsText || '' };
  w.stats = statsOf(it); w.legendary = { id: twinOf(id), name: twin.name || null, desc: twin.desc || null, stats: statsOf(twin) };
  return w;
}).sort((a, b) => (a.unlockLevel ?? 99) - (b.unlockLevel ?? 99) || a.name.localeCompare(b.name));
const weaponName = (id) => items[id]?.name || id;

// ---- loot: tiers + packages (DT_BrightCalm_ExoticLootTier / Package)
const tiers = Object.values(rowsOf(table(/ExoticLootTier/))), packages = Object.values(rowsOf(table(/ExoticLootPackage/)));
const pkg = (id) => packages.filter(p => p.LootPackageID === id && p.Weight > 0);
const entryId = (p) => assetName(p.ItemDefinition?.AssetPathName) || (p.LootPackageCall || '').replace(/^LIST_Item_/, '') || null;
const rarityOf = (id) => /HeroItems/.test(id) ? 'Boss item' : /_IX$|_X$|_X_|_EX$|_X_mark/.test(id) ? 'Infinite' : /_SR/.test(id) ? 'Legendary' : /_VR/.test(id) ? 'Epic' : /_R$/.test(id) ? 'Rare' : 'Other';
const share = (rows) => { const tot = rows.reduce((a, p) => a + p.Weight, 0); return rows.map(p => ({ id: entryId(p), name: weaponName(entryId(p)), rarity: rarityOf(entryId(p)), weight: p.Weight, pct: pct(p.Weight / tot) })); };
const byRarity = (list) => { const o = {}; for (const e of list) o[e.rarity] = r1((o[e.rarity] || 0) + e.pct); return o; };
const tierOf = (group) => tiers.find(t => t.TierGroup === group);
const drops = (t) => t ? [t.NumLootPackageDropsRange.X, Math.round(t.NumLootPackageDropsRange.Y * 100) / 100] : null;

// what a container on one tier group rolls: each of the group's packages, weighted by its row (a 0 row never rolls)
const groupShare = (g) => {
  const rows = tiers.filter(t => t.TierGroup === g && t.Weight > 0), tot = rows.reduce((a, t) => a + t.Weight, 0), out = new Map();
  for (const t of rows) for (const e of share(pkg(t.LootPackage))) { const o = out.get(e.id) || { ...e, pct: 0 }; o.pct += e.pct * t.Weight / tot; out.set(e.id, o); }
  return [...out.values()];
};
const sumPct = (list) => r1(list.reduce((a, e) => a + e.pct, 0));
// the chance one roll on a tier group is an Infinite item, from the raw weights (no rounding on the way)
const infChance = (g) => {
  const rows = tiers.filter(t => t.TierGroup === g && t.Weight > 0), tot = rows.reduce((a, t) => a + t.Weight, 0);
  let f = 0; for (const t of rows) { const ps = pkg(t.LootPackage), all = ps.reduce((a, p) => a + p.Weight, 0), inf = ps.filter(p => rarityOf(entryId(p)) === 'Infinite').reduce((a, p) => a + p.Weight, 0); if (all) f += t.Weight / tot * inf / all; }
  return pct(f);
};
// a name for anything a package hands out: its own item, else its Infinite twin's name without "Infinite" (the Toy Car's
// Rare copy is only reached through a LIST_ row, so its own definition isn't read)
const itemName = (id) => /^LIST_Ammo/.test(id) ? 'Ammo' : items[id]?.name || (items[id.replace(/_(C|UC|R|VR|SR)$/, '_X')]?.name || '').replace(/^Infinite /, '') || id;
const perLevel = levels.map(({ level: L }) => {
  // the Infinite weapon in each open tower (and vault) rolls BrightCalm_EpicWeapons_WL<n>: its Epic package row weighs 0
  // and its _Infinite row 1, so it's always one of that level's Infinite weapons
  const tower = groupShare(`BrightCalm_EpicWeapons_WL${L}`);
  const pedestal = (tower.length ? tower : share(pkg(`BrightCalm_Exotics_WL${L}_Package`))).filter(e => e.rarity === 'Infinite');
  // the locked Infinite chests: BP_GSC_BrightCalm_WorldMod_Outcome_UnlockChests hands them ChampionLootTiers
  // BrightCalm_Reward_L<n> when an Infinite invades (the towers' own locked chests too)
  const vt = tierOf(`BrightCalm_Reward_L${L}`), rp = pkg(`BrightCalm_Reward_L${L}_Package`);
  const rw = share(pkg(`BrightCalm_Reward_L${L}_Weapons`));
  const extras = [...new Set(rp.filter(p => p.LootPackageCall !== `BrightCalm_Reward_L${L}_Weapons`).map(p => entryId(p)).filter(Boolean).map(itemName))];
  // floor loot: the level's floor tier rows; the Exotics row's share is the chance a weapon on the ground is Infinite
  const floor = tiers.filter(t => t.TierGroup === `BrightCalm_FloorLoot_WL${L}` && t.Weight > 0); const floorTot = floor.reduce((a, t) => a + t.Weight, 0);
  const floorXRows = floor.filter(t => /Exotics/.test(t.LootPackage)), floorX = floorXRows.reduce((a, t) => a + t.Weight, 0);
  const floorItems = floorXRows.length ? share(pkg(floorXRows[0].LootPackage)).filter(e => e.rarity === 'Infinite') : [];
  return {
    level: L,
    pedestal: pedestal.map(e => ({ id: e.id, name: e.name, pct: r1(e.pct) })), towerInfinite: tower.length ? infChance(`BrightCalm_EpicWeapons_WL${L}`) : sumPct(pedestal),
    lockedChest: { drops: drops(vt), weaponRolls: rp.filter(p => p.LootPackageCall === `BrightCalm_Reward_L${L}_Weapons`).length, rarity: byRarity(rw), anyInfinite: sumPct(rw.filter(e => e.rarity === 'Infinite')), pool: [...new Set(rw.filter(e => /^WID|^LIST_Item/.test(e.id)).map(e => e.name))], extras },
    floorLoot: { infinitePct: floorTot ? pct(floorX / floorTot) : 0, items: floorItems.map(e => ({ id: e.id, name: e.name, pct: floorTot ? pct(floorX / floorTot * e.pct / 100) : 0 })) },
  };
});
const poiPkg = (id, cat) => share(pkg(id).filter(p => p.LootPackageCategory === cat && /^WID|LIST_/.test(entryId(p) || '')));
const poiChests = {
  minor: { label: 'Infinite POI chest (small POI)', drops: drops(tierOf('BrightCalm_MinorIPOI')), slots: [poiPkg('BrightCalm_MinorIPOI_Package', 0), poiPkg('BrightCalm_MinorIPOI_Package', 1)].map(s => ({ rarity: byRarity(s), infinite: s.filter(e => e.rarity === 'Infinite').map(e => ({ id: e.id, name: e.name, pct: e.pct })) })) },
  major: { label: 'Infinite POI chest (large POI)', drops: drops(tierOf('BrightCalm_MajorIPOI')), slots: [poiPkg('BrightCalm_MajorIPOI_Package', 0), poiPkg('BrightCalm_MajorIPOI_Package', 1)].map(s => ({ rarity: byRarity(s), infinite: [] })) },
  fishing: { label: 'Fishing spot inside an Infinite POI', drops: drops(tierOf('BrightCalm_MinorIPOI_FishingSpot')), slots: [poiPkg('BrightCalm_MinorIPOI_FishingSpot_Package', 0)].map(s => ({ rarity: byRarity(s), infinite: s.filter(e => e.rarity === 'Infinite').map(e => ({ id: e.id, name: e.name, pct: e.pct })) })) },
};
// Infinity Vault sprite chest (BrotherBouquetLootPackages_Client): a vault holds one at BrightCalm.Vault.SpriteVariantChestChance and
// it gives one Infinite sprite variant. Each level's package is the level below at weight 100 plus that level's new sprite, so
// level 1 is Specks or Stitchup and Fin joins at 10, almost never. Levels without a package of their own are left out.
const bbKey = Object.keys(dump).find(p => /BrotherBouquetLootPackages_Client/.test(p));
const bbRows = bbKey ? Object.values(rowsOf(dump[bbKey])) : [];
const spritePkg = (id, seen = new Set()) => {
  if (seen.has(id)) return {}; seen.add(id);
  const rows = bbRows.filter(r => r.LootPackageID === id && r.Weight > 0), tot = rows.reduce((a, r) => a + r.Weight, 0), o = {};
  for (const r of rows) {
    const share = r.Weight / tot;
    if (r.LootPackageCall) for (const [k, p] of Object.entries(spritePkg(r.LootPackageCall, new Set(seen)))) o[k] = (o[k] || 0) + share * p;
    else { const k = assetName(r.ItemDefinition?.AssetPathName).replace(/^ESD_/, '').replace(/Sprite_Variant_I$/, '_Variant_I'); if (k) o[k] = (o[k] || 0) + share; }
  }
  return o;
};
const vaultSpriteChest = bbRows.length ? Object.fromEntries(levels.map(({ level: L }) => [L, spritePkg(`BrightCalm_SpriteChest_WL${L}_Package`)])
  .filter(([, o]) => Object.keys(o).length).map(([L, o]) => [L, Object.fromEntries(Object.entries(o).map(([k, p]) => [k, Math.round(p * 1e8) / 1e6]))])) : null;

// ---- places: towers (Infinite Ruins), temples (Infinity Vaults), Infinite chests, Infinite POIs
const markers = JSON.parse(fs.readFileSync(MARKERS_FILE, 'utf8'));
const pois = (JSON.parse(fs.readFileSync(POIS_FILE, 'utf8')).pois || []);
const layer = (key) => { for (const g of markers.groups) for (const c of g.cats) if (c.key === key) return c.points; return []; };
const dist = (a, b) => Math.hypot(a[0] - b.x, a[1] - b.y);
const nearest = (pt, filter) => { let best = null; for (const p of pois) { if (!filter(p)) continue; const d = dist(pt, p); if (!best || d < best.d) best = { name: p.name, d }; } return best ? { name: best.name, metres: Math.round(best.d / 100) } : null; };
const named = (p) => p.kind === 'named';
const towers = layer('tower').map(pt => ({ x: pt[0], y: pt[1], near: nearest(pt, named) }));
const templeSites = pois.filter(p => p.name === 'Infinity Vault');
const doors = layer('vault'), vchests = layer('vault_chest');
const temples = templeSites.map(site => ({ x: site.x, y: site.y, doors: doors.filter(d => dist(d, site) < 15000).length, chests: vchests.filter(d => dist(d, site) < 15000).length, near: nearest([site.x, site.y], named) }));
// a temple the landmark list doesn't name yet (v44.10 added a seventh): its vault doors, grouped, stand in for it
for (const d of doors) {
  if (temples.some(t => dist(d, t) < 15000)) continue;
  const here = { x: d[0], y: d[1] };
  temples.push({ x: d[0], y: d[1], doors: doors.filter(e => dist(e, here) < 15000).length, chests: vchests.filter(e => dist(e, here) < 15000).length, near: nearest(d, named) });
}
const lockedChests = layer('infinite_chest').map(pt => [pt[0], pt[1]]);
const tagNum = (t) => t.split('.').pop();
const poiByTag = {}; for (const p of pois) if (/POI\.Generic/.test(p.tag)) poiByTag[tagNum(p.tag)] = p;
const legendTags = rowsOf(table(/LegendaryPOITagsTable/)).Vega; const legendList = legendTags ? Object.values(legendTags)[0].map(t => tagNum(t.TagName)) : [];
const staggered = rowsOf(table(/InfinitePOITags_Staggered/));
const firstLevelFor = (tag) => { for (const [k, v] of Object.entries(staggered)) if (Object.values(v)[0].some(t => tagNum(t.TagName) === tag)) return Number(k); return null; };
const lg = curves(table(/LegendaryPOIGameData/));
const v = (k) => at0(lg[k]);
// code name -> place, from the gameplay tables (each code name's values are read below)
const POI_CODE = { '01': 'BarrierTown', '04': 'HomerunHomes', '02': 'Bluebell', '07': 'PepperFarms', '11': 'Cenote', '09': 'WaterTown', '06': 'PeelyVillage' };
const POI_EFFECT = {
  BarrierTown: `Energy barriers you can raise for ${v('Default.LegendaryPoi.BarrierTown.ShieldDuration')} s (back after ${v('Default.LegendaryPoi.BarrierTown.ShieldRespawnDelay')} s), patrol drones that burst for ${v('Default.LegendaryPoi.BarrierTown.Drone.ExplosionPlayerDamage')} damage in a ${v('Default.LegendaryPoi.BarrierTown.Drone.ExplosionRadius') / 100} m radius, and a rift that throws you ${v('Default.LegendaryPoi.BarrierTown.Rift.TeleportHeight') / 100} m into the air.`,
  HomerunHomes: `Goo that turns you invisible for ${v('Default.LegendaryPoi.HomerunHomes.Invis.Duration')} s.`,
  Bluebell: `A giant flower that regenerates ${v('Default.LegendaryPoi.Bluebell.GiantFlower.ShieldRegen.Amount')} shield every ${v('Default.LegendaryPoi.Bluebell.GiantFlower.ShieldRegen.Period')} s and pings everyone within ${v('Default.LegendaryPoi.Bluebell.GiantFlower.PingRadius') / 100} m for ${v('Default.LegendaryPoi.Bluebell.GiantFlower.PingDuration')} s.`,
  PepperFarms: `Spicy peppers: ${v('Default.LegendaryPoi.PepperFarms.SpicySpeedMult')}× speed for ${v('Default.LegendaryPoi.PepperFarms.SpicyTime')} s, and peppers that overheat after ${v('Default.LegendaryPoi.PepperFarms.OverheatTime')} s and blow up in an ${v('Default.LegendaryPoi.PepperFarms.ExplosionRadiusBase') / 100} m radius (${v('Default.LegendaryPoi.PepperFarms.BuildingDamage')} to builds, knocks players back). Infinite peppers are ${v('Default.LegendaryPoi.PepperFarms.ImmortalPepperScale')}× bigger.`,
  WaterTown: `Flopper spawns that respawn every ${v('Default.LegendaryPoi.WaterTown.Flopper.RespawnMin')}–${v('Default.LegendaryPoi.WaterTown.Flopper.RespawnMax')} s with ${v('Default.LegendaryPoi.WaterTown.Flopper.UsesMin')}–${v('Default.LegendaryPoi.WaterTown.Flopper.UsesMax')} uses, geysers, and a launch that fires you ${v('Default.LegendaryPoi.WaterTown.WilliePete.LaunchHeight') / 100} m up.`,
  Cenote: 'Changes its look when it turns Infinite; no extra gameplay rules are in the files for it.',
  // new in v44.10 (Peely's Point): forageable bananas
  PeelyVillage: `Bananas to forage, ${Math.round((v('Default.LegendaryPoi.PeelyVillage.Banana.SpawnChance') ?? 1) * 100)}% spawn chance at each spot.`,
};
const infinitePois = legendList.map(tag => { const p = poiByTag[tag]; const code = POI_CODE[tag]; return { tag, name: p?.name || tag, x: p?.x ?? null, y: p?.y ?? null, code, fromLevel: firstLevelFor(tag), effect: POI_EFFECT[code] || '' }; }).sort((a, b) => (a.fromLevel ?? 99) - (b.fromLevel ?? 99) || a.name.localeCompare(b.name));

// ---- mechanics constants (BrightCalmGameData and friends)
const gd = curves(table(/BrightCalmGameData\.uasset/)), ar = curves(table(/ChampionArrivalData/));
const g = (k) => at0(gd[k]);
const split = (mode) => { const c = curves(table(new RegExp(`Override_${mode}`)))['BrightCalm.StormSplit.NumCirclesChance']; return c ? Object.fromEntries(c.filter(([n, p]) => p > 0).map(([n, p]) => [n, pct(p)])) : null; };
const trackCurve = gd['BrightCalm.Crown.Tracking.WinsToRadius'] || [];
const mechanics = {
  invaderScale: g('BrightCalm.ChampionScale.Scale'),
  markedOnLanding: { metres: g('BrightCalm.ChampionMarkingOnLand.Radius') / 100, seconds: g('BrightCalm.ChampionMarkingOnLand.Duration') },
  tracking: { minLevel: g('BrightCalm.Crown.Tracking.MinWinsToBeTracked'), iconAtLevel: at0(gd['BrightCalm.Crown.Tracking.WinsToShowIcon']), radiusByLevel: Object.fromEntries(trackCurve.map(([l, r]) => [l, r / 100])) },
  vaultDoorOpensAtMetres: g('BrightCalm.VaultDoors.OpeningDistance.Metres'),
  vaultSpriteChestChance: pct(g('BrightCalm.Vault.SpriteVariantChestChance')),
  stormSplit: { phase: g('BrightCalm.StormSplit.Phase'), maxZones: g('BrightCalm.StormSplit.NumSafeZones'), shrinkSeconds: g('BrightCalm.StormSplit.ShrinkTime'), circles: { solo: split('Solo'), duo: split('Duo'), trio: Object.fromEntries((gd['BrightCalm.StormSplit.NumCirclesChance'] || []).filter(([n, p]) => p > 0).map(([n, p]) => [n, pct(p)])), squad: split('Squad') } },
  superAuraLevel: g('BrightCalm.SuperAura.LevelRequirement'),
  xpBonus: pct(at0(curves(table(/BrightCalmChampionRewards/)).XPBonus)),
  overshieldPerLevel: Object.fromEntries(overshield.map(([l, a]) => [l, a])),
  invadersPerLobby: { solo: at0(ar['BrightCalm.ChampionArrival.SquadQuota_Solo']), duo: at0(ar['BrightCalm.ChampionArrival.SquadQuota_Duo']), trio: at0(ar['BrightCalm.ChampionArrival.SquadQuota_Trio']), squad: at0(ar['BrightCalm.ChampionArrival.SquadQuota_Squad']) },
  infinitePoisPerMatch: { min: v('Default.LegendaryPoi.MinLocations'), max: v('Default.LegendaryPoi.MaxLocations'), lootUpgrade: pct(v('Default.LegendaryPoi.UpgradePercent')), chestThreshold: v('Default.LegendaryPoi.NumChestThreshold') },
  stormFlip: { radiusMetres: g('BrightCalm.InfinitePOI.StormFlip.MaxSize') / 100, lifeSeconds: g('BrightCalm.InfinitePOI.StormFlip.ZoneLifeTime') },
  landingShockwave: g('BrightCalm.Arrival.Landing.Explosion.Enable') === 1,
  defaultLoadout: pkg('BrightCalm_Default_Package').length,
  victoryGraceSeconds: g('BrightCalm.Victory.GracePeriod'),
};
const ui = strings(table(/ST_UI_BrightCalm_Gameplay/)), sw = strings(table(/StrTable_BrightCalm_InfiniteWeapons/));

// ---- what Epic published (not in the game files): the Infinite Royale elimination track and the live rules as of the first week.
const ICON_EXTRA = new Set();
const PRESS = {
  // the elimination track as announced: only used while the files have no reward tracks (tracks below)
  rewards: [
    { at: 10, name: 'Infinite Anchor', kind: 'Anchor' }, { at: 20, name: 'Loading Screen', kind: 'Loading screen' }, { at: 30, name: 'Infinite Anchor', kind: 'Anchor' },
    { at: 40, name: 'Rebloomed Night Rose', kind: 'Outfit' }, { at: 50, name: 'Infinite Anchor', kind: 'Anchor' }, { at: 60, name: "Broken Demon's Chains", kind: 'Back Bling' },
    { at: 70, name: 'Infinite Anchor', kind: 'Anchor' }, { at: 80, name: 'Night Rose: Infinite Bloom', kind: 'Outfit style' }, { at: 90, name: 'Infinite Anchor', kind: 'Anchor' }, { at: 100, name: 'Radiant Thorns', kind: 'Pickaxe' },
  ],
  rewardsUnit: 'eliminations in Infinite Royale',
  rules: [
    'Win a Battle Royale match and you become an Infinite. Your next match is an invasion: you drop into a lobby already in progress as a marked, slightly larger target.',
    'Every win raises your Infinite level by one, up to 10. Your level is the world level of the match you invade: it decides which Infinite weapons, sprites, towers and temples the lobby gets.',
    'Lose and your run ends. An Infinite Anchor saves one run: activate the Anchor Gizmo before you are eliminated and you keep your level.',
    'Infinite weapons and Infinite sprite variants drop as loot in that lobby. Everyone can pick them up and use them. Only one Infinite item can be carried at a time, except with Fin at max level, which allows two.',
    'Mjolnir is Infinite-only: only the Infinite can wield it.',
    'Infinite POIs take on new rules while an Infinite is in the lobby, and the chests inside roll from richer tables.',
    'The storm can split into several safe zones from phase 4, so two groups can fight on without meeting.',
  ],
};

// ---- the reward tracks on the Season tab (Infinite sub-tab): the newest season's progression-track quests
// (tracks.json: BattlePassS<n>_ProgressionTrack quest items and bundles) and every reward they name (track-items.json:
// cosmetics, style tokens and the cosmetics they belong to, the Anchor), both dumped by the pipeline. Epic adds and
// changes these with updates (v44.10 added the win-streak track), so they come from the files, not from typing.
function buildTracks() {
  const has = (f) => fs.existsSync(path.join(dumpDir, f));
  if (!has('tracks.json')) return null;
  const quests = load('tracks.json'), items = has('track-items.json') ? load('track-items.json') : {};
  const base = (pkg) => assetName(pkg).replace(/\.uasset$/, '');
  const mainOf = (pkg, exps) => (exps || []).find(e => e.Name === base(pkg)) || (exps || []).find(e => e.Properties?.ItemName) || (exps || [])[0];
  const defs = {};
  for (const [pkg, exps] of Object.entries(items)) {
    const m = mainOf(pkg, exps); if (!m) continue; const P = m.Properties || {};
    const iconPath = (P.DataList || []).map(d => d.Icon || d.LargeIcon).find(Boolean)?.AssetPathName || P.LargePreviewImage?.AssetPathName || P.SmallPreviewImage?.AssetPathName || '';
    defs[base(pkg).toLowerCase()] = { type: String(m.Type || '').replace(/ItemDefinition$|Definition$/, ''), name: clean(txt(P.ItemName)), cosmetic: assetName(P.cosmetic_item?.ObjectPath || '').replace(/\.\d+$/, ''), style: (P.VariantNameTag?.TagName || '').split('.').pop(), grantsItem: !!P.bGrantBaseItem, icon: assetName(iconPath) };
  }
  const reward = (r) => {
    const id = assetName(r.path), d = defs[id.toLowerCase()] || {};
    if (r.kind === 'style') { const c = defs[(d.cosmetic || '').toLowerCase()] || {}; return { kind: 'style', id, cosmetic: d.cosmetic || null, cosmeticName: c.name || null, cosmeticType: c.type || null, style: d.name || null, tag: d.style || null, withItem: !!d.grantsItem }; }
    if (r.kind === 'cosmetic') return { kind: 'cosmetic', id, name: d.name || null, type: d.type || null };
    return { kind: 'item', id, name: d.name || null, icon: d.icon ? d.icon + '.png' : null, count: r.count || 1 };
  };
  const pages = {};
  for (const [pkg, exps] of Object.entries(quests)) {
    const page = (/\/(?:QuestItems\/|QuestBundles\/QuestBundle_\w+?_)(P\d+)\b/.exec(pkg) || [])[1]; if (!page) continue;
    const t = (pages[page] ||= { id: page, name: null, unit: null, quests: [] });
    if (/\/QuestBundles\//.test(pkg)) { const m = mainOf(pkg, exps); t.name = clean(txt(m?.Properties?.DisplayName || m?.Properties?.ItemName)) || t.name; continue; }
    const q = (exps || []).find(e => /^FortQuestItemDefinition/.test(e.Type))?.Properties; if (!q) continue;
    const o = (q.Objectives || [])[0] || {};
    const won = (o.ObjectiveFilters || []).some(f => /BrightCalm\.Won/.test(f.GameplayEventTag?.TagName || ''));
    const rs = [];
    for (const g of ((exps || []).find(e => /Rewards$/.test(e.Type))?.Properties?.QuestRewardsArray || [])) {
      for (const x of g.Rewards || []) rs.push({ kind: 'item', path: x.ItemDefinition?.AssetPathName, count: x.ItemCount });
      for (const x of g.CosmeticRewards || []) rs.push({ kind: 'cosmetic', path: x.CosmeticDefinition?.AssetPathName });
      for (const x of g.VariantTokenRewards || []) rs.push({ kind: 'style', path: x.VariantTokenDefinition?.AssetPathName });
    }
    t.unit = won ? 'wins in a row as an Infinite' : 'Infinites eliminated';
    t.quests.push({ at: Number(o.Count) || 0, quest: base(pkg).toLowerCase(), title: clean(txt(q.ItemName)), rewards: rs.filter(r => r.path).map(reward) });
  }
  const tracks = Object.values(pages).filter(t => t.quests.length).map(t => ({ id: t.id, name: (t.name || '').replace(/^Infinite BR /, '') || (t.unit === 'Infinites eliminated' ? 'Eliminations Track' : 'Winstreak Track'), unit: t.unit, steps: t.quests.sort((a, b) => a.at - b.at) }));
  // the win streak first, as the Season tab shows it
  tracks.sort((a, b) => (a.unit === 'Infinites eliminated') - (b.unit === 'Infinites eliminated') || a.id.localeCompare(b.id));
  // every reward item read, as the page shows it: hotfixes (server hotfix.ts) can move rewards between steps
  const kindOf = (id) => /^VTID_/i.test(id) ? 'style' : /^(Athena|Cosmetic)/.test(defs[id.toLowerCase()]?.type || '') ? 'cosmetic' : 'item';
  trackItems = {};
  for (const pkg of Object.keys(items)) { const id = base(pkg); trackItems[id] = reward({ kind: kindOf(id), path: id }); }
  return tracks.length ? tracks : null;
}
let trackItems = null;
const tracks = buildTracks();
for (const t of tracks || []) for (const s of t.steps) for (const r of s.rewards) if (r.kind === 'item' && r.icon) ICON_EXTRA.add(r.icon.replace(/\.png$/, ''));

const out = {
  build, extracted: new Date().toISOString().slice(0, 10), source: 'Fortnite game files (plugins BrightCalm and BattlePass*_ProgressionTrack) read with CUE4Parse; Epic press for the rules',
  season: { name: 'Chapter 8 Season 1: Fortnite Infinite', codename: 'BrightCalm', started: '2026-11-29' },
  counts: { levels: levels.length, weapons: weapons.length, sprites: levels.reduce((a, l) => a + l.sprites.length, 0), towers: towers.length, temples: temples.length, lockedChests: lockedChests.length, infinitePois: infinitePois.length },
  levels, weapons, perLevel,
  loot: { poiChests, vaultSpriteChest },
  hotfix: { from: HOT.from ? (HOT.from === 'EMS' ? 'game cache' : 'last updates run') : null, cells: hotCells },
  places: { frame: markers.frame, towers, temples, lockedChests, infinitePois },
  mechanics,
  strings: { anchor: txt(ui.RunSaverMatchStartNotification), saved: txt(ui.RunSaverEliminationSaved), invasion: txt(ui.EntranceHeaderInvasion), showdown: txt(ui.EntranceHeaderShowdown), locked: txt(sw.NotYetWorthy) },
  tracks,
  trackItems,
  press: PRESS,
};

fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });
if (iconDir) {
  const want = new Set([...Object.values(ICON), ...ICON_EXTRA, 'T_UI_Icon_BrightCalm', 'T_UI_Icon_BrightCalm_Weapons', 'T_UI_Icon_BrightCalm_Tower', 'T_UI_Icon_Tower', 'T_UI_Icon_Sprite', 'T_UI_BrightCalm_RunSaverGizmo']);
  for (const f of fs.readdirSync(iconDir)) { const n = f.replace(/\.png$/, ''); if (want.has(n)) fs.copyFileSync(path.join(iconDir, f), path.join(OUT, 'icons', f)); }
}
const missingIcons = [];
for (const w of weapons) if (w.icon && !fs.existsSync(path.join(OUT, 'icons', w.icon))) { console.warn('icon missing: ' + w.icon); missingIcons.push(w.icon.replace(/\.png$/, '')); w.icon = null; }
for (const t of tracks || []) for (const s of t.steps) for (const r of s.rewards) if (r.icon && !fs.existsSync(path.join(OUT, 'icons', r.icon))) { if (!missingIcons.includes(r.icon.replace(/\.png$/, ''))) missingIcons.push(r.icon.replace(/\.png$/, '')); r.icon = null; }
// the pipeline exports these from the game and runs the builder again
if (process.env.INFINITE_ICONS_NEEDED) fs.writeFileSync(process.env.INFINITE_ICONS_NEEDED, missingIcons.join('\n'));
fs.writeFileSync(path.join(OUT, 'infinite.json'), JSON.stringify(out, null, 1));
console.log(`infinite.json: ${(tracks || []).map(t => `${t.name} (${t.steps.length})`).join(', ') || 'no reward tracks'}, ${levels.length} levels, ${weapons.length} weapons, ${towers.length} towers, ${temples.length} temples, ${lockedChests.length} locked chests, ${infinitePois.length} Infinite POIs, build ${build}`);
