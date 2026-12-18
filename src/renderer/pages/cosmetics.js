// Every cosmetic in the game, like the in-game locker: rarity and series backgrounds, type tabs with counts, quick
// filters (new in this update, in the shop today, never sold, the rarest, your locker), sorting, and a view that puts
// each set together. Signed in, it also shows how much of the game you own.
import { loadCosmetics, api, shopNow } from '../lib/api.js';
import { esc, scroller, setShare, navigate, toast } from '../app.js';
import { cosmeticCard, rarityColor, rarityBg } from '../lib/ui.js';
import { wishlist } from '../lib/wishlist.js';
import { showCosmetic } from '../lib/detail.js';
import { daysSinceSeen } from '../lib/shop.js';
import { openShare } from '../lib/share.js';
import { showcaseChoices } from '../lib/showcase.js';
import { mountLockerValue } from '../lib/locker-value.js';
import { openLockerLink, loadShared, years, linkFor, keepInAddress, sharedDate } from '../lib/links.js';

const TYPES = [['', 'All'], ['outfit', 'Outfits'], ['emote', 'Emotes'], ['pickaxe', 'Pickaxes'], ['backpack', 'Back Blings'], ['glider', 'Gliders'], ['sidekick', 'Sidekicks'], ['shoe', 'Kicks'], ['wrap', 'Wraps'], ['loadingscreen', 'Loadings'], ['music', 'Music'], ['contrail', 'Contrails'], ['spray', 'Sprays'], ['emoji', 'Emoticons'], ['toy', 'Toys'], ['pet', 'Pets'], ['aura', 'Auras'], ['banner', 'Banners']];
const RARITIES = [['', 'Any rarity'], ['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare'], ['epic', 'Epic'], ['legendary', 'Legendary'], ['mythic', 'Mythic'], ['icon', 'Icon Series'], ['marvel', 'Marvel'], ['dc', 'DC'], ['starwars', 'Star Wars'], ['gaminglegends', 'Gaming Legends'], ['crew', 'Crew'], ['dark', 'Dark'], ['frozen', 'Frozen'], ['lava', 'Lava'], ['shadow', 'Shadow'], ['slurp', 'Slurp']];
const GAME = [['', 'Everything'], ['new', 'New this update'], ['instore', 'In the shop today'], ['rarest', 'Rarest (500+ days)'], ['never', 'Never in the shop'], ['unreleased', 'Not out yet'], ['wishlist', 'My wishlist']];
const MINE = [['owned', 'I own'], ['notowned', 'I don’t own'], ['fav', 'Favourites'], ['recent', 'Got this month'], ['gift', 'Gifts'], ['unseen', 'Not opened yet']];
const SORTS = [['added', 'Newest first'], ['set', 'By set'], ['got', 'When I got it'], ['lastseen', 'Longest since in shop'], ['appearances', 'Most shop visits'], ['chapter', 'Oldest season first'], ['name', 'Name A to Z']];
const PAGE = 96;
let healedAt = 0;
const state = { q: '', type: 'outfit', rarity: '', sort: 'added', special: '', view: '' };

export async function renderCosmetics(root) {
  const jump = await window.fc.store.get('cosmeticsSource', null);
  if (jump) { state.special = jump; state.type = ''; state.sort = 'got'; window.fc.store.set('cosmeticsSource', null); }
  // the "new cosmetics" notification opens straight onto them
  if (window.__navArg === 'new') { window.__navArg = null; Object.assign(state, { special: 'new', type: '', sort: 'added', view: '', rarity: '', q: '' }); }
  // someone's locker link (polaris.fm/l/<id>): their cosmetics take the place of yours, with "their" wording
  const viewId = linkFor('cosmetics');
  const [all, wished, myLocker, shared] = await Promise.all([loadCosmetics(), wishlist.ids().then(ids => new Set(ids)), window.fc.epic.locker().catch(() => null), viewId ? loadShared(viewId) : null]);
  const viewing = shared?.kind === 'locker' ? { id: viewId, ...shared } : null;
  const locker = viewing ? { ids: viewing.ids, meta: Object.fromEntries((viewing.favs || []).map((id) => [id, [0, 1, 0, 1, 0]])) } : myLocker;
  if (viewing) { state.type = 'outfit'; state.special = 'owned'; state.sort = 'lastseen'; state.rarity = ''; state.view = ''; state.q = ''; }
  if (viewId && !viewing) setTimeout(() => toast('That locker link was deleted, or it ran out after a year.'), 300);
  const owned = new Set((locker?.ids || []).map(x => String(x).toLowerCase()));
  const signedIn = owned.size > 0;
  const whose = viewing ? (viewing.name ? `${viewing.name}’s` : 'their') : 'your';
  const mineOwned = new Set((myLocker?.ids || []).map(x => String(x).toLowerCase()));
  if (viewing) keepInAddress('cosmetics', viewing.id);
  const isOwned = (c) => owned.has(String(c.id).toLowerCase());
  const lm = (c) => locker?.meta?.[String(c.id).toLowerCase()] || null; // [acquired ms, favourite, gift, opened, archived]
  const recentCut = Date.now() - 30 * 864e5;
  const byId = new Map(all.map(c => [c.id, c]));
  const now = new Date();
  const lastSeen = new Map();
  const ls = (c) => { if (!lastSeen.has(c.id)) lastSeen.set(c.id, daysSinceSeen(c.shopHistory, now)); return lastSeen.get(c.id); };
  if (!signedIn && MINE.some(([k]) => k === state.special)) state.special = '';
  // a shared locker has no dates, gifts or "opened": only what's in it and the favourites
  const MINE_NOW = viewing ? [['owned', 'In this locker'], ['notowned', 'Not in it'], ['fav', 'Favourites']] : MINE;
  // what's new this update and what's in today's shop: fetched once, in the background, for the highlights and filters
  let newIds = null, shopIds = null;
  const extras = Promise.all([
    api.newCosmetics().then(r => { newIds = new Set((r.data.items?.br || []).map(i => i.id)); }).catch(() => { newIds = new Set(); }),
    shopNow().then(r => { shopIds = new Set(r.data.entries.flatMap(e => (e.brItems || []).map(i => i.id))); }).catch(() => { shopIds = new Set(); }),
  ]);
  const typeCount = new Map(); for (const c of all) typeCount.set(c.type?.value, (typeCount.get(c.type?.value) || 0) + 1);
  const ownCount = new Map(); if (signedIn) for (const c of all) if (isOwned(c)) ownCount.set(c.type?.value, (ownCount.get(c.type?.value) || 0) + 1);
  const ownedAll = signedIn ? all.filter(isOwned).length : 0;

  const both = viewing && mineOwned.size ? all.filter(c => owned.has(c.id.toLowerCase()) && mineOwned.has(c.id.toLowerCase())).length : 0;
  root.innerHTML = `
    ${viewing ? `<section class="lk-banner"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg><span>Shared with a Polaris link on ${sharedDate(viewing.created)}${mineOwned.size ? ` · you have ${both.toLocaleString()} of the same items` : ''}</span><button class="button-grey" id="lk-close">See all cosmetics</button></section>` : ''}
    <section class="cx-hero">
      <div class="cx-hero-l"><h1>${viewing ? (viewing.name ? esc(viewing.name) + '’s locker' : 'A shared locker') : 'Cosmetics'}</h1><p id="cs-sub">${all.length.toLocaleString()} in the game</p></div>
      ${signedIn ? `<div class="cx-own"><div class="cx-ring" style="--p:${(ownedAll / all.length) * 100}"><b>${Math.round((ownedAll / all.length) * 1000) / 10}%</b></div><div><b>${ownedAll.toLocaleString()}</b><span>of ${all.length.toLocaleString()} in ${whose} locker</span><small>${['outfit', 'emote', 'pickaxe'].map(t => `${(ownCount.get(t) || 0).toLocaleString()} ${TYPES.find(x => x[0] === t)[1].toLowerCase()}`).join(' · ')}</small></div></div>`
        : `<div class="cx-own cx-own-out"><span>Sign in with Epic to see which ones you own, your favourites and gifts.</span></div>`}
    </section>
    ${signedIn && !viewing ? '<section class="vx" id="cx-value" hidden></section>' : ''}
    ${signedIn ? '<div class="cx-mine" id="cx-mine"></div>' : ''}
    <div class="cx-his" id="cx-his">${'<i class="gh cx-hi-gh"></i>'.repeat(4)}</div>
    <div class="cx-types">${TYPES.map(([v, l]) => `<button class="cx-type${state.type === v ? ' on' : ''}" data-type="${v}">${l}<em>${(v ? typeCount.get(v) || 0 : all.length).toLocaleString()}</em>${signedIn && v ? `<i style="--p:${((ownCount.get(v) || 0) / (typeCount.get(v) || 1)) * 100}%"></i>` : ''}</button>`).join('')}</div>
    <div class="cx-bar">
      <label class="sx-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="q" placeholder="Search names, sets, descriptions" value="${esc(state.q)}" autocomplete="off"><kbd>/</kbd></label>
      <div class="cx-chips" id="cx-src">${GAME.map(([k, l]) => `<button data-s="${k}">${l}</button>`).join('')}${signedIn ? `<span class="cx-sep"></span>${MINE_NOW.map(([k, l]) => `<button data-s="${k}" class="mine">${l}</button>`).join('')}` : ''}</div>
      <select class="sx-sort" id="rarity">${RARITIES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      <select class="sx-sort" id="sort">${SORTS.filter(([k]) => k !== 'got' || (signedIn && !viewing)).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    </div>
    <div id="cx-list"></div><div class="more" id="more"></div>`;
  root.querySelector('#rarity').value = state.rarity; root.querySelector('#sort').value = state.sort;
  const list$ = root.querySelector('#cx-list'), more = root.querySelector('#more'), sub = root.querySelector('#cs-sub');
  const markChips = () => root.querySelectorAll('#cx-src button').forEach(b => b.classList.toggle('on', b.dataset.s === state.special));
  markChips();

  // ---- what the locker cost, from Epic's purchase record (Windows app only; worked out on each sync)
  if (signedIn && !viewing) window.fc.epic.value?.().then((v) => {
    const el = root.querySelector('#cx-value'); if (!el || !v?.vbucks) return;
    const low = new Map(all.map(c => [c.id.toLowerCase(), c]));
    mountLockerValue(el, v, low); el.hidden = false;
  }).catch(() => {});

  // ---- your locker in one click: the rarest skins you own, what was never sold, oldest, newest, favourites, gifts
  const VIEWS = viewing ? [
    { k: 'rare', label: 'Rarest skins', sub: 'longest out of the shop', type: 'outfit', special: 'myrare', sort: 'lastseen' },
    { k: 'excl', label: 'Never in the shop', sub: 'passes, events, exclusives', type: 'outfit', special: 'myexcl', sort: 'chapter' },
    { k: 'old', label: 'Oldest skins', sub: 'earliest season first', type: 'outfit', special: 'owned', sort: 'chapter' },
    { k: 'fav', label: 'Favourites', sub: 'starred in Fortnite', type: '', special: 'fav', sort: 'lastseen' },
  ] : [
    { k: 'rare', label: 'My rarest skins', sub: 'longest out of the shop', type: 'outfit', special: 'myrare', sort: 'lastseen' },
    { k: 'excl', label: 'Never in the shop', sub: 'passes, events, exclusives', type: 'outfit', special: 'myexcl', sort: 'chapter' },
    { k: 'old', label: 'My oldest skins', sub: 'earliest season first', type: 'outfit', special: 'owned', sort: 'chapter' },
    { k: 'new', label: 'Newest in my locker', sub: 'what you got last', type: '', special: 'owned', sort: 'got' },
    { k: 'fav', label: 'Favourites', sub: 'starred in Fortnite', type: '', special: 'fav', sort: 'got' },
    { k: 'gift', label: 'Gifts', sub: 'from friends', type: '', special: 'gift', sort: 'got' },
  ];
  function paintMine() {
    const box = root.querySelector('#cx-mine'); if (!box) return;
    const pick = (v) => {
      const only = { myrare: (c) => !!c.shopHistory?.length, myexcl: (c) => !c.shopHistory?.length, fav: (c) => !!lm(c)?.[1], gift: (c) => !!lm(c)?.[2] }[v.special];
      const own = all.filter((c) => isOwned(c) && (!v.type || c.type?.value === v.type) && (!only || only(c)));
      const by = { lastseen: (a, b) => (ls(b) ?? -1) - (ls(a) ?? -1), chapter: (a, b) => (a.introduction?.backendValue ?? 999) - (b.introduction?.backendValue ?? 999), got: (a, b) => (lm(b)?.[0] || 0) - (lm(a)?.[0] || 0) }[v.sort];
      return own.sort(by);
    };
    const cards = VIEWS.map((v) => ({ v, items: pick(v) })).filter((x) => x.items.length);
    if (!cards.length) { box.hidden = true; return; }
    const top = (x) => x.v.k === 'rare' && ls(x.items[0]) != null ? `${esc(x.items[0].name)} · ${years(ls(x.items[0]))}` : `${x.items.length.toLocaleString()} item${x.items.length === 1 ? '' : 's'}`;
    box.innerHTML = `<div class="cx-mine-h"><b>${viewing ? 'In this locker' : 'Your locker'}</b><span>One click to the best of it</span>${viewing ? '' : `<button class="cx-link" id="cx-link"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>Get a link</button>`}</div>
      <div class="cx-mine-row">${cards.map((x) => `<button class="cx-view${state.view === x.v.k ? ' on' : ''}" data-view="${x.v.k}"><span class="cx-view-ths">${x.items.slice(0, 2).map((c) => `<i style="background:${rarityBg(c)}"><img src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt="" loading="lazy"></i>`).join('')}</span><b>${esc(x.v.label)}</b><small>${top(x)}</small><em>${esc(x.v.sub)}</em></button>`).join('')}</div>`;
    box.onclick = async (e) => {
      if (e.target.closest('#cx-link')) {
        const who = (await window.fc.epic.state().catch(() => null))?.account?.displayName || '';
        const favs = new Set(Object.entries(locker?.meta || {}).filter(([, m]) => m?.[1]).map(([id]) => id));
        openLockerLink({ all, owned, favs, who });
        return;
      }
      const b = e.target.closest('[data-view]'); if (!b) return;
      const v = VIEWS.find((x) => x.k === b.dataset.view);
      if (state.view === v.k) { state.view = ''; state.special = ''; state.sort = 'added'; }
      else { state.view = v.k; state.special = v.special; state.type = v.type; state.sort = v.sort; state.rarity = ''; }
      root.querySelectorAll('.cx-type').forEach((x) => x.classList.toggle('on', x.dataset.type === state.type));
      root.querySelector('#sort').value = state.sort; root.querySelector('#rarity').value = state.rarity;
      box.querySelectorAll('.cx-view').forEach((x) => x.classList.toggle('on', x.dataset.view === state.view));
      markChips(); compute();
      root.querySelector('.cx-bar').scrollIntoView({ behavior: 'smooth' });
    };
  }
  paintMine();

  // ---- highlights: what's new, what's in the shop, the rarest, the wishlist
  const thumbs = (items) => `<span class="cx-hi-ths">${items.slice(0, 4).map(c => `<span style="background:${rarityBg(c)}"><img src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt="" loading="lazy"></span>`).join('')}</span>`;
  const outfitsFirst = (a, b) => (b.type?.value === 'outfit') - (a.type?.value === 'outfit');
  extras.then(() => {
    if (!root.isConnected) return;
    // the list in memory is older than the latest additions: fetch it again once and redraw, so new items are never missing
    if ([...newIds].some(id => !byId.has(id)) && Date.now() - healedAt > 30 * 60 * 1000) { healedAt = Date.now(); loadCosmetics({ fresh: true }).then(() => { if (root.isConnected) navigate("cosmetics"); }).catch(() => {}); return; }
    const fresh = all.filter(c => newIds.has(c.id)).sort(outfitsFirst);
    const inShop = all.filter(c => shopIds.has(c.id)).sort(outfitsFirst);
    const rarest = all.filter(c => c.type?.value === 'outfit' && c.shopHistory?.length && !shopIds.has(c.id)).sort((a, b) => (ls(b) ?? 0) - (ls(a) ?? 0));
    const mine = all.filter(c => wished.has(c.id));
    const card = (k, label, big, small, items, go) => `<button class="sx-hi cx-hi sx-hi-${k}" data-go="${go}"><span class="sx-hi-l">${label}</span><b>${big}</b><small>${small}</small>${thumbs(items)}</button>`;
    root.querySelector('#cx-his').innerHTML = [
      fresh.length ? card('new', 'New this update', `${fresh.length.toLocaleString()} items`, `${fresh.filter(c => c.type?.value === 'outfit').length} outfits among them`, fresh, 's:new') : '',
      inShop.length ? card('deal', 'In the shop today', `${inShop.length.toLocaleString()} items`, 'buyable right now', inShop, 's:instore') : '',
      rarest[0] ? card('rare', 'Rarest outfit', esc(rarest[0].name), `not in the shop for ${Math.round(ls(rarest[0]) / 365 * 10) / 10} years`, [rarest[0]], 'i:' + rarest[0].id) : '',
      card('wl', 'Your wishlist', `${mine.length} item${mine.length === 1 ? '' : 's'}`, mine.length ? `${mine.filter(c => shopIds.has(c.id)).length} in the shop today` : 'star anything to get an alert', mine, 's:wishlist'),
    ].join('');
    if (['new', 'instore', 'unreleased'].includes(state.special)) compute();
  });

  // Share is only for your own cosmetics: it shares the items in this view that are in your locker, and is hidden
  // when there are none (signed out, or nothing owned here). Browsing the whole catalogue is not something to share.
  let list = [], shown = 0;
  const shareMine = async () => {
    const who = (await window.fc.epic.state().catch(() => null))?.account?.displayName || '';
    const typeLabel = (TYPES.find(([v]) => v === state.type) || ['', 'All'])[1];
    const lockerView = ['fav', 'recent', 'gift', 'unseen'].includes(state.special) ? MINE.find(m => m[0] === state.special)[1] : '';
    const view = { key: 'view', group: 'This page', label: 'This view', hint: 'The cosmetics you own in the list on screen', build: () => {
      const snap = list.filter(isOwned);
      return { kind: 'list', file: 'locker-' + (state.type || 'all'), kicker: 'My locker' + (state.type ? ' · ' + typeLabel : ''), title: lockerView || (who ? who + "'s locker" : 'My locker'), subtitle: state.q ? 'Matching “' + state.q + '”' : '',
        stats: [{ v: snap.length.toLocaleString(), k: (state.type ? typeLabel.toLowerCase() : 'items') + ' owned' }, { v: snap.filter(c => ['legendary', 'mythic', 'exotic'].includes(c.rarity?.value)).length.toLocaleString(), k: 'legendary and up' }, { v: snap.filter(c => c.series?.value).length.toLocaleString(), k: 'from a series' }],
        sections: [{ title: '', items: snap.map(c => ({ img: c.images?.icon || c.images?.smallIcon || '', name: c.name, rc: rarityColor(c) })) }], footer: who ? 'by ' + who : '', empty: 'Nothing in your locker here.' };
    } };
    openShare({ title: 'Share your locker', who, choices: [view, ...showcaseChoices({ all, locker, who })] });
  };
  const syncShare = () => setShare(signedIn && !viewing && list.some(isOwned) ? shareMine : null);

  // leaked = added in the latest build, never sold, not in today's shop, not a pass or quest reward
  const isBP = (c) => (c.gameplayTags || []).some(t => /BattlePass|Battlepass|Source\.Season|Quest|Reward|Granted/i.test(t));
  async function compute() {
    const q = state.q.toLowerCase();
    if (['new', 'instore', 'unreleased'].includes(state.special)) await extras;
    list = all.filter(c => {
      if (state.type && c.type?.value !== state.type) return false;
      if (state.rarity) {
        const key = (c.series?.value || c.rarity?.value || '').toLowerCase().replace(/ series/, '').replace(/[^a-z]/g, '');
        if (key !== state.rarity && c.rarity?.value !== state.rarity) return false;
      }
      switch (state.special) {
        case 'new': if (!newIds.has(c.id)) return false; break;
        case 'unreleased': if (!newIds.has(c.id) || c.shopHistory?.length || shopIds.has(c.id) || isBP(c)) return false; break;
        case 'wishlist': if (!wished.has(c.id)) return false; break;
        case 'owned': if (!isOwned(c)) return false; break;
        case 'myrare': if (!isOwned(c) || !c.shopHistory?.length) return false; break;
        case 'myexcl': if (!isOwned(c) || c.shopHistory?.length) return false; break;
        case 'notowned': if (isOwned(c)) return false; break;
        case 'fav': if (!lm(c)?.[1]) return false; break;
        case 'gift': if (!lm(c)?.[2]) return false; break;
        case 'unseen': if (!(lm(c) && !lm(c)[3])) return false; break;
        case 'recent': if (!(lm(c)?.[0] > recentCut)) return false; break;
        case 'instore': if (!shopIds.has(c.id)) return false; break;
        case 'never': if (c.shopHistory?.length) return false; break;
        case 'rarest': { const d = ls(c); if (d === null || d < 500) return false; break; }
      }
      if (q && !(`${c.name} ${c.set?.value || ''} ${c.description || ''}`.toLowerCase().includes(q))) return false;
      return true;
    });
    const sorters = {
      got: (a, b) => (lm(b)?.[0] || 0) - (lm(a)?.[0] || 0) || Date.parse(b.added) - Date.parse(a.added),
      added: (a, b) => Date.parse(b.added) - Date.parse(a.added) || a.name.localeCompare(b.name),
      set: (a, b) => Date.parse(b.added) - Date.parse(a.added) || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
      lastseen: (a, b) => (ls(b) ?? -1) - (ls(a) ?? -1),
      appearances: (a, b) => (b.shopHistory?.length || 0) - (a.shopHistory?.length || 0),
      chapter: (a, b) => (a.introduction?.backendValue ?? 999) - (b.introduction?.backendValue ?? 999) || Date.parse(a.added) - Date.parse(b.added),
    };
    list.sort(sorters[state.sort] || sorters.added);
    const shownOwned = signedIn ? list.filter(isOwned).length : 0;
    sub.innerHTML = list.length === all.length ? `${all.length.toLocaleString()} in the game` : `<b>${list.length.toLocaleString()}</b> of ${all.length.toLocaleString()}${signedIn ? ` · ${viewing ? `${shownOwned.toLocaleString()} in this locker` : `you own ${shownOwned.toLocaleString()} of these`}` : ''}`;
    if (root.isConnected) syncShare();
    list$.innerHTML = ''; shown = 0;
    if (state.sort === 'set') { groups = groupBySet(list); } else groups = null;
    drawMore();
  }

  // "By set": each set together, newest set first, with how much of it you own
  let groups = null;
  function groupBySet(items) {
    const m = new Map();
    for (const c of items) { const k = c.set?.value || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
    const out = [...m.entries()].map(([name, items]) => ({ name: name || 'Not part of a set', items, newest: Math.max(...items.map(c => Date.parse(c.added) || 0)) }));
    return out.sort((a, b) => (!a.name.startsWith('Not part') ? 0 : 1) - (!b.name.startsWith('Not part') ? 0 : 1) || b.newest - a.newest);
  }

  function extraFor(c) {
    if (state.special === 'unreleased') return 'Not in the shop yet';
    if (state.sort === 'lastseen' || state.special === 'rarest') { const d = ls(c); return d === null ? 'Never sold' : d === 0 ? 'In shop today' : `${d}d ago`; }
    if (state.sort === 'appearances') return `${c.shopHistory?.length || 0}× in shop`;
    if (state.sort === 'chapter' && c.introduction) return `C${c.introduction.chapter} S${c.introduction.season}`;
    return '';
  }
  const card = (c, i) => cosmeticCard(c, { owned: isOwned(c), wished: wished.has(c.id), extra: extraFor(c), index: i });

  function drawMore() {
    if (groups) {
      // sets: a few at a time
      const slice = groups.slice(shown, shown + 14);
      list$.insertAdjacentHTML('beforeend', slice.map((g, gi) => {
        const have = signedIn ? g.items.filter(isOwned).length : 0;
        return `<section class="cx-set"><header><h2>${esc(g.name)}</h2><span>${g.items.length} item${g.items.length === 1 ? '' : 's'}${signedIn ? ` · <b class="${have === g.items.length ? 'full' : ''}">you own ${have}</b>` : ''}</span></header><div class="locker-items">${g.items.map((c, i) => card(c, i + gi)).join('')}</div></section>`;
      }).join(''));
      shown += slice.length;
      more.innerHTML = shown < groups.length ? `<button class="button-grey" id="morebtn">More sets (${(groups.length - shown).toLocaleString()} left)</button>` : (groups.length ? '' : '<div class="empty">No cosmetics match.</div>');
    } else {
      if (!shown) list$.innerHTML = '<div class="locker-items" id="grid"></div>';
      const grid = list$.querySelector('#grid');
      const slice = list.slice(shown, shown + PAGE);
      grid.insertAdjacentHTML('beforeend', slice.map((c, i) => card(c, i)).join(''));
      shown += slice.length;
      more.innerHTML = shown < list.length ? `<button class="button-grey" id="morebtn">Show more (${(list.length - shown).toLocaleString()} left)</button>` : (list.length ? '' : `<div class="cx-none"><b>No cosmetics match</b><span>${state.q ? `Nothing called “${esc(state.q)}”${state.type ? ' among ' + TYPES.find(t => t[0] === state.type)[1].toLowerCase() : ''}.` : 'Try another filter.'}</span></div>`);
    }
    more.querySelector('#morebtn')?.addEventListener('click', drawMore);
  }

  list$.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-wl]');
    if (btn) { e.preventDefault(); e.stopPropagation(); const item = byId.get(btn.dataset.wl); const added = await wishlist.toggle(item); btn.classList.toggle('on', added); if (added) wished.add(item.id); else wished.delete(item.id); return; }
    const c = e.target.closest('.item-icon'); if (c) showCosmetic(byId.get(c.dataset.id));
  });
  const total = () => (groups ? groups.length : list.length);
  const onScroll = () => { if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 900 && shown < total()) drawMore(); };
  scroller.addEventListener('scroll', onScroll);

  // ---- controls
  let t = null;
  const qEl = root.querySelector('#q');
  qEl.addEventListener('input', (e) => { state.q = e.target.value.trim(); clearTimeout(t); t = setTimeout(compute, 150); });
  const slash = (ev) => { if (ev.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '') && root.isConnected) { ev.preventDefault(); qEl.focus(); } };
  document.addEventListener('keydown', slash);
  root.querySelector('.cx-types').onclick = (e) => { const b = e.target.closest('.cx-type'); if (!b) return; endView(); root.querySelectorAll('.cx-type').forEach(x => x.classList.toggle('on', x === b)); state.type = b.dataset.type; compute(); };
  const endView = () => { if (!state.view) return; state.view = ''; root.querySelectorAll('.cx-view.on').forEach((x) => x.classList.remove('on')); };
  root.querySelector('#cx-src').onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; endView(); state.special = state.special === b.dataset.s ? '' : b.dataset.s; markChips(); compute(); };
  root.querySelector('#cx-his').onclick = (e) => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    const [k, v] = b.dataset.go.split(':');
    if (k === 'i') return showCosmetic(byId.get(v));
    state.special = v; state.type = ''; root.querySelectorAll('.cx-type').forEach(x => x.classList.toggle('on', x.dataset.type === '')); markChips(); compute();
    root.querySelector('.cx-bar').scrollIntoView({ behavior: 'smooth' });
  };
  for (const id of ['rarity', 'sort']) root.querySelector('#' + id).addEventListener('change', (e) => {
    state[id] = e.target.value;
    // a set is outfits, back blings, pickaxes and the rest together: "By set" shows every type
    if (id === 'sort' && state.sort === 'set' && state.type) { state.type = ''; root.querySelectorAll('.cx-type').forEach(x => x.classList.toggle('on', x.dataset.type === '')); }
    compute();
  });
  root.querySelector('#lk-close')?.addEventListener('click', () => {
    state.special = ''; state.sort = 'added';
    if (window.__web) history.pushState(null, '', '#cosmetics');
    navigate('cosmetics');
  });
  await compute();
  return () => { scroller.removeEventListener('scroll', onScroll); document.removeEventListener('keydown', slash); };
}
