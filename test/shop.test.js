import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupShop, tileSpan, entryImage, entryName, entryBadges, lastSeenDays,
  nextRotation, shopSummary, matchWishlist, fmtCountdown, packRows, balanceRows, shopLines, rowFit, historyStats, leftoverLayout, shopHighlights
} from '../src/renderer/lib/shop.js';

const day = (d) => `2026-12-${String(d).padStart(2, '0')}T00:00:00Z`;
const today = new Date('2026-12-09T15:30:00Z');

const mk = (over = {}) => ({
  regularPrice: 1200, finalPrice: 1200, offerId: 'o1', sortPriority: 0,
  inDate: day(9), outDate: '2026-12-10T23:59:59.999Z',
  layout: { id: 'L1', name: 'Featured', index: 1 },
  brItems: [{ id: 'Character_A', name: 'Alpha', type: { value: 'outfit', displayValue: 'Outfit' },
    rarity: { value: 'epic', displayValue: 'Epic' },
    images: { icon: 'icon.png', featured: 'feat.png' }, shopHistory: [day(1), day(9)] }],
  ...over,
});

test('groupShop orders sections by Epic rank (highest first), entries by sortPriority desc, unattributed last', () => {
  const entries = [
    mk({ offerId: 'a', layout: { id: 'L2', name: 'Daily', index: 1, rank: 150 }, sortPriority: 1 }),
    mk({ offerId: 'b', layout: { id: 'L1', name: 'Featured', index: 5, rank: 190 }, sortPriority: -5 }),
    mk({ offerId: 'c', layout: { id: 'L1', name: 'Featured', index: 5, rank: 190 }, sortPriority: 10 }),
    mk({ offerId: 'd', layout: undefined }),
  ];
  const groups = groupShop(entries);
  assert.deepEqual(groups.map(g => g.name), ['Featured', 'Daily', 'More offers']);
  assert.deepEqual(groups[0].entries.map(e => e.offerId), ['c', 'b']);
});

test('groupShop falls back to layout index when ranks are missing, and tileSpan reads the tile width', () => {
  const groups = groupShop([mk({ offerId: 'a', layout: { id: 'L2', name: 'Second', index: 5 } }), mk({ offerId: 'b', layout: { id: 'L1', name: 'First', index: 1 } })]);
  assert.deepEqual(groups.map(g => g.name), ['First', 'Second']);
  assert.equal(tileSpan({ tileSize: 'Size_1_x_1' }), 1);
  assert.equal(tileSpan({ tileSize: 'Size_3_x_1' }), 3);
  assert.equal(tileSpan({ tileSize: 'Size_9_x_1' }), 4);
  assert.equal(tileSpan({}), 1);
});

test('entryImage prefers render image, then bundle, then featured item art, then track art', () => {
  assert.equal(entryImage(mk({ newDisplayAsset: { renderImages: [{ image: 'render.png' }] } })), 'render.png');
  assert.equal(entryImage(mk({ bundle: { image: 'bundle.png' } })), 'bundle.png');
  assert.equal(entryImage(mk()), 'feat.png');
  assert.equal(entryImage(mk({ brItems: undefined, tracks: [{ albumArt: 'art.jpg', title: 'T' }] })), 'art.jpg');
});

test('entryName uses bundle name, else first item name, else track title', () => {
  assert.equal(entryName(mk({ bundle: { name: 'Big Bundle' } })), 'Big Bundle');
  assert.equal(entryName(mk()), 'Alpha');
  assert.equal(entryName(mk({ brItems: undefined, tracks: [{ title: 'Hey Ya!', artist: 'Outkast' }] })), 'Hey Ya!');
});

test('lastSeenDays returns days since the previous appearance before today, null if first time', () => {
  assert.equal(lastSeenDays([day(1), day(9)], today), 8);
  assert.equal(lastSeenDays([day(9)], today), null);
  assert.equal(lastSeenDays([], today), null);
  assert.equal(lastSeenDays(undefined, today), null);
});

test('entryBadges flags new, returning after long gap, leaving soon, and discounts', () => {
  const fresh = mk({ brItems: [{ ...mk().brItems[0], shopHistory: [day(9)] }] });
  assert.ok(entryBadges(fresh, today).includes('NEW'));
  const rare = mk({ brItems: [{ ...mk().brItems[0], shopHistory: ['2025-01-01T00:00:00Z', day(9)] }] });
  assert.ok(entryBadges(rare, today).some(b => b.startsWith('BACK AFTER')));
  const leaving = mk({ outDate: '2026-12-09T23:59:59.999Z' });
  assert.ok(entryBadges(leaving, today).includes('LAST DAY'));
  const sale = mk({ regularPrice: 1500, finalPrice: 1200 });
  assert.ok(entryBadges(sale, today).includes('-20%'));
});

test('nextRotation is the next 00:00 UTC', () => {
  assert.equal(nextRotation(today).toISOString(), '2026-12-10T00:00:00.000Z');
  assert.equal(nextRotation(new Date('2026-12-09T00:00:00Z')).toISOString(), '2026-12-10T00:00:00.000Z');
});

test('fmtCountdown renders h:mm:ss', () => {
  assert.equal(fmtCountdown(3661 * 1000), '1:01:01');
  assert.equal(fmtCountdown(-5), '0:00:00');
});

test('shopSummary totals items, new items and vbucks', () => {
  const s = shopSummary([mk(), mk({ finalPrice: 800, brItems: [{ ...mk().brItems[0], id: 'B', shopHistory: [day(9)] }] })], today);
  assert.equal(s.entries, 2);
  assert.equal(s.newCount, 1);
  assert.equal(s.vbucks, 2000);
});

test('matchWishlist finds wishlisted cosmetic ids present in the shop', () => {
  const hits = matchWishlist([mk(), mk({ brItems: [{ ...mk().brItems[0], id: 'Character_Z', name: 'Zed' }] })], ['Character_Z', 'Nope']);
  assert.deepEqual(hits.map(h => h.id), ['Character_Z']);
  assert.equal(hits[0].name, 'Zed');
});

test('packRows keeps the order and never leaves a hole: a tile that does not fit starts the next row', () => {
  const t = (id, w) => ({ offerId: id, tileSize: `Size_${w}_x_1` });
  const rows = packRows([t('a', 1), t('b', 1), t('c', 3), t('d', 2), t('e', 1), t('f', 4)], 4);
  assert.deepEqual(rows.map((r) => r.items.map((x) => x.offerId).join('')), ['ab', 'c', 'de', 'f']);
  assert.deepEqual(rows.map((r) => r.used), [2, 3, 3, 4]);
  assert.equal(packRows([t('w', 4)], 3)[0].used, 3, 'a tile wider than a row is fitted to the row');
});

test('historyStats: days in a row are one visit; typical gap is the median wait between visits', () => {
  const s = historyStats(['2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-11T00:00:00Z', '2026-02-10T00:00:00Z', '2026-02-11T00:00:00Z', '2026-03-01T00:00:00Z'], new Date('2026-03-01T12:00:00Z'));
  assert.equal(s.days, 6); assert.equal(s.visits, 4); assert.equal(s.first, '2026-01-01');
  assert.equal(s.inToday, true); assert.equal(s.lastBefore, '2026-02-11'); assert.equal(s.sinceLast, 18);
  assert.equal(s.typicalGap, 18); assert.equal(s.longestGap, 30);
  assert.equal(historyStats([], new Date()), null);
});

test('offers with no section are named: car parts, region-only, the rest', () => {
  assert.equal(leftoverLayout({ cars: [{ id: 'x' }] }).name, 'Vehicle accessories');
  assert.equal(leftoverLayout({ devName: '[VIRTUAL]1 x Mogul Ski Bag (CAN) for 300 MtxCurrency', brItems: [{ name: 'Mogul Ski Bag (CAN)' }] }).name, 'Region-restricted');
  assert.equal(leftoverLayout({ devName: '[VIRTUAL]1 x Shredder for 1500 MtxCurrency', brItems: [{ name: 'Shredder' }] }).name, 'More offers');
});

test('shopHighlights finds the new, the longest-awaited, the best deal and what leaves today', () => {
  const now = new Date('2026-03-01T12:00:00Z');
  const item = (h) => ({ id: 'i', name: 'x', shopHistory: h });
  const e = [
    { offerId: 'new', brItems: [item(['2026-03-01T00:00:00Z'])], outDate: '2026-03-05T00:00:00Z', regularPrice: 800, finalPrice: 800 },
    { offerId: 'rare', brItems: [item(['2023-03-01T00:00:00Z', '2026-03-01T00:00:00Z'])], outDate: '2026-03-02T00:00:00Z', regularPrice: 1000, finalPrice: 600 },
  ];
  const h = shopHighlights(e, now);
  assert.deepEqual(h.news.map((x) => x.offerId), ['new']); assert.equal(h.rare.offerId, 'rare'); assert.ok(h.rareDays > 1000);
  assert.equal(h.deal.offerId, 'rare'); assert.equal(h.dealPct, 40); assert.deepEqual(h.leaving.map((x) => x.offerId), ['rare']);
});

test("the new day's shop counts only when it's dated today and isn't yesterday's offers again", async () => {
  const { shopIsNew, offersOf } = await import('../src/renderer/lib/shop.js');
  const yesterday = { date: '2026-12-17T00:00:00Z', entries: [{ offerId: 'a' }, { offerId: 'b' }] };
  const seen = { '2026-12-17': offersOf(yesterday) };
  assert.equal(shopIsNew(yesterday, '2026-12-18', seen), false, 'yesterday\'s shop, yesterday\'s date');
  assert.equal(shopIsNew({ ...yesterday, date: '2026-12-18T00:00:00Z' }, '2026-12-18', seen), false, 'yesterday\'s offers under today\'s date');
  assert.equal(shopIsNew({ date: '2026-12-18T00:00:00Z', entries: [{ offerId: 'b' }, { offerId: 'c' }] }, '2026-12-18', seen), true);
  assert.equal(shopIsNew({ date: '2026-12-18T00:00:00Z', entries: [] }, '2026-12-18', seen), false, 'an empty shop is not the new one');
  assert.equal(shopIsNew({ ...yesterday, date: '2026-12-18T00:00:00Z' }, '2026-12-18', { '2026-12-18': offersOf(yesterday) }), true, 'today\'s own shop seen again is fine');
});

test('balanceRows breaks rows evenly in order, so stretched rows fill the width', () => {
  const mk = (ws) => ws.map((w) => ({ tileSize: `Size_${w}_x_1` }));
  const used = (ws, n) => balanceRows(mk(ws), n).map((r) => r.used);
  // Marvel on Dec 17: two small tiles and a bundle, then a double and four singles. Packed greedily it left a hole per row
  assert.deepEqual(used([1, 1, 4, 2, 1, 1, 1, 1], 7), [6, 6]);
  assert.deepEqual(used(Array(12).fill(1), 7), [6, 6]);
  assert.deepEqual(used(Array(14).fill(1), 7), [7, 7]);
  // the order never changes
  const e = mk([3, 1, 2, 1, 1]); assert.deepEqual(balanceRows(e, 4).flatMap((r) => r.items), e);
});
test('shopLines puts small sections side by side and fills what stretching cannot with a Polaris tile', () => {
  const s = (...rows) => ({ rows: rows.map((used) => ({ used })) });
  const lines = shopLines([s(3), s(3), s(7, 6), s(3)], 7);
  assert.deepEqual(lines.map((l) => l.sections), [[0, 1], [2], [3]]);
  assert.equal(lines[0].filler, 0); assert.ok(Math.abs(lines[0].scale - 7 / 6) < 1e-9);
  // a lone 3-slot section stretches a little and a Polaris tile takes the rest
  assert.ok(lines[2].filler >= 1); assert.ok(Math.abs(lines[2].scale * 3 + lines[2].filler - 7) < 1e-9);
  // a row a little short just stretches
  assert.deepEqual(rowFit(6, 7).filler, 0);
});
