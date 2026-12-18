// Winterfest hub. Everything here comes from Epic: which cosmetics count as Winterfest is Epic's own locker list
// (src/main/winterfest-lib.cjs), shop history and today's shop come from fortnite-api.com, and the presents you opened
// come from your Fortnite profile. Nothing is announced before Epic does: until this year's items are out, the page
// only says how many Epic has already filed.
import { esc, navigate } from '../app.js';
import { loadCosmetics, api, shopNow as currentShop } from '../lib/api.js';
import { cosmeticCard, bindWishlistButtons } from '../lib/ui.js';
import { showCosmetic } from '../lib/detail.js';
import { wishlist } from '../lib/wishlist.js';

const view = { filter: 'all' };
const DAY = 864e5;
const fmt = (n) => Math.round(n || 0).toLocaleString();
const winterOf = (t) => { const d = new Date(t); return d.getUTCMonth() < 6 ? d.getUTCFullYear() - 1 : d.getUTCFullYear(); };
// the Winterfest season Polaris shows it for: December into mid January
export const winterfestSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 15);

// Fortnite's own Winterfest art: the hero and logo are Epic's (data/winterfest), the band is "Merry Beastmas" (a 2019 present), and a mystery item is the Re-gifter, a present Fortnite made itself
const ART = 'https://fortnite-api.com/images/cosmetics/br/';
const HERO = '../../data/winterfest/hero.webp'; // Epic's Winterfest 2021 promo art (the Lodge on Christmas Eve), shipped with Polaris
const LOGO = '../../data/winterfest/logo.webp';
const LODGE = '../../data/winterfest/lodge.webp';           // Winterfest 2022 promo: the Lodge in the snow, its neon sign lit
const KRISABELLE = '../../data/winterfest/krisabelle.webp'; // Winterfest 2021 promo: Krisabelle and Polar Peely
const banner = (src, title, sub = '', pos = '50% 50%') => `<div class="wf-banner"><img src="${src}" alt="" style="object-position:${pos}"><div class="wf-banner-h"><h2>${title}</h2>${sub ? `<span>${sub}</span>` : ''}</div></div>`;  // the Winterfest logo Epic has used since 2022
const BAND = ART + 'lsid_208_smpattern/background.png';
const GIFT = ART + 'bid_439_ornamentsoldier/icon.png';
const gift = (cls = '') => `<img class="wf-gift ${cls}" src="${GIFT}" alt="" draggable="false">`;
// days, hours and minutes to a moment in local time
function until(t) { const ms = Math.max(0, t - Date.now()); return { d: Math.floor(ms / DAY), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60, done: ms === 0 }; }

export async function renderWinterfest(root) {
  const now = new Date();
  const year = winterOf(now);
  const [all, list, shop, st, locker, career, wished] = await Promise.all([
    loadCosmetics(), window.fc.winterfest.list().catch(() => null), currentShop().catch(() => null),
    window.fc.epic.state().catch(() => null), window.fc.epic.locker().catch(() => null), window.fc.epic.career().catch(() => null), wishlist.ids(),
  ]);
  const byId = new Map(all.map((c) => [c.id.toLowerCase(), c]));
  const ids = list?.ids || [];
  const items = ids.map((id) => byId.get(id)).filter(Boolean);
  // Epic's Winterfest items that aren't out yet: outfits, back blings and the rest that the catalogue doesn't have
  const coming = (list?.templates || []).filter((t) => /^(Athena|CosmeticShoes)/i.test(t) && !byId.has(String(t).split(':')[1]?.toLowerCase()));
  const newThisYear = items.filter((c) => winterOf(c.added) === year);
  const live = newThisYear.length > 0 || !!career?.presents;
  const ownedSet = new Set(locker?.ids || []), meta = locker?.meta || {};
  const signedIn = !!st?.connected;
  const inShop = new Set();
  for (const e of shop?.data?.entries || shop?.entries || []) for (const c of e.brItems || []) inShop.add(c.id.toLowerCase());
  const lastSeen = (c) => { const h = c.shopHistory || []; return h.length ? Date.parse(h[h.length - 1]) : null; };
  const owned = items.filter((c) => ownedSet.has(c.id.toLowerCase()));
  const shopNow = items.filter((c) => inShop.has(c.id.toLowerCase()));
  const unwrapped = signedIn ? items.filter((c) => (meta[c.id.toLowerCase()]?.[0] || 0) >= Date.UTC(year, 11, 1)) : []; // reached your locker since December 1st

  const xmas = new Date(now.getFullYear(), 11, 25), ny = new Date(now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1, 0, 1);
  const status = live
    ? `Winterfest ${year} is live in Fortnite. ${newThisYear.length ? `${newThisYear.length} new Winterfest item${newThisYear.length === 1 ? ' is' : 's are'} out.` : ''}`
    : `Winterfest ${year} hasn't started in Fortnite yet.${coming.length ? ` Epic has already filed ${coming.length} unreleased items under Winterfest.` : ''}`;

  root.innerHTML = `<div class="wf">
    <section class="wf-hero"><img class="wf-hero-art" src="${HERO}" alt="">
      <span class="wf-pill ${live ? 'live' : ''}">${live ? 'Live now' : 'Coming soon'}</span>
      <div class="wf-hero-copy">
        <h1 class="wf-title"><img src="${LOGO}" alt="Winterfest"><span>${year}</span></h1>
        <p class="wf-status">${esc(status)}</p>
        <div class="wf-count" id="wf-count"></div>
      </div>
      <span class="wf-credit">Art: Winterfest promo art and logo, Epic Games</span>
    </section>

    <section class="wf-sec wf-banded wf-mine">${banner(LODGE, 'Your Winterfest', signedIn && career?.at ? `From your Epic profile, ${new Date(career.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : '', '50% 45%')}
      <div id="wf-mine"></div>
    </section>

    ${!live && coming.length ? `<section class="wf-sec wf-banded wf-coming">${banner(BAND, 'Still wrapped', 'Items Epic has filed under Winterfest that aren’t out yet. Names and pictures show up here the moment they are.')}
      <div class="wf-boxes">${coming.map((t, i) => `<div class="wf-box" style="--i:${i};--tilt:${[-8, 4, -2, 9, -5, 2][i % 6]}deg;--flip:${i % 2 ? -1 : 1}">${gift()}<span>${esc(kindOf(t))}</span></div>`).join('')}</div>
    </section>` : ''}

    <section class="wf-sec wf-banded">${banner(KRISABELLE, 'The Winterfest collection', `Every item Epic files under Winterfest in the locker, ${items.length} so far, from every year.`, '50% 30%')}
      ${signedIn ? `<div class="wf-progress"><div><b>${fmt(owned.length)}</b> of ${fmt(items.length)} in your locker</div><i><u style="width:${(owned.length / Math.max(1, items.length) * 100).toFixed(1)}%"></u></i></div>` : ''}
      <div class="filters wf-filters">
        <button class="filter" data-f="all">All<span class="filter-count">${items.length}</span></button>
        <button class="filter" data-f="shop">In the shop today<span class="filter-count">${shopNow.length}</span></button>
        ${signedIn ? `<button class="filter" data-f="missing">Not in my locker<span class="filter-count">${items.length - owned.length}</span></button><button class="filter" data-f="owned">In my locker<span class="filter-count">${owned.length}</span></button>` : ''}
      </div>
      <div id="wf-coll"></div>
    </section>
    <p class="wf-small">Which items count as Winterfest is Epic’s own list, the one the locker uses when you search it for “winterfest”${list?.built ? `, read ${new Date(list.built).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}. Shop dates come from fortnite-api.com.</p>
  </div>`;

  // countdowns, ticking every minute
  const count = root.querySelector('#wf-count');
  const tick = () => {
    if (!count.isConnected) return clearInterval(timer);
    const tile = (label, t, done) => { const u = until(t); return `<div class="wf-tile ${u.done ? 'done' : ''}"><span>${label}</span>${u.done ? `<b class="today">${done}</b>` : `<b>${u.d}<small>d</small> ${u.h}<small>h</small> ${u.m}<small>m</small></b>`}</div>`; };
    const showXmas = now.getMonth() === 11 && now.getDate() <= 26;
    count.innerHTML = (showXmas ? tile('Christmas Day', xmas, now.getDate() >= 25 ? 'Merry Christmas' : '') : '') + tile('New Year', ny, 'Happy New Year');
  };
  const timer = setInterval(tick, 30000); tick();

  // your Winterfest: presents opened (profile), and Winterfest items that reached your locker this winter
  const mine = root.querySelector('#wf-mine');
  if (!signedIn) {
    mine.innerHTML = `<div class="wf-empty"><p>Connect your Epic account to see the presents you’ve opened and every Winterfest item in your locker. Read-only, like everything in Polaris.</p><button class="button" id="wf-connect">Connect Epic account</button></div>`;
    mine.querySelector('#wf-connect').onclick = () => (window.__webSignIn ? window.__webSignIn().then(() => navigate('winterfest'), () => {}) : navigate('settings'));
  } else {
    const p = career?.presents;
    const opened = p?.opened ?? null, total = p?.keysMax ?? null;
    mine.innerHTML = `<div class="wf-mine-grid">
      <div class="wf-stat gift">${gift()}<div><b>${opened != null ? fmt(opened) : '—'}</b><span>${opened != null ? `present${opened === 1 ? '' : 's'} opened${total ? ` of ${total}` : ''}` : live ? 'Open your first present in Fortnite and it shows up here' : 'Presents open when Winterfest starts'}</span></div></div>
      <div class="wf-stat"><div><b>${fmt(owned.length)}</b><span>Winterfest items in your locker</span></div></div>
      <div class="wf-stat"><div><b>${fmt(unwrapped.length)}</b><span>added this winter</span></div></div>
    </div>
    ${unwrapped.length ? `<div class="wf-unwrapped">${unwrapped.sort((a, b) => (meta[b.id.toLowerCase()]?.[0] || 0) - (meta[a.id.toLowerCase()]?.[0] || 0)).slice(0, 12).map((c) => `<img src="${esc(c.images?.icon || c.images?.smallIcon || '')}" alt="" title="${esc(c.name)}">`).join('')}</div>` : ''}`;
  }

  // the collection, newest Winterfest first
  const coll = root.querySelector('#wf-coll');
  const itemsMap = new Map(items.map((c) => [c.id, c]));
  const draw = () => {
    root.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('active', b.dataset.f === view.filter));
    const keep = (c) => { const id = c.id.toLowerCase(); return view.filter === 'shop' ? inShop.has(id) : view.filter === 'missing' ? !ownedSet.has(id) : view.filter === 'owned' ? ownedSet.has(id) : true; };
    const groups = new Map();
    const thisStart = Date.UTC(year, 11, 1);
    for (const c of items.filter(keep)) { const y = Date.parse(c.added) >= thisStart ? 'now' : new Date(c.added).getUTCFullYear(); if (!groups.has(y)) groups.set(y, []); groups.get(y).push(c); }
    const rank = (c) => ['outfit', 'backpack', 'pickaxe', 'glider', 'emote', 'wrap', 'contrail'].indexOf(c.type?.value) + 1 || 9;
    const note = (c) => { const id = c.id.toLowerCase(); if (inShop.has(id)) return 'In the shop now'; const t = lastSeen(c); return t ? `Shop: ${fmt((Date.now() - t) / DAY)} days ago` : 'Never in the shop'; };
    coll.innerHTML = groups.size ? [...groups].sort((a, b) => (b[0] === 'now' ? 1e9 : b[0]) - (a[0] === 'now' ? 1e9 : a[0])).map(([y, cs]) => `<div class="wf-year">
        <div class="wf-year-h"><b>${y === 'now' ? `New this Winterfest` : `Out in ${y}`}</b><span>${cs.length} item${cs.length === 1 ? '' : 's'}${signedIn ? `, ${cs.filter((c) => ownedSet.has(c.id.toLowerCase())).length} in your locker` : ''}</span></div>
        <div class="wf-grid">${cs.sort((a, b) => rank(a) - rank(b)).map((c, i) => `<div class="wf-card ${inShop.has(c.id.toLowerCase()) ? 'shop' : ''}">${cosmeticCard(c, { wished: wished.includes(c.id), owned: ownedSet.has(c.id.toLowerCase()), index: i, extra: note(c) })}</div>`).join('')}</div>
      </div>`).join('') : `<p class="empty">${view.filter === 'shop' ? 'No Winterfest items in today’s shop. Star some and Polaris tells you when they’re back.' : 'Nothing here.'}</p>`;
    coll.querySelectorAll('.item-icon').forEach((a) => a.onclick = (e) => { if (e.target.closest('.wl-btn')) return; const c = itemsMap.get(a.dataset.id); if (c) showCosmetic(c); });
    bindWishlistButtons(coll, itemsMap);
  };
  root.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { view.filter = b.dataset.f; draw(); });
  draw();
  return () => clearInterval(timer);
}

// "AthenaCharacter:character_x" -> "Outfit"
function kindOf(t) {
  const k = String(t).split(':')[0].replace(/^Athena/, '');
  return { Character: 'Outfit', Backpack: 'Back bling', Pickaxe: 'Pickaxe', Glider: 'Glider', Dance: /spray/i.test(t) ? 'Spray' : /emoticon|emoji/i.test(t) ? 'Emoticon' : 'Emote', ItemWrap: 'Wrap', SkyDiveContrail: 'Contrail', MusicPack: 'Music', LoadingScreen: 'Loading screen', Shoes: 'Kicks' }[k] || (k === 'CosmeticShoes' ? 'Kicks' : k);
}
