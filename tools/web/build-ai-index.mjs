// Lookup files for Ask, built with the website (docs/data/ai/): small, ready-to-read indexes over the full cosmetics
// catalogue, so the server never has to load all 17,000 cosmetics to answer one question.
//   ai/sets/<letter>.json   every set (by its first letter) with its items; ai/sets/names.json lists every set's name
//   ai/passes/index.json    every Battle Pass and Music Pass: season, name, reward count
//   ai/passes/<key>.json    one pass's rewards (Battle Pass outfits matched by set, as on the Passes page)
// Facts only: names, types, rarities, sets, seasons, sources, from fortnite-api.com's catalogue (which mirrors the game).
//   node tools/web/build-ai-index.mjs <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { buildCatalog, passTitle } from '../../src/renderer/lib/passes.js';

const OUT = process.argv[2] || path.resolve('docs', 'data', 'ai');
const res = await fetch('https://fortnite-api.com/v2/cosmetics/br?responseFlags=6', { headers: { 'User-Agent': 'polaris-site-build' } });
if (!res.ok) throw new Error('fortnite-api cosmetics: HTTP ' + res.status);
const all = (await res.json()).data || [];

const intro = (c) => (c.introduction?.chapter ? `C${c.introduction.chapter}S${c.introduction.season}` : '');
const source = (c) => {
  const t = (c.gameplayTags || []).join(' ');
  const bp = /Cosmetics\.Source\.Season(\d+)\.BattlePass/.exec(t);
  if (bp) return `Battle Pass season ${bp[1]}`;
  if (/Source\.SparksPass/.test(t)) return 'Music Pass';
  if (/Source\.ItemShop/.test(t)) return 'Item shop';
  return sourceTag(t);
};
const sourceTag = (t) => {
  const m = /Cosmetics\.Source\.([\w.]+)/.exec(t); if (!m) return '';
  const WORDS = { RMT: 'Real-money pack', VMT: 'V-Bucks pack', FNCS: 'FNCS reward', CompReward: 'Competitive reward', QuestReward: 'Quest reward', Promo: 'Promotion', CrewPack: 'Fortnite Crew', FirstWin: 'First win', DefaultItem: 'Default item', Levelup: 'Level up', LevelUp: 'Level up', SparksPass: 'Music Pass', Granted: 'Granted', StarterPack: 'Starter pack', STWStarterPack: 'Save the World starter pack' };
  const parts = m[1].split('.');
  const season = parts.map((p) => /^Season(\d+)$/.exec(p)?.[1]).find(Boolean);
  const rest = parts.filter((p) => !/^Season\d+$/.test(p)).map((p) => WORDS[p] || p.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2')).join(', ');
  return [rest || 'Season', season ? `season ${season}` : ''].filter(Boolean).join(', ');
};
const item = (c, extra = {}) => ({ id: c.id, name: c.name, type: c.type?.displayValue || '', rarity: c.series?.value || c.rarity?.displayValue || '', intro: intro(c), source: source(c), ...extra });

// sets
const sets = new Map();
for (const c of all) { const s = c.set?.value; if (!s) continue; if (!sets.has(s)) sets.set(s, []); sets.get(s).push(item(c)); }
const shards = new Map();
for (const [name, items] of sets) {
  const k = /^[a-z]/i.test(name) ? name[0].toLowerCase() : '0';
  if (!shards.has(k)) shards.set(k, {});
  shards.get(k)[name] = items;
}
fs.mkdirSync(path.join(OUT, 'sets'), { recursive: true });
for (const [k, obj] of shards) fs.writeFileSync(path.join(OUT, 'sets', `${k}.json`), JSON.stringify(obj));
fs.writeFileSync(path.join(OUT, 'sets', 'names.json'), JSON.stringify([...sets.keys()].sort()));

// passes
const catalog = buildCatalog(all);
fs.mkdirSync(path.join(OUT, 'passes'), { recursive: true });
const index = [];
for (const p of catalog.values()) {
  const t = passTitle(p.family, p.n, catalog);
  const key = `${p.family}-${p.n}`;
  index.push({ key, family: p.family, season: p.n, title: t.title, sub: t.sub, rewards: p.items.length });
  fs.writeFileSync(path.join(OUT, 'passes', `${key}.json`), JSON.stringify({ key, title: t.title, sub: t.sub, note: p.family === 'battle' && p.n >= 22 ? 'Outfits since Chapter 3 are matched to the pass by the set they share with its tagged rewards.' : '', rewards: p.items.map((x) => item(x.c, { tier: x.tier === 'paid' ? 'pass' : x.tier, matched: !!x.matched })) }));
}
index.sort((a, b) => a.family.localeCompare(b.family) || a.season - b.season);
fs.writeFileSync(path.join(OUT, 'passes', 'index.json'), JSON.stringify(index));
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ built: new Date().toISOString(), cosmetics: all.length, sets: sets.size, passes: index.length }));
console.log(`ai index: ${all.length} cosmetics, ${sets.size} sets in ${shards.size} files, ${index.length} passes`);
