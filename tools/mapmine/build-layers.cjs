// Turns mapmine's actors JSONL into data/map/markers.json (the Map page's layer file).
//   node tools/mapmine/build-layers.cjs [tools/mapmine/actors3.jsonl] [tools/mapmine/aes.json]
// Classes are matched exactly (see CATS); counts are printed per layer so a game update that moves things shows up.
const fs = require('fs'), path = require('path');
const [,, jsonl = 'tools/mapmine/actors3.jsonl', aesPath = 'tools/mapmine/aes.json'] = process.argv;
const ICONS = process.env.POLARIS_ICONS || 'data/map/icons';
const OUT_FILE = process.env.POLARIS_OUT ? path.join(process.env.POLARIS_OUT, 'map', 'markers.json') : 'data/map/markers.json';
// How world units map onto data/map/island.jpg. The in-game minimap texture (Apollo_Terrain_Minimap, 2048 px) was fitted
// against 28k land actors and 190 water actors: image X follows world X, image Y follows world Y, and the texture covers
// SPAN units centred on (CX, CY). island.jpg is that texture with a MARGIN of clamped ocean on every side so markers just
// off the coast (and the warm-up spawn island) still have a background.   px = MARGIN + (x - CX + SPAN/2) / SPAN * SIZE
const FRAME = { cx: 9750, cy: 1375, span: 290750, size: 2048, margin: 512, image: 'island.jpg' };
// Spawn percentages come straight from the AthenaGameData curve table of this build (Default.<Kind>.Min/MaxSpawnPercent).
const CHANCE = { TreasureChest: 67, AmmoBox: 75, AlwaysSpawn: 100, FlopperSpawn: '30–40', GoldenPoiChest: '50–70', GoldenPoiAmmo: '65–80' };

// style: art = coloured picture on a dark disc, glyph = white symbol on a coloured disc, face = portrait in a ring
// spawn: guaranteed = the actor is there every match; chance = a possible spawn (the game rolls it per match)
const CATS = [
  ['loot', 'Loot', [
    { key: 'chest_sure', name: 'Chests · guaranteed', color: '#ffc24d', icon: 'chest', style: 'art', spawn: 'guaranteed', chance: 100, cls: ['AlwaysSpawn_NormalChest_C'] },
    { key: 'chest', name: 'Chests · possible', color: '#ffc24d', icon: 'chest', style: 'art', spawn: 'chance', chance: 67, cls: ['Tiered_Chest_Athena_C'] },
    { key: 'rare_chest', name: 'Rare chests', color: '#c05cff', icon: 'rare_chest', style: 'art', spawn: 'guaranteed', chance: 100, cls: ['AlwaysSpawn_RareChest_C'] },
    { key: 'sprite_chest', name: 'Sprite chests · possible', color: '#ff8fd8', icon: 'sprite_chest', style: 'art', spawn: 'chance', cells: process.env.POLARIS_SPRITECHESTS || 'tools/mapmine/spritechests.json' },
    { key: 'infinite_chest', name: 'Infinite chests', color: '#3fe3c5', icon: 'infinite_chest', style: 'glyph', cls: ['B_BrightCalm_LockedChest_Container_C'] },
    { key: 'vault', name: 'Infinite vaults', color: '#ffd700', icon: 'vault', style: 'glyph', cls: ['BP_BrightCalm_Temple_VaultDoor_C'] },
    { key: 'vault_chest', name: 'Tower and vault sprite chests', sub: 'Locked until an Infinite invades; 3 in 10 hold an Infinite sprite', color: '#ffd700', icon: 'vault_chest', style: 'glyph', spawn: 'guaranteed', chance: 100, cls: ['BP_ChampionVault_Chest_C'] },
    { key: 'tower', name: 'Infinite towers', color: '#8f7dff', icon: 'tower', style: 'glyph', cls: ['BP_BrightCalm_TowerDoor_C'] },
    { key: 'cannon', name: 'Loot cannons', color: '#ff9f43', icon: 'cannon', style: 'glyph', cls: ['BGA_LootCannon_C', 'BGA_LootCannon_Curling_C', 'BGA_LootCannon_StandardChest_C'] },
    { key: 'ammo', name: 'Ammo boxes · possible', color: '#9aa3c7', icon: 'ammo', style: 'art', spawn: 'chance', chance: 75, cls: ['Tiered_Ammo_Athena_C'] },
    { key: 'extraction', name: 'Extraction sites', color: '#3fe3c5', icon: 'extraction', style: 'glyph', cls: ['BGA_SpriteExtraction_ExtractionShrine_C'] },
    { key: 'vending', name: 'Vending machines', sub: 'Relic finder vending machine', color: '#3fe3c5', icon: 'vending', style: 'glyph', cls: ['BGA_Extraction_RelicsFinder_C'] },
    { key: 'clam', name: 'Giant loot clams', color: '#5ad0ff', shape: 'circle', cls: ['BP_GiantLootClam_C'] },
    { key: 'shield', name: 'Shield bottle spawns', color: '#4da3ff', icon: 'shield', style: 'glyph', cls: ['B_ItemSpawner_shieldbottle_C'] },
    { key: 'llama', name: 'Llamas (scripted)', color: '#ff6b7a', icon: 'llama', style: 'art', cls: ['Vega_AthenaSupplyDrop_Llama_Scripted_C'] },
    { key: 'warmup', name: 'Warm-up floor loot (spawn island)', color: '#6f7899', icon: 'warmup', style: 'glyph', island: true, cls: ['Tiered_Athena_FloorLoot_Warmup_C'] },
  ]],
  ['npcs', 'NPCs & bosses', [
    { key: 'npc_joey', name: 'Joey Caliente', sub: 'Boss', color: '#ff4d6d', icon: 'joey', style: 'face', boss: true, tag: 'Athena.AI.SpawnLocation.TurtlePecanBosses.BossC' },
    { key: 'npc_brite', name: 'Brite Warden', sub: 'Boss', color: '#ff4d6d', icon: 'brite', style: 'face', boss: true, tag: 'Athena.AI.SpawnLocation.TurtlePecanBosses.BossB' },
    { key: 'npc_peely', name: 'Wall Warden Peely', sub: 'Boss', color: '#ff4d6d', icon: 'peely', style: 'face', boss: true, tag: 'Athena.AI.SpawnLocation.TurtlePecanBosses.BossA' },
    { key: 'npc_aria', name: 'Aria', sub: 'NPC', color: '#4da3ff', icon: 'aria', style: 'face', tag: 'Athena.AI.SpawnLocation.Tandem.MarkedBullet' },
    { key: 'npc_asher', name: 'Asher', sub: 'NPC', color: '#4da3ff', icon: 'asher', style: 'face', tag: 'Athena.AI.SpawnLocation.Tandem.HardReset' },
    { key: 'npc_rosie', name: 'Rosie', sub: 'Hireable', color: '#7ed957', icon: 'rosie', style: 'face', hire: true, tag: 'Athena.AI.SpawnLocation.Tandem.SproutKeep' },
    { key: 'npc_drake', name: 'Sgt. Drake', sub: 'NPC', color: '#4da3ff', icon: 'drake', style: 'face', tag: 'Athena.AI.SpawnLocation.Tandem.MallardVantage' },
    { key: 'npc_thor', name: 'Thor', sub: 'NPC', color: '#4da3ff', icon: 'thor', style: 'face', tag: 'Athena.AI.SpawnLocation.Tandem.TinkerHale' },
    { key: 'npc_vexx', name: 'Vexx', sub: 'Hireable', color: '#7ed957', icon: 'vexx', style: 'face', hire: true, tag: 'Athena.AI.SpawnLocation.Tandem.ManicCarnival' },
  ]],
  ['vehicles', 'Vehicles & stations', [
    { key: 'sports_car_sure', name: 'Sports cars · guaranteed', color: '#c05cff', icon: 'sports_car', style: 'art', spawn: 'guaranteed', cls: ['Valet_SportsCar_AlwaysSpawn_LWSpawner_C'] },
    { key: 'sports_car', name: 'Sports cars · possible', color: '#c05cff', icon: 'sports_car', style: 'art', spawn: 'chance', cls: ['Valet_SportsCar_LWSpawner_C'] },
    { key: 'suv_sure', name: 'SUVs · guaranteed', color: '#ffb347', icon: 'suv', style: 'art', spawn: 'guaranteed', cls: ['LW_BasicSUV_AlwaysSpawner_C'] },
    { key: 'suv', name: 'SUVs · possible', color: '#ffb347', icon: 'suv', style: 'art', spawn: 'chance', cls: ['LW_BasicSUV_Spawner_C'] },
    { key: 'reboot', name: 'Reboot vans', color: '#5ad0ff', icon: 'reboot', style: 'art', cls: ['BP_ImmunityCarriage_PointProvider_C'] },
    { key: 'service', name: 'Service stations', color: '#ff9f43', icon: 'service', style: 'glyph', cls: ['ServicePump_AutoRefuel_Repair_B_C'] },
    { key: 'gas', name: 'Gas stations', color: '#ff6b7a', icon: 'gas', style: 'glyph', cls: ['ServicePump_AutoRefuel_Repair_C_C'] },
  ]],
  ['movement', 'Movement', [
    { key: 'launchpad', name: 'Launch pads', color: '#8f7dff', icon: 'launchpad', style: 'art', cls: ['Floor_Player_Launch_Pad_Child_RF_C'] },
    { key: 'zipline', name: 'Ziplines', color: '#ffd700', icon: 'zipline', style: 'glyph', cls: ['BP_Athena_Environmental_ZipLine_Spline_C', 'BP_Athena_Environmental_ZipLine_Spline_Continuous_C'], line: true },
    { key: 'ascender', name: 'Ascenders', color: '#3fe3c5', icon: 'ascender', style: 'art', cls: ['B_Athena_Zipline_Ascender_C', 'B_Athena_Zipline_Ascender_Variant_Child_C'], end: true },
    { key: 'rift', name: 'Rifts', color: '#c05cff', icon: 'rift', style: 'art', cls: ['BGA_PermaRift_Athena_C'] },
    { key: 'riftgate', name: 'Rift gates', color: '#8f7dff', icon: 'rift', style: 'art', cls: ['RiftGate_Portal_A_C'] },
    { key: 'geyser', name: 'Geysers', color: '#5ad0ff', shape: 'circle', cls: ['B_BrightCalm_Immortal_Geyser_C'] },
  ]],
  ['healing', 'Healing & food', [
    { key: 'campfire', name: 'Campfires', color: '#ff9f43', icon: 'campfire', style: 'art', cls: ['BP_BGA_Outdoor_Campfire_A_C'] },
    { key: 'produce', name: 'Produce boxes', color: '#7ed957', icon: 'produce', style: 'art', cls: ['FoodBox_Produce_Athena_C'] },
    { key: 'slurp_barrel', name: 'Slurp barrels', color: '#3fe3c5', icon: 'slurp_barrel', style: 'art', cls: ['Athena_Prop_SilkyBingo_C'] },
    { key: 'slurp_truck', name: 'Slurp trucks', color: '#3fe3c5', icon: 'slurp_truck', style: 'art', cls: ['Athena_Prop_SilkyTanker_C'] },
    { key: 'slurp_tank', name: 'Slurp tanks', color: '#3fe3c5', icon: 'slurp_tank', style: 'glyph', cls: ['Athena_Prop_SilkyTrombone_C'] },
    { key: 'slurp_pipe', name: 'Slurp pipes (Slurp Station)', color: '#5ad0ff', icon: 'slurp_pipe', style: 'glyph', cls: ['BP_SlurpFactory_ExplodingPipe_Large_A_C', 'BP_SlurpFactory_ExplodingPipe_Mid_A_C', 'BP_SlurpFactory_ExplodingPipe_90_Large_C_C'] },
    { key: 'slurp_pool', name: 'Slurp pools (Slurp Falls)', color: '#5ad0ff', icon: 'slurp_pool', style: 'glyph', cls: ['BGA_SuperSilkyWolf_EnvSlurp_SlurpFalls_C', 'BGA_SuperSilkyWolf_C'] },
    { key: 'mushroom', name: 'Mushrooms', color: '#4da3ff', icon: 'mushroom', style: 'art', cls: ['BP_Apollo_BGACSpawner_Mushrooms_C'] },
    { key: 'mushroom_ring', name: 'Mushroom rings', color: '#8f7dff', icon: 'mushroom', style: 'art', cls: ['BP_Apollo_BGACSpawner_MushroomsRing_C'] },
    { key: 'ice', name: 'Ice machines', color: '#5ad0ff', icon: 'ice', style: 'art', cls: ['BP_Commerce_IceMachine_A_C', 'Asteria_Commerce_IceMachine_A_C', 'Athena_Prop_Commerce_IceMachine01_C'] },
  ]],
  ['fishing', 'Fishing', [
    { key: 'rod', name: 'Fishing rod barrels', color: '#ffb347', icon: 'rod', style: 'art', cls: ['Barrel_FishingRod_Container_Athena_C'] },
    { key: 'fishing', name: 'Fishing spots · possible', color: '#4da3ff', icon: 'fishing', style: 'glyph', spawn: 'chance', chance: '30–40', cls: ['BGA_Athena_FlopperSpawn_World_C', 'BGA_BrightCalm_ImmortalPOI_FlopperSpawn_World_C'] },
  ]],
  ['hiding', 'Hiding spots', [
    { key: 'potty', name: 'Porta-potties', color: '#4da3ff', icon: 'potty', style: 'art', cls: ['B_HidingProp_Portapotty_V2_C', 'B_HidingProp_Portapotty_C', 'BP_CozyTea_PortableToilet_A_C'] },
    { key: 'dumpster', name: 'Dumpsters', color: '#9aa3c7', icon: 'dumpster', style: 'glyph', cls: ['BP_Gameplay_HidingDumpster_A_C'] },
    { key: 'bush', name: 'Bushes', color: '#7ed957', icon: 'bush', style: 'art', cls: ['Apollo_BigBush_C', 'Apollo_BigBush_Slurp_C', 'Apollo_BigBush_Snow_C'] },
  ]],
];
// Things the game places in files that have no public key, so no layer can be built for them.
const MISSING = ['Off-road tires'];

// the installed build (the pipeline knows it); the keys' build can lag a patch by hours
const build = process.env.POLARIS_BUILD || (fs.existsSync(aesPath) ? JSON.parse(fs.readFileSync(aesPath, 'utf8')).data.build : '');
const byCls = new Map(), byTag = new Map();
for (const c of CATS.flatMap(g => g[2])) { for (const k of c.cls || []) byCls.set(k, c); if (c.tag) byTag.set(c.tag, c); }
const pts = new Map(CATS.flatMap(g => g[2]).map(c => [c.key, []]));
const seenNames = new Set(); let twins = 0;
const classes = new Map();
const R = (v) => Math.round(v);
for (const line of fs.readFileSync(jsonl, 'utf8').split('\n')) {
  if (!line) continue;
  const a = JSON.parse(line);
  let c = byCls.get(a.cls);
  if (!c && a.cls === 'FortAthenaPatrolPath' && a.tags) c = (a.tags.split(',').map(t => byTag.get(t.trim())).find(Boolean));
  if (!c) continue;
  // the same actor can be in a cell and its streaming twin: the actor name (UAID) tells them apart, coordinates do not (stacked barrels share x,y)
  if (a.name) { if (seenNames.has(a.name)) { twins++; continue; } seenNames.add(a.name); }
  let x = a.x, y = a.y, z = a.z;
  if (c.end) { const e = a.vecs?.InitialSplineEndLocation || a.vecs?.CurrentSplineEndLocation; if (e) [x, y, z] = e; }
  if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
  const p = [R(x), R(y), R(z || 0)];
  if (c.line) { const A = a.vecs?.PoleASocketLocation, B = a.vecs?.PoleBSocketLocation; if (A && B) { p.push([R(A[0]), R(A[1]), R(B[0]), R(B[1])]); p[0] = R((A[0] + B[0]) / 2); p[1] = R((A[1] + B[1]) / 2); p[2] = R(Math.max(A[2], B[2])); } }
  pts.get(c.key).push(p);
  if (!classes.has(c.key)) classes.set(c.key, new Map());
  classes.get(c.key).set(a.cls, (classes.get(c.key).get(a.cls) || 0) + 1);
}
// Layers whose actors live in a pak we cannot open but whose overlay streaming object we can: each runtime cell
// records the ContentBounds of what it holds. A box a chest wide is one chest; a bigger box holds several and is
// kept as one approximate marker (4th element = radius in cm) so it is not drawn as an exact spot.
for (const c of CATS.flatMap(g => g[2])) {
  if (!c.cells || !fs.existsSync(c.cells)) continue;
  const txt = fs.readFileSync(c.cells, 'utf8'), j = JSON.parse(txt.slice(txt.indexOf(String.fromCharCode(10)) + 1));
  for (const e of j.filter(e => e.Type === 'WorldPartitionRuntimeCellDataHashSet')) {
    const b = e.Properties.ContentBounds, sx = b.Max.X - b.Min.X, sy = b.Max.Y - b.Min.Y;
    const p = [R((b.Min.X + b.Max.X) / 2), R((b.Min.Y + b.Max.Y) / 2), R((b.Min.Z + b.Max.Z) / 2)];
    if (Math.max(sx, sy) > 300) p.push(R(Math.hypot(sx, sy) / 2));
    pts.get(c.key).push(p);
  }
  classes.set(c.key, new Map([['WorldPartition cell bounds (' + path.basename(c.cells) + ')', pts.get(c.key).length]]));
}
// cell-bounds layers have no actor names: drop exact coordinate duplicates there
for (const c of CATS.flatMap(g => g[2])) { if (!c.cells) continue; const seen = new Set(); pts.set(c.key, pts.get(c.key).filter(p => { const id = p[0] + ',' + p[1]; if (seen.has(id)) return false; seen.add(id); return true; })); }

const dataUrl = (name) => { const f = path.join(ICONS, name + '.png'); return fs.existsSync(f) ? 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') : null; };
const poiFile = process.env.POLARIS_POIS || path.join(__dirname, 'pois.json');
const pois = fs.existsSync(poiFile) ? JSON.parse(fs.readFileSync(poiFile, 'utf8')).pois : [];
const out = { build, extracted: new Date().toISOString(), frame: FRAME, chance: CHANCE, pois, source: 'Actor placements read from the installed game files (World Partition cells of Vega_Terrain and every external data layer that overlays it).', missing: MISSING, groups: [] };
let total = 0;
for (const [gk, gname, list] of CATS) {
  const g = { key: gk, name: gname, cats: [] };
  for (const c of list) {
    const points = pts.get(c.key); if (!points.length) continue;
    const cat = { key: c.key, name: c.name, color: c.color, count: points.length, classes: Object.fromEntries(classes.get(c.key) || []), points: points.map(p => c.line ? p.slice(0, 3) : p) };
    if (c.spawn) cat.spawn = c.spawn; if (c.chance != null) cat.chance = c.chance; if (c.island) cat.island = true;
    if (c.sub) cat.sub = c.sub; if (c.boss) cat.boss = true; if (c.hire) cat.hire = true;
    if (c.icon && dataUrl(c.icon)) { cat.icon = dataUrl(c.icon); cat.style = c.style; } else cat.shape = c.shape || 'circle';
    if (c.line) cat.lines = points.map(p => p[3]).filter(Boolean);
    g.cats.push(cat); total += points.length;
  }
  if (g.cats.length) out.groups.push(g);
}
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(out));
{ const inTex = (p) => Math.abs(p[0] - FRAME.cx) <= FRAME.span / 2 && Math.abs(p[1] - FRAME.cy) <= FRAME.span / 2; let off = 0, offIsland = 0; for (const g of out.groups) for (const c of g.cats) for (const p of c.points) if (!inTex(p)) { off++; if (!c.island) offIsland++; } console.log(`markers outside the texture: ${off} (${offIsland} not counting the spawn island layer)`); }
console.log(`streaming twins skipped: ${twins}`);
console.log(`build ${build}: ${total} markers in ${out.groups.reduce((n, g) => n + g.cats.length, 0)} categories (${(fs.statSync(OUT_FILE).size / 1024).toFixed(0)} KB)`);
console.log('  count  layer');
for (const g of out.groups) for (const c of g.cats) console.log(`  ${String(c.count).padStart(5)}  ${g.name} / ${c.name}${c.icon ? '' : '  (no icon)'}   ${Object.entries(c.classes).map(([k, v]) => k + ':' + v).join(' ')}`);
console.log('not in the decryptable files: ' + MISSING.join(', '));
