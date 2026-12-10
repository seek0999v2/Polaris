#!/usr/bin/env node
// Weapon name table: every WID_* item definition in the game -> display name, rarity and the stat-table row it reads.
// Lets the updates builder say "Slingshot DMR (Epic): damage 76 -> 72" instead of a codename.
//   node tools/mapmine/build-weapon-names.cjs <wids-all.json>      (a `mapmine json` dump of every /WID_*.uasset)
// writes tools/mapmine/weapon-names.json
const fs = require('node:fs');
const path = require('node:path');

const src = process.argv[2];
if (!src) { console.error('usage: build-weapon-names.cjs <wids-all.json>'); process.exit(2); }
const txt = (v) => v == null ? '' : typeof v === 'string' ? v : (v.SourceString ?? v.LocalizedString ?? v.CultureInvariantString ?? '');
const clean = (s) => String(s || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
const rarityOf = (r) => ({ Common: 'Common', Uncommon: 'Uncommon', Rare: 'Rare', Epic: 'Epic', Legendary: 'Legendary', Mythic: 'Mythic', Transcendent: 'Exotic', Unattainable: 'Infinite' })[String(r || '').split('::').pop()] || null;

const items = {}, rows = {};
let cur = null, buf = [];
const flush = () => {
  if (!cur) return;
  const t = buf.join('\n').trim();
  if (t && !t.includes(' FAIL ')) {
    try {
      const exps = JSON.parse(t);
      const e = exps.find(x => /ItemDefinition|WeaponItemDefinition|FortWeaponRangedItemDefinition|FortWeaponMeleeItemDefinition/.test(x.Type || '')) || exps[0];
      const pr = e?.Properties || {};
      const id = path.basename(cur).replace(/\.uasset$/, '');
      const name = clean(txt(pr.ItemName || pr.DisplayName));
      const handle = pr.WeaponStatHandle || pr.DamageStatHandle;
      const statRow = handle?.RowName || null;
      const statTable = ((handle?.DataTable?.ObjectName) || '').replace(/.*'(.*)'/, '$1').split('.').pop() || null;
      const icon = (pr.SmallPreviewImage?.AssetPathName || pr.LargePreviewImage?.AssetPathName || '').split('/').pop().split('.')[0] || null;
      const rarity = rarityOf(pr.Rarity);
      if (name) {
        items[id] = { name, rarity, statRow, statTable, type: (e.Type || '').replace(/^Fort|ItemDefinition$/g, ''), icon };
        if (statRow) rows[statRow] = { id, name, rarity };
      }
    } catch { /* skip a broken package */ }
  }
  cur = null; buf = [];
};
for (const line of fs.readFileSync(src, 'utf8').split('\n')) {
  if (line.startsWith('## ')) { flush(); cur = line.slice(3).trim(); continue; }
  buf.push(line);
}
flush();
const out = path.join(__dirname, 'weapon-names.json');
fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), items, rows }, null, 0));
console.log(`${Object.keys(items).length} items, ${Object.keys(rows).length} stat rows -> ${out}`);
