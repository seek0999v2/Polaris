import { api } from '../lib/api.js';
import { esc, toast, openModal } from '../app.js';
import { groupShop, tileSpan, entryImage, entryName, entryBadges, entryLastSeen, nextRotation, fmtCountdown, shopSummary, allItems } from '../lib/shop.js';
import { navigate, setShare } from '../app.js';
import { openShare } from '../lib/share.js';
import { entryGradient, vbucks, vb, setVbuckIcon, bindWishlistButtons, fmtShopDate, remaining, rarityPill, rarityColor } from '../lib/ui.js';
import { wishlist } from '../lib/wishlist.js';
import { lockerIds, ownsId } from '../lib/locker.js';
import { showCosmetic } from '../lib/detail.js';

export async function renderShop(root) {
  const [res, locker] = await Promise.all([api.shop(), lockerIds()]);
  const shop = res.data;
  if (shop.date && nextRotation(new Date(shop.date)).getTime() <= Date.now()) return renderWaiting(root, shop);
  // owned: every part of the offer is in the locker (outfits and the rest, Jam Tracks, instruments, cars, LEGO kits)
  const ownedEntry = (e) => { const parts = allItems(e).filter(i => i.id); return parts.length > 0 && parts.every(i => ownsId(locker, i.id)); };
  setVbuckIcon(shop.vbuckIcon);
  const entries = shop.entries;
  const now = new Date();
  const summary = shopSummary(entries, now);
  const wished = new Set(await wishlist.ids());
  const itemIndex = new Map();
  for (const e of entries) for (const it of e.brItems || []) itemIndex.set(it.id, it);
  const badgeOf = new Map(entries.map(e => [e.offerId, entryBadges(e, now)]));
  const ownedCount = entries.filter(ownedEntry).length;
  let hideOwned = locker.size ? !!(await window.fc.store.get('shopHideOwned', false)) : false;
  const countsFor = () => {
    const list = hideOwned ? entries.filter(e => !ownedEntry(e)) : entries;
    return {
      all: list.length,
      new: list.filter(e => badgeOf.get(e.offerId).includes('NEW')).length,
      wl: list.filter(e => (e.brItems || []).some(i => wished.has(i.id))).length,
      back: list.filter(e => badgeOf.get(e.offerId).some(b => b.startsWith('BACK'))).length,
      last: list.filter(e => badgeOf.get(e.offerId).includes('LAST DAY')).length,
    };
  };
  const counts = countsFor();
  const dateStr = new Date(shop.date).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

  let filter = 'all', q = '';
  root.innerHTML = `
    <div class="page-head"><h1>Item shop<div>${esc(dateStr)}</div></h1>
    <div class="shop-meta">
      <span class="shop-total big">Resets in <b id="cd"></b></span>
      <span class="shop-total">Everything <b>${vb()}${summary.vbucks.toLocaleString()}</b></span>
      <span class="shop-total">New today <b>${summary.newCount}</b></span>
    </div></div>
    <div class="filters">
      <button class="filter active" data-f="all">All <span class="filter-count" data-c="all">${counts.all}</span></button>
      <button class="filter" data-f="new">New <span class="filter-count" data-c="new">${counts.new}</span></button>
      <button class="filter" data-f="wl">Wishlist <span class="filter-count" data-c="wl">${counts.wl}</span></button>
      <button class="filter" data-f="back">Back after a long wait <span class="filter-count" data-c="back">${counts.back}</span></button>
      <button class="filter" data-f="last">Leaving today <span class="filter-count" data-c="last">${counts.last}</span></button>
      <button class="filter" data-f="outfit">Outfits</button>
      <button class="filter" data-f="emote">Emotes</button>
      <button class="filter" data-f="bundle">Bundles</button>
      <button class="filter" data-f="tracks">Jam tracks</button>
    </div>
    <div class="inputs"><div class="search-wrap"><input class="input" id="q" placeholder="Search today's shop"></div>${ownedCount ? `<label class="hide-owned" title="Leave out offers where you already own everything"><span class="toggle sm"><input type="checkbox" id="hide-owned" ${hideOwned ? 'checked' : ''}><i></i></span>Hide what I own <span class="filter-count">${ownedCount}</span></label>` : ''}</div>
    <div id="sections"></div>`;

  const cd = root.querySelector('#cd');
  const tick = () => {
    const left = nextRotation() - Date.now();
    if (left > 0) { cd.textContent = fmtCountdown(left); cd.classList.toggle('soon', left < 60 * 1000); cd.classList.remove('resetting'); }
    else { clearInterval(timer); waitCleanup = renderWaiting(root, shop); } // the new shop takes a moment to appear on Epic's side; main polls and reloads this page when it lands
  };
  let waitCleanup = null;
  const timer = setInterval(tick, 1000); tick();

  const matches = (e) => {
    if (hideOwned && ownedEntry(e)) return false;
    const badges = badgeOf.get(e.offerId);
    const types = (e.brItems || []).map(i => i.type?.value);
    const ok = filter === 'all' ? true
      : filter === 'new' ? badges.includes('NEW')
      : filter === 'back' ? badges.some(b => b.startsWith('BACK'))
      : filter === 'last' ? badges.includes('LAST DAY')
      : filter === 'wl' ? (e.brItems || []).some(i => wished.has(i.id))
      : filter === 'bundle' ? !!e.bundle
      : filter === 'tracks' ? !!e.tracks
      : types.includes(filter);
    if (!ok) return false;
    if (!q) return true;
    return [entryName(e), ...allItems(e).map(i => i.name)].join(' ').toLowerCase().includes(q);
  };

  setShare(() => {
    const badges = (e) => badgeOf.get(e.offerId) || [];
    const tileOf = (e, f) => { const first = e.brItems?.[0]; return { img: entryImage(e), name: entryName(e), rc: first ? rarityColor(first) : '#3a4466', price: e.finalPrice > 0 ? e.finalPrice.toLocaleString() : 'Free', dim: locker.size && f !== 'mine' ? ownedEntry(e) : false, tag: badges(e).includes('NEW') ? 'New' : badges(e).includes('LAST DAY') && f !== 'last' ? 'Last day' : badges(e).some(b => b.startsWith('BACK')) && f !== 'back' ? 'Back' : '' }; };
    const resets = 'Resets in ' + fmtCountdown(nextRotation() - Date.now()) + '.';
    // one image of the shop, cut down by a test; sections in the game's own order
    const image = (key, label, hint, test, title, subtitle) => ({ key, group: key === 'v' ? 'This page' : 'Today’s shop', label, hint, build: () => {
      const groups = groupShop(entries.filter(test));
      const shown = groups.reduce((n, g) => n + g.entries.length, 0);
      const total = groups.reduce((n, g) => n + g.entries.reduce((m, e) => m + Math.max(0, e.finalPrice || 0), 0), 0);
      return { kind: 'list', file: 'shop-' + key, kicker: 'Item shop · ' + dateStr, title, subtitle,
        stats: [{ v: shown.toLocaleString(), k: 'offers' }, { v: total.toLocaleString(), k: 'V-Bucks for all of it' }, { v: groups.reduce((n, g) => n + g.entries.filter(e => badges(e).includes('NEW')).length, 0), k: 'new today' }],
        sections: groups.map(g => ({ title: g.name, count: g.entries.length, items: g.entries.map(e => tileOf(e, key)) })), empty: 'Nothing here today.' };
    } });
    const label = root.querySelector('.filter.active')?.childNodes[0]?.textContent.trim() || 'All';
    const viewSub = q ? 'Matching “' + q + '”' + (hideOwned ? ', leaving out what I own.' : '.') : hideOwned ? 'Leaving out what I own. ' + resets : resets;
    const wishedHere = entries.filter(e => (e.brItems || []).some(i => wished.has(i.id)));
    const c = countsFor();
    const offers = (n) => n.toLocaleString() + (n === 1 ? ' offer' : ' offers');
    const choices = [
      image('v', 'This view', 'The filter and search on screen' + (filter === 'all' && !q ? '' : ': ' + (q ? '“' + q + '”' : label)), matches, filter === 'all' ? "Today's item shop" : label, viewSub),
      image('all', 'The whole shop', offers(entries.length) + ', every section', () => true, "Today's item shop", resets),
      c.new ? image('new', 'New today', offers(c.new) + ' never sold before', (e) => badges(e).includes('NEW'), 'New in the shop', 'In the item shop for the first time. ' + resets) : null,
      c.last ? image('last', 'Leaving today', offers(c.last) + ' gone at the reset', (e) => badges(e).includes('LAST DAY'), 'Last day in the shop', 'Gone when the shop resets. ' + resets) : null,
      c.back ? image('back', 'Back after a long wait', offers(c.back) + ' not seen for a long while', (e) => badges(e).some(b => b.startsWith('BACK')), 'Back in the shop', 'Returning after a long time away. ' + resets) : null,
      wishedHere.length ? image('wl', 'From my wishlist', wishedHere.length + ' of your wishlist items are in today', (e) => (e.brItems || []).some(i => wished.has(i.id)), 'My wishlist is in the shop', resets) : null,
      locker.size ? image('mine', 'What I don’t own yet', offers(entries.filter(e => !ownedEntry(e)).length) + ' with something new for you', (e) => !ownedEntry(e), 'What I still need', 'Offers with at least one item that is not in my locker. ' + resets) : null,
    ];
    openShare({ title: 'Share the item shop', choices });
  });
  const open = new Set(); // sections the user expanded
  function draw() {
    const groups = groupShop(entries.filter(matches));
    const box = root.querySelector('#sections');
    if (groups.length === 0) { box.innerHTML = '<div class="empty">Nothing matches.</div>'; return; }
    let idx = 0;
    const FOLD = 16;
    box.innerHTML = groups.map(g => {
      const folded = g.entries.length > FOLD + 4 && !open.has(g.id) && !q;
      const shown = folded ? g.entries.slice(0, FOLD) : g.entries;
      return `<div class="shop-section ${g.tracks ? 'tracks' : ''}"><h2>${esc(g.name)} <span class="count">${g.entries.length}</span></h2><div class="fn-items">${shown.map(e => card(e, idx++)).join('')}</div>${folded ? `<button class="shop-more" data-more="${esc(g.id)}">Show all ${g.entries.length}</button>` : ''}</div>`;
    }).join('');
    box.querySelectorAll('[data-more]').forEach(b => b.onclick = () => { open.add(b.dataset.more); draw(); });
    box.querySelectorAll('.fn-item-wrap').forEach(c => c.addEventListener('click', () => openEntry(entries.find(e => e.offerId === c.closest('.fn-item').dataset.offer))));
    bindWishlistButtons(box, itemIndex, (item, added) => { if (added) wished.add(item.id); else wished.delete(item.id); toast(added ? `Added ${item.name}` : `Removed ${item.name}`); });
  }

  const spanOf = tileSpan;

  function tag(badges) {
    const b = badges.find(x => x === 'NEW') || badges.find(x => x.startsWith('BACK')) || badges.find(x => x.startsWith('-')) || badges.find(x => x === 'LAST DAY');
    if (!b) return '';
    const cls = b.startsWith('BACK') ? 'back' : b === 'LAST DAY' ? 'last' : b.startsWith('-') ? 'sale' : '';
    const text = b === 'NEW' ? 'New' : b === 'LAST DAY' ? 'Last day' : b.startsWith('BACK') ? b.replace('BACK AFTER ', 'Back after ').replace(/(\d+)Y\+/, '$1+ years').replace(/(\d+)D$/, '$1 days') : b;
    return `<div class="shop-tag ${cls}">${esc(text)}</div>`;
  }

  function card(e, i = 0) {
    const first = e.brItems?.[0];
    const badges = badgeOf.get(e.offerId);
    const last = entryLastSeen(e, now);
    const price = e.finalPrice < 0 ? 'Free' : e.regularPrice > e.finalPrice ? `<s>${e.regularPrice.toLocaleString()}</s>${vbucks(e.finalPrice)}` : vbucks(e.finalPrice);
    const wl = first ? `<button class="wl-btn ${wished.has(first.id) ? 'on' : ''}" data-wl="${esc(first.id)}" title="Wishlist">★</button>` : '';
    const img = entryImage(e);
    const grad = entryGradient(e);
    const count = allItems(e).length;
    const what = e.tracks?.[0]?.artist ? e.tracks[0].artist : count > 1 ? `${count} items` : '';
    const hoursLeft = (Date.parse(e.outDate) - Date.now()) / 36e5;
    const leaving = hoursLeft < 1 ? 'Leaves within the hour' : hoursLeft < 24 ? `Leaves in ${Math.round(hoursLeft)} h` : '';
    const seen = badges.includes('NEW') ? 'First time in the shop' : last === null ? '' : last === 1 ? 'Last seen yesterday' : `Last seen ${last} days ago`;
    const seenShort = badges.includes('NEW') ? 'New' : last === null ? '' : last === 1 ? 'Seen yesterday' : `Seen ${last}d ago`;
    const meta = leaving ? [what, leaving].filter(Boolean).join(' · ') : what ? [what, seenShort].filter(Boolean).join(' · ') : seen;
    const w = spanOf(e);
    return `<div class="fn-item w${w}" data-offer="${esc(e.offerId)}" style="--rc:${first ? rarityColor(first) : 'transparent'};--i:${i};--w:${w}">
      <a class="fn-item-wrap ${e.tracks ? 'contain' : ''}" ${grad ? `style="background-image:${grad}"` : ''}>
        ${img ? `<img class="img" loading="lazy" src="${esc(img)}" alt="">` : ''}
        <div class="shop-tags">${tag(badges)}${ownedEntry(e) ? '<div class="shop-tag owned">Owned</div>' : ''}</div>
        <div class="fn-item-bottom"><h3 class="fn-item-name" title="${esc(entryName(e))}">${esc(entryName(e))}</h3><div class="fn-item-price">${price}</div></div>
      </a>
      ${wl}
      <div class="fn-item-meta">${esc(meta)}</div>
    </div>`;
  }

  function openEntry(e) {
    const items = allItems(e);
    if (items.length === 1 && e.brItems?.length === 1) return showCosmetic(e.brItems[0], e);
    const first = e.brItems?.[0];
    const card = openModal(`
      <div class="modal-l"><img src="${esc(entryImage(e))}" alt="" ${entryGradient(e) ? `style="background:${entryGradient(e)}"` : ''}></div>
      <div class="modal-r"><div class="fn-detail"><div>
        <div class="fn-detail-name">${esc(entryName(e))}</div>
        <div class="fn-detail-type">${first ? rarityPill(first) : ''} ${e.bundle ? 'Bundle' : e.tracks ? 'Jam Track' : esc(e.layout?.name || '')}</div>
        <div class="fn-item-price">${e.finalPrice < 0 ? 'Free' : vbucks(e.finalPrice)}${e.regularPrice > e.finalPrice ? ` <s class="grey">${e.regularPrice.toLocaleString()}</s>` : ''}</div>
        <div><div class="fn-shop-text">Leaves the shop ${fmtShopDate(e.outDate)}</div></div>
        <div class="fn-detail-details"><table class="fn-detail-table">
          <tr><th>In shop since:</th><td>${fmtShopDate(e.inDate)}</td></tr>
          <tr><th>Giftable:</th><td>${e.giftable ? 'Yes' : 'No'}</td></tr>
          <tr><th>Refundable:</th><td>${e.refundable ? 'Yes' : 'No'}</td></tr>
          ${e.tracks?.[0] ? `<tr><th>Artist:</th><td>${esc(e.tracks[0].artist)}</td></tr><tr><th>Released:</th><td>${e.tracks[0].releaseYear}</td></tr><tr><th>BPM:</th><td>${e.tracks[0].bpm}</td></tr>` : ''}
        </table></div>
        ${items.length > 1 ? `<div style="margin-top:16px;font:16px fn,sans-serif">Includes ${items.length} items</div>
        <div class="bundle-items">${items.map(i => `<div class="item-icon" data-id="${esc(i.id)}"><div class="item-icon-img"><img src="${esc(i.images?.smallIcon || i.images?.icon || i.albumArt || i.images?.small || '')}" alt=""></div><div class="item-icon-name">${esc(i.name || i.title)}</div></div>`).join('')}</div>` : ''}
      </div></div></div>`);
    card.querySelectorAll('.bundle-items .item-icon').forEach(m => m.addEventListener('click', () => { const it = (e.brItems || []).find(i => i.id === m.dataset.id); if (it) showCosmetic(it, e); }));
  }

  root.querySelectorAll('.filter').forEach(ch => ch.addEventListener('click', () => {
    root.querySelectorAll('.filter').forEach(c => c.classList.remove('active')); ch.classList.add('active'); filter = ch.dataset.f; draw();
  }));
  root.querySelector('#q').addEventListener('input', (ev) => { q = ev.target.value.trim().toLowerCase(); draw(); });
  root.querySelector('#hide-owned')?.addEventListener('change', (ev) => {
    hideOwned = ev.target.checked; window.fc.store.set('shopHideOwned', hideOwned);
    const c = countsFor(); root.querySelectorAll('[data-c]').forEach(n => { n.textContent = c[n.dataset.c]; });
    draw();
  });
  draw();
  return () => { clearInterval(timer); if (waitCleanup) waitCleanup(); };
}

// Between the reset and the moment Epic serves the new shop: a skeleton that breathes, never yesterday's shop.
function renderWaiting(root, shop) {
  const since = Date.now();
  const sk = Array.from({ length: 18 }, (_, i) => `<i style="--i:${i};--w:${i % 7 === 0 ? 2 : 1}"></i>`).join('');
  root.innerHTML = `
    <div class="page-head"><h1>Item shop<div>New shop incoming</div></h1>
    <div class="shop-meta"><span class="shop-total big"><b id="cd" class="resetting">Resetting…</b></span></div></div>
    <div class="shop-wait">
      <div class="shop-wait-h"><div class="shop-wait-star"></div><div><b>The shop is rotating</b><span id="sw-sub">Epic is still putting the new shop up. Polaris checks every few seconds and switches over the moment it is live.</span></div></div>
      <div class="fn-items shop-skel">${sk}</div>
    </div>`;
  const sub = root.querySelector('#sw-sub');
  const timer = setInterval(() => {
    const s = Math.round((Date.now() - since) / 1000);
    if (sub && s >= 60) sub.textContent = `Epic is still putting the new shop up (${Math.floor(s / 60)} min). It usually takes a few minutes. Polaris switches over the moment it is live.`;
  }, 5000);
  let live = true;
  window.fc.onDataChanged?.((kinds) => { if (live && kinds.includes('shop') && root.querySelector('.shop-wait')) navigate('shop'); });
  return () => { live = false; clearInterval(timer); };
}