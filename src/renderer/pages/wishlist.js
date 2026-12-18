import { api, shopNow } from '../lib/api.js';
import { esc, toast, navigate, openModal, closeModal, setShare } from '../app.js';
import { wishlist } from '../lib/wishlist.js';
import { fmtDate, rarityColor } from '../lib/ui.js';
import { showCosmetic } from '../lib/detail.js';
import { matchWishlist } from '../lib/shop.js';
import { openShare } from '../lib/share.js';

export async function renderWishlist(root) {
  const items = await wishlist.all();
  let inShop = new Map();
  try { const r = await shopNow(); inShop = new Map(matchWishlist(r.data.entries, items.map(i => i.id)).map(h => [h.id, h.entry])); } catch {}
  if (items.length === 0) {
    root.innerHTML = `<div class="page-head"><h1>Wishlist<div>Nothing saved yet</div></h1></div>
      <p class="empty">${window.__web ? 'Star any cosmetic to keep it here. The Wishlist filter on the Shop tab shows which are in today, and the Windows app also notifies you the day one shows up.' : 'Star any cosmetic and you\'ll get a Windows notification the day it shows up in the item shop.'}</p><div class="center"><a class="button" href="#" id="go">Browse cosmetics</a></div>`;
    root.querySelector('#go').onclick = (e) => { e.preventDefault(); navigate('cosmetics'); };
    return;
  }
  const sorted = [...items].sort((a, b) => (inShop.has(b.id) - inShop.has(a.id)) || a.name.localeCompare(b.name));
  root.innerHTML = `<div class="page-head"><h1>Wishlist<div>${items.length} saved, ${inShop.size} in the shop right now</div></h1></div>
    <div class="inputs"><button class="button-grey" id="check">Check shop now</button>&nbsp;&nbsp;<button class="button-red" id="clear">Clear all</button></div>
    <div class="locker-items">${sorted.map(w => `<a class="item-icon" data-id="${esc(w.id)}" style="--rc:${rarityColor(w)}">
      ${inShop.has(w.id) ? '<div class="shop-tag">In the shop</div>' : ''}
      <div class="item-icon-img"><img loading="lazy" src="${esc(w.image)}" alt=""></div>
      <div class="item-icon-name">${esc(w.name)}</div>
      <button class="wl-btn on" data-rm="${esc(w.id)}" title="Remove">★</button>
      <div class="item-icon-sub">${inShop.has(w.id) ? `${inShop.get(w.id).finalPrice.toLocaleString()} V-Bucks` : `Added ${fmtDate(w.addedAt)}`}</div></a>`).join('')}</div>`;
  root.querySelectorAll('.item-icon').forEach(c => c.addEventListener('click', () => showCosmetic({ id: c.dataset.id, name: items.find(i => i.id === c.dataset.id)?.name, images: {} }, inShop.get(c.dataset.id) || null)));
  root.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', async (e) => { e.stopPropagation(); e.preventDefault(); await wishlist.remove(b.dataset.rm); renderWishlist(root); }));
  setShare(async () => {
    const who = (await window.fc.epic.state().catch(() => null))?.account?.displayName;
    const vi = (w) => ({ img: w.image, name: w.name, rc: rarityColor(w), tag: inShop.has(w.id) ? 'In the shop' : '' });
    const today = sorted.filter(w => inShop.has(w.id));
    openShare({ title: 'Share your wishlist', who: who || '', choices: [
      { key: 'w', group: 'Wishlist', label: 'My whole wishlist', hint: items.length + ' cosmetics you are waiting for', build: () => ({ kind: 'list', file: 'wishlist', kicker: 'Wishlist', title: who ? who + "'s wishlist" : 'My wishlist', subtitle: inShop.size ? inShop.size + ' of these are in the item shop today.' : 'Waiting for these to come back to the item shop.', stats: [{ v: items.length, k: 'items wanted' }, { v: inShop.size, k: 'in the shop today' }], sections: [{ title: '', items: sorted.map(vi) }], footer: who ? 'by ' + who : '' }) },
      today.length ? { key: 'today', group: 'Wishlist', label: 'In the shop today', hint: today.length + ' of them you can buy right now', build: () => ({ kind: 'list', file: 'wishlist-today', kicker: 'Wishlist', title: 'On my wishlist and in the shop', subtitle: 'Today only, maybe. The shop resets every day.', stats: [{ v: today.length, k: 'in the shop today' }, { v: items.length, k: 'on the wishlist' }], sections: [{ title: '', items: today.map(w => ({ ...vi(w), tag: '' })) }], footer: who ? 'by ' + who : '' }) } : null,
    ] });
  });
  root.querySelector('#check').onclick = async (e) => { e.target.disabled = true; try { await window.fc.checkWishlist(); } catch { /* offline: the page still re-renders from cache */ } await renderWishlist(root); const n = (root.querySelector('.page-head div')?.textContent.match(/(\d+) in the shop/) || [])[1]; toast(+n ? `${n} wishlisted item${n === '1' ? '' : 's'} in the shop today` : 'None of your wishlist is in the shop today'); };
  root.querySelector('#clear').onclick = () => {
    openModal(`<div class="modal-r confirm"><div class="fn-detail-name">Clear your wishlist?</div><p class="fn-detail-desc">All ${items.length} saved item${items.length === 1 ? '' : 's'} will be removed. This cannot be undone.</p><div class="acts"><button class="button-red" id="cf-yes">Remove all</button><button class="button-grey" id="cf-no">Keep them</button></div></div>`);
    document.getElementById('cf-no').onclick = closeModal;
    document.getElementById('cf-yes').onclick = async () => { closeModal(); for (const i of items) await wishlist.remove(i.id); renderWishlist(root); toast('Wishlist cleared'); };
  };
}
