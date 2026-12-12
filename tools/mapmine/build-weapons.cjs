#!/usr/bin/env node
// Weapons dataset (data/weapons/weapons.json): this season's weapon stats, straight from the game files.
//
// Sources, both made by the updates pipeline (build-updates.cjs / build-weapon-names.cjs):
//  - tools/mapmine/dump/updates-tables.json: the stat tables dumped from the installed game, here the season's
//    TurtlePecanRangedWeapons_B (FortRangedWeaponStats rows, one per weapon and rarity)
//  - tools/mapmine/weapon-names.json: every weapon item (WID) with its display name and the stat row it uses
//
//   node tools/mapmine/build-weapons.cjs [--dump <updates-tables.json>] [--names <weapon-names.json>] [--table <name>]
//
// Numbers are the game's own: damage to players per shot (per pellet for shotguns), headshot multiplier, fire rate
// (shots a second), magazine, reload seconds, damage to buildings. Body DPS is worked out from those and is labelled so.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DUMP = opt('--dump', path.join(__dirname, 'dump', 'updates-tables.json'));
const NAMES = opt('--names', path.join(__dirname, 'weapon-names.json'));
const TABLE = opt('--table', 'TurtlePecanRangedWeapons_B');
const OUT = path.join(ROOT, 'data', 'weapons', 'weapons.json');

const RARITY = { C: 'Common', UC: 'Uncommon', R: 'Rare', VR: 'Epic', SR: 'Legendary', UR: 'Mythic' };
const ORDER = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Infinite'];
const CLASS = { Assault: 'Assault rifle', SMG: 'SMG', Pistol: 'Pistol', Shotgun: 'Shotgun', DMR: 'DMR', Sniper: 'Sniper rifle' };
const round = (n, d = 2) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

const dump = JSON.parse(fs.readFileSync(DUMP, 'utf8'));
let rows = null;
for (const arr of Object.values(dump.dump || {})) for (const o of Array.isArray(arr) ? arr : [arr]) if (o && o.Type === 'DataTable' && o.Name === TABLE) rows = o.Rows;
if (!rows) throw new Error(`no ${TABLE} in ${DUMP}`);
const names = JSON.parse(fs.readFileSync(NAMES, 'utf8')).items;
const namesByRow = {};
for (const w of Object.values(names)) if (w.statRow) (namesByRow[w.statRow] ||= new Set()).add(w.name);

// row "Assault_TurtlePecan_Crownholder_VR_Ore_T03" -> family "Assault_TurtlePecan_Crownholder", rarity Epic
// "SMG_IronTulip_TurtlePecan" -> "Iron Tulip": the weapon's own code word, spaced out
const codename = (family) => family.split('_').filter((w) => !/^(Assault|SMG|Pistol|Shotgun|DMR|Sniper|TurtlePecan|Athena|Update)$/i.test(w)).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');

function parse(row) {
  const m = /^(.*?)_(X_UR|C|UC|R|VR|SR|UR)_Ore_T\d+$/.exec(row);
  if (!m) return null;
  return { family: m[1], rarity: m[2] === 'X_UR' ? 'Infinite' : RARITY[m[2]] };
}

const families = new Map();
for (const [row, s] of Object.entries(rows)) {
  const p = parse(row); if (!p || /^TestWeap/i.test(p.family)) continue; // Epic's internal test weapons
  if (!families.has(p.family)) families.set(p.family, []);
  const pellets = s.BulletsPerCartridge > 1 ? s.BulletsPerCartridge : 1;
  families.get(p.family).push({
    rarity: p.rarity, row, mapped: [...(namesByRow[row] || [])],
    damage: round(s.DmgPB), pellets, headshot: round(s.DamageZone_Critical), fireRate: round(s.FiringRate),
    magazine: s.ClipSize ?? null, reload: round(s.ReloadTime), shells: /IndividualBullets/.test(s.ReloadType || '') ? s.NumIndividualBulletsToReload || 1 : 0, structure: round(s.EnvDmgPB),
    maxPerShot: s.MaxDamagePerCartridge > 0 ? round(s.MaxDamagePerCartridge) : null,
  });
}

const weapons = [];
for (const [family, list] of families) {
  list.sort((a, b) => ORDER.indexOf(a.rarity) - ORDER.indexOf(b.rarity));
  // the family's name is the one its ordinary rarities carry most; a Mythic or Infinite row can have its own
  const tally = new Map();
  for (const r of list) if (!['Mythic', 'Infinite'].includes(r.rarity)) for (const n of r.mapped) if (!/^Infinite /.test(n)) tally.set(n, (tally.get(n) || 0) + 1);
  const familyName = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const kind = CLASS[family.split('_')[0]] || family.split('_')[0];
  weapons.push({
    name: familyName || `${codename(family)} ${kind === 'Shotgun' ? 'shotgun' : kind} (code name: no display name in the game's item list yet)`,
    named: !!familyName, class: kind, family,
    rarities: list.map((r) => {
      const own = r.mapped.find((n) => n !== familyName && !(r.rarity !== 'Infinite' && /^Infinite /.test(n)));
      const name = r.rarity === 'Infinite' ? (r.mapped.find((n) => /^Infinite /.test(n)) || (familyName ? `Infinite ${familyName}` : null)) : (own && r.rarity === 'Mythic' ? own : familyName);
      return {
        rarity: r.rarity, name,
        damage: r.damage, pellets: r.pellets, headshotMultiplier: r.headshot, headshotDamage: round(r.damage * r.headshot, 1),
        fireRate: r.fireRate, magazine: r.magazine, reloadSeconds: r.reload, ...(r.shells ? { reloadShellsAtATime: r.shells } : {}), ...(r.maxPerShot ? { maxDamagePerShot: r.maxPerShot } : {}), structureDamage: r.structure,
        bodyDpsApprox: round(r.damage * r.pellets * r.fireRate, 0),
      };
    }),
  });
}
weapons.sort((a, b) => a.class.localeCompare(b.class) || a.name.localeCompare(b.name));

const out = {
  build: (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'updates', 'updates.json'), 'utf8')).build || null; } catch { return null; } })(), cl: dump.cl || null, generated: new Date().toISOString(),
  source: `Fortnite game files: the ${TABLE} weapon stat table (FortRangedWeaponStats), names from the game's weapon items`,
  notes: 'Damage is to players, per shot (per pellet for shotguns). Headshot damage = damage x headshot multiplier. Body DPS = damage x pellets x shots a second, ignoring reloads, falloff and burst delays. maxDamagePerShot caps one shot, all pellets and headshots together. Reload is the time from empty; shell-by-shell weapons load reloadShellsAtATime shells per step.',
  counts: { weapons: weapons.length, variants: weapons.reduce((n, w) => n + w.rarities.length, 0) },
  weapons,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`weapons.json: ${out.counts.weapons} weapons, ${out.counts.variants} variants (${weapons.filter((w) => !w.named).length} without a display name)`);
