// Pure helpers for shaping Fortnite-API shop data. No DOM, no fetch.

const DAY_MS = 86400000;

// Width of a tile in grid units, from the API's tileSize (Size_1_x_1 … Size_4_x_1).
export function tileSpan(e) { const m = /^Size_(\d)_x_(\d)$/.exec(e.tileSize || ''); return m ? Math.min(Math.max(Number(m[1]), 1), 4) : 1; }

// Sections in the game's own order: Epic ranks every section (the API's layout.rank, Epic's stackRankValue) and the shop
// shows the highest first. layout.index is only the position in Epic's CMS list, which is not the on-screen order.
// Inside a section, entries follow sortPriority, highest first. Entries with no layout are the personalised rows the
// API cannot attribute to a section; they close the list as "Curated picks".
export function groupShop(entries) {
  const map = new Map();
  for (const e of entries) {
    const layout = e.layout || { id: '_other', name: 'Curated picks', index: 9999, rank: -1 };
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
