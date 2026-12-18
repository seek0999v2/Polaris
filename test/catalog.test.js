import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pricesOf, sectionsOf, shopFromCatalog } from '../src/renderer/lib/catalog.js';

const meta = (o) => ({ meta: o, metaInfo: Object.entries(o).map(([key, value]) => ({ key, value })) });
const catalog = {
  refreshIntervalHrs: 1, expiration: '2026-12-18T02:00:00.000Z',
  storefronts: [
    { name: 'BRSeason44', catalogEntries: [{ offerId: 'pass', devName: 'pass', itemGrants: [{ templateId: 'AthenaCharacter:a' }] }] },
    { name: 'BRWeeklyStorefront', catalogEntries: [
      { offerId: 'doom', devName: '[VIRTUAL]1 x Doctor Doom, 1 x Book for -1 MtxCurrency', offerType: 'DynamicBundle', itemGrants: [{ templateId: 'AthenaCharacter:Character_Doom' }, { templateId: 'AthenaBackpack:Backpack_Doom' }],
        dynamicBundleInfo: { floorPrice: 300, regularBasePrice: 0, discountedBasePrice: 0, bundleItems: [{ regularPrice: 1200, discountedPrice: 1200 }, { regularPrice: 300, discountedPrice: 300 }] },
        ...meta({ LayoutId: 'MARVEL.98', TileSize: 'Size_2_x_1', PrimaryTemplateId: 'AthenaCharacter:Character_Doom', color1: '#013E25', inDate: '2026-12-18T00:00:00.000Z', outDate: '2027-01-01T23:59:59.999Z' }) },
      { offerId: 'bundle', devName: '[VIRTUAL]1 x A, 1 x B for -1 MtxCurrency', offerType: 'DynamicBundle', itemGrants: [{ templateId: 'AthenaCharacter:Character_Doom' }, { templateId: 'AthenaPickaxe:Pickaxe_X' }],
        dynamicBundleInfo: { floorPrice: 0, regularBasePrice: 0, discountedBasePrice: -500, bundleItems: [{ regularPrice: 1500, discountedPrice: 1500 }, { regularPrice: 800, discountedPrice: 800 }] },
        ...meta({ LayoutId: 'MARVEL.99', webURL: '/item-shop/offers/avengers-doomsday-bundle-6ac34ca1' }) },
      { offerId: 'song', devName: '[VIRTUAL]1 x TBD (SID_Placeholder_1) for 500 MtxCurrency', offerType: 'StaticPrice', itemGrants: [{ templateId: 'SparksSong:sid_placeholder_1' }],
        prices: [{ currencyType: 'MtxCurrency', regularPrice: 500, finalPrice: 500 }], ...meta({ LayoutId: 'JAM.1' }) },
      { offerId: 'trail', devName: '[VIRTUAL]1 x Lightning', offerType: 'StaticPrice', itemGrants: [{ templateId: 'CosmeticVariantToken:vtid_trail' }], prices: [], ...meta({ LayoutId: 'JAM.1' }) },
    ] },
  ],
};
const layout = { shopData: { sections: [
  { sectionID: 'JAM', displayName: 'Jam Tracks ', metadata: { stackRanks: [{ context: 'battleRoyale', stackRankValue: 10, startDate: '2023-01-01T00:00:00Z' }] } },
  { sectionID: 'MARVEL', displayName: 'Marvel', metadata: { stackRanks: [{ context: 'battleRoyale', stackRankValue: 99, startDate: '2023-01-01T00:00:00Z' }, { context: 'battleRoyale', stackRankValue: 1, startDate: '2099-01-01T00:00:00Z' }] } },
] } };
const cosmetics = new Map([
  ['character_doom', { id: 'Character_Doom', name: 'Doctor Doom', images: { icon: 'doom.png' } }],
  ['pickaxe_x', { id: 'Pickaxe_X', name: 'Axe', images: { icon: 'axe.png' } }],
  ['sid_placeholder_1', { id: 'sid_placeholder_1', title: 'Real Song', artist: 'Someone', albumArt: 'art.png' }],
]);
const now = Date.parse('2026-12-18T00:00:04Z');

test('bundle prices: the items summed, the floor and the bundle discount applied', () => {
  const [, doom, bundle] = [null, ...catalog.storefronts[1].catalogEntries];
  assert.deepEqual(pricesOf(doom), { regular: 1500, final: 1500 });
  assert.deepEqual(pricesOf(bundle), { regular: 2300, final: 1800 });
  assert.deepEqual(pricesOf({ prices: [{ currencyType: 'MtxCurrency', regularPrice: 800, finalPrice: 600 }] }), { regular: 800, final: 600 });
});

test('sections: named and ranked by the rank in force now', () => {
  const s = sectionsOf(layout, now);
  assert.equal(s.MARVEL.rank, 99);
  assert.equal(s.JAM.name, 'Jam Tracks');
});

test('the shop from Epic alone: items, tracks, sections, bundles, nothing for colour-only offers', () => {
  const shop = shopFromCatalog({ catalog, layout, cosmetics, now });
  assert.equal(shop.date, '2026-12-18T00:00:00Z');
  assert.deepEqual(shop.entries.map((e) => e.offerId), ['doom', 'bundle', 'song']);
  const [doom, bundle, song] = shop.entries;
  assert.equal(doom.brItems[0].name, 'Doctor Doom');
  assert.equal(doom.bundle, null);
  assert.equal(doom.layout.id, 'MARVEL');
  assert.equal(doom.layout.name, 'Marvel');
  assert.equal(doom.tileSize, 'Size_2_x_1');
  assert.equal(doom.colors.color1, '013E25ff');
  assert.equal(bundle.bundle.name, 'Avengers Doomsday Bundle');
  assert.equal(bundle.layout.id, 'MARVEL');
  assert.equal(song.tracks[0].title, 'Real Song');
});

test('fortnite-api lends its entry for an offer both have; Epic decides price, dates and section', () => {
  const api = { vbuckIcon: 'vb.png', entries: [{ offerId: 'doom', finalPrice: 9999, regularPrice: 9999, newDisplayAsset: { renderImages: [{ image: 'render.png' }] }, layout: { id: 'old', name: 'Old' } }, { offerId: 'gone-today' }] };
  const shop = shopFromCatalog({ catalog, layout, cosmetics, api, now });
  const doom = shop.entries.find((e) => e.offerId === 'doom');
  assert.equal(doom.newDisplayAsset.renderImages[0].image, 'render.png');
  assert.equal(doom.finalPrice, 1500);
  assert.equal(doom.layout.name, 'Marvel');
  assert.equal(shop.entries.some((e) => e.offerId === 'gone-today'), false);
  assert.equal(shop.vbuckIcon, 'vb.png');
});
