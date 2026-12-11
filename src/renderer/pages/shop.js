import { api } from '../lib/api.js';
import { esc, toast, openModal } from '../app.js';
import { groupShop, entryImage, entryName, entryBadges, entryLastSeen, nextRotation, fmtCountdown, shopSummary, allItems, matchWishlist } from '../lib/shop.js';
import { entryGradient, vbucks, vb, setVbuckIcon, bindWishlistButtons, fmtShopDate, remaining, rarityPill, rarityColor } from '../lib/ui.js';
import { wishlist } from '../lib/wishlist.js';
import { lockerIds, ownsId } from '../lib/locker.js';
import { showCosmetic } from '../lib/detail.js';

export async function renderShop(root) {
  const [res, locker] = await Promise.all([api.shop(), lockerIds()]);
  const shop = res.data;
  const ownedEntry = (e) => (e.brItems || []).length > 0 && (e.brItems || []).every(i => ownsId(locker, i.id));
  setVbuckIcon(shop.vbuckIcon);
  const entries = shop.entries;
  const now = new Date();
  const summary = shopSummary(entries, now);
  const wished = new Set(await wishlist.ids());
  const itemIndex = new Map();
  for (const e of entries) for (const it of e.brItems || []) itemIndex.set(it.id, it);
  const badgeOf = new Map(entries.map(e => [e.offerId, entryBadges(e, now)]));
  const counts = {
    all: entries.length,
    new: entries.filter(e => badgeOf.get(e.offerId).includes('NEW')).length,
    wl: matchWishlist(entries, [...wished]).length,
    back: entries.filter(e => badgeOf.get(e.offerId).some(b => b.startsWith('BACK'))).length,
    last: entries.filter(e => badgeOf.get(e.offerId).includes('LAST DAY')).length,
  };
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
      <button class="filter active" data-f="all">All <span class="filter-count">${counts.all}</span></button>
      <button class="filter" data-f="new">New <span class="filter-count">${counts.new}</span></button>
      <button class="filter" data-f="wl">Wishlist <span class="filter-count">${counts.wl}</span></button>
      <button class="filter" data-f="back">Back after a long wait <span class="filter-count">${counts.back}</span></button>
      <button class="filter" data-f="last">Leaving today <span class="filter-count">${counts.last}</span></button>
      <button class="filter" data-f="outfit">Outfits</button>
      <button class="filter" data-f="emote">Emotes</button>
      <button class="filter" data-f="bundle">Bundles</button>
      <button class="filter" data-f="tracks">Jam tracks</button>
    </div>
    <div class="inputs"><div class="search-wrap"><input class="input" id="q" placeholder="Search today's shop"></div></div>
    <div id="sections"></div>`;

  const cd = root.querySelector('#cd');
  const tick = () => {
    const left = nextRotation() - Date.now();
    if (left > 0) { cd.textContent = fmtCountdown(left); cd.classList.toggle('soon', left < 60 * 1000); cd.classList.remove('resetting'); }
    else { cd.textContent = 'Resetting…'; cd.classList.add('resetting'); } // main is polling the API and reloads this page when the new shop lands
  };
  tick(); const timer = setInterval(tick, 1000);

  const matches = (e) => {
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

  function draw() {
    const groups = groupShop(entries.filter(matches));
    const box = root.querySelector('#sections');
    if (groups.length === 0) { box.innerHTML = '<div class="empty">Nothing matches.</div>'; return; }
    let idx = 0;
    box.innerHTML = groups.map(g => `<div class="shop-section"><h2>${esc(g.name)} <span class="count">${g.entries.length}</span></h2><div class="fn-items">${g.entries.map(e => card(e, idx++)).join('')}</div></div>`).join('');
    box.querySelectorAll('.fn-item-wrap').forEach(c => c.addEventListener('click', () => openEntry(entries.find(e => e.offerId === c.closest('.fn-item').dataset.offer))));
    bindWishlistButtons(box, itemIndex, (item, added) => { if (added) wished.add(item.id); else wished.delete(item.id); toast(added ? `Added ${item.name}` : `Removed ${item.name}`); });
  }

  function spanOf(e) { const m = /^Size_(\d)_x_1$/.exec(e.tileSize || ''); return m ? Math.min(Number(m[1]), 4) : 1; }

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
    return `<div class="fn-item" data-offer="${esc(e.offerId)}" style="--rc:${first ? rarityColor(first) : 'transparent'};--i:${i}">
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
  draw();
  return () => clearInterval(timer);
}
