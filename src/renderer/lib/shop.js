// Pure helpers for shaping Fortnite-API shop data. No DOM, no fetch.

const DAY_MS = 86400000;

// Width of a tile in grid units, from the API's tileSize (Size_1_x_1 … Size_4_x_1).
export function tileSpan(e) { const m = /^Size_(\d)_x_(\d)$/.exec(e.tileSize || ''); return m ? Math.min(Math.max(Number(m[1]), 1), 4) : 1; }

// Sections in the game's own order: Epic ranks every section (the API's layout.rank, Epic's stackRankValue) and the shop
// shows the highest first. layout.index is only the position in Epic's CMS list, which is not the on-screen order.
// Inside a section, entries follow sortPriority, highest first. Entries with no layout are the personalised rows the
// API cannot attribute to a section; they close the list, named by leftoverLayout.
// Offers with no section are the rows the API can't attribute: car parts, offers sold only in some countries, and the
// rest. Named like that, after every real section.
const REGION = /\((GER|CAN|FRA|USA|CHN|UK|GBR|ESP|ITA|JPN|KOR|BRA|MEX|AUS|NLD|POL|SWE|NOR|DEN|FIN|IRL|AUT|SUI|BEL|POR|ARG|CHI|COL|PER|IND|TUR|KSA|UAE|EGY|RSA|NZL)\)/;
export function leftoverLayout(e) {
  if ((e.cars || []).length && !(e.brItems || []).length) return { id: '_cars', name: 'Vehicle accessories', index: 9997, rank: -1 };
  if (REGION.test(e.devName || '') || (e.brItems || []).some((i) => REGION.test(i.name || ''))) return { id: '_region', name: 'Region-restricted', index: 9998, rank: -2 };
  return { id: '_other', name: 'More offers', index: 9999, rank: -3 };
}
export function groupShop(entries) {
  const map = new Map();
  for (const e of entries) {
    const layout = e.layout || leftoverLayout(e);
    const key = layout.id || layout.name;
    if (!map.has(key)) map.set(key, { id: key, name: (layout.name || 'Curated picks').trim(), index: layout.index ?? 9999, rank: layout.rank ?? -1, category: layout.category || '', entries: [] });
    map.get(key).entries.push(e);
  }
  const groups = [...map.values()];
  for (const g of groups) {
    g.entries.sort((a, b) => (b.sortPriority ?? 0) - (a.sortPriority ?? 0) || tileSpan(b) - tileSpan(a));
    g.tracks = g.entries.length > 0 && g.entries.every(e => e.tracks && !(e.brItems || []).length);
  }
  groups.sort((a, b) => (b.rank - a.rank) || (a.index - b.index) || a.name.localeCompare(b.name));
  return groups;
}

export function entryImage(e) {
  const render = e.newDisplayAsset?.renderImages?.[0]?.image;
  if (render) return render;
  if (e.bundle?.image) return e.bundle.image;
  const item = e.brItems?.[0];
  if (item) return item.images?.featured || item.images?.icon || item.images?.smallIcon || '';
  if (e.tracks?.[0]) return e.tracks[0].albumArt || '';
  if (e.cars?.[0]) return e.cars[0].images?.large || e.cars[0].images?.small || '';
  if (e.instruments?.[0]) return e.instruments[0].images?.large || e.instruments[0].images?.small || '';
  if (e.legoKits?.[0]) return e.legoKits[0].images?.wide || e.legoKits[0].images?.large || '';
  return '';
}

export function entryName(e) {
  if (e.bundle?.name) return e.bundle.name;
  const first = e.brItems?.[0] || e.cars?.[0] || e.instruments?.[0] || e.legoKits?.[0];
  if (first?.name) return first.name;
  if (e.tracks?.[0]) return e.tracks[0].title;
  return e.devName || 'Unknown';
}

export function entrySubtitle(e) {
  if (e.tracks?.[0]) return e.tracks[0].artist;
  const first = e.brItems?.[0];
  if (e.bundle) return `${allItems(e).length} items`;
  if (first) return first.type?.displayValue || '';
  if (e.cars?.[0]) return 'Car';
  if (e.instruments?.[0]) return 'Instrument';
  return '';
}

export function entryRarity(e) {
  const first = e.brItems?.[0];
  if (first) return (first.series?.value || first.rarity?.displayValue || '').replace(/ series$/i, '');
  return '';
}

export function allItems(e) {
  return [
    ...(e.brItems || []),
    ...(e.tracks || []).map(t => ({ ...t, name: t.title, type: { displayValue: 'Jam Track' } })),
    ...(e.cars || []), ...(e.instruments || []), ...(e.legoKits || []),
  ];
}

// Days since the most recent appearance strictly before today (UTC day).
export function lastSeenDays(history, now = new Date()) {
  if (!history || history.length === 0) return null;
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const prev = history.map(h => Date.parse(h)).filter(t => t < todayStart).sort((a, b) => b - a)[0];
  if (prev === undefined) return null;
  return Math.round((todayStart - prev) / DAY_MS);
}

// days since the item was last in the shop, 0 when it is in today's shop (lastSeenDays skips today, for "back after")
export function daysSinceSeen(history, now = new Date()) {
  if (!history || history.length === 0) return null;
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (history.some(h => Date.parse(h) >= todayStart)) return 0;
  return lastSeenDays(history, now);
}

export function entryLastSeen(e, now = new Date()) {
  const items = e.brItems || [];
  let best = null;
  for (const it of items) {
    const d = lastSeenDays(it.shopHistory, now);
    if (d !== null && (best === null || d < best)) best = d;
  }
  return best;
}

export function isNewEntry(e, now = new Date()) {
  const items = e.brItems || [];
  if (items.length === 0) return false;
  return items.every(it => lastSeenDays(it.shopHistory, now) === null);
}

export function entryBadges(e, now = new Date()) {
  const badges = [];
  if (isNewEntry(e, now)) badges.push('NEW');
  else {
    const d = entryLastSeen(e, now);
    if (d !== null && d >= 365) badges.push(`BACK AFTER ${Math.floor(d / 365)}Y+`);
    else if (d !== null && d >= 100) badges.push(`BACK AFTER ${d}D`);
  }
  if (e.outDate) {
    const left = Date.parse(e.outDate) - now.getTime();
    if (left > 0 && left < DAY_MS) badges.push('LAST DAY');
  }
  if (e.regularPrice > e.finalPrice && e.regularPrice > 0) {
    badges.push(`-${Math.round((1 - e.finalPrice / e.regularPrice) * 100)}%`);
  }
  return badges;
}

export function nextRotation(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

export function fmtCountdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function shopSummary(entries, now = new Date()) {
  let vbucks = 0, newCount = 0;
  for (const e of entries) {
    vbucks += e.finalPrice > 0 ? e.finalPrice : 0;
    if (isNewEntry(e, now)) newCount++;
  }
  return { entries: entries.length, newCount, vbucks };
}

// Returns [{id, name, entry}] for wishlisted cosmetic ids that are in the shop today.
export function matchWishlist(entries, wishlistIds) {
  // an item sold alone and in bundles points at the offer with the fewest items, so its own price shows
  const want = new Set(wishlistIds);
  const best = new Map();
  for (const e of entries) {
    for (const it of e.brItems || []) {
      if (!want.has(it.id)) continue;
      const had = best.get(it.id);
      if (!had || (e.brItems || []).length < (had.entry.brItems || []).length) best.set(it.id, { id: it.id, name: it.name, entry: e });
    }
  }
  return [...best.values()];
}

// Rows for a section, in the game's order: tiles are all one height and 1-4 slots wide (tileSize). Each row takes
// tiles in order until the next one doesn't fit, so there are no holes and nothing moves out of order.
export function packRows(entries, perRow) {
  const rows = []; let row = [], used = 0;
  for (const e of entries) {
    const w = Math.min(tileSpan(e), perRow);
    if (used + w > perRow && row.length) { rows.push({ items: row, used }); row = []; used = 0; }
    row.push(e); used += w;
  }
  if (row.length) rows.push({ items: row, used });
  return rows;
}

// Rows that fill the width. Tiles stay in the game's order; the breaks are chosen so the rows come out as even as they
// can (the least empty space, squared, so one big hole costs more than a few small ones), and each row is then stretched
// to the full width. Returns rows of { items, used } like packRows.
export function balanceRows(entries, perRow, spanOf = tileSpan) {
  const w = entries.map((e) => Math.min(spanOf(e), perRow)), n = w.length;
  const cost = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(0); cost[0] = 0;
  for (let i = 1; i <= n; i++) {
    let used = 0;
    for (let j = i - 1; j >= 0; j--) {
      used += w[j]; if (used > perRow) break;
      const c = cost[j] + (perRow - used) ** 2;
      if (c < cost[i]) { cost[i] = c; from[i] = j; }
    }
  }
  const rows = [];
  for (let i = n; i > 0; i = from[i]) rows.unshift({ items: entries.slice(from[i], i), used: w.slice(from[i], i).reduce((a, b) => a + b, 0) });
  return rows;
}

// How far a row may stretch before the rest is filled with a Polaris tile instead: a row of a bigger section a long way,
// a section alone on its line (a single offer or two) only a little, or its one tile turns into a wide empty card
export const MAX_STRETCH = 1.75, MAX_STRETCH_LONE = 1.34;
// Lines of sections: a section that fits on one row shares its line with the next ones that fit beside it, in order.
// Each line says how much it stretches and how many slots a Polaris tile fills at its end (0 when stretching is enough).
// sections: [{ rows: [{ used }] }]; returns [{ sections: [indexes], scale, filler }] (scale and filler for one-row lines;
// a section with more rows is a line of its own and justifies each row: see rowFit).
export function shopLines(sections, perRow) {
  const lines = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i], one = s.rows.length === 1, last = lines.at(-1);
    if (one && last?.single && last.used + s.rows[0].used <= perRow) { last.sections.push(i); last.used += s.rows[0].used; continue; }
    lines.push({ sections: [i], used: one ? s.rows[0].used : perRow, single: one });
  }
  return lines.map(({ sections: ix, used, single }) => ({ sections: ix, single, ...rowFit(used, perRow, single && ix.length === 1 ? MAX_STRETCH_LONE : MAX_STRETCH) }));
}
export function rowFit(used, perRow, max = MAX_STRETCH) {
  if (used <= 0) return { scale: 1, filler: 0 };
  const full = perRow / used;
  if (full <= max) return { scale: full, filler: 0 };
  const filler = perRow - used * max;
  return filler < 1 ? { scale: full, filler: 0 } : { scale: max, filler };
}

// An item's shop history, as visits: days in a row in the shop count as one visit. How often it comes back, and how
// long it usually stays away.
export function historyStats(history, now = new Date()) {
  const days = [...new Set((history || []).map((h) => String(h).slice(0, 10)))].sort();
  if (!days.length) return null;
  const t = (d) => Date.parse(d + 'T00:00:00Z');
  const visits = [];
  for (const d of days) { const v = visits.at(-1); if (v && t(d) - t(v.end) <= DAY_MS) v.end = d; else visits.push({ start: d, end: d }); }
  const gaps = visits.slice(1).map((v, i) => Math.round((t(v.start) - t(visits[i].end)) / DAY_MS));
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);
  const inToday = days.at(-1) === today;
  const before = days.filter((d) => d < today).at(-1) || null;
  const median = gaps.length ? [...gaps].sort((a, b) => a - b)[gaps.length >> 1] : null;
  return {
    days: days.length, visits: visits.length, first: days[0], last: days.at(-1), inToday,
    lastBefore: before, sinceLast: before ? Math.round((t(today) - t(before)) / DAY_MS) : null,
    typicalGap: median, longestGap: gaps.length ? Math.max(...gaps) : null, visitList: visits,
  };
}

// The few things worth knowing about today's shop at a glance
export function shopHighlights(entries, now = new Date()) {
  const news = entries.filter((e) => isNewEntry(e, now));
  let rare = null, rareDays = 0;
  for (const e of entries) { const d = entryLastSeen(e, now); if (d !== null && d > rareDays) { rare = e; rareDays = d; } }
  let deal = null, dealPct = 0;
  for (const e of entries) if (e.regularPrice > e.finalPrice && e.regularPrice > 0) { const p = Math.round((1 - e.finalPrice / e.regularPrice) * 100); if (p > dealPct) { deal = e; dealPct = p; } }
  const leaving = entries.filter((e) => { const l = Date.parse(e.outDate) - now.getTime(); return l > 0 && l < DAY_MS; });
  return { news, rare, rareDays, deal, dealPct, leaving };
}

// Is this the shop for today (YYYY-MM-DD, UTC)? Dated today, and its offers aren't the very same as a shop seen on an
// earlier day: right after the reset fortnite-api can still serve yesterday's shop, even under today's date.
// seen: { day: offersOf(shop) } for the last few days.
export const offersOf = (shop) => (shop?.entries || []).map((e) => e.offerId).sort().join(',');
export function shopIsNew(shop, today, seen = {}) {
  if (!shop?.entries?.length || String(shop.date || '').slice(0, 10) < today) return false;
  const fp = offersOf(shop);
  return !Object.entries(seen).some(([d, f]) => d < today && f === fp);
}
