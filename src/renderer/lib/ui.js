import { esc } from '../app.js';

// Rarity / series → pill colors (text, background).
const RARITY = {
  common: ['#d9d9d9', '#4a4a4a'], uncommon: ['#b6ffb6', '#1f5a1f'], rare: ['#9fd6ff', '#0f4a7a'], epic: ['#e0b3ff', '#4a1a7a'],
  legendary: ['#ffd39f', '#7a3f0f'], mythic: ['#fff2a8', '#7a6410'], icon: ['#5cf2f3', '#025253'], marvel: ['#ffb3b3', '#7a1515'],
  dc: ['#b3c6ff', '#1b2a7a'], gaminglegends: ['#d0c2ff', '#2d1d7a'], starwars: ['#c2cfff', '#1a2560'], dark: ['#ffb3ec', '#6a0f5a'],
  frozen: ['#d6f0ff', '#1f5a7a'], lava: ['#ffc7a8', '#7a2a0f'], shadow: ['#d6d6e0', '#2a2a33'], slurp: ['#b3fff3', '#0f6a5e'],
  crew: ['#e8e8ef', '#3a3a47'], golden: ['#fff0b3', '#7a5f10'],
};
const SERIES_KEYS = { 'gaming legends series': 'gaminglegends', 'marvel series': 'marvel', 'icon series': 'icon', 'crew series': 'crew', 'star wars series': 'starwars', 'dc series': 'dc', 'lava series': 'lava', 'frozen series': 'frozen', 'slurp series': 'slurp', 'dark series': 'dark', 'shadow series': 'shadow', 'golden series': 'golden' };

export function rarityKey(item) {
  if (!item) return 'common';
  const s = item.series?.value?.toLowerCase();
  if (s && SERIES_KEYS[s]) return SERIES_KEYS[s];
  const r = (typeof item.rarity === 'string' ? item.rarity : item.rarity?.value) || item.rc || 'common';
  const k = String(r).toLowerCase().replace(/ series$/, '').replace(/[^a-z]/g, '');
  return RARITY[k] ? k : 'common';
}
export const rarityColors = (item) => RARITY[rarityKey(item)];
export const rarityColor = (item) => { const [fg, bg] = RARITY[rarityKey(item)]; return rarityKey(item) === 'common' ? '#6b7382' : fg; };
// The in-game locker background for an item: a series uses Epic's own colours for it (item.series.colors), a rarity
// the locker's (lighter in the middle, dark at the edges)
const LOCKER = {
  common: ['#9d9d9d', '#5a5a5f', '#2e2e33'], uncommon: ['#87e339', '#2f8a1a', '#13421a'], rare: ['#37d0ff', '#1673c9', '#0b2d63'],
  epic: ['#d36bff', '#7a2cc9', '#33125f'], legendary: ['#f7a545', '#c25a17', '#5a1f0b'], mythic: ['#ffe066', '#c99a12', '#5f4507'],
  // series, for when an item names its series without Epic's colours for it
  icon: ['#4fe3e8', '#13959c', '#04393f'], marvel: ['#ff5a5a', '#b3171c', '#4a0609'], dc: ['#5f8dff', '#2546b5', '#0c1a52'],
  starwars: ['#8fa5ff', '#2b3f96', '#0d1440'], gaminglegends: ['#8078ff', '#5328d6', '#28085f'], crew: ['#c7c9d6', '#6a6d80', '#26283a'],
  dark: ['#ff4fd8', '#8a1a8f', '#2e0638'], frozen: ['#bfe9ff', '#4aa3d6', '#123c5c'], lava: ['#ffb066', '#d1491b', '#4f1206'],
  shadow: ['#9b9bb0', '#3e3e52', '#14141f'], slurp: ['#5ff2df', '#11a194', '#063d3a'], golden: ['#ffe58a', '#c79a1e', '#5a3f05'],
};
export function rarityBg(item) {
  const sc = item?.series?.colors;
  const c = sc?.length >= 3 ? [sc[0], sc[1], sc[sc.length - 1]].map((x) => '#' + String(x).slice(0, 6)) : LOCKER[rarityKey(item)] || LOCKER.common;
  return `radial-gradient(110% 90% at 50% 28%, ${c[0]} 0%, ${c[1]} 48%, ${c[2]} 100%)`;
}
// the same three colours, for drawing on a canvas (share cards)
export function rarityStops(item) {
  const sc = item?.series?.colors;
  return sc?.length >= 3 ? [sc[0], sc[1], sc[sc.length - 1]].map((x) => '#' + String(x).slice(0, 6)) : LOCKER[rarityKey(item)] || LOCKER.common;
}
export const rarityLabel = (item) => item?.series?.value || item?.rarity?.displayValue || '';
export function rarityPill(item) {
  const [fg, bg] = RARITY[rarityKey(item)];
  return `<span class="rarity-pill" style="color:${fg};background:${bg}">${esc(rarityLabel(item))}</span>`;
}

// Shop offers carry Epic's own tile colors (RRGGBBAA). Build the in-game vertical gradient from them.
export function entryGradient(e) {
  const c = e.colors || {};
  const hex = (v) => v ? '#' + String(v).slice(0, 6) : null;
  const stops = [hex(c.color1), hex(c.color2), hex(c.color3)].filter(Boolean);
  if (stops.length >= 2) return `linear-gradient(to bottom, ${stops.join(', ')})`;
  if (stops.length === 1) return `linear-gradient(to bottom, ${stops[0]}, #1c1f26)`;
  return '';
}

let vbuckIcon = 'https://fortnite-api.com/images/vbuck.png';
export const setVbuckIcon = (u) => { if (u) vbuckIcon = u; };
export const vb = () => `<img src="${vbuckIcon}" alt="V-Bucks">`;
export const vbucks = (n) => `${vb()} ${Number(n).toLocaleString()}`;

export function fmtDate(iso, utc = false) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', ...(utc ? { timeZone: 'UTC' } : {}) });
}
export const fmtShopDate = (iso) => fmtDate(iso, true);
export function timeAgo(ts) {
  if (!ts) return 'never';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDate(new Date(ts).toISOString());
}
export function daysAgo(iso) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}
// "5D 20H" / "20H 15M" until a date
export function remaining(iso, now = Date.now()) {
  let s = Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60);
  return d > 0 ? `${d}D ${h}H` : h > 0 ? `${h}H ${m}M` : `${m}M`;
}

export function cosmeticCard(item, { wished = false, extra = '', index = 0, owned = false } = {}) {
  const img = item.images?.icon || item.images?.smallIcon || '';
  return `<a class="item-icon ${owned ? 'owned' : ''}" data-id="${esc(item.id)}" style="--i:${index};--rc:${rarityColor(item)};--rbg:${rarityBg(item)}">
    <div class="item-icon-img">${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : ''}${owned ? '<span class="own-mark" title="In your locker"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : ''}</div>
    <div class="item-icon-name">${esc(item.name)}</div>
    <button class="wl-btn ${wished ? 'on' : ''}" data-wl="${esc(item.id)}" title="Wishlist">★</button>
    ${extra ? `<div class="item-icon-sub">${esc(extra)}</div>` : ''}
  </a>`;
}

export function bindWishlistButtons(root, items, onToggle) {
  root.querySelectorAll('[data-wl]').forEach(btn => btn.addEventListener('click', async (e) => {
    e.stopPropagation(); e.preventDefault();
    const item = items.get ? items.get(btn.dataset.wl) : items.find(i => i.id === btn.dataset.wl);
    if (!item) return;
    const { wishlist } = await import('./wishlist.js');
    const added = await wishlist.toggle(item);
    btn.classList.toggle('on', added);
    onToggle?.(item, added);
  }));
}
