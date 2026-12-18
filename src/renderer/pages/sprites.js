import { esc, toast, openModal, closeModal, navigate, setShare } from '../app.js';
import { openShare } from '../lib/share.js';
import { openSpritesLink, loadShared, linkFor, keepInAddress, sharedDate } from '../lib/links.js';
import { spriteStatus, variantLive, withLive, inSeason, DROP_TIME, lootNow, seasonDrops } from '../lib/sprites.js';
import { spriteMap } from '../lib/sprite-map.js';

// Sprites locker: every extractable sprite and variant read from the game files (data/sprites/sprites.json),
// with your own collection kept locally (store key "sprites": { owned: { variantId: {at, level} }, want: [variantId] }).
let ICONS = '../../data/sprites/icons/'; // swapped for the mined folder when the data came from the user's game files
const RARITY = { Common: '#9aa3b2', Uncommon: '#7ed957', Rare: '#4da3ff', Epic: '#c05cff', Legendary: '#ffb347', Mythic: '#ffd700' };
const KIND_COLOR = { Standard: '#9aa3c7', Infinite: '#3fe3c5', Gold: '#ffd700', Gummy: '#ff8fd8', Galaxy: '#8f7dff', Gem: '#5ad0ff', Holofoil: '#c0f0ff', Quack: '#ffe066', Cube: '#c05cff', 'Cheat Master': '#ff6b7a', 'Loot Hacker': '#7ed957', Reaper: '#b8b8c8', 'Trick or Treat': '#ff9f43', Cursed: '#9d4edd', Fortune: '#ffd700', 'Liquid Gold': '#ffc24d', Special: '#3fe3c5' };
const KIND_SHORT = { Standard: 'Base', Holofoil: 'Holo', 'Cheat Master': 'Cheat', 'Loot Hacker': 'Hacker', 'Trick or Treat': 'Treat', 'Liquid Gold': 'Liquid' };
const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'date to be announced';
const icon = (v) => v.icon ? `<img src="${ICONS}${esc(v.icon)}.png" alt="" loading="lazy">` : '<i class="sp-noicon"></i>';

let cacheData = null;
let NOW = new Map(); // odds after hotfixes, per variant (lib/sprites.js, lootNow)
let ROAM = 0;        // spawn weights of every sprite roaming right now, added up (renderSprites)
let VAULT = null;    // the tower and vault sprite chests: { chance (% Infinite ones), levels: { level: { variantId: % } } } (data/infinite)
async function loadData() {
  if (!cacheData) {
    const [d, u, inf] = await Promise.all([window.fc.spritesData().then(withLive), window.fc.updatesData?.().catch(() => null), window.fc.infiniteData?.().catch(() => null)]);
    VAULT = inf?.loot?.vaultSpriteChest ? { chance: inf.mechanics?.vaultSpriteChestChance, levels: inf.loot.vaultSpriteChest } : null;
    cacheData = d; ICONS = cacheData?.iconBase || '../../data/sprites/icons/';
    NOW = d ? lootNow(d, u) : new Map();
  }
  return cacheData;
}
window.fc.onDataChanged?.((k) => { if (k.includes('sprites') || k.includes('updates')) cacheData = null; });
const MON = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
// every way to get a variant, in plain words, one line each: where (bold), then the odds as they are now (hotfixes
// included), with what a hotfix changed underneath
// meteors are in the loot tables but not in the game this season, and the returning sprites' lists aren't reached by
// any container the files show (lib/sprite-map.js): both left out, the second said plainly
const SOURCE = { chest: 'Chests', sprite_chest: 'Sprite chests' };
const pctText = (p) => (p < 0.1 ? '<0.1' : String(p)) + '%';
function howToGet(s, v) {
  const L = [];
  if (v.starter && !s.spawn) L.push({ where: 'Your starter', what: 'you start the season with it' });
  const hot = NOW.get(v.id), now = hot ? hot.now : v.loot || {}, was = hot ? hot.was : {};
  for (const [k, p] of Object.entries(now).filter(([k]) => SOURCE[k]).sort((a, b) => b[1] - a[1])) {
    const before = was[k] || 0, moved = hot && Math.abs(before - p) >= 0.05;
    L.push({ where: SOURCE[k] || k, what: `${pctText(p)} of the sprites they drop`, note: moved ? (before ? `was ${pctText(before)} before the ${MON(hot.date)} hotfix` : `new in the ${MON(hot.date)} hotfix`) : '', hot: moved });
  }
  if (hot) for (const [k, p] of Object.entries(was)) if (p && !now[k] && SOURCE[k]) L.push({ where: SOURCE[k] || k, what: 'not any more', note: `was ${pctText(p)}, taken out in the ${MON(hot.date)} hotfix`, out: true });
  // Infinite variants: the Infinite sprite chests in towers and vaults, which variants set by the lobby's Infinite level
  if (v.kind === 'Infinite' && VAULT) {
    const at = Object.entries(VAULT.levels).map(([L, o]) => [Number(L), Number(o[v.id]) || 0]).filter(([, p]) => p > 0).sort((a, b) => a[0] - b[0]);
    L.push(at.length ? { where: 'Tower and vault sprite chests', what: at[0][1] < 0.01 ? `only at Infinite level ${at[0][0]}, almost never` : `${pctText(Math.round(at[0][1] * 10) / 10)} of the Infinite ones from Infinite level ${at[0][0]}`, note: VAULT.chance ? `${VAULT.chance}% of those chests are Infinite ones, once an Infinite invades` : '' }
      : { where: 'No drop yet', what: 'the game files have no drop for it', dim: true });
  }
  if (s.spawn && v.chance > 0 && v.chance < 100) L.push({ where: 'Roaming the island', what: `${pctText(v.chance)} of wild ${s.name}s` });
  else if (s.spawn && v.chance >= 100 && v.kind === 'Standard') L.push({ where: 'Roaming the island', what: ROAM && s.spawn.weight ? (s.spawn.weight / ROAM < 1e-4 ? 'almost never' : `1 in ${Math.round(ROAM / s.spawn.weight).toLocaleString()} wild sprites is ${s.name}`) : `a ${s.spawn.tier.toLowerCase()} spawn` });
  if (v.kind === 'Special') L.push({ where: 'Special event', what: 'a limited-time event only' });
  // in a returning sprites' list only: live, but the files don't tie that list to any chest
  if (!L.length && ['chest_rotating', 'ancient_chest'].some((k) => Number(now[k]) > 0)) L.push({ where: 'Returning sprite', what: 'the game files don’t say where it drops' });
  if (!L.length) L.push({ where: 'No drop yet', what: 'the game files have no drop for it', dim: true });
  return L;
}
const howShort = (s, v) => howToGet(s, v).map((l) => `${l.where}: ${l.what}`).join('; ');

export async function renderSprites(root) {
  // someone's sprites link (polaris.fm/l/<id>, #sp/<id> on the website): their collection, read-only, in place of yours
  const viewId = linkFor('sprites');
  const [data, coll0, epic0, shared] = await Promise.all([loadData(), window.fc.store.get('sprites', null), window.fc.epic.state().catch(() => null), viewId ? loadShared(viewId) : null]);
  const viewing = shared?.kind === 'sprites' ? { id: viewId, ...shared } : null;
  if (viewId && !viewing) setTimeout(() => toast('That sprites link was deleted, or it ran out after a year.'), 300);
  if (viewing) keepInAddress('sprites', viewing.id);
  if (!data) { root.innerHTML = '<div class="page-head"><h1>Sprites</h1></div><p class="empty">Sprite data is missing. Pick your Fortnite folder in Settings and run Update now, or reinstall Polaris.</p>'; return; }
  const mineColl = { owned: {}, want: [], ...(coll0 || {}) };
  const coll = viewing ? { owned: Object.fromEntries(viewing.owned.map((id) => [id, viewing.mastered.includes(id) ? { m: 1 } : {}])), want: viewing.want || [] } : mineColl;
  const save = () => { if (!viewing) window.fc.store.set('sprites', coll); };
  // variants the Epic account reports join the collection (they stay if the account is disconnected later)
  let epic = epic0;
  const mergeEpic = (st) => {
    epic = st; const got = st?.account?.sprites?.owned; if (viewing || !st?.connected || !got) return false;
    let added = 0; for (const [id, info] of Object.entries(got)) { const o = coll.owned[id]; if (!o) { coll.owned[id] = { at: (info.at || '').slice(0, 10), src: 'epic', m: 1 }; added++; } else if (!o.m || !o.src) { o.m = 1; o.src = o.src || 'epic'; added++; } }
    if (added) save(); return added > 0;
  };
  mergeEpic(epic0);
  const fromEpic = (id) => coll.owned[id]?.src === 'epic';
  // today on this PC's calendar (toISOString is UTC, a day ahead on US evenings)
  const today = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
  const rot = (s) => data.rotations[s.rotation];
  // drops go live at 14:00 UTC on their calendar day (see lib/sprites.js)
  const gameDay = new Date().toISOString().slice(0, 10);
  const status = (s) => spriteStatus(s, data.rotations);
  // every sprite roaming right now, its spawn weight added up: a wild sprite is picked by weight (lib/sprite-map.js)
  const roamTotal = () => data.sprites.filter((s) => s.spawn?.weight > 0 && status(s) === 'live').reduce((n, s) => n + s.spawn.weight, 0);
  ROAM = roamTotal();
  const owns = (id) => !!coll.owned[id];
  const masters = (id) => !!coll.owned[id]?.m;
  const masteredCount = () => allVariants.filter(v => masters(v.id)).length;
  const allVariants = data.sprites.flatMap(s => s.variants.map(v => ({ ...v, sprite: s })));
  const ownedCount = () => allVariants.filter(v => owns(v.id)).length;
  const spriteOwned = (s) => s.variants.filter(v => owns(v.id)).length;
  const liveSprites = data.sprites.filter(s => status(s) === 'live');
  const liveVariants = liveSprites.flatMap(s => s.variants);

  const currentSeason = data.seasons[data.seasons.length - 1]?.key;
  const viewDefaults = { status: 'all', avail: 'any', season: 'all', kind: 'all', rarity: 'all', q: '', sort: 'dex', mode: 'list', drops: false, map: false };
  let view = viewing ? { ...viewDefaults, status: 'owned' } : { ...viewDefaults, ...((await window.fc.store.get('spritesView', null)) || {}) };
  if (view.status === 'live' || view.status === 'coming') { view.avail = view.status; view.status = 'all'; }
  if (view.tab) { view.status = { live: 'live', coming: 'coming', mine: 'owned', want: 'want' }[view.tab] || 'all'; delete view.tab; delete view.owned; }
  const saveView = () => { if (!viewing) window.fc.store.set('spritesView', view); };
  const whoseName = viewing ? (viewing.name ? esc(viewing.name) + '’s sprites' : 'A shared sprite list') : 'Sprites';
  const kinds = [...new Set(allVariants.map(v => v.kind))].sort((x, y) => allVariants.filter(v => v.kind === y).length - allVariants.filter(v => v.kind === x).length);

  root.innerHTML = `
    ${viewing ? `<section class="lk-banner"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg><span>Shared with a Polaris link on ${sharedDate(viewing.created)}</span><button class="button-grey" id="lk-close">See your own sprites</button></section>` : ''}
    <div class="page-head"><h1>${whoseName}<div id="sp-sub"></div></h1></div>
    <div class="sp-hero" id="sp-hero"></div>
    <div class="sp-pills" id="sp-seasons">
      <button class="pill" data-season="all">All seasons</button>
      ${data.seasons.slice().reverse().map(s => `<button class="pill" data-season="${esc(s.key)}" title="${esc(s.name)}">${s.key === currentSeason ? 'Current' : esc(s.short.replace(/^(C\d+)/, '$1 '))}</button>`).join('')}
    </div>
    <div class="sp-pills" id="sp-status">
      <button class="pill" data-status="all">All</button>
      <button class="pill" data-status="owned">Owned</button>
      <button class="pill" data-status="missing">Missing</button>
      <button class="pill" data-status="mastered" title="Variants you have mastered">Mastered</button>
      <button class="pill" data-status="want">★ Wishlist</button>
      <i class="sp-sep"></i>
      <button class="pill" data-avail="any">Any time</button>
      <button class="pill" data-avail="live" title="In the loot pool right now">Obtainable now</button>
      <button class="pill" data-avail="coming" title="Unvaults later this season">Coming</button>
      <button class="pill" data-avail="vaulted">Vaulted</button>
    </div>
    <div class="inputs sp-inputs">
      <div class="search-wrap"><input class="input" id="sp-q" placeholder="Search sprites, variants, perks" value="${esc(view.q)}"></div>
      <select class="filter-select" id="sp-kind"><option value="all">Every variant</option>${kinds.map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <select class="filter-select" id="sp-rarity"><option value="all">All rarities</option>${Object.keys(RARITY).filter(r => data.sprites.some(s => s.rarity === r)).map(r => `<option>${r}</option>`).join('')}</select>
      <select class="filter-select" id="sp-sort"><option value="dex">Dex order</option><option value="name">Name</option><option value="rarity">Rarity</option><option value="progress">Least collected</option><option value="newest">Newest season</option></select>
      <div class="seg" id="sp-mode"><button data-mode="list" title="Checklist">${'<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>'}</button><button data-mode="grid" title="Cards">${'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'}</button></div>
      <button class="button-grey" id="sp-drops" title="When each unvault drop is live">Drops</button>
      <button class="button-grey" id="sp-mapbtn" title="Where each sprite is likeliest to drop">Map</button>
    </div>
    <div id="sp-map" hidden></div>
    <div class="sp-calendar" id="sp-cal" hidden></div>
    <div id="sp-grid"></div>
    <p class="sp-foot">Read from the Fortnite ${esc((data.build || '').replace(/^\+\+Fortnite\+Release-/, '').replace(/-CL-.*/, ''))} game files. Dates follow Epic's calendar. Click a variant once when you have it, twice when mastered, a third time to clear. Click the sprite for details, odds and wishlist.</p>`;

  const sub = root.querySelector('#sp-sub'), grid = root.querySelector('#sp-grid');
  const sel = (id) => root.querySelector(id);
  sel('#sp-kind').value = view.kind; sel('#sp-rarity').value = view.rarity; sel('#sp-sort').value = view.sort;

  function renderHead() {
    const n = ownedCount(), live = liveVariants.filter(v => owns(v.id)).length, mastered = masteredCount();
    sub.textContent = `${data.counts.sprites} sprites, ${data.counts.variants} variants. ${liveSprites.length} obtainable right now.`;
    const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
    sel('#sp-hero').innerHTML = `
      <div class="sp-hstat"><div class="v">${n}<span>/${data.counts.variants}</span></div><div class="k">variants owned</div><div class="bar"><i style="width:${pct(n, data.counts.variants)}%"></i></div></div>
      <div class="sp-hstat"><div class="v">${mastered}<span>/${data.counts.variants}</span></div><div class="k">variants mastered</div><div class="bar mastered"><i style="width:${pct(mastered, data.counts.variants)}%"></i></div></div>
      <div class="sp-hstat"><div class="v">${live}<span>/${liveVariants.length}</span></div><div class="k">obtainable now</div><div class="bar"><i style="width:${pct(live, liveVariants.length)}%"></i></div></div>
      <div class="sp-hstat"><div class="v">${coll.want.length}</div><div class="k">on ${viewing ? 'their' : 'your'} wishlist</div></div>
      ${viewing ? '' : `<div class="sp-hacts">${epicLine()}${ownedCount() ? '<button class="button-grey btn-sm sp-link" id="sp-link" title="A link anyone can open to see your sprites">Get a link</button>' : ''}<button class="button-grey btn-sm" id="sp-export" title="Save your collection as a JSON file you can import again">Export</button><button class="button-grey btn-sm" id="sp-import">Import</button></div>`}`;
    if (viewing) return;
    sel('#sp-export').onclick = exportColl; sel('#sp-import').onclick = importColl;
    const sl = sel('#sp-link'); if (sl) sl.onclick = () => openSpritesLink({ data, coll, who: epic?.connected ? epic.account?.displayName || '' : '', colors: RARITY });
    const es = sel('#sp-epic-sync'); if (es) es.onclick = async () => { es.disabled = true; es.textContent = 'Syncing…'; try { await window.fc.epic.sync(); } catch (e) { toast('Could not sync with Epic right now.'); } es.disabled = false; es.textContent = 'Sync'; };
    const ec = sel('#sp-epic-connect'); if (ec) ec.onclick = () => (window.__webSignIn ? window.__webSignIn().catch(() => {}) : navigate('settings'));
    const flags = Object.entries(data.rotations).sort((a, b) => a[1].order - b[1].order);
    // brand-new sprites the calendar announces before their update names them (Drop 2: 4 new sprites with v44.10)
    const fresh = seasonDrops(data).filter(d => d.state !== 'done' && (d.newSprites || d.newVariants)).map(d => ({ date: d.date || '9999', html: `<div class="sp-rot sp-rot-new"><div class="sp-rot-h"><b>${esc(d.label)} · ${[d.newSprites ? `${d.newSprites} new sprite${d.newSprites === 1 ? '' : 's'}` : '', d.newVariants ? `${d.newVariants} new variant${d.newVariants === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ')}</b><span>${d.date ? fmtDate(d.date) : 'date to be announced'}${d.update ? ` · with v${esc(d.update)}` : ''}</span></div><div class="sp-rot-list">${Array.from({ length: Math.min(8, d.newSprites + d.newVariants) }, () => '<i class="sp-mystery" title="Named when it arrives">?</i>').join('')}<small class="sp-rot-note">Names and looks come with the update.</small></div></div>` }));
    sel('#sp-cal').innerHTML = [...flags.map(([flag, r]) => ({ date: r.from || '9998', html: (() => {
      const list = data.sprites.filter(s => s.rotation === flag);
      if (!list.length) return '';
      const live = list.some(s => status(s) === 'live');
      const when = r.from && r.until ? `${fmtDate(r.from)} – ${fmtDate(r.until)}` : r.from ? `from ${fmtDate(r.from)}` : 'date to be announced';
      const left = r.until && live ? Math.max(0, Math.ceil((new Date(r.until) - new Date(gameDay)) / 864e5)) : null;
      return `<div class="sp-rot ${live ? 'live' : ''}"><div class="sp-rot-h"><b>${esc(r.label)}</b><span>${esc(when)}${left != null ? ` · ${left} day${left === 1 ? '' : 's'} left` : ''}</span></div><div class="sp-rot-list">${list.map(s => `<button class="sp-mini ${spriteOwned(s) === s.variants.length ? 'done' : spriteOwned(s) ? 'part' : ''}" data-open="${esc(s.id)}" title="${esc(s.name)}">${icon(s)}</button>`).join('')}</div></div>`;
    })() })), ...fresh].sort((a, b) => a.date.localeCompare(b.date)).map(x => x.html).join('');
    sel('#sp-cal').querySelectorAll('[data-open]').forEach(b => b.onclick = () => openSprite(data.sprites.find(s => s.id === b.dataset.open)));
  }

  function epicLine() {
    const a = epic?.account, sp = a?.sprites;
    if (!epic?.connected || !a) return '<button class="sp-epic-cta" id="sp-epic-connect" title="Connect your Epic account in Settings and your mastered sprites fill in on their own">Connect Epic account</button>';
    const n = Object.keys(sp?.owned || {}).length, unk = sp?.unknown?.length || 0;
    return `<span class="sp-epic" title="${esc(a.displayName || '')}: ${n} mastered variants synced from your account. Click any other variant you have to add it${unk ? `. ${unk} older-season sprite${unk === 1 ? '' : 's'} on your account ${unk === 1 ? 'is' : 'are'} no longer in the game files, so ${unk === 1 ? 'it' : 'they'} cannot be shown` : ''}"><i></i>${n} mastered on Epic · ${a.lastSync ? timeAgoShort(a.lastSync) : 'not synced'}</span><button class="button-grey btn-sm" id="sp-epic-sync">Sync</button>`;
  }
  const timeAgoShort = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  if (!viewing) setShare(shareSprites);
  const offEpic = window.fc.epic.onState((st) => { if (viewing || !root.querySelector('#sp-hero')) return; const changed = mergeEpic(st); if (changed) { renderHead(); renderGrid(); } else renderHead(); });

  function shareSprites() {
    const who = epic?.account?.displayName;
    // one panel per sprite, a chip per variant, so the variations read as belonging to their sprite
    const img = (x) => x?.icon ? ICONS + x.icon + '.png' : '';
    const st = (v) => masters(v.id) ? 'mastered' : owns(v.id) ? 'have' : 'missing';
    const count = (sp) => { const h = sp.variants.filter(v => owns(v.id)).length, m = sp.variants.filter(v => masters(v.id)).length; return h + ' of ' + sp.variants.length + (m ? ' · ' + m + ' mastered' : ''); };
    const panel = (sp, vars, state = st, meta = count(sp)) => ({ name: sp.name, img: img(sp) || img(sp.variants[0]), rc: RARITY[sp.rarity] || '#9aa3c7', meta, variants: vars.map(v => ({ img: img(v), label: KIND_SHORT[v.kind] || v.kind, state: state(v), want: coll.want.includes(v.id) })) });
    const MAXS = Infinity; // the share studio cuts the highlights version
    const group = (list, title, legend) => ({ type: 'sprites', title, count: list.length, legend, sprites: list.slice(0, MAXS), more: Math.max(0, list.length - MAXS) });
    const dexSort = (a, b) => (a.dex ?? 999) - (b.dex ?? 999) || a.name.localeCompare(b.name);
    const LEG = ['have', 'mastered', 'missing'];
    const base = { kind: 'sprites', kicker: 'Sprite collection', footer: who ? 'by ' + who : '' };
    const have = allVariants.filter(v => owns(v.id));
    const need = allVariants.filter(v => !owns(v.id));
    const needNow = need.filter(v => variantLive(v, v.sprite, data.rotations));
    const want = allVariants.filter(v => coll.want.includes(v.id));
    const label = (sel) => root.querySelector(sel)?.textContent.trim();
    const viewBits = [view.season !== 'all' ? label('[data-season].active') : '', view.status !== 'all' ? label('[data-status].active') : '', view.avail !== 'any' ? label('[data-avail].active') : '', view.kind !== 'all' ? view.kind : '', view.rarity !== 'all' ? view.rarity : ''].filter(Boolean);
    const shownVariants = filtered().flatMap(sp => visibleVariants(sp).map(v => ({ ...v, sprite: sp })));
    openShare({ title: 'Share your sprites', who: who || '', choices: [
      { key: 'view', group: 'Sprites', label: 'This view', hint: 'The filters and search on screen', build: () => { const ps = filtered().map(sp => ({ sp, vars: visibleVariants(sp) })).filter(x => x.vars.length); return { ...base, file: 'sprites-view', kicker: 'Sprites' + (viewBits.length ? ' · ' + viewBits.join(' · ') : ''), title: who ? who + "'s sprites" : 'My sprites', subtitle: view.q ? 'Matching “' + view.q + '”.' : '', stats: [{ v: ps.length, k: 'sprites' }, { v: shownVariants.filter(v => owns(v.id)).length + ' / ' + shownVariants.length, k: 'variants owned' }, { v: shownVariants.filter(v => masters(v.id)).length, k: 'mastered' }], progress: { have: shownVariants.filter(v => owns(v.id)).length, total: shownVariants.length }, sections: [group(ps.map(x => panel(x.sp, x.vars)), '', LEG)], empty: 'Nothing in this view.' }; } },
      { key: 'have', group: 'Sprites', label: 'My collection', hint: 'Every sprite you have, each with its variants', build: () => { const ps = data.sprites.filter(sp => sp.variants.some(v => owns(v.id))).sort(dexSort); return { ...base, file: 'sprites', title: who ? who + "'s sprites" : 'My sprites', subtitle: 'Every sprite I have, with each of its variants.', stats: [{ v: ps.length + ' / ' + data.sprites.length, k: 'sprites' }, { v: have.length, k: 'variants found' }, { v: masteredCount(), k: 'variants mastered' }], progress: { have: have.length, total: data.counts.variants, label: have.length + ' of ' + data.counts.variants + ' variants' }, sections: [group(ps.map(sp => panel(sp, sp.variants)), '', LEG)], empty: 'Nothing found yet.' }; } },
      { key: 'need', group: 'Sprites', label: 'Still need', hint: 'What is left to find, obtainable now first', build: () => { const miss = (sp) => sp.variants.filter(v => !owns(v.id)); const now = (v, sp) => variantLive(v, sp, data.rotations); const nowP = data.sprites.map(sp => ({ sp, vars: miss(sp).filter(v => now(v, sp)) })).filter(x => x.vars.length).sort((a, b) => dexSort(a.sp, b.sp)); const laterP = data.sprites.map(sp => ({ sp, vars: miss(sp).filter(v => !now(v, sp)) })).filter(x => x.vars.length).sort((a, b) => dexSort(a.sp, b.sp)); const toFind = (x) => panel(x.sp, x.vars, () => 'need', x.vars.length + ' to find'); return { ...base, file: 'sprites-need', kicker: 'Sprite hunt', title: 'Sprites I still need', subtitle: needNow.length ? needNow.length + ' of the variants I am missing can drop right now.' : 'None of them are in the loot pool right now.', stats: [{ v: need.length, k: 'variants missing' }, { v: needNow.length, k: 'obtainable now' }], sections: [group(nowP.map(toFind), 'Obtainable now'), { ...group(laterP.map(toFind), 'Later or vaulted'), sprites: laterP.slice(0, Math.max(6, 24 - nowP.length)).map(toFind), more: Math.max(0, laterP.length - Math.max(6, 24 - nowP.length)) }], empty: 'Nothing left. Every variant found.' }; } },
      { key: 'want', group: 'Sprites', label: 'Wishlist', hint: 'The variants you starred', build: () => { const ps = data.sprites.map(sp => ({ sp, vars: sp.variants.filter(v => coll.want.includes(v.id)) })).filter(x => x.vars.length).sort((a, b) => dexSort(a.sp, b.sp)); return { ...base, file: 'sprites-wishlist', kicker: 'Sprite wishlist', title: 'Sprites I want', stats: [{ v: want.length, k: 'on my wishlist' }, { v: want.filter(v => variantLive(v, v.sprite, data.rotations)).length, k: 'obtainable now' }], sections: [group(ps.map(x => panel(x.sp, x.vars, (v) => owns(v.id) ? st(v) : 'want', x.vars.length + ' wanted')), '')], empty: 'Star variants in a sprite\'s details to add them here.' }; } },
    ] });
  }

  // which variants of a sprite the current view shows (the status and kind filters work per variant, like a checklist)
  function visibleVariants(s) {
    return s.variants.filter(v => {
      if (view.kind !== 'all' && v.kind !== view.kind) return false;
      if (view.avail === 'live' && !variantLive(v, s, data.rotations)) return false;
      if (view.status === 'owned' && !owns(v.id)) return false;
      if (view.status === 'mastered' && !masters(v.id)) return false;
      if (view.status === 'missing' && owns(v.id)) return false;
      if (view.status === 'want' && !coll.want.includes(v.id)) return false;
      return true;
    });
  }
  function filtered() {
    const q = view.q.trim().toLowerCase();
    const R = Object.keys(RARITY), S = data.seasons.map(x => x.key);
    const list = data.sprites.filter(s => {
      const st = status(s);
      if (view.avail !== 'any' && st !== view.avail) return false;
      if (view.season !== 'all' && !inSeason(s, view.season)) return false;
      if (view.rarity !== 'all' && s.rarity !== view.rarity) return false;
      if (q && ![s.name, s.codename, s.perk?.name, s.perk?.desc, s.desc, ...s.variants.map(v => v.name + ' ' + v.kind)].join(' ').toLowerCase().includes(q)) return false;
      return visibleVariants(s).length > 0;
    });
    const dex = (a, b) => (a.dex ?? 999) - (b.dex ?? 999);
    const sorters = { dex, name: (a, b) => a.name.localeCompare(b.name), rarity: (a, b) => R.indexOf(b.rarity) - R.indexOf(a.rarity) || dex(a, b), progress: (a, b) => spriteOwned(a) / a.variants.length - spriteOwned(b) / b.variants.length || dex(a, b), newest: (a, b) => S.indexOf(b.season) - S.indexOf(a.season) || dex(a, b) };
    return list.sort(sorters[view.sort] || dex);
  }

  const vchip = (v, s, i = 0) => {
    const on = owns(v.id), mast = masters(v.id), c = KIND_COLOR[v.kind] || '#9aa3c7', want = coll.want.includes(v.id);
    const lbl = KIND_SHORT[v.kind] || v.kind;
    const where = howShort(s, v);
    return `<button class="sp-v ${on ? 'on' : ''} ${mast ? 'mastered' : ''} ${want ? 'want' : ''} ${v.enabled ? '' : 'off'} ${fromEpic(v.id) ? 'epic' : ''}" data-own="${esc(v.id)}" style="--c:${c};--j:${i}" title="${esc(v.name)}${where ? ' · ' + esc(where) : ''}${mast ? ' · mastered. Click to clear' : on ? ' · owned. Click again when mastered' : ' · click once when you have it, twice when mastered'}"><i>${icon(v)}</i><span>${esc(lbl)}</span></button>`;
  };
  function renderGrid() {
    root.querySelectorAll('[data-season]').forEach(b => b.classList.toggle('active', b.dataset.season === view.season));
    root.querySelectorAll('[data-status]').forEach(b => b.classList.toggle('active', b.dataset.status === view.status));
    root.querySelectorAll('[data-avail]').forEach(b => b.classList.toggle('active', b.dataset.avail === view.avail));
    root.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === view.mode));
    sel('#sp-drops').classList.toggle('active', view.drops); sel('#sp-cal').hidden = !view.drops;
    paintMap();
    const list = filtered();
    if (!list.length) { grid.className = ''; grid.innerHTML = `<p class="empty">${view.status === 'owned' ? 'Nothing collected yet. Click the variants you have.' : view.status === 'want' ? 'Your wishlist is empty. Star a variant in a sprite\'s details.' : view.status === 'missing' ? (view.avail === 'live' ? 'You own every variant that is obtainable right now.' : 'Nothing missing here. Nice.') : view.status === 'mastered' ? 'No mastered variants yet. Click a variant twice to mark it mastered.' : 'Nothing matches these filters.'}</p>`; return; }
    if (view.mode === 'grid') {
      grid.className = 'sp-grid';
      grid.innerHTML = list.map((s, i) => {
        const st = status(s), got = spriteOwned(s), r = rot(s);
        const tag = st === 'live' ? (r?.until ? `Until ${fmtDate(r.until)}` : 'All season') : st === 'coming' ? (r?.from ? `From ${fmtDate(r.from)}` : 'Later this season') : 'Vaulted';
        return `<div class="sp-card ${st} ${got === s.variants.length ? 'done' : ''}" data-open="${esc(s.id)}" style="--i:${i};--rc:${RARITY[s.rarity] || RARITY.Common}">
          <div class="sp-card-top"><span class="sp-tag ${st}">${esc(tag)}</span>${s.dex != null ? `<span class="sp-dex">#${s.dex}</span>` : ''}</div>
          <div class="sp-art">${icon(s)}</div>
          <div class="sp-name">${esc(s.name)}</div>
          <div class="sp-perk">${esc(s.perk?.name || s.rarity)}</div>
          <div class="sp-vars">${s.variants.map(v => `<i class="${owns(v.id) ? 'on' : ''} ${coll.want.includes(v.id) ? 'want' : ''}" style="--c:${KIND_COLOR[v.kind] || '#9aa3c7'}" title="${esc(v.name)}${owns(v.id) ? ' · owned' : ''}"></i>`).join('')}<span>${got}/${s.variants.length}</span></div>
        </div>`;
      }).join('');
    } else {
      grid.className = 'sp-rows';
      grid.innerHTML = list.map((s, i) => {
        const st = status(s), got = spriteOwned(s), r = rot(s), all = got === s.variants.length;
        const tag = st === 'live' ? (r?.until ? `until ${fmtDate(r.until)}` : 'all season') : st === 'coming' ? (r?.from ? `from ${fmtDate(r.from)}` : 'later this season') : 'vaulted';
        return `<div class="sp-row ${st} ${all ? 'done' : ''}" style="--i:${i};--rc:${RARITY[s.rarity] || RARITY.Common}">
          <button class="sp-row-art" data-open="${esc(s.id)}" title="${esc(s.name)}: details, odds, wishlist">${icon(s)}${all ? '<b class="sp-crown" title="Every variant owned">★</b>' : ''}</button>
          <div class="sp-row-body">
            <div class="sp-row-h"><button class="sp-row-name" data-open="${esc(s.id)}">${esc(s.name)}</button><span class="sp-row-meta"><span class="sp-st ${st}">${esc(tag)}</span>${s.dex != null ? ` · #${s.dex}` : ''} · ${got}/${s.variants.length}</span></div>
            <div class="sp-row-vars">${visibleVariants(s).map((v, j) => vchip(v, s, j)).join('')}</div>
          </div>
        </div>`;
      }).join('');
    }
    grid.querySelectorAll('[data-open]').forEach(c => c.onclick = () => openSprite(data.sprites.find(s => s.id === c.dataset.open)));
    grid.querySelectorAll('[data-own]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      if (viewing) return openSprite(data.sprites.find(x => x.variants.some(v => v.id === b.dataset.own))); // someone else's list: read-only
      const id = b.dataset.own, had = owns(id), wasM = masters(id);
      if (!had) coll.owned[id] = { at: today }; else if (!wasM) coll.owned[id] = { ...coll.owned[id], m: 1 }; else delete coll.owned[id];
      b.classList.toggle('on', !!coll.owned[id]); b.classList.toggle('mastered', !!coll.owned[id]?.m);
      b.title = (b.dataset.tip || b.title).replace(/ · (mastered|owned|click)[^·]*$/, coll.owned[id]?.m ? ' · mastered. Click to clear' : coll.owned[id] ? ' · owned. Click again when mastered' : ' · click once when you have it, twice when mastered'); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); save(); renderHead();
      const row = b.closest('.sp-row'), s = data.sprites.find(x => x.variants.some(v => v.id === id));
      if (row && s) { const got = spriteOwned(s); row.classList.toggle('done', got === s.variants.length); row.querySelector('.sp-row-meta').lastChild.textContent = ` · ${got}/${s.variants.length}`; const cr = row.querySelector('.sp-crown'); if (got === s.variants.length && !cr) row.querySelector('.sp-row-art').insertAdjacentHTML('beforeend', '<b class="sp-crown" title="Every variant owned">★</b>'); else if (got !== s.variants.length && cr) cr.remove(); }
      if ((view.status === 'owned' && !coll.owned[id]) || (view.status === 'missing' && coll.owned[id] && !had) || (view.status === 'mastered' && !coll.owned[id]?.m)) { setTimeout(() => b.classList.add('gone'), 320); setTimeout(renderGrid, 600); }
    });
  }

  function perkScale(s) {
    const rows = Object.entries(data.perkScaling || {}).filter(([k]) => k.toLowerCase().startsWith((s.codename + 'sprite').toLowerCase()) || k.toLowerCase().startsWith(s.codename.toLowerCase() + '.'));
    if (!rows.length) return '';
    const fmt = (k, v) => /Percentage|Chance|Reduction$/.test(k) && v <= 1 ? `${Math.round(v * 100)}%` : /Duration/.test(k) ? `${v}s` : String(v);
    return `<div class="sp-scale">${rows.map(([k, pts]) => `<div><b>${esc(k.split('.').slice(1).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2'))}</b> ${pts.map(([lv, v]) => `Lv ${lv}: ${fmt(k, v)}`).join(' · ')}</div>`).join('')}</div>`;
  }

  function openSprite(s) {
    if (!s) return;
    const st = status(s), r = rot(s);
    const when = st === 'live' ? (r?.until ? `Obtainable now, until ${fmtDate(r.until)}` : 'Obtainable all season') : st === 'coming' ? (r?.from ? `Arrives ${r.from === gameDay ? 'today at ' + new Date(Date.parse(r.from + DROP_TIME)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : fmtDate(r.from)}${r.until ? `, leaves ${fmtDate(r.until)}` : ''}` : 'Coming later this season, date to be announced') : 'Not in this season\'s rotation';
    const spawn = s.spawn ? `Roams the island as a ${s.spawn.tier.toLowerCase()} spawn (weight ${s.spawn.weight}).` : s.season === 'ch8s1' && s.id === 'Nox' ? 'Your starter sprite; it does not roam.' : s.hint ? s.hint + '.' : '';
    const card = openModal(`<div class="modal-r sp-modal" style="--rc:${RARITY[s.rarity] || RARITY.Common}">
      <div class="sp-modal-head"><div class="sp-modal-art">${icon(s)}</div>
        <div><div class="fn-detail-name">${esc(s.name)}</div>
          <div class="fn-detail-type"><span class="rarity-pill" style="color:#0b0e17;background:${RARITY[s.rarity] || RARITY.Common}">${esc(s.rarity)}</span>${s.dex != null ? `Dex #${s.dex} · ` : ''}${esc(data.seasons.find(x => x.key === s.season)?.name || s.season)}${s.secret ? ' · secret' : ''}</div>
          <div class="sp-when ${st}">${esc(when)}</div></div></div>
      ${s.perk?.name ? `<div class="sp-boon"><b>${esc(s.perk.name)}</b> ${esc(s.perk.desc || s.desc || '')}</div>` : s.desc ? `<div class="sp-boon">${esc(s.desc)}</div>` : ''}
      ${perkScale(s)}
      <div class="sp-find" id="sp-find">${st === 'live' ? '' : `<p class="sf-none">${st === 'coming' ? 'Not in the game yet: ' + esc(when.charAt(0).toLowerCase() + when.slice(1)) + '.' : 'Vaulted: not in the game right now.'}${spawn && st !== 'live' ? ' ' + esc(spawn) : ''}</p>`}</div>
      <table class="fn-detail-table sp-vtable"><thead><tr><th>Variant</th><th>Summon</th><th>Have</th><th>Mastered</th><th>Want</th></tr></thead><tbody>
      ${s.variants.map(v => {
        return `<tr class="${owns(v.id) ? 'owned' : ''}"><td><span class="sp-vicon">${icon(v)}</span>${v.name.startsWith(v.kind) ? `<b style="color:${KIND_COLOR[v.kind] || '#9aa3c7'}">${esc(v.kind)}</b>${esc(v.name.slice(v.kind.length))}` : `<b style="color:${KIND_COLOR[v.kind] || '#9aa3c7'}">${esc(v.kind)}</b> ${esc(v.name)}`}${v.starter && s.season === currentSeason ? ' <span class="sp-starter">starter</span>' : ''}${(() => { const vr = v.rotation && v.rotation !== s.rotation ? data.rotations[v.rotation] : null; return vr && st === 'live' && !variantLive(v, s, data.rotations) ? ` <span class="sp-starter soon">${vr.from ? 'Coming ' + esc(fmtDate(vr.from)) : 'Not out yet'}</span>` : ''; })()}${v.perk?.name ? `<div class="sp-vperk">${esc(v.perk.name)}: ${esc(v.perk.desc || '')}</div>` : ''}</td>
          <td>${v.cost != null ? v.cost.toLocaleString() : '—'}</td>
          <td><label class="toggle sm"><input type="checkbox" data-own="${esc(v.id)}" ${owns(v.id) ? 'checked' : ''}><i></i></label></td>
          <td><label class="toggle sm gold"><input type="checkbox" data-mast="${esc(v.id)}" ${masters(v.id) ? 'checked' : ''}><i></i></label></td>
          <td><button class="wl-btn inline ${coll.want.includes(v.id) ? 'on' : ''}" data-want="${esc(v.id)}" title="Wishlist">★</button></td></tr>`;
      }).join('')}</tbody></table>
      <div class="id-line">Odds are as they are now, Epic's hotfixes included. Summon = the Sprite Dust it costs at the Megadex.</div>
      <div class="fn-detail actions sp-acts"><button class="button-grey btn-sm" id="sp-all">Mark all owned</button><button class="button-grey btn-sm" id="sp-none">Clear</button></div>
    </div>`);
    // where to find it: its own map and the plain lines beside it (lib/sprite-map.js), for a sprite in the game now
    if (st === 'live') {
      const liveIds = new Set(s.variants.filter((v) => variantLive(v, s, data.rotations)).map((v) => v.id));
      spriteMap(card.querySelector('#sp-find'), { sprites: [s], fixed: s, lootOf: (v) => liveIds.has(v.id) ? (NOW.get(v.id)?.now || v.loot) : null, liveVariant: (v) => liveIds.has(v.id), owned: spriteOwned, icons: ICONS, rarity: RARITY, kindColor: KIND_COLOR, roamTotal: roamTotal(), season: currentSeason }).catch(() => {});
    }
    if (viewing) { card.querySelectorAll('input, [data-want]').forEach(i => { i.disabled = true; }); card.querySelector('.sp-acts').remove(); return; }
    const refresh = () => { save(); renderHead(); renderGrid(); };
    const syncRow = (id) => { const tr = card.querySelector(`[data-own="${CSS.escape(id)}"]`).closest('tr'); tr.querySelector('[data-own]').checked = owns(id); tr.querySelector('[data-mast]').checked = masters(id); tr.classList.toggle('owned', owns(id)); };
    card.querySelectorAll('[data-own]').forEach(i => i.onchange = () => { const id = i.dataset.own; if (i.checked) coll.owned[id] = coll.owned[id] || { at: today }; else delete coll.owned[id]; syncRow(id); refresh(); });
    card.querySelectorAll('[data-mast]').forEach(i => i.onchange = () => { const id = i.dataset.mast; if (i.checked) coll.owned[id] = { ...(coll.owned[id] || { at: today }), m: 1 }; else if (coll.owned[id]) delete coll.owned[id].m; syncRow(id); refresh(); });
    card.querySelectorAll('[data-want]').forEach(b => b.onclick = () => { const id = b.dataset.want; const k = coll.want.indexOf(id); if (k >= 0) coll.want.splice(k, 1); else coll.want.push(id); b.classList.toggle('on', k < 0); refresh(); });
    card.querySelector('#sp-all').onclick = () => { for (const v of s.variants) coll.owned[v.id] = coll.owned[v.id] || { at: today }; card.querySelectorAll('[data-own]').forEach(i => { i.checked = true; i.closest('tr').classList.add('owned'); }); refresh(); toast(`${s.name}: every variant marked owned`); };
    card.querySelector('#sp-none').onclick = () => { for (const v of s.variants) delete coll.owned[v.id]; card.querySelectorAll('[data-own], [data-mast]').forEach(i => { i.checked = false; i.closest('tr').classList.remove('owned'); }); refresh(); };
  }

  root.querySelectorAll('[data-season]').forEach(b => b.onclick = () => { view.season = b.dataset.season; saveView(); renderGrid(); });
  root.querySelectorAll('[data-status]').forEach(b => b.onclick = () => { view.status = b.dataset.status; saveView(); renderGrid(); });
  root.querySelectorAll('[data-avail]').forEach(b => b.onclick = () => { view.avail = b.dataset.avail; saveView(); renderGrid(); });
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { view.mode = b.dataset.mode; saveView(); renderGrid(); });
  sel('#sp-drops').onclick = () => { view.drops = !view.drops; saveView(); renderGrid(); };
  // the sprite map (lib/sprite-map.js): built the first time it's opened, from the sprites you can get right now
  let mapStop = null;
  function paintMap() {
    const box = sel('#sp-map'); sel('#sp-mapbtn').classList.toggle('active', view.map); box.hidden = !view.map;
    if (!view.map || mapStop) return;
    const live = data.sprites.filter((s) => status(s) === 'live' && s.variants.some((v) => variantLive(v, s, data.rotations) && (NOW.get(v.id)?.now || v.loot)));
    const liveIds = new Set(live.flatMap((s) => s.variants.filter((v) => variantLive(v, s, data.rotations)).map((v) => v.id)));
    mapStop = () => {};
    spriteMap(box, { sprites: live, lootOf: (v) => liveIds.has(v.id) ? (NOW.get(v.id)?.now || v.loot) : null, liveVariant: (v) => liveIds.has(v.id), owned: spriteOwned, icons: ICONS, rarity: RARITY, kindColor: KIND_COLOR, roamTotal: roamTotal(), season: currentSeason })
      .then((stop) => { mapStop = stop; }).catch((e) => { console.error('sprite map', e); box.innerHTML = '<p class="empty">The sprite map didn’t load.</p>'; });
  }
  sel('#sp-mapbtn').onclick = () => { view.map = !view.map; saveView(); paintMap(); if (view.map) sel('#sp-map').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  sel('#sp-q').oninput = (e) => { view.q = e.target.value; saveView(); renderGrid(); };
  for (const k of ['kind', 'rarity', 'sort']) sel('#sp-' + k).onchange = (e) => { view[k] = e.target.value; saveView(); renderGrid(); };
  async function exportColl() {
    const blob = new Blob([JSON.stringify({ app: 'polaris', kind: 'sprites', exported: new Date().toISOString(), ...coll }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `polaris-sprites-${today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Collection exported');
  }
  function importColl() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json';
    inp.onchange = async () => { try { const j = JSON.parse(await inp.files[0].text()); if (!j.owned || typeof j.owned !== 'object') throw new Error('not a Polaris sprites file'); Object.assign(coll.owned, j.owned); for (const id of j.want || []) if (!coll.want.includes(id)) coll.want.push(id); await save(); renderHead(); renderGrid(); toast(`Imported ${Object.keys(j.owned).length} owned variants`); } catch (e) { toast('Import failed: ' + e.message); } };
    inp.click();
  }
  sel('#lk-close')?.addEventListener('click', () => { if (window.__web) history.pushState(null, '', '#sprites'); navigate('sprites'); });
  renderHead(); renderGrid();
  return () => { closeModal(); if (typeof offEpic === 'function') offEpic(); mapStop?.(); };
}
