// Passes: which pass a profile id is, what each pass contained, and what the account did with it.
// Contents come from the cosmetics catalogue's source tags (Cosmetics.Source.Season<N>.BattlePass[.Free|.Paid|
// .Paid.Additional], Cosmetics.Source.SparksPass with Cosmetics.Filter.Sparks.Season.<N>). LEGO and OG Pass rewards
// are not tagged there, so for those only the account's own record (level, bought, claimed) is shown.

export const FAMILY = {
  battle: { name: 'Battle Pass', short: 'Battle Pass', max: 200 },
  music: { name: 'Music Pass', short: 'Music', max: 30 },
  lego: { name: 'LEGO Pass', short: 'LEGO', max: 30 },
  og: { name: 'OG Pass', short: 'OG', max: 50 },
  other: { name: 'Other passes', short: 'Other', max: null },
};
export const FAMILY_ORDER = ['battle', 'music', 'lego', 'og', 'other'];

// profile seasonTemplateId (lower case, no "AthenaSeason:") -> { family, n }
export function passOf(id) {
  const s = String(id || '').toLowerCase();
  let m;
  if ((m = /^athenaseason(\d+)$/.exec(s))) return { family: 'battle', n: +m[1] };
  if ((m = /^(?:musicpasss|sparks_season)(\d+)/.exec(s))) return { family: 'music', n: +m[1] };
  if ((m = /^junoseason(\d+)/.exec(s))) return { family: 'lego', n: +m[1] };
  if ((m = /^figment(?:pass)?_s(\d+)/.exec(s))) return { family: 'og', n: +m[1] };
  if ((m = /^s0?(\d+)pass/.exec(s))) return { family: 'other', n: +m[1], code: s.replace(/_seasonasset$/, '') };
  return { family: 'other', n: 0, code: s };
}
export const passKey = (family, n) => `${family}:${n}`;

const TIERS = [['free', 'Free'], ['paid', 'Pass'], ['bonus', 'Bonus rewards']];
export const TIER_LABEL = Object.fromEntries(TIERS);
const tierOf = (tag) => (/\.Paid\.Additional$/.test(tag) ? 'bonus' : /\.Free$/.test(tag) ? 'free' : 'paid');

// The catalogue's view of every Battle Pass and Music Pass: { key -> { family, n, label, items: [{ c, tier }] } }
export function buildCatalog(cosmetics) {
  const passes = new Map();
  const intro = new Map(); // battle season -> counts of introduction labels, to name the season
  const add = (family, n, c, tier) => {
    const k = passKey(family, n);
    if (!passes.has(k)) passes.set(k, { family, n, items: [], label: '' });
    const p = passes.get(k);
    if (!p.items.some((x) => x.c.id === c.id)) p.items.push({ c, tier });
  };
  for (const c of cosmetics || []) {
    const tags = c.gameplayTags || [];
    for (const t of tags) {
      const m = /^Cosmetics\.Source\.Season(\d+)\.BattlePass(\.(?:Free|Paid(?:\.Additional)?))?$/.exec(t);
      if (m) {
        const n = +m[1]; add('battle', n, c, tierOf(t));
        const ch = c.introduction?.chapter, se = c.introduction?.season;
        if (ch) { const lab = seasonName(ch, se); const counts = intro.get(n) || new Map(); counts.set(lab, (counts.get(lab) || 0) + 1); intro.set(n, counts); }
      }
    }
    if (tags.some((t) => /^Cosmetics\.Source\.SparksPass/.test(t))) {
      const s = tags.map((t) => /^Cosmetics\.Filter\.Sparks\.Season\.(\d+)$/.exec(t)).find(Boolean);
      if (s) add('music', +s[1], c, tags.includes('Cosmetics.Source.SparksPass.Free') ? 'free' : 'paid');
    }
  }
  for (const p of passes.values()) {
    if (p.family === 'battle') {
      const counts = intro.get(p.n);
      p.label = counts ? [...counts].sort((a, b) => b[1] - a[1])[0][0] : '';
    }
  }
  // Since Chapter 3 the outfits themselves carry no pass tag. A pass outfit shares its set with the pass's tagged
  // pickaxe, back bling and so on, came out that season, and was never in the item shop: those are added.
  const bySet = new Map();
  for (const c of cosmetics || []) if (c.type?.value === 'outfit' && c.set?.value && !(c.shopHistory || []).length && !(c.gameplayTags || []).includes('Cosmetics.Source.ItemShop')) {
    const k = c.set.value; if (!bySet.has(k)) bySet.set(k, []); bySet.get(k).push(c);
  }
  for (const p of passes.values()) {
    if (p.family !== 'battle' || !p.label) continue;
    const sets = new Set(p.items.map((x) => x.c.set?.value).filter(Boolean));
    for (const s of sets) for (const c of bySet.get(s) || []) {
      const lab = c.introduction?.chapter ? seasonName(c.introduction.chapter, c.introduction.season) : '';
      if (lab === p.label && !p.items.some((x) => x.c.id === c.id)) p.items.push({ c, tier: 'paid', matched: true });
    }
  }
  for (const p of passes.values()) sortItems(p.items);
  // key art: the season's KeyArt loading screen, else one of the pass's own loading screens
  passes.art = new Map();
  for (const c of cosmetics || []) {
    if (c.type?.value !== 'loadingscreen' || !/keyart/i.test(c.id)) continue;
    const id = c.id; let k = null, m;
    if ((m = /^(?:LoadingScreen_|LSID_\d+_)S?(\d+)_?KeyArt$/i.exec(id))) k = passKey('battle', +m[1]);
    else if ((m = /^LoadingScreen_(?:S(\d+))?Figment(?:S(\d+))?KeyArt$/i.exec(id))) k = passKey('og', +(m[1] || m[2] || 1));
    else if ((m = /^LoadingScreen_SparksKeyArt(\d*)$/i.exec(id))) k = passKey('music', +(m[1] || 1));
    else if (/^LoadingScreen_JunoKeyArt$/i.test(id)) k = passKey('lego', 1);
    if (k && !passes.art.has(k)) passes.art.set(k, { card: c.images?.icon || '', hero: c.images?.other?.background || c.images?.icon || '' });
  }
  for (const p of passes.values()) {
    const k = passKey(p.family, p.n);
    if (passes.art.has(k)) continue;
    const ls = p.items.find((x) => x.c.type?.value === 'loadingscreen' && x.c.images?.icon);
    if (ls) passes.art.set(k, { card: ls.c.images.icon, hero: ls.c.images.other?.background || ls.c.images.icon });
  }
  return passes;
}

// free first, then the pass, then bonus rewards; within each, outfits first and rarest first
function sortItems(items) {
  return items.sort((a, b) => TIERS.findIndex(([t]) => t === a.tier) - TIERS.findIndex(([t]) => t === b.tier) || typeRank(a.c) - typeRank(b.c) || rarityRank(b.c) - rarityRank(a.c));
}

export function seasonName(chapter, season) {
  const s = String(season ?? '');
  if (/^og$/i.test(s)) return `Chapter ${chapter} Season OG`;
  if (/remix/i.test(s)) return `Chapter ${chapter} Remix`;
  return `Chapter ${chapter} Season ${s}`;
}

export function passTitle(family, n, catalog) {
  if (family === 'battle') {
    const label = catalog?.get(passKey('battle', n))?.label || (n === 1 ? 'Chapter 1 Season 1' : '');
    return { title: label || `Season ${n}`, sub: `Battle Pass · Season ${n}` };
  }
  if (family === 'music') return { title: `Music Pass ${n}`, sub: `Fortnite Festival · Season ${n}` };
  if (family === 'lego') return { title: `LEGO Pass ${n}`, sub: 'LEGO Fortnite' };
  if (family === 'og') return { title: `OG Pass ${n}`, sub: 'Fortnite OG' };
  return { title: 'Pass', sub: '' };
}

const TYPE_ORDER = ['outfit', 'backpack', 'pickaxe', 'glider', 'contrail', 'emote', 'wrap', 'music', 'loadingscreen', 'spray', 'emoji', 'toy', 'pet', 'banner'];
const typeRank = (c) => { const i = TYPE_ORDER.indexOf(String(c.type?.value || '').toLowerCase()); return i < 0 ? 99 : i; };
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'exotic'];
const rarityRank = (c) => { const r = String(c.rarity?.value || '').toLowerCase(); const i = RARITY_ORDER.indexOf(r); return i < 0 ? (c.series ? 5 : 0) : i; };

// the outfit that stands for a pass: the rarest paid outfit, else any outfit, else the first item
export function cover(items) {
  const outfits = items.filter((x) => x.c.type?.value === 'outfit' && x.c.images?.icon);
  const paid = outfits.filter((x) => x.tier === 'paid');
  const pick = (paid.length ? paid : outfits).slice().sort((a, b) => rarityRank(b.c) - rarityRank(a.c))[0] || items.find((x) => x.c.images?.icon);
  return pick?.c.images?.icon || pick?.c.images?.smallIcon || '';
}

// How many of an item's styles the account has: [owned, total], or null when the item has no styles
export function styleCount(c, owned) {
  const total = (c.variants || []).reduce((n, v) => n + (v.options?.length || 0), 0);
  if (!total) return null;
  const mine = (owned || []).reduce((n, [, tags]) => n + (tags?.length || 0), 0);
  return [Math.min(mine, total), total];
}

// Every pass to show, newest first within a family: the catalogue's, plus any the account has that it doesn't know
// byId (lower-case id -> cosmetic) lets a running pass list what the account claimed, which the catalogue may not tag yet
export function allPasses(catalog, account, byId = null) {
  const out = new Map();
  const put = (family, n) => { const k = passKey(family, n); if (!out.has(k)) out.set(k, { key: k, family, n, items: catalog.get(k)?.items || [], art: catalog.art?.get(k) || null, mine: null, current: false }); return out.get(k); };
  for (const p of catalog.values()) put(p.family, p.n);
  for (const c of account?.career || []) { const p = put('battle', c.season); p.mine = { level: c.book ?? null, bought: !!c.bought }; }
  for (const x of account?.passes?.past || []) { const { family, n } = passOf(x.id); const p = put(family, n); p.mine = { level: x.level, bought: x.bought }; p.code = x.id; }
  for (const x of account?.passes?.current || []) {
    const { family, n } = passOf(x.id); const p = put(family, n);
    p.mine = { level: x.level, bought: x.bought, claimed: x.claimed }; p.current = true; p.code = x.id;
    if (byId) {
      p.items = p.items.slice();
      for (const o of x.claimed || []) for (const id of o.items) { const c = byId.get(id); if (c && !p.items.some((y) => y.c.id.toLowerCase() === id)) p.items.push({ c, tier: o.free ? 'free' : 'paid' }); }
      sortItems(p.items);
    }
  }
  // with no account, the newest Battle Pass in the catalogue is the current one (a new Music Pass is often not tagged yet)
  if (!account?.passes?.current?.length) for (const fam of ['battle']) {
    const newest = [...out.values()].filter((p) => p.family === fam).sort((a, b) => b.n - a.n)[0]; if (newest) newest.current = true;
  }
  return [...out.values()].sort((a, b) => FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family) || b.n - a.n);
}
