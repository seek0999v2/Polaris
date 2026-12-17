// Share links: your locker or your sprite collection as polaris.fm/l/<id>, opened on fortnite.polaris.fm by anyone you
// send it to. A link holds only what it shows (and your Epic name if you tick it), nothing else from your account. The
// preview card that X, Discord and the rest show is drawn here on a canvas, so the app and the website make the same one.
import { esc, openModal, closeModal, toast } from '../app.js';
import { rarityStops } from './ui.js';
import { daysSinceSeen } from './shop.js';

const API = window.__polarisApi || 'https://api.polaris.fm';
export const isLinkId = (id) => /^[A-Za-z0-9]{8}$/.test(String(id || ''));
export const loadShared = (id) => (isLinkId(id) ? fetch(`${API}/v1/share/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null));
export const years = (d) => (d >= 365 ? `${Math.round((d / 365) * 10) / 10} years` : d >= 60 ? `${Math.round(d / 30)} months` : `${d} days`);

// The link a page should show, if any: on the website it stays in the address (#l/<id> a locker, #sp/<id> sprites), so
// a redraw keeps it; in the app (and on first open) it is handed over once in window.__viewLink.
const TAG = { cosmetics: 'l', sprites: 'sp' };
export function linkFor(page) {
  const m = /^#(l|sp)\/([A-Za-z0-9]{8})$/.exec(window.__web ? location.hash : '');
  const v = window.__viewLink; if (v?.page === page) window.__viewLink = null;
  if (m) return m[1] === TAG[page] ? m[2] : null;
  return v?.page === page ? v.id : null;
}
export function keepInAddress(page, id) { if (window.__web && location.hash !== `#${TAG[page]}/${id}`) history.replaceState(null, '', `#${TAG[page]}/${id}`); }
export const sharedDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

// what a locker adds up to: every item you own that the game knows, the outfits, the rarest outfit and the oldest
export function lockerFacts(all, owned) {
  const now = new Date();
  const mine = all.filter((c) => owned.has(String(c.id).toLowerCase()));
  const outfits = mine.filter((c) => c.type?.value === 'outfit');
  const rare = outfits.map((c) => [c, c.shopHistory?.length ? daysSinceSeen(c.shopHistory, now) : null]).filter((x) => x[1] != null).sort((a, b) => b[1] - a[1]);
  const oldest = [...outfits].sort((a, b) => (a.introduction?.backendValue ?? 999) - (b.introduction?.backendValue ?? 999))[0] || null;
  return { mine, outfits, rare, oldest };
}

// ---- the preview card: 1200x630, the size every platform shows large
const W = 1200, H = 630;
const loadImg = (src) => new Promise((res) => {
  if (!src) return res(null);
  const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async';
  const t = setTimeout(() => res(null), 8000);
  i.onload = () => { clearTimeout(t); res(i); }; i.onerror = () => { clearTimeout(t); res(null); };
  i.src = src;
});
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function fit(g, text, font, size, max, min = 20) { let s = size; do { g.font = font.replace('$', s); } while (g.measureText(text).width > max && (s -= 1) > min); return s; }
function star(g, cx, cy, r) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 - Math.PI / 2, d = i % 2 ? r * 0.32 : r; g.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); } g.closePath(); g.fill(); }
// a colour's light middle, itself and its dark edge, for a sprite's rarity background like the in-game locker's
export function shades(hex) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  const mix = (t, k) => '#' + c.map((v) => Math.round(v + (t - v) * k).toString(16).padStart(2, '0')).join('');
  return [mix(255, 0.25), mix(0, 0.35), mix(0, 0.78)];
}

// tiles: [{ name, img, stops: [light, mid, dark], contain?, badge? }]; stats: [[value, label]]; spot: { label, name, sub }
export async function drawCard({ title, stats, spot, tiles }) {
  await Promise.all(['72px fn-title', '400 22px fn-normal', '700 22px fn-normal'].map((f) => document.fonts.load(f).catch(() => {})));
  const imgs = await Promise.all(tiles.map((t) => loadImg(t.img)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  // night sky: the app's deep blue, lighter behind the tiles
  let bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#141a3d'); bg.addColorStop(1, '#0b0e17'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  bg = g.createRadialGradient(900, 300, 40, 900, 300, 560); bg.addColorStop(0, 'rgba(98,84,255,.34)'); bg.addColorStop(1, 'rgba(98,84,255,0)'); g.fillStyle = bg; g.fillRect(0, 0, W, H);

  // the tiles: up to six (two rows of three, or 2x2 for four), the in-game locker look
  const n = Math.min(6, tiles.length), cols = n <= 3 ? n : n === 4 ? 2 : 3, rows = n > 3 ? 2 : 1, gap = 14;
  const tw = Math.min(230, (544 - (cols - 1) * gap) / cols), th = rows === 2 ? 250 : Math.min(330, tw * 1.5);
  const gw = cols * tw + (cols - 1) * gap, gh = rows * th + (rows - 1) * gap, x0 = W - 56 - gw, y0 = (H - gh) / 2;
  for (let i = 0; i < n; i++) {
    const t = tiles[i], x = x0 + (i % cols) * (tw + gap), y = y0 + Math.floor(i / cols) * (th + gap), [a, b, d] = t.stops;
    g.save(); rr(g, x, y, tw, th, 14); g.clip();
    const rg = g.createRadialGradient(x + tw / 2, y + th * 0.28, 4, x + tw / 2, y + th * 0.4, th * 0.95); rg.addColorStop(0, a); rg.addColorStop(0.48, b); rg.addColorStop(1, d);
    g.fillStyle = rg; g.fillRect(x, y, tw, th);
    const im = imgs[i];
    if (im && t.contain) { const s = Math.min(tw / im.width, (th - 40) / im.height) * 1.25; g.drawImage(im, x + (tw - im.width * s) / 2, y + (th - 46 - im.height * s) / 2, im.width * s, im.height * s); } // sprite icons have a wide clear border
    else if (im) { const s = Math.max(tw / im.width, (th - 10) / im.height) * 1.02; g.drawImage(im, x + (tw - im.width * s) / 2, y + 4, im.width * s, im.height * s); }
    const sh = g.createLinearGradient(0, y + th - 70, 0, y + th); sh.addColorStop(0, 'rgba(6,8,16,0)'); sh.addColorStop(1, 'rgba(6,8,16,.86)'); g.fillStyle = sh; g.fillRect(x, y + th - 70, tw, 70);
    g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; fit(g, t.name.toUpperCase(), '$px fn-title', 22, tw - 20, 13); g.fillText(t.name.toUpperCase(), x + 10, y + th - 12);
    if (t.badge) { g.font = '700 15px fn-normal'; const bw = g.measureText(t.badge).width + 16; g.fillStyle = 'rgba(6,8,16,.7)'; rr(g, x + tw - bw - 8, y + 8, bw, 24, 12); g.fill(); g.fillStyle = '#ffd23f'; g.fillText(t.badge, x + tw - bw, y + 25); }
    g.restore();
  }

  // the words, left
  const L = 64, maxW = x0 - L - 40;
  g.fillStyle = '#ffd23f'; star(g, L + 11, 70, 13);
  g.font = '28px fn-title'; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText('Polaris', L + 32, 72);
  g.textBaseline = 'alphabetic';
  const t = title.toUpperCase(); const ts = fit(g, t, '$px fn-title', 72, maxW);
  let ty = 196;
  if (ts < 50 && t.includes(' ')) { // two lines when one would be too small
    const words = t.split(' '), half = Math.ceil(words.length / 2), l1 = words.slice(0, half).join(' '), l2 = words.slice(half).join(' ');
    const s2 = Math.min(fit(g, l1, '$px fn-title', 64, maxW), fit(g, l2, '$px fn-title', 64, maxW)); g.font = `${s2}px fn-title`;
    g.fillStyle = '#fff'; g.fillText(l1, L, ty - s2 * 0.55); g.fillText(l2, L, ty + s2 * 0.45); ty += s2 * 0.45;
  } else { g.fillStyle = '#fff'; g.fillText(t, L, ty); }

  let sx = L;
  for (const [v, k] of stats) {
    g.font = '60px fn-title'; g.fillStyle = '#ffd23f'; g.fillText(v, sx, ty + 108); const w = g.measureText(v).width;
    g.font = '400 22px fn-normal'; g.fillStyle = '#b9c0dc'; g.fillText(k, sx, ty + 140); sx += Math.max(w, g.measureText(k).width, 110) + 44;
  }
  if (spot) {
    g.font = '700 20px fn-normal'; g.fillStyle = '#8a92b5'; g.fillText(spot.label.toUpperCase(), L, ty + 214);
    g.fillStyle = '#fff'; const rs = fit(g, spot.name, '$px fn-title', 34, maxW); g.fillText(spot.name, L, ty + 214 + rs + 6);
    if (spot.sub) { g.font = '400 20px fn-normal'; g.fillStyle = '#b9c0dc'; g.fillText(spot.sub, L, ty + 214 + rs + 36); }
  }
  g.font = '400 20px fn-normal'; g.fillStyle = '#8a92b5'; g.fillText('fortnite.polaris.fm', L, H - 48);
  return cv.toDataURL('image/jpeg', 0.9);
}

// ---- the dialog: preview, the name choice, then the link; and the links you made, to delete
const ERR = {
  epic_sign_in: 'Sign in with Epic first.', not_eligible: 'Links are for established Fortnite accounts.', too_many: 'That’s 30 links today. Try again tomorrow.',
  bad_items: 'There’s nothing to share yet.', bad_image: 'The preview didn’t draw. Try again.', slow_down: 'Too many tries from your network. Wait a minute.',
};
const COUNT = { locker: (n) => `${n.toLocaleString()} items`, sprites: (n) => `${n.toLocaleString()} sprite variants` };
// kind: 'locker' | 'sprites'; card(title) -> drawCard args; data(showName) -> what the link holds
function linkDialog({ kind, heading, note, who, nameTitle, plainTitle, card: cardFor, data: dataFor }) {
  let showName = !!who; const cache = {};
  const card = openModal(`<div class="lk-modal">
    <h2>${heading}</h2>
    <p class="lk-p">${note}</p>
    <div class="lk-prev"><img id="lk-img" alt="The preview people see when you post the link"><i class="lk-wait"></i></div>
    ${who ? `<label class="lk-check"><input type="checkbox" id="lk-name" checked> Show my Epic name, ${esc(who)}</label>` : ''}
    <div class="lk-out" id="lk-out" hidden><input id="lk-url" readonly><button class="button" id="lk-copy">Copy</button></div>
    <div class="lk-acts"><button class="button" id="lk-make">Copy link</button></div>
    <div class="lk-mine" id="lk-mine"></div>
  </div>`);
  const $ = (s) => card.querySelector(s);
  const title = () => (showName && who ? nameTitle(who) : plainTitle);
  const paint = async () => {
    const k = title(); $('.lk-prev').classList.add('busy');
    cache[k] ||= drawCard(cardFor(k));
    try { const url = await cache[k]; if ($('#lk-img')) $('#lk-img').src = url; } catch { /* shown blank */ }
    $('.lk-prev')?.classList.remove('busy');
  };
  paint();
  $('#lk-name')?.addEventListener('change', (e) => { showName = e.target.checked; paint(); });
  const copy = async (u, msg = 'Link copied') => { try { await navigator.clipboard.writeText(u); toast(msg); } catch { $('#lk-url')?.select(); } };
  $('#lk-make').onclick = async () => {
    const b = $('#lk-make'); b.disabled = true; b.textContent = 'Copying…';
    let image; try { image = await cache[title()]; } catch { image = null; }
    const r = await window.fc.share.link({ kind, data: { ...dataFor(), name: showName ? who : null }, image });
    if (!card.isConnected) return;
    if (!r?.url) { b.disabled = false; b.textContent = 'Copy link'; toast(ERR[r?.error] || 'Couldn’t reach Polaris. Try again.'); return; }
    $('#lk-out').hidden = false; $('#lk-url').value = r.url; $('.lk-acts').hidden = true; $('#lk-name')?.closest('label')?.setAttribute('hidden', '');
    copy(r.url, r.reused ? 'Link copied. It’s the same link as before, nothing changed since.' : 'Link copied'); mine();
  };
  $('#lk-copy').onclick = () => copy($('#lk-url').value);
  $('#lk-url').onclick = (e) => e.target.select();
  const mine = async () => {
    const links = await window.fc.share.links().catch(() => []); const box = $('#lk-mine'); if (!box) return;
    box.innerHTML = links.length ? `<h3>Your links</h3>${links.map((l) => `<div class="lk-row"><a href="${esc(l.url)}" data-open="${esc(l.url)}">${esc(l.url.replace('https://', ''))}</a><span>${new Date(l.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${(COUNT[l.kind] || COUNT.locker)(Number(l.total || 0))}</span><button class="lk-del" data-del="${esc(l.id)}">Delete</button></div>`).join('')}` : '';
  };
  $('#lk-mine').onclick = async (e) => {
    const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); window.fc.open(o.dataset.open); return; }
    const d = e.target.closest('[data-del]'); if (!d) return;
    d.disabled = true; d.textContent = 'Deleting…';
    const r = await window.fc.share.unlink(d.dataset.del);
    if (r?.ok) { toast('Link deleted'); mine(); } else { d.disabled = false; d.textContent = 'Delete'; toast('Couldn’t reach Polaris. Try again.'); }
  };
  mine();
  return () => closeModal();
}

export function openLockerLink({ all, owned, favs, who }) {
  const f = lockerFacts(all, owned);
  const top = f.rare.slice(0, 6).map((x) => x[0]);
  // the rarest outfits first, then the oldest, up to six
  const picks = [...top, ...f.outfits.filter((c) => !top.includes(c)).sort((a, b) => (a.introduction?.backendValue ?? 999) - (b.introduction?.backendValue ?? 999))].slice(0, 6);
  const rarest = f.rare[0] ? { id: f.rare[0][0].id, name: f.rare[0][0].name, days: f.rare[0][1] } : null;
  return linkDialog({
    kind: 'locker', heading: 'Link to your locker', who, nameTitle: (w) => `${w}’s locker`, plainTitle: 'My Fortnite locker',
    note: 'Anyone with the link sees the cosmetics you own and your favourites on fortnite.polaris.fm. Nothing else from your account.',
    card: (title) => ({
      title, stats: [[f.mine.length.toLocaleString('en-US'), 'cosmetics'], [f.outfits.length.toLocaleString('en-US'), 'outfits']],
      spot: rarest && rarest.days >= 30 ? { label: 'Rarest skin', name: rarest.name, sub: `not in the shop for ${years(rarest.days)}` } : null,
      tiles: picks.map((c) => ({ name: c.name, img: c.images?.icon || c.images?.smallIcon, stops: rarityStops(c) })),
    }),
    data: () => ({ ids: f.mine.map((c) => c.id), favs: [...favs].filter((id) => owned.has(id)), summary: { total: f.mine.length, outfits: f.outfits.length, rarest, oldest: f.oldest?.id || null } }),
  });
}

// sprites: the collection as the Sprites page keeps it ({ owned: { variantId: { m } }, want: [variantId] })
const SPRITE_ICONS = 'https://fortnite.polaris.fm/data/sprites/icons/'; // the website's copy: the app's own icons are files a canvas can't export
const SPRITE_RANK = ['Mythic', 'Legendary', 'Epic', 'Rare', 'Uncommon', 'Common'];
export function spriteFacts(data, coll) {
  const known = new Set(data.sprites.flatMap((s) => s.variants.map((v) => v.id)));
  const owned = Object.keys(coll.owned || {}).filter((id) => known.has(id));
  const has = new Set(owned), mastered = owned.filter((id) => coll.owned[id]?.m);
  const complete = data.sprites.filter((s) => s.variants.length && s.variants.every((v) => has.has(v.id)));
  return { owned, mastered, complete, has, total: known.size };
}
export function openSpritesLink({ data, coll, who, colors }) {
  const f = spriteFacts(data, coll);
  const got = (s) => s.variants.filter((v) => f.has.has(v.id)).length;
  // the best of it: complete sprites first, then the most variants, rarer first
  const picks = data.sprites.filter((s) => got(s)).sort((a, b) => (got(b) === b.variants.length) - (got(a) === a.variants.length) || got(b) - got(a) || SPRITE_RANK.indexOf(a.rarity) - SPRITE_RANK.indexOf(b.rarity)).slice(0, 6);
  return linkDialog({
    kind: 'sprites', heading: 'Link to your sprites', who, nameTitle: (w) => `${w}’s sprites`, plainTitle: 'My Fortnite sprites',
    note: 'Anyone with the link sees the sprite variants you have, the ones you mastered and your wishlist on fortnite.polaris.fm. Nothing else from your account.',
    card: (title) => ({
      title, stats: [[f.owned.length.toLocaleString('en-US'), `of ${f.total} variants`], [f.mastered.length.toLocaleString('en-US'), 'mastered']],
      spot: f.complete.length ? { label: 'Complete', name: `${f.complete.length} of ${data.sprites.length} sprites`, sub: 'every variant found' } : null,
      tiles: picks.map((s) => ({ name: s.name, img: s.icon ? SPRITE_ICONS + s.icon + '.png' : '', stops: shades(colors[s.rarity] || '#9aa3b2'), contain: true, badge: `${got(s)}/${s.variants.length}` })),
    }),
    data: () => ({ owned: f.owned, mastered: f.mastered, want: (coll.want || []).filter((id) => typeof id === 'string'), summary: { total: f.total, complete: f.complete.length, sprites: data.sprites.length } }),
  });
}
