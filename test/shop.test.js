import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupShop, tileSpan, entryImage, entryName, entryBadges, lastSeenDays,
  nextRotation, shopSummary, matchWishlist, fmtCountdown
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
  assert.deepEqual(groups.map(g => g.name), ['Featured', 'Daily', 'Curated picks']);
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
