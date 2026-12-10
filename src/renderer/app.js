import { renderShop } from './pages/shop.js';
import { renderCosmetics } from './pages/cosmetics.js';
import { renderStats } from './pages/stats.js';
import { renderMap } from './pages/map.js';
import { renderWishlist } from './pages/wishlist.js';
import { renderSettings } from './pages/settings.js';
import { renderSprites } from './pages/sprites.js';
import { renderInfinite } from './pages/infinite.js';
import { renderUpdates } from './pages/updates.js';
import { wishlist } from './lib/wishlist.js';

// Six tabs. Stats lives behind Settings, the wishlist behind the star; "news" is kept as an alias for old notifications.
const pages = { shop: renderShop, cosmetics: renderCosmetics, map: renderMap, sprites: renderSprites, infinite: renderInfinite, updates: renderUpdates, wishlist: renderWishlist, stats: renderStats, settings: renderSettings };
const ALIAS = { news: 'shop' };
export const scroller = document.getElementById('content');
const page = document.getElementById('page');
let current = null;
let cleanup = null;

export async function navigate(name) {
  name = ALIAS[name] || name;
  if (!pages[name]) name = 'shop';
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  current = name;
  document.querySelectorAll('.nav').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  moveNavIndicator();
  page.innerHTML = '<div class="loading"><i></i><i></i><i></i><i></i></div>';
  page.style.animation = 'none'; void page.offsetWidth; page.style.animation = '';
  scroller.scrollTop = 0;
  try {
    const result = await pages[name](page);
    if (typeof result === 'function') cleanup = result;
  } catch (e) {
    const offline = /fetch failed|HTTP 5\d\d|ENOTFOUND|ECONN|timed? ?out|network/i.test(e.message);
    page.innerHTML = `<div class="error"><b>${offline ? 'Can’t reach fortnite-api.com right now' : 'This page could not load'}</b><br>${offline ? 'Check your connection, or try again in a minute.' : esc(e.message)}<br><br><button class="button" id="retry">Try again</button></div>`;
    page.querySelector('#retry').onclick = () => navigate(name);
    console.error(e);
  }
}

document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.page)));

const navInd = document.getElementById('nav-ind');
function moveNavIndicator() {
  const a = document.querySelector('.header-menu .nav-item.active');
  if (!a) { navInd.style.opacity = 0; return; }
  navInd.style.opacity = 1; navInd.style.width = a.offsetWidth + 'px'; navInd.style.transform = 'translateX(' + a.offsetLeft + 'px)';
}
window.addEventListener('resize', moveNavIndicator);

document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('loaded'); }, true);
// A broken image retries once (CDN hiccups are common), then shows a placeholder instead of a blank hole.
document.addEventListener('error', (e) => {
  const img = e.target; if (img.tagName !== 'IMG' || !img.getAttribute('src')) return;
  const n = +(img.dataset.retry || 0);
  if (n < 1 && /^https?:/.test(img.src)) { img.dataset.retry = n + 1; const src = img.src; setTimeout(() => { img.src = src.split('#')[0] + '#r' + Date.now(); }, 1500 + Math.random() * 1500); return; }
  img.classList.add('loaded', 'img-broken'); img.alt = ''; img.title = img.title || 'Image unavailable';
}, true);
new MutationObserver(() => { document.querySelectorAll('img[loading="lazy"]:not(.loaded)').forEach(i => { if (i.complete && i.naturalWidth) i.classList.add('loaded'); }); }).observe(page, { childList: true, subtree: true });

page.addEventListener('click', (e) => { const b = e.target.closest('.wl-btn'); if (b) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } });
window.fc.onNav(navigate);
window.fc.onRotation(() => {
  // the shop page reloads itself (new cards animate in); elsewhere, offer the jump
  if (current === 'shop') { navigate('shop'); toast('New item shop'); }
  else toast('The item shop has reset', { label: 'Open shop', onClick: () => navigate('shop') });
});

// background refresh found something new
const PAGE_FOR = { shop: ['shop', 'wishlist'], new: ['cosmetics'], build: ['cosmetics'], map: ['map'], sprites: ['sprites'], infinite: ['infinite'], updates: ['updates'] };
const LABEL = { shop: 'The item shop changed', new: 'New cosmetics were added', build: 'New Fortnite build detected', map: 'Map, sprites and Infinite data refreshed from your game files', sprites: 'Sprites data refreshed from your game files', infinite: 'Infinite data refreshed from your game files', updates: 'Updates refreshed from your game files' };
const PAGE_OF = { shop: 'shop', new: 'cosmetics', build: 'cosmetics', map: 'map', sprites: 'sprites', infinite: 'infinite', updates: 'updates' };
window.fc.onDataChanged((kinds0) => {
  const kinds = kinds0.filter(k => LABEL[k]); if (!kinds.length) return;
  const k = kinds.find(x => PAGE_FOR[x]?.includes(current)) || kinds[0];
  const onPage = PAGE_FOR[k]?.includes(current);
  toast(LABEL[k] || 'Data updated', { label: onPage ? 'Reload' : 'Open', onClick: () => navigate(onPage ? current : PAGE_OF[k]) });
});

// a newer Polaris was released
const updateBar = document.getElementById('update-bar');
async function showRelease(r) {
  if (!r?.newer || (await window.fc.store.get('releaseDismissed', '')) === r.version) { updateBar.classList.add('hidden'); document.body.classList.remove('has-update'); return; }
  updateBar.innerHTML = `<span>Polaris ${esc(r.version)} is out. You have ${esc(r.current)}.</span><button class="button" id="ub-dl">Download</button><button class="button-grey" id="ub-notes">What’s new</button><button class="ub-x" title="Not now">✕</button>`;
  updateBar.querySelector('#ub-dl').onclick = () => window.fc.open(r.download);
  updateBar.querySelector('#ub-notes').onclick = () => window.fc.open(r.page);
  updateBar.querySelector('.ub-x').onclick = async () => { await window.fc.store.set('releaseDismissed', r.version); updateBar.classList.add('hidden'); document.body.classList.remove('has-update'); };
  updateBar.classList.remove('hidden'); document.body.classList.add('has-update');
}
window.fc.release.latest().then(showRelease).catch(() => {});
window.fc.release.onLatest(showRelease);

// modal
const modal = document.getElementById('modal'), modalCard = document.getElementById('modal-card');
export function openModal(html) {
  modalCard.innerHTML = `<button class="modal-close" title="Close">✕</button>${html}`;
  modal.classList.remove('hidden');
  modalCard.querySelector('.modal-close').onclick = closeModal;
  modal.scrollTop = 0;
  return modalCard;
}
export function closeModal() { modal.classList.add('hidden'); modalCard.innerHTML = ''; }
modal.addEventListener('click', (e) => { if (e.target === modal || e.target === modalCard) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

// toast
let toastTimer = null;
export function toast(msg, action) {
  const t = document.getElementById('toast');
  t.innerHTML = esc(msg) + (action ? `<button>${esc(action.label)}</button>` : '');
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('show'); action.onClick(); };
  t.classList.toggle('action', !!action);
  t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), action ? 9000 : 2200);
}

export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="http"]');
  if (a) { e.preventDefault(); window.fc.open(a.href); }
});

wishlist.onChange(updateWishlistCount);
async function updateWishlistCount() { const n = (await wishlist.all()).length; document.getElementById('wl-count').textContent = n ? String(n) : ''; moveNavIndicator(); }
updateWishlistCount();

navigate('shop');

// first run: a short tour, once
(async () => {
  if (await window.fc.store.get('welcomed', false)) return;
  const v = await window.fc.version().catch(() => '');
  const card = openModal(`<div class="welcome">
    <div class="welcome-head"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5 14.2 9.8 22.5 12l-8.3 2.2L12 22.5 9.8 14.2 1.5 12l8.3-2.2z"/></svg><div><h1>Welcome to Polaris</h1><div class="sub">Version ${esc(v)}. Everything here is read from Fortnite's own files and fortnite-api.com, and everything you track stays on this PC.</div></div></div>
    <div class="welcome-grid">
      <button class="welcome-tile" data-go="shop"><b>Shop</b><span>Today's shop. Star anything to get an alert when it returns.</span></button>
      <button class="welcome-tile" data-go="map"><b>Map</b><span>Every chest, NPC and vehicle. Scroll to zoom.</span></button>
      <button class="welcome-tile" data-go="sprites"><b>Sprites</b><span>Every sprite and variant. Tick what you own.</span></button>
      <button class="welcome-tile" data-go="infinite"><b>Infinite</b><span>What each Infinite level brings, and the real odds.</span></button>
      <button class="welcome-tile" data-go="updates"><b>Updates</b><span>Every patch and hotfix, down to the numbers.</span></button>
    </div>
    <div class="welcome-foot"><span>★ is your wishlist, ⚙ settings and player stats. Polaris stays in the tray so alerts work.</span><button class="button" id="welcome-ok">Let's go</button></div>
  </div>`);
  const finish = (page) => { window.fc.store.set('welcomed', true); closeModal(); if (page) navigate(page); };
  card.querySelector('#welcome-ok').onclick = () => finish();
  card.querySelectorAll('[data-go]').forEach(b => b.onclick = () => finish(b.dataset.go));
})();
