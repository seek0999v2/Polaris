import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { navFromLink, linkFor } = require('../src/main/links.cjs');
const S = 'polaris-fortnite';

test('notification links round-trip to the page they name', () => {
  for (const to of ['shop', 'shop#wl', 'cosmetics#new', 'updates#recap', 'settings#alerts', 'inbox']) assert.equal(navFromLink(linkFor(to, S), S), to);
});
test('links only ever pick a page', () => {
  assert.equal(navFromLink('polaris-fortnite://open/shop/', S), 'shop');
  assert.equal(navFromLink('polaris-fortnite://open/..%2F..%2Fetc', S), null);
  assert.equal(navFromLink('polaris-fortnite://open/javascript:alert(1)', S), null);
  assert.equal(navFromLink('polaris-fortnite://open/shop%23%3Cimg%3E', S), null);
  assert.equal(navFromLink('https://open/shop', S), null);
  assert.equal(navFromLink('polaris-fortnite-dev://open/shop', S), null);
  assert.equal(navFromLink('--hidden', S), null);
  assert.equal(navFromLink('polaris-fortnite://open/%E0%A4%A', S), null);
});
