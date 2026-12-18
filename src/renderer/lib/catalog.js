// The Item Shop from Epic's own data, the way the game reads it: the storefront catalog (offers, prices, dates, tile
// size and colours, items) and the shop's page layout (section names and order), both kept by api.polaris.fm
// (server shop.ts), plus the cosmetics list for names and pictures. It's right the moment Epic changes the shop.
// fortnite-api's shop, when it's up and has caught up, still lends what only it has (finished tile art, bundle names,
// Jam Track details) for the offers both have; Epic's data decides which offers exist and what they cost.
// The result has fortnite-api's shape ({ date, entries }), so the Shop page reads it as it always has.
const STOREFRONTS = ['BRWeeklyStorefront', 'BRDailyStorefront'];
const POLARIS = 'https://api.polaris.fm/v1/shop';

const metaOf = (e) => { const m = { ...(e.meta || {}) }; for (const x of e.metaInfo || []) if (x && x.key && m[x.key] == null) m[x.key] = x.value; return m; };
const hex = (v) => (/^#?[0-9a-f]{6}/i.test(String(v || '')) ? String(v).replace('#', '').slice(0, 6) + 'ff' : null);
const words = (slug) => String(slug || '').replace(/-[0-9a-f]{6,}$/i, '').split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const nameOfDev = (dev) => String(dev || '').replace(/^\[VIRTUAL\]/, '').replace(/ for -?\d+ \w+$/, '').split(', ').map((s) => s.replace(/^\d+ x /, ''))[0] || '';

// prices: a fixed price, or a bundle priced from its items (the same sums Epic and fortnite-api show to someone who owns none)
export function pricesOf(e) {
  const p = (e.prices || []).find((x) => x.currencyType === 'MtxCurrency');
  if (p) return { regular: p.regularPrice, final: p.finalPrice };
  const d = e.dynamicBundleInfo;
  if (d) {
    const reg = (d.bundleItems || []).reduce((s, x) => s + (x.regularPrice || 0), 0) + (d.regularBasePrice || 0);
    const fin = Math.max(d.floorPrice || 0, (d.bundleItems || []).reduce((s, x) => s + (x.discountedPrice || 0), 0) + (d.discountedBasePrice || 0));
    return { regular: reg, final: fin };
  }
  return { regular: 0, final: 0 };
}

// the page layout -> { "<sectionID>": { id, name, index, rank } }; a section's rank is its battle royale stack rank
export function sectionsOf(layout, now = Date.now()) {
  const out = {};
  (layout?.shopData?.sections || []).forEach((s, i) => {
    const id = s.sectionID; if (!id) return;
    const ranks = (s.metadata?.stackRanks || []).filter((r) => r.context === 'battleRoyale' && Date.parse(r.startDate || 0) <= now).sort((a, b) => Date.parse(b.startDate) - Date.parse(a.startDate));
    out[id] = { id, name: String(s.displayName || '').trim(), index: i, rank: ranks[0]?.stackRankValue ?? -1 };
  });
  return out;
}

// catalog + layout + cosmetics (Map lowercase id -> item) [+ fortnite-api's shop] -> { date, entries, source }
export function shopFromCatalog({ catalog, layout, cosmetics = new Map(), api = null, now = Date.now() }) {
  const sections = sectionsOf(layout, now);
  const lent = new Map((api?.entries || []).map((e) => [e.offerId, e]));
  const entries = [];
  for (const sf of catalog?.storefronts || []) {
    if (!STOREFRONTS.includes(sf.name)) continue;
    for (const c of sf.catalogEntries || []) {
      const m = metaOf(c), price = pricesOf(c);
      const [secId, group] = String(m.LayoutId || '').split('.');
      const sec = sections[secId];
      const layoutOut = sec ? { id: secId, name: sec.name, index: sec.index, rank: sec.rank, category: '', sectionId: secId, group } : null;
      const base = lent.get(c.offerId);
      if (base) {
        // fortnite-api's entry for the same offer, with Epic's word on price, dates and section
        entries.push({ ...base, regularPrice: price.regular || base.regularPrice, finalPrice: price.final || base.finalPrice, inDate: m.inDate || base.inDate, outDate: m.outDate || base.outDate, layout: layoutOut || base.layout, tileSize: m.TileSize || base.tileSize });
        continue;
      }
      const grants = (c.itemGrants || []).map((g) => String(g.templateId || ''));
      const items = [], tracks = [], cars = [], instruments = [];
      for (const t of grants) {
        const [kind, rawId] = t.split(':'); const id = (rawId || '').toLowerCase();
        if (/^CosmeticVariantToken$/i.test(kind)) continue;
        const it = cosmetics.get(id);
        // Jam Tracks, instruments and car parts come from their own lists (the cosmetics map holds those too)
        if (/^SparksSong$/i.test(kind)) tracks.push(it || { id, title: nameOfDev(c.devName), artist: '', albumArt: '' });
        else if (/^VehicleCosmetics_/i.test(kind)) cars.push(it || { id, name: nameOfDev(c.devName), images: {} });
        else if (/^Sparks/i.test(kind)) instruments.push(it || { id, name: nameOfDev(c.devName), images: {} });
        else if (it) items.push(it);
        else items.push({ id, name: nameOfDev(c.devName), type: { value: kind, displayValue: kind.replace(/^Athena|^Cosmetic/, '') }, rarity: { value: 'uncommon', displayValue: 'Uncommon' }, images: {} });
      }
      // only colour styles (car trails): nothing to show, and the game files them under the car they belong to
      if (!items.length && !tracks.length && !cars.length && !instruments.length) continue;
      const many = items.length + tracks.length + cars.length + instruments.length > 1;
      const primary = (m.PrimaryTemplateId || '').split(':')[1]?.toLowerCase();
      if (primary) items.sort((a, b) => (b.id?.toLowerCase() === primary) - (a.id?.toLowerCase() === primary));
      entries.push({
        offerId: c.offerId, devName: c.devName, regularPrice: price.regular, finalPrice: price.final, inDate: m.inDate || null, outDate: m.outDate || null,
        layout: layoutOut, tileSize: m.TileSize || 'Size_1_x_1', sortPriority: c.sortPriority ?? 0,
        colors: { color1: hex(m.color1), color2: hex(m.color2), color3: hex(m.color3), textBackgroundColor: hex(m.textBackgroundColor) },
        banner: m.ViolatorTag ? { value: m.ViolatorTag, intensity: m.ViolatorIntensity || 'Low' } : null,
        // a bundle's name: Epic's offer page names it (its web address), the first item's name otherwise
        bundle: many && c.offerType === 'DynamicBundle' && !primary ? { name: words(String(m.webURL || '').split('/').pop()) || nameOfDev(c.devName), image: items[0]?.images?.featured || items[0]?.images?.icon || '' } : null,
        brItems: items.length ? items : undefined, tracks: tracks.length ? tracks : undefined, cars: cars.length ? cars : undefined, instruments: instruments.length ? instruments : undefined,
        source: 'epic',
      });
    }
  }
  const d = new Date(now);
  return { date: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString().replace('.000Z', 'Z'), vbuckIcon: api?.vbuckIcon, entries, source: 'epic', lent: entries.filter((e) => e.source !== 'epic').length };
}

// ---- loading ----
// Both files come from api.polaris.fm (cached 5 seconds at the edge); the browser revalidates with the ETag, and an
// unchanged catalog isn't parsed again, so checking every couple of seconds while waiting for the reset is cheap.
let last = null; // { tag, catalog, changed, layout, layoutAt }
async function getJson(path, fresh) {
  const r = await fetch(POLARIS + path, { cache: fresh ? 'no-cache' : 'default' });
  if (!r.ok) { const e = new Error('Polaris shop HTTP ' + r.status); e.status = r.status; throw e; }
  return r;
}
export async function polarisShop(fresh = false) {
  const c = await getJson('/catalog', fresh);
  const tag = c.headers.get('ETag') || '';
  const same = last && tag && last.tag === tag;
  if (!same) last = { tag, catalog: await c.json(), changed: Date.parse(c.headers.get('X-Polaris-Changed') || '') || Date.now(), layout: last?.layout || null, layoutAt: 0 };
  // the section names: again when the catalog changed, otherwise at most once a minute (Epic sometimes names a new
  // section minutes after its offers appear)
  if (!same || Date.now() - last.layoutAt > 60e3) {
    const l = await getJson('/layout', fresh).then((r) => r.json()).catch(() => null);
    if (l) { last.layout = l; last.layoutAt = Date.now(); }
  }
  return { catalog: last.catalog, layout: last.layout, changed: last.changed, tag };
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((res) => setTimeout(() => res(null), ms))]);
const byId = (list) => new Map((list || []).map((c) => [String(c.id).toLowerCase(), c]));
let cosMap = null, cosFreshAt = 0, built = null; // built: the last shop made, reused for 20 seconds by the other pages

// The shop for the Shop page: Epic's, through api.polaris.fm; fortnite-api's when ours can't be read.
// deps: { api, loadCosmetics } from api.js (passed in so the site and the tests can use it too)
export async function loadShop({ api, loadCosmetics }, { fresh = false } = {}) {
  if (!fresh && built && Date.now() - built.at < 20e3) return built.shop;
  let own;
  try { own = await polarisShop(fresh); }
  catch { return { ...(await api.shop()).data, source: 'fortnite-api' }; }
  const [cos, lent] = await Promise.all([
    cosMap ? cosMap : loadCosmetics().then(byId).catch(() => new Map()),
    withTimeout(api.shop().then((r) => r.data).catch(() => null), 4000),
  ]);
  cosMap = cos.size ? cos : null;
  // Jam Tracks, instruments and car parts that fortnite-api's shop doesn't cover yet: their lists, read only then
  const lentIds = new Set((lent?.entries || []).map((e) => e.offerId));
  const needsMore = (own.catalog.storefronts || []).some((sf) => STOREFRONTS.includes(sf.name) && (sf.catalogEntries || []).some((c) => !lentIds.has(c.offerId) && (c.itemGrants || []).some((g) => /^(Sparks|VehicleCosmetics_)/i.test(g.templateId))));
  if (needsMore && cos.size && !cos.has('__more')) {
    const lists = await Promise.all([api.tracks, api.instruments, api.cars].map((f) => withTimeout(f().then((r) => r.data).catch(() => null), 8000)));
    if (lists.every(Boolean)) { for (const list of lists) for (const c of list) cos.set(String(c.id).toLowerCase(), c); cos.set('__more', true); }
  }
  let shop = shopFromCatalog({ catalog: own.catalog, layout: own.layout, cosmetics: cos, api: lent, now: own.changed });
  // brand-new items the stored cosmetics list doesn't have yet: read the list again once (at most every 10 minutes)
  const missing = shop.entries.some((e) => e.source === 'epic' && (e.brItems || []).some((i) => !i.images?.icon && !i.images?.featured && !i.images?.smallIcon));
  if (missing && Date.now() - cosFreshAt > 10 * 60e3) {
    cosFreshAt = Date.now();
    const again = await loadCosmetics({ fresh: true }).then(byId).catch(() => null);
    if (again?.size) { cosMap = again; shop = shopFromCatalog({ catalog: own.catalog, layout: own.layout, cosmetics: again, api: lent, now: own.changed }); }
  }
  built = { at: Date.now(), shop };
  return shop;
}
