// The inbox: the bell in the header. Every alert Polaris sent (or is holding back) lands here, newest first, and each
// one opens the page it is about, the same place its Windows notification goes. Opening the list marks it read.
// The list itself lives in the main process (src/main/alerts.cjs keeps it); this is only the button and the panel.
import { esc } from '../app.js';

const KIND = {
  shop: ['Item Shop', '<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>'],
  sprites: ['Sprites', '<path d="M12 3c4 0 7 3.2 7 7.4V20l-2.3-1.6L14.4 20 12 18.4 9.6 20l-2.3-1.6L5 20v-9.6C5 6.2 8 3 12 3z"/><circle cx="9.5" cy="10.5" r="1"/><circle cx="14.5" cy="10.5" r="1"/>'],
  game: ['Fortnite', '<path d="M7 4h10l-1 6h-3.2l.9 10-6-11h3.4z"/>'],
  app: ['Polaris', '<path d="M12 2.5l1.7 6.3 6.3 1.7-6.3 1.7L12 18.5l-1.7-6.3L4 10.5l6.3-1.7z"/>'],
};
const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg>';
// where a click goes, in words (shown under each alert so it's clear before clicking)
const PLACE = { shop: 'Item Shop', 'shop#wl': 'Item Shop, your wishlist', 'shop#back': 'Item Shop, back after a long wait', cosmetics: 'Cosmetics', 'cosmetics#new': 'Cosmetics, new this update', sprites: 'Sprites', updates: 'Updates', 'updates#recap': 'Updates, the patch recap', patchnotes: 'What’s new in Polaris', settings: 'Settings', 'settings#alerts': 'Alert settings', winterfest: 'Winterfest', map: 'Map', infinite: 'Infinite' };
const HELD = { quiet: 'quiet hours', snooze: 'snoozed', match: 'in a match', game: 'Fortnite open' };

function ago(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
function dayOf(t) {
  const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : 'Earlier';
}

// go(target): the app's navigation ('page' or 'page#something')
export function initInbox({ go }) {
  const fc = window.fc;
  if (!fc.alerts?.inbox) return { open() {} }; // the website has no notifications
  const btn = document.createElement('button');
  btn.className = 'header-bell'; btn.id = 'bell-btn'; btn.title = 'Notifications';
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = `${BELL}<span class="bell-n" aria-hidden="true"></span>`;
  document.querySelector('.header-star')?.before(btn);

  const panel = document.createElement('section');
  panel.className = 'inbox hidden'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Notifications');
  document.body.append(panel);

  let data = { items: [], seen: 0, unread: 0 }, isOpen = false;
  function paintBadge() {
    const n = data.unread;
    btn.classList.toggle('has', n > 0);
    btn.querySelector('.bell-n').textContent = n > 0 ? (n > 9 ? '9+' : String(n)) : '';
    btn.setAttribute('aria-label', n > 0 ? `Notifications, ${n} new` : 'Notifications');
  }
  function row(a, i) {
    const g = String(a.kind || '').split('.')[0], k = KIND[g] || KIND.app;
    const to = a.nav || 'inbox', place = PLACE[to] || PLACE[to.split('#')[0]] || '';
    const fresh = a.at > data.seen;
    return `<button class="ib-row${fresh ? ' fresh' : ''}" data-i="${i}" ${to === 'inbox' ? 'disabled' : ''}>
      <span class="ib-ic ${g}"><svg viewBox="0 0 24 24" aria-hidden="true">${k[1]}</svg></span>
      <span class="ib-tx"><b>${esc(a.title)}</b>${a.body ? `<span class="ib-body">${esc(a.body)}</span>` : ''}
        <span class="ib-meta">${esc(ago(a.at))}${a.held ? ` · <em>waiting (${esc(HELD[a.held] || a.held)})</em>` : ''}${place ? ` · ${esc(place)}` : ''}</span></span>
      ${to !== 'inbox' ? '<svg class="ib-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' : ''}
    </button>`;
  }
  function paintPanel() {
    const items = data.items;
    let html = '', day = '';
    items.forEach((a, i) => { const d = dayOf(a.at); if (d !== day) { day = d; html += `<h4 class="ib-day">${d}</h4>`; } html += row(a, i); });
    panel.innerHTML = `<header class="ib-head"><b>Notifications</b>
        ${items.length ? '<button class="ib-link" data-act="clear">Clear all</button>' : ''}
        <button class="ib-icon" data-act="settings" title="Alert settings" aria-label="Alert settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button></header>
      <div class="ib-list">${items.length ? html : `<div class="ib-empty">${BELL}<b>You’re all caught up</b><span>Wishlist items in the shop, sprite drops, new Fortnite versions and Polaris updates show up here, and each one opens what it’s about.</span></div>`}</div>`;
  }
  async function load() {
    try { data = await fc.alerts.inbox(); } catch { return; }
    paintBadge(); if (isOpen) paintPanel();
  }
  function place() {
    const r = btn.getBoundingClientRect();
    panel.style.top = `${Math.round(r.bottom + 8)}px`;
    panel.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right - 6))}px`;
  }
  async function open() {
    if (isOpen) return;
    isOpen = true; btn.classList.add('on'); btn.setAttribute('aria-expanded', 'true');
    await load(); paintPanel(); place();
    panel.classList.remove('hidden'); void panel.offsetWidth; panel.classList.add('in');
    panel.querySelector('.ib-row:not([disabled]), .ib-head button')?.focus({ preventScroll: true });
    // what's in the list now counts as seen; the dots stay until it closes, so you can still see what was new
    if (data.unread) fc.alerts.seen().then(() => { data.unread = 0; paintBadge(); });
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; btn.classList.remove('on'); btn.setAttribute('aria-expanded', 'false');
    panel.classList.remove('in'); panel.classList.add('hidden');
    data.seen = Date.now();
  }
  btn.addEventListener('click', () => (isOpen ? close() : open()));
  panel.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'clear') { await fc.alerts.clear(); data = { items: [], seen: Date.now(), unread: 0 }; paintBadge(); paintPanel(); return; }
    if (act === 'settings') { close(); go('settings#alerts'); return; }
    const r = e.target.closest('.ib-row'); if (!r || r.disabled) return;
    const a = data.items[+r.dataset.i]; close(); if (a?.nav) go(a.nav);
  });
  document.addEventListener('pointerdown', (e) => { if (isOpen && !panel.contains(e.target) && !btn.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (isOpen && e.key === 'Escape') { close(); btn.focus(); } });
  window.addEventListener('resize', () => { if (isOpen) place(); });
  fc.alerts.onChange?.(() => load());
  load();
  setInterval(() => { if (isOpen) paintPanel(); }, 60000); // keep "5 min ago" honest while it's open
  return { open, close };
}
