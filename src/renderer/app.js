import { initInbox } from './lib/inbox.js';
import { initFestive } from './lib/festive.js';
import { forgetCosmetics } from './lib/api.js';
import { llamaScreen, looksOffline, watchConnection } from './lib/llama.js';
import { ghost } from './lib/ghost.js';
import { initTips } from './lib/tip.js';
import { initHScroll } from './lib/hscroll.js';
import { renderShop } from './pages/shop.js';
import { renderCosmetics } from './pages/cosmetics.js';
import { renderStats } from './pages/stats.js';
import { renderMap } from './pages/map.js';
import { renderWishlist } from './pages/wishlist.js';
import { renderSettings } from './pages/settings.js';
import { renderSprites } from './pages/sprites.js';
import { renderInfinite } from './pages/infinite.js';
import { renderUpdates } from './pages/updates.js';
import { renderPasses } from './pages/passes.js';
import { renderAccount, play } from './pages/account.js';
import { renderWrapped, wrappedYear } from './pages/wrapped.js';
import { renderWinterfest, winterfestSeason } from './pages/winterfest.js';
import { renderPatchnotes } from './pages/patchnotes.js';
import { renderGiveaway } from './pages/giveaway.js';
import { renderMatches } from './pages/matches.js';
import { renderPlayers } from './pages/players.js';
import { markdown } from './lib/markdown.js';
import { wishlist } from './lib/wishlist.js';
import { initAssistant, toggleAssistant } from './lib/assistant.js';
window.fc?.bootMark?.('all page code loaded');
// ---- launch (index.html): the app is on screen from the first frame with the shop's ghost in place, the header star
// draws itself in, and a thin line under the header follows the real steps, then fades once the first page is drawn
// (or after 8 seconds, if that page is slow: its ghost keeps showing that it's on the way)
const bootLine = document.getElementById('boot-line');
const bootStage = (p) => { bootLine?.style.setProperty('--p', p); };
const bootGiveUp = bootLine && setTimeout(() => finishBoot(), 8000);
function finishBoot() {
  if (!bootLine || bootLine.dataset.done) return;
  bootLine.dataset.done = '1'; clearTimeout(bootGiveUp);
  bootLine.classList.add('done'); window.fc.bootDone?.();
  // the star's intro finishes before the launch styles go
  setTimeout(() => { document.body.classList.remove('booting'); bootLine.remove(); }, Math.max(700, 1200 - performance.now()));
}
bootStage(0.4);

// Six tabs. Stats lives behind Settings, the wishlist behind the star; "news" is kept as an alias for old notifications.
const pages = { shop: renderShop, cosmetics: renderCosmetics, passes: renderPasses, map: renderMap, sprites: renderSprites, infinite: renderInfinite, updates: renderUpdates, account: renderAccount, wishlist: renderWishlist, stats: renderStats, settings: renderSettings, wrapped: renderWrapped, winterfest: renderWinterfest, patchnotes: renderPatchnotes, giveaway: renderGiveaway, matches: renderMatches, players: renderPlayers };
const ALIAS = { news: 'shop' };
export const scroller = document.getElementById('content');
const page = document.getElementById('page');
let current = null;
let cleanup = null;

// the Share button in the header: each page registers what it shares, using its current filters
let shareFn = null;
const shareBtn = document.getElementById('share-btn');
export function setShare(fn) { shareFn = typeof fn === 'function' ? fn : null; shareBtn.classList.toggle('hidden', !shareFn); }
shareBtn.onclick = () => { if (shareFn) shareFn(); };

let booted = false;
export async function navigate(name) {
  name = ALIAS[name] || name;
  if (!pages[name]) name = 'shop';
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  setShare(null);
  current = name;
  document.querySelectorAll('.nav').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  moveNavIndicator();
  // each visit renders into its own container, so a page that finishes loading after you have moved on draws nowhere
  const root = document.createElement("div"); root.className = "page-root";
  root.innerHTML = ghost(name);
  // the first page takes over from the ghost index.html already shows, without fading it in again
  if (!booted) root.firstElementChild.classList.add('instant');
  page.replaceChildren(root);
  if (booted) { page.style.animation = 'none'; void page.offsetWidth; page.style.animation = ''; }
  scroller.scrollTop = 0;
  if (!booted) bootStage(0.7);
  try {
    const result = await pages[name](root);
    if (!booted) { booted = true; window.fc.bootMark?.('first page drawn: ' + name); finishBoot(); }
    if (typeof result === 'function') { if (root.isConnected) cleanup = result; else try { result(); } catch {} }
  } catch (e) {
    if (!root.isConnected) return;
    console.error(e);
    if (!booted) { booted = true; finishBoot(); }
    if (looksOffline(e)) { llamaScreen(root, 'offline', { actions: [['Try again', () => navigate(name), true]] }); return; }
    // the server answered but not with the page: a busy or broken upstream, not this PC
    // fortnite-api's own words when it restarts ("the api is currently booting up") count too, as does any 5xx or 429 status
    const upstream = /HTTP 5\d\d|HTTP 429|booting up|unavailable|maintenance/i.test(e.message) || e.status >= 500 || e.status === 429;
    llamaScreen(root, 'error', { title: upstream ? 'Fortnite’s data is taking a break' : 'This page didn’t load', text: upstream ? 'The service Polaris reads this from isn’t answering right now. It’s usually back within a few minutes.' : `Something went wrong: ${String(e.message || e).slice(0, 160)}. Try again; if it keeps happening, it usually clears up in a minute.`, actions: [['Try again', () => navigate(name), true], ...(name !== 'shop' ? [['Open the shop', () => navigate('shop')]] : [])] });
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
document.fonts?.ready.then(moveNavIndicator); // tab widths change once the font has loaded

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
initTips();
initFestive().catch(() => {});
initHScroll();
// a notification can point inside a page: 'updates#recap' opens Updates and plays the recap
// 'inbox' opens the notification list over whatever page is showing
export function go(p) { const [n, arg] = String(p || '').split('#'); if (n === 'inbox') { inbox.open(); return; } window.__navArg = arg || null; navigate(n); }
const inbox = initInbox({ go });
window.fc.onNav(go);
// Polaris was started by clicking a notification: open what it was about
window.fc.navPending?.().then((p) => { if (p) go(p); }).catch(() => {});
window.fc.onRotation(() => {
  // the shop page reloads itself (new cards animate in); elsewhere, offer the jump
  if (current === 'shop') { navigate('shop'); toast('New item shop'); }
  else toast('The item shop has reset', { label: 'Open shop', onClick: () => navigate('shop') });
});

// background refresh found something new
const PAGE_FOR = { epic: ['sprites', 'cosmetics', 'settings'], shop: ['shop', 'wishlist'], new: ['cosmetics'], build: ['cosmetics'], map: ['map'], sprites: ['sprites'], infinite: ['infinite'], updates: ['updates'] };
const LABEL = { epic: 'Synced with your Epic account', shop: 'The item shop changed', new: 'New cosmetics were added', build: 'New Fortnite build detected', map: 'Map, sprites and Infinite data refreshed from your game files', sprites: 'Sprites data refreshed from your game files', infinite: 'Infinite data refreshed from your game files', updates: 'Updates refreshed from your game files' };
const PAGE_OF = { epic: 'sprites', shop: 'shop', new: 'cosmetics', build: 'cosmetics', map: 'map', sprites: 'sprites', infinite: 'infinite', updates: 'updates' };
window.fc.onDataChanged((kinds0) => {
  if (kinds0.includes('new') || kinds0.includes('build')) forgetCosmetics(); // new items landed: the next look fetches the full list again
  const kinds = kinds0.filter(k => LABEL[k]); if (!kinds.length) return;
  const k = kinds.find(x => PAGE_FOR[x]?.includes(current)) || kinds[0];
  const onPage = PAGE_FOR[k]?.includes(current);
  toast(LABEL[k] || 'Data updated', { label: onPage ? 'Reload' : 'Open', onClick: () => navigate(onPage ? current : PAGE_OF[k]) });
});


// a newer Polaris: the arrow in the header lights up (blue = available, green = downloaded), the popover does the rest
const updBtn = document.getElementById('upd-btn'), updPop = document.getElementById('upd-pop');
let rel = null;
const fmtMB = (b) => (b / 1048576).toFixed(0) + ' MB';
export function paintRelease(s) {
  rel = s;
  const l = s?.latest, d = s?.download;
  const show = !!(l && l.newer);
  updBtn.classList.toggle('hidden', !show);
  if (!show) { updPop.classList.add('hidden'); return; }
  const ready = d && d.done, busy = d && d.active && !d.done;
  updBtn.classList.toggle('ready', !!ready); updBtn.classList.toggle('busy', !!busy);
  updBtn.style.setProperty('--p', busy ? `${d.pct}%` : '0%');
  updBtn.title = ready ? `Polaris ${l.version} is ready to install` : busy ? `Downloading Polaris ${l.version}: ${d.pct}%` : `Polaris ${l.version} is out`;
  if (!updPop.classList.contains('hidden')) renderPop();
}
// the update popover: what the new version is, how big it is and what's in it, before anything installs
function renderPop() {
  const l = rel.latest, d = rel.download;
  const ready = d && d.done, busy = d && d.active && !d.done, failed = d && d.error;
  const when = l.published ? new Date(l.published).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  const size = l.size ? fmtMB(l.size) : '';
  updPop.innerHTML = `<div class="up-h"><span class="up-badge">Update</span><b>Polaris ${esc(l.version)}</b><span>${[when, size, 'you have ' + esc(l.current)].filter(Boolean).join(' · ')}</span></div>
    <div class="up-notes">${markdown(l.notes, { h: 4 }) || '<p>No notes for this version.</p>'}</div>
    <div class="up-s">${ready ? 'Downloaded and checked. Polaris closes, updates and reopens in under a minute, and keeps everything you track.' : busy ? `Downloading in the background: ${d.pct}% of ${fmtMB(d.total)}.` : failed ? 'The download stopped. Update now starts it again.' : `A ${size} download from polaris.fm. Polaris closes, updates and reopens on its own, and keeps everything you track.`}</div>
    ${busy ? `<div class="up-bar"><i style="width:${d.pct}%"></i></div>` : ''}
    <div class="up-acts"><button class="button-grey" id="up-all">All patch notes</button><button class="button up-go" id="up-go">Update now${ready || !size ? '' : ' · ' + size}</button></div>`;
  updPop.querySelector('#up-all').onclick = (e) => { e.stopPropagation(); updPop.classList.add('hidden'); navigate('patchnotes'); };
  updPop.querySelector('#up-go').onclick = async (e) => {
    e.currentTarget.disabled = true; updPop.classList.add('hidden');
    try { await window.fc.release.update(); } catch { toast('Could not start the update. Try again.'); }
  };
}
updBtn.onclick = (e) => { e.stopPropagation(); if (!rel?.latest?.newer) return; const open = updPop.classList.toggle('hidden'); if (!open) renderPop(); };
document.addEventListener('click', (e) => { if (!updPop.contains(e.target)) updPop.classList.add('hidden'); });
window.fc.release.state().then(paintRelease).catch(() => {});
initAssistant(() => current);
document.getElementById('ask-btn').onclick = toggleAssistant;
// Ask appears once its server answers, and is checked again every half hour until it does
const askCheck = () => window.fc.ai?.status?.().then((s) => { if (s?.ok) { document.getElementById('ask-btn').classList.remove('hidden'); clearInterval(askTimer); } }).catch(() => {});
const askTimer = setInterval(askCheck, 30 * 60 * 1000); askCheck();
window.fc.release.onState(paintRelease);

// Wrapped: a snowflake in the header from December 1st to the end of January. The first time each year it drops a
// small bubble that says what it is; opening Wrapped (or closing the bubble) puts it away for the year.
const wrBtn = document.getElementById('wr-btn'), wrPop = document.getElementById('wr-pop');
const wrSeason = (d = new Date()) => d.getMonth() === 11 || d.getMonth() === 0;
async function paintWrapped() {
  const on = wrSeason() || current === 'wrapped';
  wrBtn.classList.toggle('hidden', !on);
  if (!on) { wrPop.classList.add('hidden'); return; }
  const y = wrappedYear();
  const seen = String(await window.fc.store.get('wrappedSeen', '')) === String(y);
  wrBtn.classList.toggle('new', !seen);
  if (seen || current === 'wrapped') { wrPop.classList.add('hidden'); return; }
  const st = await window.fc.epic.state().catch(() => null);
  wrPop.innerHTML = `<button class="wr-pop-x" title="Close" aria-label="Close">✕</button><b>Your ${y} Fortnite Wrapped is ready</b><span>${st?.connected ? 'Your hours, wins, kills and top seasons this year, from your Epic account.' : 'Connect your Epic account to see your hours, wins, kills and top seasons this year.'} ${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} the snowflake to open it.</span>`;
  wrPop.classList.remove('hidden');
  const r = wrBtn.getBoundingClientRect(); wrPop.style.left = Math.max(8, Math.min(window.innerWidth - 308, r.left + r.width / 2 - 150)) + 'px'; wrPop.style.setProperty('--tip', (r.left + r.width / 2 - parseFloat(wrPop.style.left)) + 'px');
  wrPop.querySelector('.wr-pop-x').onclick = (e) => { e.stopPropagation(); wrPop.classList.add('hidden'); window.fc.store.set('wrappedSeen', String(y)); wrBtn.classList.remove('new'); };
}
// the snowflake opens Wrapped and plays the story straight away
const openWrapped = () => { wrPop.classList.add('hidden'); window.__wrPlay = true; navigate('wrapped'); };
wrBtn.onclick = (e) => { e.stopPropagation(); openWrapped(); };
wrPop.onclick = openWrapped;
document.addEventListener('wrapped:seen', () => { wrBtn.classList.remove('new'); wrPop.classList.add('hidden'); });
setTimeout(paintWrapped, 1200);
// the Winterfest tab, from December 1st to January 15th
document.querySelectorAll('.wf-nav').forEach((b) => b.classList.toggle('hidden', !winterfestSeason()));
moveNavIndicator();

// the gift in the top bar: there while a giveaway runs, with a dot until this account has entered
async function paintGiveaway() {
  try {
    const { giveaway: g, mine } = await window.fc.giveaway.get();
    const live = !!g && ['open', 'closed', 'drawn'].includes(g.status);
    document.getElementById('gw-btn')?.classList.toggle('hidden', !live);
    document.getElementById('gw-btn')?.classList.toggle('new', live && g.status === 'open' && !mine);
    document.querySelectorAll('.gw-nav').forEach((b) => b.classList.toggle('hidden', !live));
  } catch { /* no giveaway shown */ }
}
paintGiveaway(); setInterval(() => { if (!document.hidden) paintGiveaway(); }, 30 * 60 * 1000);
document.addEventListener('giveaway:changed', paintGiveaway);

// The game-data notice: when Fortnite on this PC is newer than the map, sprites and Infinite data Polaris has and the
// game is open, offer to update now. It works with Fortnite open (lowest priority, 2 threads); it's best from the
// lobby, not mid-match, and Polaris does it on its own once you're out of a match (when replays show it) or the game
// closes. While the read runs, the same bar shows how far along it is.
if (!window.__web && window.fc.datamine) {
  const bar = document.createElement('div'); bar.id = 'data-note'; bar.className = 'data-note hidden'; document.body.appendChild(bar);
  let dismissed = false;
  const cl = (b) => (String(b || '').match(/CL-(\d+)/) || [])[1] || '';
  const paintNote = async () => {
    try {
      const [st, open] = await Promise.all([window.fc.datamine.status(), window.fc.game.running().catch(() => false)]);
      // behind = the game files are newer than what Polaris has: what it read from them, or else what it shipped with
      const behind = !!(st.game && st.exporter && st.installed?.cl && cl(st.mined?.build || st.bundledBuild) !== st.installed.cl);
      if (st.running) {
        bar.innerHTML = `<span class="dn-dot busy"></span><span>Updating the map, sprites and Infinite from your Fortnite files… ${Math.round(st.running.pct || 0)}%${st.running.gentle ? ' <small>(lowest priority while Fortnite is open)</small>' : ''}</span>`;
        bar.classList.remove('hidden', 'warn'); return;
      }
      if (behind && open && !dismissed) {
        bar.innerHTML = `<span class="dn-dot"></span><span><b>Polaris’s map, sprites and Infinite are behind your game</b> (v${esc(st.installed.version)}). ${st.inMatch ? 'It updates on its own once your match ends.' : 'You can update now with Fortnite open: it reads at the lowest priority. Best from the lobby, not mid-match.'}</span><button class="dn-go">Update now</button><button class="dn-x" title="Hide">✕</button>`;
        bar.classList.remove('hidden'); bar.classList.add('warn');
        bar.querySelector('.dn-x').onclick = () => { dismissed = true; bar.classList.add('hidden'); };
        bar.querySelector('.dn-go').onclick = async () => { try { await window.fc.datamine.start({ reason: 'manual' }); paintNote(); } catch (e) { toast('Could not start: ' + String(e.message || e).replace(/^.*Error: /, '')); } };
        return;
      }
      bar.classList.add('hidden');
    } catch { bar.classList.add('hidden'); }
  };
  paintNote(); setInterval(() => { if (!document.hidden) paintNote(); }, 20 * 1000);
  window.fc.datamine.onProgress?.(() => paintNote());
}

// header: who is signed in, and Play
const accBtn = document.getElementById('acc-btn'), playBtn = document.getElementById('play-btn');
function paintAccount(st) {
  const n = st?.connected ? (st.account?.displayName || 'Account') : '';
  accBtn.classList.toggle('on', !!n);
  accBtn.innerHTML = n ? `<i>${esc(n.slice(0, 1).toUpperCase())}</i><span>${esc(n)}</span>` : '<i>?</i><span>Sign in</span>';
  accBtn.title = n ? `${n}: quests, sets and career` : 'Connect your Epic account';
}
window.fc.epic.state().then(paintAccount).catch(() => {});
window.fc.epic.onState(paintAccount);
playBtn.onclick = play;
async function paintPlay() { try { const r = await window.fc.game.running(); playBtn.classList.toggle('ingame', r); document.documentElement.classList.toggle('game-on', r); playBtn.querySelector('span').textContent = r ? 'In game' : 'Play'; playBtn.disabled = r; } catch { /* keep */ } }
paintPlay(); setInterval(() => { if (!document.hidden) paintPlay(); }, 20000);

// modal
const modal = document.getElementById('modal'), modalCard = document.getElementById('modal-card');
export function openModal(html) {
  modalCard.innerHTML = `<button class="modal-close" title="Close">✕</button>${html}`;
  modal.classList.remove('hidden');
  modalCard.querySelector('.modal-close').onclick = closeModal;
  modal.scrollTop = 0;
  return modalCard;
}
export function closeModal() { modal.classList.add('hidden'); modalCard.innerHTML = ''; if (window.__web && /^#i\//.test(location.hash)) { history.replaceState(null, '', location.pathname + location.search + (window.__hashBeforeItem || '')); window.__hashBeforeItem = ''; } }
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

// a share link opens on the website as #l/<id> (a locker, shown in Cosmetics) or #sp/<id> (sprites); polaris.fm/l/<id>
// sends people here (lib/links.js)
// an item link (polaris.fm/i/<id> -> #i/<id>) opens the shop with that item's popout on top
const itemLinked = () => {
  const m = /^#i\/([A-Za-z0-9_\-.%]{2,120})$/.exec(location.hash); if (!m) return false;
  let id = ''; try { id = decodeURIComponent(m[1]).toLowerCase(); } catch { return false; }
  navigate('shop');
  Promise.all([import('./lib/api.js'), import('./lib/detail.js')]).then(async ([{ loadCosmetics }, { showCosmetic }]) => {
    const it = (await loadCosmetics()).find((c) => String(c.id).toLowerCase() === id);
    if (it) showCosmetic(it); else toast('That item isn’t in Fortnite’s cosmetics list.');
  }).catch(() => {});
  return true;
};
const linked = () => { const m = /^#(l|sp)\/([A-Za-z0-9]{8})$/.exec(location.hash); if (!m) return false; closeModal(); const page = m[1] === 'l' ? 'cosmetics' : 'sprites'; window.__viewLink = { page, id: m[2] }; navigate(page); return true; };
if (!linked() && !itemLinked()) navigate('shop');
window.addEventListener('hashchange', () => { linked() || itemLinked(); });
watchConnection(() => { if (page.querySelector('.ll-offline')) navigate(current); });

// first run: a short tour, once
(async () => {
  if (await window.fc.store.get('welcomed', false)) return;
  const v = await window.fc.version().catch(() => '');
  const card = openModal(`<div class="welcome">
    <div class="welcome-head"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5 14.2 9.8 22.5 12l-8.3 2.2L12 22.5 9.8 14.2 1.5 12l8.3-2.2z"/></svg><div><h1>Welcome to Polaris</h1><div class="sub">Version ${esc(v)}. Everything here is read from Fortnite's own files and fortnite-api.com, and everything you track stays on this PC.</div></div></div>
    <div class="welcome-grid">
      <button class="welcome-tile" data-go="shop"><b>Shop</b><span>Today's shop. Star anything to get an alert when it returns.</span></button>
      <button class="welcome-tile" data-go="map"><b>Map</b><span>Every chest, NPC and vehicle. Scroll to zoom.</span></button>
      <button class="welcome-tile" data-go="sprites"><b>Sprites</b><span>Every sprite and variant. Track what you have and what you mastered.</span></button>
      <button class="welcome-tile" data-go="infinite"><b>Infinite</b><span>What each Infinite level brings, and the real odds.</span></button>
      <button class="welcome-tile" data-go="updates"><b>Updates</b><span>Every patch and hotfix, down to the numbers.</span></button>
    </div>
    <div class="welcome-foot"><span>★ is your wishlist, ⚙ settings and player stats. Polaris stays in the tray so alerts work.</span><button class="button" id="welcome-ok">Let's go</button></div>
  </div>`);
  const finish = (page) => { window.fc.store.set('welcomed', true); closeModal(); if (page) navigate(page); };
  card.querySelector('#welcome-ok').onclick = () => finish();
  card.querySelectorAll('[data-go]').forEach(b => b.onclick = () => finish(b.dataset.go));
})();
