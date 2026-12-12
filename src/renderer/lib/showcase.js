// Locker showcase: the "show off my account" images. Every outfit in one wall, every item with all of its styles
// unlocked, the rare stuff, and every set owned in full. Built from the synced locker and fortnite-api data.
// Each comes full size or phone size (a 9:16 card of the best of it).
import { openShare } from './share.js';
import { rarityColor, rarityLabel } from './ui.js';

const DAY = 864e5;
const RANK = { mythic: 0, exotic: 1, legendary: 2, epic: 90, rare: 91, uncommon: 92, common: 93 };
const title = (s) => (/[A-Z]/.test(s) && /[a-z]/.test(s) ? s : s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())).replace(/^Dc\b/, 'DC');
const groupOf = (c) => c.series?.value ? title(c.series.value) : title(c.rarity?.value || 'common');
const added = (c) => Date.parse(c.added || '') || 0;
const img = (c) => c.images?.smallIcon || c.images?.icon || '';

// width and columns so a wall of n tiles stays readable and under the image size limit
function layout(n) {
  if (n <= 24) return { width: 1200, cols: 6 };
  if (n <= 64) return { width: 1200, cols: 8 };
  if (n <= 150) return { width: 1200, cols: 10 };
  if (n <= 320) return { width: 1400, cols: 14 };
  if (n <= 640) return { width: 1600, cols: 18, scale: 1.75 };
  if (n <= 1200) return { width: 1600, cols: 22, scale: 1.5 };
  return { width: 2000, cols: 28, scale: 1.25 };
}

// rarity first, then the series (biggest first), then epic down to common; oldest first inside a group
export function sortWall(items) {
  const count = new Map(); for (const c of items) count.set(groupOf(c), (count.get(groupOf(c)) || 0) + 1);
  const rank = (c) => c.series?.value ? 10 + (1000 - Math.min(999, count.get(groupOf(c)))) / 1000 : (RANK[c.rarity?.value] ?? 95);
  return [...items].sort((a, b) => rank(a) - rank(b) || groupOf(a).localeCompare(groupOf(b)) || added(a) - added(b) || a.name.localeCompare(b.name));
}

// Every channel the account has unlocked more than the default in, complete. Returns the style to show, or null.
export function maxStyle(c, owned) {
  if (!owned?.length || !c.variants?.length) return null;
  const api = new Map(c.variants.map(v => [String(v.channel).toLowerCase(), v]));
  let best = null;
  for (const [channel, tags] of owned) {
    const v = api.get(String(channel).toLowerCase()); if (!v || (v.options || []).length < 2) continue;
    const have = new Set(tags.map(t => String(t).toLowerCase()));
    if (!v.options.every(o => have.has(String(o.tag).toLowerCase()))) return null; // something still locked
    if (!best || v.options.length > best.options.length) best = v;
  }
  if (!best) return null;
  const last = best.options[best.options.length - 1];
  return { name: last.name || '', image: last.image || '', count: best.options.length };
}

// Where an item came from, from its gameplay tags. seasons maps Epic's running season number to "C1 S7".
const SOURCE = [
  [/^Cosmetics\.Source\.Season(\d+)\.BattlePass/, (m, sn) => `${sn(m[1])} Battle Pass`],
  [/^Cosmetics\.Source\.Season(\d+)\.FirstWin/, (m, sn) => `${sn(m[1])} first win`],
  [/^Cosmetics\.Source\.FNCS/, () => 'FNCS'],
  [/^Cosmetics\.Source\.CompReward/, () => 'Tournament reward'],
  [/^Cosmetics\.Source\.Promo/, () => 'Promo'],
  [/^Cosmetics\.Source\.Granted\.Twitch/, () => 'Twitch drop'],
  [/^Cosmetics\.Source\.Granted\.Founders/, () => "Founder's pack"],
  [/^Cosmetics\.Source\.Granted\.SaveTheWorld/, () => 'Save the World'],
  [/^Cosmetics\.Source\.(Platform\.(PS4|SonyPlusPack|Playstation)|PlaystationActivation)/i, () => 'PlayStation'],
  [/^Cosmetics\.Source\.Platform\.(\w+)/, (m) => words(m[1])],
  [/^Cosmetics\.Source\.Event\.(\w+?)(?:\.(\d{4}))?(?:\.|$)/, (m) => eventName(m[1], m[2])],
  [/^Cosmetics\.Source\.Event$/, () => 'Event'],
  [/^Cosmetics\.Source\.Winterfest/, () => 'Winterfest'],
  [/^Cosmetics\.Source\.QuestReward/, () => 'Quest reward'],
];
// short names for the events Epic tags; the rest just say Event
function eventName(e, year) {
  const y = year ? " '" + year.slice(2) : '';
  if (/^Fortnitemares/i.test(e)) return 'Fortnitemares' + y;
  if (/^Birthday/i.test(e)) return 'Birthday' + y;
  if (/^\d+DaysOfSummer/i.test(e)) return 'Summer event';
  if (/^\d+DaysOf/i.test(e)) return '14 Days event';
  if (/^RebootRally/i.test(e)) return 'Reboot Rally';
  if (/^Winterfest/i.test(e)) return 'Winterfest' + y;
  if (/^Heist/i.test(e)) return 'Heist event';
  if (/^CreativePromo/i.test(e)) return 'Promo';
  return 'Event';
}
const words = (s) => s.replace(/(\d+)/g, ' $1 ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
const EXCLUSIVE = /^Cosmetics\.Source\.(FNCS|CompReward|Promo|Granted|Platform|PlaystationActivation|Event|Winterfest|QuestReward|Season\d+\.FirstWin)/;
function sourceOf(c, sn) {
  for (const t of c.gameplayTags || []) for (const [re, f] of SOURCE) { const m = t.match(re); if (m) return f(m, sn); }
  return null;
}
const passSeason = (c) => { for (const t of c.gameplayTags || []) { const m = t.match(/^Cosmetics\.Source\.Season(\d+)\.BattlePass/); if (m) return +m[1]; } return 0; };

// fortnite-api stamped a single shop date on dozens of items (Battle Pass skins among them) that were not sold that day
const BULK = ['2023-12-06'];

export function showcase({ all, locker, who }) {
  const ids = new Set(locker?.ids || []);
  const styles = locker?.styles || null;
  const owned = all.filter(c => ids.has(c.id.toLowerCase()));
  const byType = (t) => owned.filter(c => c.type?.value === t);
  const outfits = byType('outfit');
  const name = who ? who + "'s" : 'My';
  const tile = (c, extra = {}) => ({ img: img(c), name: c.name, rc: rarityColor(c), ...extra });

  const wall = (items, { file, kicker, heading, subtitle, stats, tiles, empty }) => {
    const L = layout(items.length);
    const groups = []; for (const c of items) { const g = groupOf(c); const last = groups[groups.length - 1]; if (last && last.label === g) last.count++; else groups.push({ label: g, count: 1, rc: rarityColor(c) }); }
    return { kind: 'wall', file, width: L.width, cols: L.cols, scale: L.scale, kicker, title: heading, subtitle, stats,
      sections: items.length ? [{ type: 'wall', legend: tiles ? null : groups, items: tiles || items.map(c => tile(c)) }] : [], empty };
  };

  const typeWall = (t, plural, file) => ({ key: file, label: plural, build: () => {
    const list = sortWall(byType(t));
    return wall(list, { file, kicker: 'Locker showcase', heading: `${name} ${plural.toLowerCase()}`, subtitle: `${list.length.toLocaleString()} ${plural.toLowerCase()}, by rarity and series, oldest first.`,
      stats: [{ v: list.length.toLocaleString(), k: plural.toLowerCase() }, { v: list.filter(c => c.series?.value).length.toLocaleString(), k: 'from a series' }, { v: list.filter(c => ['legendary', 'mythic', 'exotic'].includes(c.rarity?.value)).length.toLocaleString(), k: 'legendary' }],
      empty: `No ${plural.toLowerCase()} in this locker.` });
  } });

  const maxed = () => {
    if (!styles) return [];
    const order = { outfit: 0, backpack: 1, pickaxe: 2, glider: 3 };
    return owned.map(c => ({ c, s: maxStyle(c, styles[c.id.toLowerCase()]) })).filter(x => x.s)
      .sort((x, y) => (order[x.c.type?.value] ?? 9) - (order[y.c.type?.value] ?? 9) || y.s.count - x.s.count || x.c.name.localeCompare(y.c.name));
  };
  const now = Date.now();

  // Epic's running season number → "C1 S7", from the introduction data every cosmetic carries
  const seasonName = new Map(); let current = 0;
  for (const c of all) { const i = c.introduction; if (!i?.backendValue) continue; current = Math.max(current, i.backendValue); if (!seasonName.has(i.backendValue)) seasonName.set(i.backendValue, `C${i.chapter} S${i.season}`); }
  const sn = (n) => seasonName.get(+n) || `Season ${n}`;
  const tagged = all.some(c => c.gameplayTags?.length);
  const rare = () => {
    const keep = new Set(['outfit', 'backpack', 'pickaxe', 'glider', 'emote']);
    const order = { outfit: 0, backpack: 1, pickaxe: 2, glider: 3, emote: 4 };
    const byOrder = (x, y) => (order[x.c.type?.value] ?? 9) - (order[y.c.type?.value] ?? 9);
    // old Battle Pass outfits: three years and more, oldest pass first
    const pass = owned.filter(c => c.type?.value === 'outfit').map(c => ({ c, s: passSeason(c) })).filter(x => x.s && x.s <= current - 12)
      .sort((x, y) => x.s - y.s || x.c.name.localeCompare(y.c.name));
    const passIds = new Set(owned.filter(c => passSeason(c)).map(c => c.id));
    // promos, events, drops, tournaments: never sold
    const excl = owned.filter(c => keep.has(c.type?.value) && !passIds.has(c.id) && (c.gameplayTags || []).some(t => EXCLUSIVE.test(t)) && !(c.gameplayTags || []).includes('Cosmetics.Source.ItemShop') && !(c.shopHistory || []).some(d => !BULK.some(b => d.startsWith(b))) && (c.introduction?.backendValue || current) <= current - 8)
      .map(c => ({ c, label: sourceOf(c, sn) || 'Exclusive' })).sort((x, y) => byOrder(x, y) || (added(x.c) - added(y.c)));
    const exclIds = new Set(excl.map(x => x.c.id));
    // shop items not sold for 1,000+ days
    const shop = owned.filter(c => !passIds.has(c.id) && !exclIds.has(c.id)).map(c => { const last = (c.shopHistory || []).filter(d => !BULK.some(b => d.startsWith(b))).map(d => Date.parse(d)).filter(Boolean).reduce((m, d) => Math.max(m, d), 0); return { c, days: last ? Math.floor((now - last) / DAY) : 0 }; })
      .filter(x => x.days >= 1000).sort((x, y) => y.days - x.days);
    return { pass, excl, shop };
  };
  // sets of three or more pieces where every piece is in the locker
  const TYPE_ORDER = { outfit: 0, backpack: 1, pickaxe: 2, glider: 3, emote: 4, wrap: 5, shoe: 6, contrail: 7, music: 8, loadingscreen: 9, spray: 10, emoji: 11 };
  const completeSets = () => {
    const bySet = new Map();
    for (const c of all) { const k = c.set?.backendValue; if (!k) continue; if (!bySet.has(k)) bySet.set(k, { name: c.set.value, items: [] }); bySet.get(k).items.push(c); }
    const done = [], short = [];
    for (const s of bySet.values()) {
      if (s.items.length < 3) continue;
      const have = s.items.filter(c => ids.has(c.id.toLowerCase())).length;
      if (have === s.items.length) done.push(s); else if (have === s.items.length - 1) short.push(s);
    }
    for (const s of done) s.items.sort((a, b) => (TYPE_ORDER[a.type?.value] ?? 20) - (TYPE_ORDER[b.type?.value] ?? 20) || added(a) - added(b));
    done.sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
    return { done, short };
  };
  // phone size: a 9:16 card of the first things on the full one
  const fit = (p, size) => size !== 'phone' ? p : { ...p, phone: true, width: 540, scale: 2, cols: 5, subtitle: null, stats: (p.stats || []).slice(0, 3),
    sections: (p.sections || []).map(s => ({ ...s, legend: null, cols: 1, count: s.count ?? (s.items || s.sets || []).length, items: s.items && s.phoneMax ? s.items.slice(0, s.phoneMax) : s.items })) };
  const sized = (choice) => ({ ...choice, build: (size) => fit(choice.build(), size) });

  return openShare({ title: 'Show off your locker', sizes: true, choices: [

    sized(typeWall('outfit', 'Outfits', 'outfits')),
    sized({ key: 'styles', label: 'Max styles', build: () => {
      const list = maxed();
      return wall(list.map(x => x.c), { file: 'max-styles', kicker: 'Locker showcase', heading: `${name} max styles`, subtitle: styles ? 'Every style unlocked. Each tile shows the last one.' : 'Sync with Epic once more to read your styles.',
        stats: [{ v: list.length.toLocaleString(), k: 'maxed out' }, { v: list.filter(x => x.c.type?.value === 'outfit').length.toLocaleString(), k: 'outfits' }, { v: list.reduce((n, x) => n + x.s.count, 0).toLocaleString(), k: 'styles unlocked' }],
        tiles: list.map(x => tile(x.c, { img: x.s.image || img(x.c), tag: title(x.s.name) })), empty: styles ? 'Nothing with every style unlocked yet.' : 'Sync with Epic once more to read your styles.' });
    } }),
    sized({ key: 'rare', label: 'Rare items', build: () => {
      const { pass, excl, shop } = rare();
      const total = pass.length + excl.length + shop.length, L = layout(Math.max(total, 40));
      const sections = [
        pass.length ? { type: 'wall', title: 'From old Battle Passes', rc: '#f5b942', phoneMax: 10, items: pass.map(x => tile(x.c, { tag: sn(x.s) + ' Battle Pass' })) } : null,
        excl.length ? { type: 'wall', title: "Exclusives you can't get anymore", rc: '#c084fc', phoneMax: 5, items: excl.map(x => tile(x.c, { tag: x.label })) } : null,
        shop.length ? { type: 'wall', title: 'Last in the shop 1,000+ days ago', rc: '#2cc9e8', phoneMax: 5, items: shop.map(x => tile(x.c, { tag: x.days.toLocaleString() + ' days ago' })) } : null,
      ].filter(Boolean);
      const oldest = pass[0] ? sn(pass[0].s) : null;
      return { kind: 'wall', file: 'rare-items', width: L.width, cols: L.cols, scale: L.scale, kicker: 'Locker showcase', title: `The rare stuff in ${who ? who + "'s" : 'my'} locker`,
        subtitle: tagged ? 'Battle Pass outfits from three years and more ago, exclusives that were never sold, and shop items that have not been back for 1,000 days or more.' : 'Polaris is still fetching where each item came from. Try again in a moment.',
        stats: [{ v: pass.length.toLocaleString(), k: 'old Battle Pass outfits' }, { v: excl.length.toLocaleString(), k: 'exclusives' }, { v: shop.length.toLocaleString(), k: 'shop items gone 1,000+ days' }, oldest ? { v: oldest, k: 'oldest pass' } : null].filter(Boolean),
        sections, empty: 'Nothing rare in here yet.' };
    } }),
    sized({ key: 'sets', label: 'Full sets', build: () => {
      const { done, short } = completeSets();
      const pieces = done.reduce((n, s) => n + s.items.length, 0);
      const cols = done.length <= 12 ? 3 : done.length <= 60 ? 4 : 5;
      return { kind: 'wall', file: 'full-sets', width: cols === 3 ? 1200 : cols === 4 ? 1600 : 2000, scale: cols === 5 ? 1.25 : cols === 4 ? 1.5 : 2, kicker: 'Locker showcase', title: `${name} full sets`,
        subtitle: 'Every set of three or more where every piece is in the locker, biggest first.',
        stats: [{ v: done.length.toLocaleString(), k: 'sets complete' }, { v: pieces.toLocaleString(), k: 'pieces in them' }, { v: short.length.toLocaleString(), k: 'one piece short' }],
        sections: done.length ? [{ type: 'sets', cols, sets: done.map(s => { const hero = s.items.find(c => c.type?.value === 'outfit') || s.items[0];
          return { name: s.name, count: s.items.length, img: img(hero), rc: rarityColor(hero), items: s.items.filter(c => c !== hero).map(c => ({ img: img(c), rc: rarityColor(c) })) }; }) }] : [],
        empty: 'No set is complete yet.' };
    } }),
    sized(typeWall('backpack', 'Back blings', 'back-blings')),
    sized(typeWall('pickaxe', 'Pickaxes', 'pickaxes')),
    sized(typeWall('glider', 'Gliders', 'gliders')),
    sized(typeWall('emote', 'Emotes', 'emotes')),
  ] });
}
export { rarityLabel };
