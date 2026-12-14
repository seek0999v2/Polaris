// Read-only game data the assistant answers from: the same data Polaris shows. Live shop and cosmetics come from
// fortnite-api.com; the map, sprites, Infinite and patch data are the JSON the Polaris website publishes.
// Every function returns plain text, short enough to hand to the model.
import { spriteStatus } from '../../src/renderer/lib/sprites.js';

const FN_API = 'https://fortnite-api.com';
const cache = new Map<string, { at: number; value: unknown }>();

async function getJson(url: string, ttlSec: number): Promise<any> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlSec * 1000) return hit.value;
  const r = await fetch(url, { headers: { 'User-Agent': 'polaris-api' }, cf: { cacheTtl: ttlSec, cacheEverything: true } } as RequestInit);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  const value = await r.json();
  cache.set(url, { at: Date.now(), value });
  return value;
}

const clip = (s: string, n = 9000) => (s.length > n ? s.slice(0, n) + '\n…(more left out)' : s);
const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const matches = (hay: unknown, q: string) => !q || norm(hay).includes(norm(q));
const day = (d: unknown) => (d ? String(d).slice(0, 10) : '?');

// ---------- item shop ----------
export async function itemShop(search = ''): Promise<string> {
  const j = await getJson(`${FN_API}/v2/shop?responseFlags=4`, 600);
  const entries: any[] = j?.data?.entries || [];
  const rows = entries.map((e) => {
    const items = (e.brItems || []).concat(e.tracks || [], e.instruments || [], e.cars || [], e.legoKits || []);
    const name = e.bundle?.name || items.map((i: any) => i.name || i.title).filter(Boolean).join(' + ') || 'Unnamed offer';
    const type = e.bundle ? 'Bundle' : items[0]?.type?.displayValue || (e.tracks?.length ? 'Jam track' : 'Item');
    const price = e.finalPrice === e.regularPrice ? `${e.finalPrice} V-Bucks` : `${e.finalPrice} V-Bucks (was ${e.regularPrice})`;
    return { section: e.layout?.name || 'Other', line: `${name} · ${type} · ${price}`, hay: `${name} ${type} ${e.layout?.name || ''}` };
  }).filter((r) => matches(r.hay, search));
  const bySection = new Map<string, string[]>();
  for (const r of rows) bySection.set(r.section, [...(bySection.get(r.section) || []), r.line]);
  const head = `Item shop for ${day(j?.data?.date)} (resets 00:00 UTC). ${entries.length} offers${search ? `, ${rows.length} matching "${search}"` : ''}.`;
  const body = [...bySection].map(([s, lines]) => `## ${s}\n${lines.slice(0, search ? 40 : 12).join('\n')}${lines.length > (search ? 40 : 12) ? `\n(+${lines.length - (search ? 40 : 12)} more in ${s})` : ''}`).join('\n');
  return clip(`${head}\n${body || 'Nothing matches.'}`);
}

// ---------- cosmetics ----------
export async function searchCosmetics(name: string): Promise<string> {
  const q = encodeURIComponent(name.slice(0, 60));
  let list: any[] = [];
  try { const j = await getJson(`${FN_API}/v2/cosmetics/br/search/all?name=${q}&matchMethod=contains&responseFlags=4`, 3600); list = j?.data || []; }
  catch (e) { if (!/404/.test(String(e))) throw e; }
  if (!list.length) return `No cosmetic found named like "${name}".`;
  return clip(list.slice(0, 8).map((c) => {
    const hist: string[] = c.shopHistory || [];
    const intro = c.introduction?.text || '';
    const parts = [
      `${c.name} · ${c.type?.displayValue || '?'} · ${c.rarity?.displayValue || '?'}${c.set?.value ? ` · set ${c.set.value}` : ''}`,
      c.description ? `"${c.description}"` : '',
      intro, c.added ? `added to the game files ${day(c.added)}` : '',
      hist.length ? `in the item shop ${hist.length} time${hist.length === 1 ? '' : 's'}, first ${day(hist[0])}, last ${day(hist[hist.length - 1])}` : 'never in the item shop (battle pass, quest or other reward, or not released)',
    ];
    return parts.filter(Boolean).join('\n  ');
  }).join('\n'));
}

// ---------- sprites ----------
// Each sprite has variants (Standard, Infinite, Gold, Gummy, Holo, Special and so on); "Infinite Nox" is a variant of
// Nox. Where a variant comes from follows the Sprites page: its loot sources and odds, Infinite POIs for Infinite ones.
const LOOT = { chest: 'chests', chest_rotating: 'chests (rotating pool)', sprite_chest: 'sprite chests', ancient_chest: 'Infinite chests', meteor: 'meteors' } as Record<string, string>;
function variantWhere(v: any): string {
  if (v.loot && Object.keys(v.loot).length) return Object.entries(v.loot).sort((a: any, b: any) => b[1] - a[1]).map(([k, p]) => `${p}% from ${LOOT[k] || k}`).join(', ');
  if (v.kind === 'Infinite') return 'only in Infinite POIs (never a normal roll)';
  if (v.chance != null && v.chance > 0) return `${v.chance}% of this sprite's rolls`;
  if (v.kind === 'Special') return 'a special event';
  if (v.weight === 0) return 'an event or quest only';
  return 'not in the loot tables';
}
// hotfixes change sprite loot after the files ship (Epic put Infinite variants in chests on Dec 10): the newest change
// to each "<Name> Sprite (<Kind> variant)" in the updates data, so answers don't stop at what the files first said
async function hotfixLoot(base: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let u; try { u = await getJson(`${base}/updates/updates.json`, 3600); } catch { return out; }
  const entries = [...(u.entries || [])].sort((a: any, b: any) => String(b.date).localeCompare(String(a.date)));
  for (const e of entries) for (const l of e.loot || []) {
    const k = norm(l.item); if (!/ sprite /.test(` ${k} `) || out.has(k)) continue;
    out.set(k, Number(l.after) > 0
      ? `a hotfix on ${day(e.date)} ${Number(l.before) > 0 ? 'changed its weight in' : 'added it to'} ${l.pool || ''} ${String(l.source || 'loot').toLowerCase()} loot (${l.row}, weight ${l.before} → ${l.after})`
      : `a hotfix on ${day(e.date)} took it out of ${l.pool || ''} ${String(l.source || 'loot').toLowerCase()} loot (${l.row})`);
  }
  return out;
}
export async function sprites(base: string, status = 'any', name = ''): Promise<string> {
  const d = await getJson(`${base}/sprites/sprites.json`, 3600);
  const hot = name ? await hotfixLoot(base) : new Map<string, string>();
  const rot = d.rotations || {};
  const now = Date.now();
  const all = (d.sprites || []).filter((s: any) => !s.secret || s.enabled);
  const hay = (s: any) => `${s.name} ${s.codename} ${s.rarity} ${s.perk?.name || ''} ${(s.variants || []).map((v: any) => `${v.name} ${v.kind}`).join(' ')}`;
  const rows = all.map((s: any) => {
    const st = spriteStatus(s, rot, now);
    const r = rot[s.rotation] || {};
    const when = st === 'coming' ? `arrives ${r.from} at 14:00 UTC` : st === 'live' && r.until ? `until ${r.until}` : st === 'vaulted' ? 'vaulted' : 'all season';
    const vars: any[] = s.variants || [];
    const head = `${s.name} · ${s.rarity} · ${st === 'live' ? 'obtainable now' : st} (${when}) · ${s.acquisition || '?'}${s.perk?.name ? ` · perk ${s.perk.name}: ${s.perk.desc}` : ''}${s.hint ? ` · hint: ${s.hint}` : ''}`;
    // with a name asked for, every variant in full; otherwise just their names
    const detail = name
      ? vars.map((v) => `\n    - ${v.name} (${v.kind} variant, ${v.rarity}${v.starter ? ', the starter' : ''}): found in ${variantWhere(v)}${hot.has(norm(`${s.name} Sprite (${v.kind === 'Standard' ? 'Base' : v.kind} variant)`)) ? `; since then ${hot.get(norm(`${s.name} Sprite (${v.kind === 'Standard' ? 'Base' : v.kind} variant)`))}` : ''}${v.cost != null ? `; summon cost ${v.cost} Sprite Dust` : ''}${v.perk?.name ? `; extra perk ${v.perk.name}: ${v.perk.desc}` : ''}${v.enabled === false ? '; not enabled this season' : ''}`).join('')
      : vars.length > 1 ? ` · ${vars.length} variants: ${vars.map((v) => v.name).join(', ')}` : '';
    return { s, st, line: head + detail };
  }).filter((r: any) => (status === 'any' || r.st === status) && norm(name).split(' ').every((w) => norm(hay(r.s)).includes(w)));
  const live = all.filter((s: any) => spriteStatus(s, rot, now) === 'live').length;
  return clip(`Sprites (game data ${d.build || '?'}): ${all.length} sprites, ${all.reduce((n: number, s: any) => n + (s.variants || []).length, 0)} variants. ${live} obtainable right now. Drops go live at 14:00 UTC on their day. Each sprite has variants (Standard, Infinite, Gold and so on).\n${rows.map((r: any) => r.line).join('\n') || 'None match.'}`, name ? 12000 : 9000);
}

// ---------- everything else Polaris has: a search over every dataset it publishes ----------
const SETS: [string, string][] = [['sprites', 'sprites/sprites.json'], ['infinite', 'infinite/infinite.json'], ['weapons', 'weapons/weapons.json'], ['map', 'map/markers.json'], ['updates', 'updates/updates.json'], ['quests', 'quests/names.json'], ['winterfest', 'winterfest/list.json']];
function compact(v: any, depth = 0): any {
  if (typeof v === 'string') return v.startsWith('data:') ? '(picture)' : v.length > 240 ? v.slice(0, 240) + '…' : v;
  if (Array.isArray(v)) return depth > 2 ? `(${v.length} entries)` : v.slice(0, 12).map((x) => compact(x, depth + 1)).concat(v.length > 12 ? [`…${v.length - 12} more`] : []);
  if (v && typeof v === 'object') { if (depth > 2) return '(…)'; const o: any = {}; for (const [k, x] of Object.entries(v)) if (!/^(icon|img|image|points|path|geo|lines)$/i.test(k)) o[k] = compact(x, depth + 1); return o; }
  return v;
}
export async function searchData(base: string, query: string, only = ''): Promise<string> {
  const words = norm(query).split(' ').filter((w) => w.length > 1);
  if (!words.length) return 'Give a word or name to search for.';
  const hits: { set: string; path: string; text: string; size: number }[] = [];
  for (const [set, file] of SETS) {
    if (only && set !== only) continue;
    let j; try { j = await getJson(`${base}/${file}`, 3600); } catch { continue; }
    const walk = (node: any, path: string, depth: number) => {
      if (!node || typeof node !== 'object' || depth > 7 || hits.length > 400) return;
      const own = Object.entries(node).filter(([, v]) => typeof v !== 'object' || v === null).map(([, v]) => v).join(' ');
      const nn = norm(own);
      if (own && words.every((w) => nn.includes(w))) { const text = JSON.stringify(compact(node)); hits.push({ set, path, text, size: text.length }); }
      for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object') walk(v, `${path}.${k}`, depth + 1);
    };
    walk(j, set, 0);
  }
  if (!hits.length) return `Nothing in Polaris's data matches "${query}".`;
  hits.sort((a, b) => a.size - b.size);
  return clip(`${hits.length} match${hits.length === 1 ? '' : 'es'} in Polaris's data for "${query}" (smallest first):\n${hits.slice(0, 20).map((h) => `[${h.path}] ${h.text}`).join('\n')}`, 10000);
}

// ---------- map ----------
export async function map(base: string, what = '', place = ''): Promise<string> {
  const m = await getJson(`${base}/map/markers.json`, 3600);
  const pois: any[] = (m.pois || []).filter((p: any) => p.name);
  const cats: any[] = (m.groups || []).flatMap((g: any) => g.cats || []);
  const nearest = (x: number, y: number) => {
    let best: any = null, bd = Infinity;
    for (const p of pois) { const dd = Math.hypot(p.x - x, p.y - y); if (dd < bd) { bd = dd; best = p; } }
    return { name: best?.name || 'open ground', m: Math.round(bd / 100) };
  };
  if (place) {
    const p = pois.find((q) => matches(q.name, place));
    if (!p) return `No named place like "${place}". Named places: ${pois.map((q) => q.name).join(', ')}.`;
    const near = cats.map((c) => ({ c, n: (c.points || []).filter((pt: number[]) => Math.hypot(pt[0] - p.x, pt[1] - p.y) < 15000).length })).filter((r) => r.n).sort((a, b) => b.n - a.n);
    return clip(`Within about 150 m of ${p.name} (${p.kind}):\n${near.map((r) => `${r.c.name}: ${r.n}`).join('\n') || 'nothing on Polaris’s layers'}`);
  }
  const hits = cats.filter((c) => matches(`${c.name} ${c.key}`, what));
  if (!hits.length) return `No map layer like "${what}". Layers: ${cats.map((c) => c.name).join(', ')}.`;
  return clip(hits.slice(0, 4).map((c) => {
    const by = new Map<string, number>();
    for (const pt of c.points || []) { const n = nearest(pt[0], pt[1]); const k = n.m < 250 ? n.name : `open ground (nearest: ${n.name})`; by.set(k, (by.get(k) || 0) + 1); }
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${k}: ${n}`).join('; ');
    return `${c.name}: ${c.count ?? (c.points || []).length} on the island${c.spawn === 'chance' ? ' (possible spawns, not every match)' : ''}. By place: ${top}`;
  }).join('\n') + '\nThe Polaris map page shows the exact spots.');
}

// ---------- Infinite ----------
export async function infinite(base: string): Promise<string> {
  const d = await getJson(`${base}/infinite/infinite.json`, 3600);
  const levels = (d.levels || []).map((l: any) => `Level ${l.level}: shield up to ${l.maxShield} (+${l.overshield} overshield), towers ${l.towersText}, temples ${l.templesText}, weapons unlocked: ${l.weaponsText || 'none'}${(l.sprites || []).length ? `, sprites: ${l.sprites.map((s: any) => s.name).join(', ')}` : ''}`);
  const weapons = (d.weapons || []).map((w: any) => `${w.name} (${w.class}): ${w.short || w.desc || ''}`);
  return clip(`${d.season?.name || 'Fortnite Infinite'} (game data ${d.build || '?'}).\nLevels:\n${levels.join('\n')}\nInfinite weapons:\n${weapons.join('\n')}\nMechanics: ${JSON.stringify(d.mechanics || {}).slice(0, 2500)}`);
}

// ---------- patch notes ----------
export async function patches(base: string, version = '', limit = 3): Promise<string> {
  const d = await getJson(`${base}/updates/updates.json`, 1800);
  const list = (d.entries || []).filter((e: any) => !version || String(e.version).startsWith(version)).slice(0, Math.min(6, Math.max(1, limit)));
  if (!list.length) return `No patch or hotfix found${version ? ` for ${version}` : ''}.`;
  return clip(list.map((e: any) => {
    const w = (e.weapons || []).slice(0, 12).map((x: any) => {
      const st = (x.stats || []).slice(0, 4).map((s: any) => {
        const r = Object.entries(s.byRarity || {})[0] as [string, any] | undefined;
        return r ? `${s.label} ${r[1].before}→${r[1].after}` : s.label;
      }).join(', ');
      return `  ${x.name}: ${st}`;
    }).join('\n');
    const counts = Object.entries(e.counts || {}).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ');
    return `${e.kind === 'hotfix' ? 'Hotfix' : 'Update'} ${e.version} on ${day(e.date)} · changes: ${counts}${w ? `\n${w}` : ''}`;
  }).join('\n\n'));
}

// ---------- deeper cosmetics lookups ----------
// shop history in numbers: how often, first and last time, days since, and the usual wait between appearances
export function shopStats(hist: string[], now = Date.now()): string {
  if (!hist?.length) return 'never in the item shop';
  const days = [...new Set(hist.map((d) => d.slice(0, 10)))].sort();
  const t = days.map((d) => Date.parse(d + 'T00:00:00Z'));
  const runs: number[] = []; // gaps between separate visits (consecutive days are one visit)
  for (let i = 1; i < t.length; i++) { const g = (t[i] - t[i - 1]) / 86400_000; if (g > 1) runs.push(g); }
  const since = Math.floor((now - t[t.length - 1]) / 86400_000);
  const median = runs.length ? runs.sort((a, b) => a - b)[Math.floor(runs.length / 2)] : null;
  return `in the item shop on ${days.length} day${days.length === 1 ? '' : 's'} (${runs.length + 1} separate visit${runs.length ? 's' : ''}), first ${days[0]}, last ${days[days.length - 1]} (${since === 0 ? 'in the shop today' : since + ' days ago'})${median ? `, usually back after about ${Math.round(median)} days` : ''}`;
}

const SOURCE = (c: any) => {
  const t = (c.gameplayTags || []).join(' ');
  const bp = /Cosmetics\.Source\.Season(\d+)\.BattlePass(\.\w+)*/.exec(t);
  if (bp) return `Battle Pass, season ${bp[1]}${/\.Free/.test(bp[0]) ? ' (free)' : /Additional/.test(bp[0]) ? ' (bonus reward)' : ''}`;
  if (/Source\.SparksPass/.test(t)) return 'Music Pass';
  if (/Source\.ItemShop/.test(t)) return 'Item shop';
  return sourceTag(t) || 'not recorded';
};
const sourceTag = (t: string): string => {
  const m = /Cosmetics\.Source\.([\w.]+)/.exec(t); if (!m) return '';
  const WORDS: Record<string, string> = { RMT: 'Real-money pack', VMT: 'V-Bucks pack', FNCS: 'FNCS reward', CompReward: 'Competitive reward', QuestReward: 'Quest reward', Promo: 'Promotion', CrewPack: 'Fortnite Crew', FirstWin: 'First win', DefaultItem: 'Default item', Levelup: 'Level up', LevelUp: 'Level up', SparksPass: 'Music Pass', Granted: 'Granted', StarterPack: 'Starter pack', STWStarterPack: 'Save the World starter pack' };
  const parts = m[1].split('.');
  const season = parts.map((p) => /^Season(\d+)$/.exec(p)?.[1]).find(Boolean);
  const rest = parts.filter((p) => !/^Season\d+$/.test(p)).map((p) => WORDS[p] || p.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2')).join(', ');
  return [rest || 'Season', season ? `season ${season}` : ''].filter(Boolean).join(', ');
};

export function describeCosmetic(c: any, now = Date.now()): string {
  const styles = (c.variants || []).reduce((n: number, v: any) => n + (v.options?.length || 0), 0);
  return [
    `${c.name} · ${c.type?.displayValue || '?'} · ${c.series?.value || c.rarity?.displayValue || '?'}${c.set?.value ? ` · set "${c.set.value}"` : ''}`,
    c.description ? `"${c.description}"` : '',
    c.introduction?.text || '',
    `how it was obtained: ${SOURCE(c)}`,
    styles ? `${styles} style options` : '',
    c.added ? `added to the game files ${day(c.added)}` : '',
    shopStats(c.shopHistory || [], now),
  ].filter(Boolean).join('\n  ');
}

export async function cosmeticDetails(name: string): Promise<string> {
  const q = encodeURIComponent(name.slice(0, 60));
  let list: any[] = [];
  try { const j = await getJson(`${FN_API}/v2/cosmetics/br/search/all?name=${q}&matchMethod=contains&responseFlags=6`, 3600); list = j?.data || []; }
  catch (e) { if (!/404/.test(String(e))) throw e; }
  if (!list.length) return `No cosmetic found named like "${name}".`;
  const exact = list.filter((c) => norm(c.name) === norm(name));
  return clip((exact.length ? exact : list).slice(0, 8).map((c) => describeCosmetic(c)).join('\n'));
}

// filtered search over the catalogue (fortnite-api does the filtering)
export async function cosmeticSearch(f: { type?: string; rarity?: string; chapter?: string; season?: string; name?: string }): Promise<string> {
  const p = new URLSearchParams({ responseFlags: '4' });
  if (f.name) { p.set('name', f.name.slice(0, 60)); p.set('matchMethod', 'contains'); }
  if (f.type) p.set('type', f.type);
  if (f.rarity) p.set('rarity', f.rarity);
  if (f.chapter) p.set('introductionChapter', f.chapter);
  if (f.season) p.set('introductionSeason', f.season);
  let list: any[] = [];
  try { const j = await getJson(`${FN_API}/v2/cosmetics/br/search/all?${p}`, 3600); list = j?.data || []; }
  catch (e) { if (!/404/.test(String(e))) throw e; }
  if (!list.length) return 'No cosmetics match.';
  const byType = new Map<string, string[]>();
  for (const c of list) { const k = c.type?.displayValue || 'Other'; byType.set(k, [...(byType.get(k) || []), `${c.name} (${c.series?.value || c.rarity?.displayValue || '?'})`]); }
  return clip(`${list.length} match${list.length === 1 ? '' : 'es'}.\n` + [...byType].map(([k, v]) => `${k} (${v.length}): ${v.slice(0, 40).join(', ')}${v.length > 40 ? ', …' : ''}`).join('\n'));
}

export async function cosmeticSet(base: string, name: string): Promise<string> {
  let names: string[] = [];
  try { names = await getJson(`${base}/ai/sets/names.json`, 3600); } catch { return 'The set index is not available right now.'; }
  const words = (s: string) => norm(s).replace(/'s\b/g, '').split(/[^a-z0-9]+/).filter((w) => w && w !== 'the' && w !== 'set').map((w) => w.replace(/s$/, ''));
  const q = words(name);
  if (!q.length) return 'Which set?';
  // the exact set first, then sets with every word asked for, then sets sharing a word
  const ranked = names.map((s) => { const w = words(s); const hit = q.filter((x) => w.includes(x)).length; return { s, score: w.join(' ') === q.join(' ') ? 99 : hit === q.length ? 50 + hit - w.length / 100 : hit }; })
    .filter((x) => x.score > 0).sort((x, y) => y.score - x.score);
  if (!ranked.length) return `No set named like "${name}".`;
  const pick = ranked[0].score >= 99 ? ranked.slice(0, 1) : ranked.filter((x) => x.score >= (ranked[0].score >= 50 ? 50 : 1)).slice(0, 4);
  const out: string[] = [];
  for (const { s } of pick) {
    const k = /^[a-z]/i.test(s) ? s[0].toLowerCase() : '0';
    const shard: Record<string, any[]> = await getJson(`${base}/ai/sets/${k}.json`, 3600);
    const items = shard[s] || [];
    out.push(`Set "${s}" (${items.length} items):\n` + items.map((i: any) => `  ${i.name} · ${i.type} · ${i.rarity}${i.intro ? ` · ${i.intro}` : ''}${i.source ? ` · ${i.source}` : ''}`).join('\n'));
  }
  const more = ranked.length - pick.length;
  return clip(out.join('\n') + (more > 0 ? `\nOther sets with a similar name: ${ranked.slice(pick.length, pick.length + 8).map((x) => x.s).join(', ')}` : ''));
}

export async function battlePass(base: string, o: { season?: number; chapter?: number; chapterSeason?: string; family?: string }): Promise<string> {
  let index: any[] = [];
  try { index = await getJson(`${base}/ai/passes/index.json`, 3600); } catch { return 'The pass index is not available right now.'; }
  const fam = o.family === 'music' ? 'music' : 'battle';
  let pick = index.filter((p) => p.family === fam);
  if (o.season) pick = pick.filter((p) => p.season === o.season);
  else if (o.chapter) pick = pick.filter((p) => norm(p.title).startsWith(norm(`chapter ${o.chapter} season ${o.chapterSeason || ''}`).trim()));
  if (!pick.length) return `No ${fam === 'music' ? 'Music Pass' : 'Battle Pass'} like that. Known: ${index.filter((p) => p.family === fam).map((p) => `${p.title} (season ${p.season})`).join(', ')}.`;
  if (pick.length > 1) return clip(`Several match: ${pick.map((p) => `${p.title} (season ${p.season}, ${p.rewards} rewards)`).join('; ')}. Ask for one.`);
  const p = await getJson(`${base}/ai/passes/${pick[0].key}.json`, 3600);
  const tiers = new Map<string, string[]>();
  for (const r of p.rewards) tiers.set(r.tier, [...(tiers.get(r.tier) || []), `${r.name} (${r.type}, ${r.rarity})`]);
  return clip(`${p.title} · ${p.sub} · ${p.rewards.length} rewards.${p.note ? ' ' + p.note : ''}\n` + [...tiers].map(([t, v]) => `${t === 'pass' ? 'Paid pass' : t === 'free' ? 'Free' : 'Bonus rewards'}: ${v.join(', ')}`).join('\n'));
}

// ---------- weapons ----------
export async function weapons(base: string, name = '', kind = ''): Promise<string> {
  const d = await getJson(`${base}/weapons/weapons.json`, 3600);
  const list = (d.weapons || []).filter((w: any) => matches(`${w.name} ${w.family} ${w.rarities.map((r: any) => r.name).join(' ')}`, name) && matches(w.class, kind));
  if (!list.length) return `No weapon like that in this season's stat table. Weapons: ${(d.weapons || []).map((w: any) => w.name).join(', ')}.`;
  const row = (r: any) => `${r.rarity}${r.name && r.rarity === 'Mythic' ? ` (${r.name})` : ''}: ${r.damage}${r.pellets > 1 ? ` x ${r.pellets} pellets` : ''} damage, headshot x${r.headshotMultiplier} (${r.headshotDamage}${r.pellets > 1 ? ' a pellet' : ''}), ${r.fireRate}/s, mag ${r.magazine}, reload from empty ${r.reloadSeconds}s${r.reloadShellsAtATime ? ` (${r.reloadShellsAtATime} shell${r.reloadShellsAtATime > 1 ? 's' : ''} at a time)` : ''},${r.maxDamagePerShot ? ` one shot can do at most ${r.maxDamagePerShot} (all pellets and headshots together),` : ''} buildings ${r.structureDamage}, body DPS about ${r.bodyDpsApprox}`;
  return clip(`This season's weapon stats from the game files (${d.build || 'current build'}). ${d.notes}\n` + list.slice(0, 6).map((w: any) => `${w.name} (${w.class}):\n  ` + w.rarities.map(row).join('\n  ')).join('\n'));
}

// ---------- in-game news ----------
export async function news(): Promise<string> {
  const j = await getJson(`${FN_API}/v2/news/br`, 900);
  const m = j?.data?.motds || [];
  if (!m.length) return 'No news in the game right now.';
  return clip(`In-game news (Battle Royale), as of ${day(j?.data?.date)}:\n` + m.map((x: any) => `- ${x.title}: ${x.body || ''}`).join('\n'));
}
