// The item shop, laid out like the game's: Epic's sections in Epic's order, every tile one height and 1-4 slots wide
// (the offer's tileSize), Epic's own art and colours. Around it: a countdown with the day's progress, today's
// highlights, a section bar that follows the page, sorting, and each item's shop history (lib/detail.js).
import { shopNow } from '../lib/api.js';
import { esc, toast, openModal } from '../app.js';
import { shopIsNew, offersOf, groupShop, tileSpan, entryImage, entryName, entryBadges, entryLastSeen, nextRotation, fmtCountdown, shopSummary, allItems, balanceRows, shopLines, rowFit, shopHighlights } from '../lib/shop.js';
import { navigate, setShare } from '../app.js';
import { tileFx, lookOf, colorsOf } from '../lib/tilefx.js';
import { looksOffline } from '../lib/llama.js';
import { openShare } from '../lib/share.js';
import { entryGradient, vbucks, vb, setVbuckIcon, bindWishlistButtons, fmtShopDate, rarityPill, rarityColor, rarityStops } from '../lib/ui.js';
import { wishlist } from '../lib/wishlist.js';
import { lockerIds, ownsId } from '../lib/locker.js';
import { showCosmetic, historyCard } from '../lib/detail.js';
import { upcoming, upcomingRail, tickRail } from '../lib/upcoming.js';

const DAY = 86400000;
const hex = (v, a = 1) => { const s = String(v || '').slice(0, 6); if (!/^[0-9a-f]{6}$/i.test(s)) return null; const n = parseInt(s, 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const ageText = (d) => (d >= 730 ? `${Math.floor(d / 365)} years` : d >= 365 ? 'a year' : `${d} days`);
const FILTERS = [['all', 'All'], ['new', 'New'], ['wl', 'Wishlist'], ['back', 'Back after a long wait'], ['last', 'Leaving today'], ['sale', 'On sale'], ['outfit', 'Outfits'], ['emote', 'Emotes'], ['pickaxe', 'Pickaxes'], ['bundle', 'Bundles'], ['tracks', 'Jam Tracks']];
const SORTS = [['shop', 'Shop order'], ['wait', 'Longest wait'], ['cheap', 'Cheapest'], ['dear', 'Priciest']];

export async function renderShop(root) {
  // fortnite-api down or restarting (it answers 503 for minutes): the shop is fetched again until it answers, instead of
  // an error page; offline still gets the offline screen
  let shop, locker;
  try { [shop, locker] = await Promise.all([shopNow().then((r) => r.data), lockerIds()]); }
  catch (e) { if (looksOffline(e)) throw e; return renderWaiting(root, 'down'); }
  if (!isNewShop(shop)) return renderWaiting(root, shop);
  rememberShop(shop);
  // owned: every part of the offer is in the locker (outfits and the rest, Jam Tracks, instruments, cars, LEGO kits)
  const ownedEntry = (e) => { const parts = allItems(e).filter(i => i.id); return parts.length > 0 && parts.every(i => ownsId(locker, i.id)); };
  setVbuckIcon(shop.vbuckIcon);
  const entries = shop.entries;
  const now = new Date();
  const summary = shopSummary(entries, now);
  const hl = shopHighlights(entries, now);
  const wished = new Set(await wishlist.ids());
  const itemIndex = new Map();
  for (const e of entries) for (const it of e.brItems || []) itemIndex.set(it.id, it);
  const badgeOf = new Map(entries.map(e => [e.offerId, entryBadges(e, now)]));
  const lastOf = new Map(entries.map(e => [e.offerId, entryLastSeen(e, now)]));
  const ownedCount = locker.size ? entries.filter(ownedEntry).length : 0;
  let hideOwned = locker.size ? !!(await window.fc.store.get('shopHideOwned', false)) : false;
  // what each item costs on its own today, for "saves X" on bundles
  const single = new Map();
  for (const e of entries) if (allItems(e).length === 1 && e.brItems?.[0] && e.finalPrice > 0) single.set(e.brItems[0].id, Math.min(single.get(e.brItems[0].id) ?? Infinity, e.finalPrice));
  const dateStr = new Date(shop.date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const wishedHere = entries.filter(e => (e.brItems || []).some(i => wished.has(i.id)));

  let filter = 'all', q = '', sort = 'shop';
  const test = {
    all: () => true, new: (e) => badgeOf.get(e.offerId).includes('NEW'), wl: (e) => (e.brItems || []).some(i => wished.has(i.id)),
    back: (e) => badgeOf.get(e.offerId).some(b => b.startsWith('BACK')), last: (e) => badgeOf.get(e.offerId).includes('LAST DAY'),
    sale: (e) => e.regularPrice > e.finalPrice && e.finalPrice > 0, bundle: (e) => !!e.bundle || allItems(e).length > 2, tracks: (e) => !!e.tracks,
  };
  const passes = (e, f = filter) => (test[f] || ((x) => (x.brItems || []).some(i => i.type?.value === f)))(e);
  const matches = (e) => {
    if (hideOwned && ownedEntry(e)) return false;
    if (!passes(e)) return false;
    if (!q) return true;
    return [entryName(e), e.layout?.name, ...allItems(e).map(i => i.name)].join(' ').toLowerCase().includes(q);
  };
  const countFor = (f) => entries.filter(e => !(hideOwned && ownedEntry(e)) && passes(e, f)).length;

  // ---- the page
  const thumb = (e, cls = '') => { const img = entryImage(e); return `<span class="sx-th ${cls}" style="background:${tileBg(e)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</span>`; };
  const highCard = (key, label, big, sub, list, go) => list?.length ? `<button class="sx-hi sx-hi-${key}" data-go="${go}"><span class="sx-hi-l">${label}</span><b>${big}</b><small>${sub}</small><span class="sx-hi-ths">${list.slice(0, 4).map(e => thumb(e)).join('')}</span></button>` : '';
  const highlights = [
    highCard('new', 'New today', plural(hl.news.length, 'offer'), 'in the shop for the first time', hl.news, 'f:new'),
    hl.rare ? highCard('rare', 'Longest wait', esc(entryName(hl.rare)), `back after ${ageText(hl.rareDays)}`, [hl.rare], 'o:' + hl.rare.offerId) : '',
    hl.deal ? highCard('deal', 'Best deal', `−${hl.dealPct}%`, `${esc(entryName(hl.deal))}: ${hl.deal.finalPrice.toLocaleString()} instead of ${hl.deal.regularPrice.toLocaleString()}`, [hl.deal], 'o:' + hl.deal.offerId) : '',
    highCard('last', 'Leaving today', plural(hl.leaving.length, 'offer'), 'gone at the reset', hl.leaving, 'f:last'),
    highCard('wl', 'Your wishlist', plural(wishedHere.length, 'offer'), 'with something you starred', wishedHere, 'f:wl'),
  ].join('');
  root.innerHTML = `
    <section class="sx-hero">
      <div class="sx-hero-l"><h1>Item shop</h1><p>${esc(dateStr)}</p>
        <div class="sx-stats"><span><b>${entries.length.toLocaleString()}</b> offers</span><span><b>${summary.newCount}</b> new</span><span><b>${countFor('back')}</b> back after a long wait</span><span>${vb()}<b>${summary.vbucks.toLocaleString()}</b> for all of it</span></div>
      </div>
      <div class="sx-clock"><span class="sx-clock-l">Resets in</span><b id="cd">–</b><span class="sx-day"><i id="cd-bar"></i></span><small id="cd-at"></small></div>
    </section>
    <div class="sx-his">${highlights}</div>
    <div id="sx-soon"></div>
    <div class="sx-filters">${FILTERS.map(([k, l]) => { const n = ['all', 'new', 'wl', 'back', 'last', 'sale'].includes(k) ? countFor(k) : null; return (n === 0 && k !== 'all') ? '' : `<button class="sx-f${k === filter ? ' on' : ''}" data-f="${k}">${l}${n != null ? `<em>${n}</em>` : ''}</button>`; }).join('')}</div>
    <div class="sx-bar" id="sx-bar">
      <div class="sx-nav" id="sx-nav"></div>
      <div class="sx-tools">
        <label class="sx-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="q" placeholder="Search the shop" autocomplete="off"><kbd>/</kbd></label>
        <select id="sort" class="sx-sort" title="Order">${SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
        ${ownedCount ? `<label class="sx-own" title="Leave out offers where you already own everything"><span class="toggle sm"><input type="checkbox" id="hide-owned" ${hideOwned ? 'checked' : ''}><i></i></span>Hide owned</label>` : ''}
      </div>
    </div>
    <div id="sections"></div>`;

  // ---- the countdown and how much of the shop's day has gone
  const cd = root.querySelector('#cd'), bar = root.querySelector('#cd-bar');
  root.querySelector('#cd-at').textContent = 'at ' + nextRotation().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' your time';
  let waitCleanup = null;
  const tick = () => {
    const left = nextRotation() - Date.now();
    if (left > 0) { cd.textContent = fmtCountdown(left); for (const f of root.querySelectorAll('.sx-fill-cd')) f.textContent = fmtCountdown(left); cd.classList.toggle('soon', left < 3600 * 1000); bar.style.transform = `scaleX(${1 - left / DAY})`; }
    else { clearInterval(timer); waitCleanup = renderWaiting(root, shop); } // the new shop takes a moment to appear on Epic's side; main polls and reloads this page when it lands
  };
  const timer = setInterval(tick, 1000); tick();

  setShare(() => openShareShop());

  // ---- early shop: sections on Epic's shop page that aren't on sale yet (lib/upcoming.js)
  // it looks after itself: a section whose start time comes leaves the rail, and the list is fetched once more then
  const drawSoon = (fresh, first) => upcoming(fresh).then((d) => {
    const el = root.querySelector('#sx-soon'); if (!el || !el.isConnected) return;
    el.innerHTML = upcomingRail(d, Date.now(), groupShop(entries));
    if (!el.innerHTML) return;
    tickRail(el, () => drawSoon(true, false));
    if (first && location.hash.endsWith('#soon')) el.scrollIntoView({ block: 'start' });
  }).catch(() => {});
  drawSoon(false, true);

  // ---- sections, tiles
  const open = new Set(); // sections opened past their first rows
  const box = root.querySelector('#sections'), nav = root.querySelector('#sx-nav');
  const fxOn = await window.fc.store.get('shopFx', true); // Settings: Animated shop backgrounds
  let spy = null, fxStop = null, perRow = 8;
  const unitsFor = (w) => (w >= 1500 ? 8 : w >= 1150 ? 7 : w >= 900 ? 6 : w >= 640 ? 4 : 3);

  function draw() {
    perRow = unitsFor(box.clientWidth || 1200);
    const list = entries.filter(matches);
    let groups;
    if (sort === 'shop') groups = groupShop(list);
    else {
      const key = sort === 'cheap' ? (e) => (e.finalPrice > 0 ? e.finalPrice : 1e9) : sort === 'dear' ? (e) => -e.finalPrice : (e) => -(badgeOf.get(e.offerId).includes('NEW') ? -1 : lastOf.get(e.offerId) ?? -1);
      groups = [{ id: '_sorted', name: SORTS.find(s => s[0] === sort)[1], entries: [...list].sort((a, b) => key(a) - key(b)) }];
    }
    if (!groups.length) { box.innerHTML = `<div class="sx-none"><b>Nothing matches</b><span>${q ? `No offer called “${esc(q)}” today.` : 'Nothing in today’s shop fits this filter.'}</span></div>`; nav.innerHTML = ''; return; }
    let idx = 0;
    // every row fills the width: rows are broken evenly and stretched (lib/shop.js balanceRows), small sections share a
    // line, and what stretching can't fill is a Polaris tile, never a hole
    const secs = groups.map((g) => {
      const tracks = g.tracks || g.entries.every(e => e.tracks && !(e.brItems || []).length);
      const units = tracks ? perRow + 1 : perRow;
      // long sections show their first rows; the rest is one click away
      const all = balanceRows(g.entries, units, tracks ? () => 1 : undefined), keep = tracks ? 2 : 3;
      const folded = all.length > keep + 1 && !open.has(g.id) && !q;
      return { g, tracks, units, rows: folded ? all.slice(0, keep) : all, folded };
    });
    const section = (s, fit, grow) => {
      const { g, tracks, units, rows, folded } = s;
      const shown = rows.reduce((a, r) => a + r.items.length, 0);
      const fresh = g.entries.filter(e => badgeOf.get(e.offerId).includes('NEW')).length;
      const body = rows.map((r) => {
        const f = fit || rowFit(r.used, units);
        return `<div class="sx-row">${r.items.map(e => tile(e, idx++, tracks, f.scale)).join('')}${f.filler ? filler(f.filler / f.scale) : ''}</div>`;
      }).join('');
      return `<section class="sx-sec${tracks ? ' tracks' : ''}" id="sec-${esc(g.id)}" data-sec="${esc(g.id)}" style="--n:${units}${grow ? `;flex-grow:${grow.toFixed(3)}` : ''}">
        <header class="sx-sec-h"><h2>${esc(g.name)}</h2><span class="sx-sec-n">${plural(g.entries.length, 'offer')}${fresh ? ` · <b>${fresh} new</b>` : ''}</span></header>
        <div class="sx-grid">${body}</div>
        ${folded ? `<button class="sx-more" data-more="${esc(g.id)}">Show all ${g.entries.length}<span>${g.entries.length - shown} more</span></button>` : ''}
      </section>`;
    };
    box.innerHTML = shopLines(secs, perRow).map((l) => {
      if (l.sections.length === 1) return section(secs[l.sections[0]], l.single ? l : null);
      // sections side by side: each as wide as its tiles, the last one carrying the Polaris tile if there is one
      return `<div class="sx-line">${l.sections.map((i, k) => section(secs[i], { scale: l.scale, filler: k === l.sections.length - 1 ? l.filler : 0 }, secs[i].rows[0].used * l.scale + (k === l.sections.length - 1 ? l.filler : 0))).join('')}</div>`;
    }).join('');
    nav.innerHTML = groups.length > 1 ? groups.map(g => `<button data-to="${esc(g.id)}">${esc(g.name)}</button>`).join('') : '';
    box.querySelectorAll('[data-more]').forEach(b => b.onclick = () => { open.add(b.dataset.more); draw(); });
    bindWishlistButtons(box, itemIndex, (item, added) => { if (added) wished.add(item.id); else wished.delete(item.id); toast(added ? `Added ${item.name}` : `Removed ${item.name}`); });
    watchSections();
  }

  // the section bar: follows the page, and jumps to a section on click
  const scroller = document.getElementById('content');
  function watchSections() {
    spy?.disconnect();
    const mark = (id) => { nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.to === id)); const on = nav.querySelector('.on'); if (on) nav.scrollTo({ left: on.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' }); };
    const seen = new Map();
    spy = new IntersectionObserver((list) => {
      for (const x of list) seen.set(x.target.dataset.sec, x.isIntersecting ? x.boundingClientRect.top : null);
      const top = [...seen].filter(([, t]) => t != null).sort((a, b) => a[1] - b[1])[0];
      if (top) mark(top[0]);
    }, { root: scroller, rootMargin: '-120px 0px -55% 0px' });
    box.querySelectorAll('.sx-sec').forEach(s => spy.observe(s));
    if (fxStop) fxStop.sync(); else if (fxOn) fxStop = tileFx(box, scroller);
  }
  nav.onclick = (e) => {
    const b = e.target.closest('[data-to]'); if (!b) return;
    const sec = box.querySelector(`[data-sec="${CSS.escape(b.dataset.to)}"]`);
    if (sec) scroller.scrollTo({ top: sec.offsetTop - root.querySelector('#sx-bar').offsetHeight - 8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  function tileBg(e) {
    const c = e.colors || {};
    const a = hex(c.color1), b = hex(c.color2), d = hex(c.color3);
    if (a && d) return `radial-gradient(120% 95% at 50% 22%, ${a} 0%, ${b && b !== 'rgba(0,0,0,1)' ? b : d} 62%, ${d} 100%)`;
    return entryGradient(e) || 'linear-gradient(#2a3150, #161b2e)';
  }

  function tag(badges) {
    const b = badges.find(x => x === 'NEW') || badges.find(x => x.startsWith('BACK')) || badges.find(x => x.startsWith('-')) || badges.find(x => x === 'LAST DAY');
    if (!b) return '';
    const cls = b.startsWith('BACK') ? 'back' : b === 'LAST DAY' ? 'last' : b.startsWith('-') ? 'sale' : 'new';
    const text = b === 'NEW' ? 'New' : b === 'LAST DAY' ? 'Last day' : b.startsWith('BACK') ? b.replace('BACK AFTER ', 'Back after ').replace(/(\d+)Y\+/, '$1y+').replace(/(\d+)D$/, '$1d') : b;
    return `<span class="sx-tag ${cls}">${esc(text)}</span>`;
  }

  // when it leaves, only when that's soon (the last two days); "Last day" already says today
  function leaves(e, badges) {
    const h = (Date.parse(e.outDate) - Date.now()) / 36e5;
    if (!(h > 0) || h > 48) return '';
    const text = h < 1 ? 'Last hour' : h < 24 ? Math.round(h) + 'h left' : '1 day left';
    return `<span class="sx-tag left${h < 24 ? ' soon' : ''}" title="Leaves the shop ${esc(fmtShopDate(e.outDate))}">${text}</span>`;
  }

  // Epic's pictures are square (a few are a little wider); a wide tile (2-4 slots) is far wider than that. Cropping one
  // picture to fill it zooms into a strip of it, so a wide tile shows its pictures whole, side by side (bundles have one
  // per item), standing on the tile's own background, like the game does.
  function art(e, img, w, tracks, scale = 1) {
    if (!img) return '';
    // a single picture stretched well past square shows whole, like a wide tile, instead of zoomed into a strip
    if (tracks || (w === 1 && scale < 1.3)) return `<img class="sx-art" loading="lazy" decoding="async" src="${esc(img)}" alt="">`;
    const renders = [...new Set((e.newDisplayAsset?.renderImages || []).map((r) => r.image).filter(Boolean))].slice(0, w);
    const pics = renders.length ? renders : [img];
    return `<span class="sx-arts n${pics.length}">${pics.map((u) => `<img loading="lazy" decoding="async" src="${esc(u)}" alt="">`).join('')}</span>`;
  }
  // the moving background behind the picture (lib/tilefx.js): one look per series (Icon beat, Marvel halftone, Star
  // Wars stars...), otherwise light rays by rarity, stronger the rarer. Drawn from the tile's own colours.
  const fxOf = (first, tracks) => lookOf(first, tracks);
  // the tile's three gradient colours as numbers, for the shader; the same colours tileBg draws
  const tileRGB = (e, first) => colorsOf(e, rarityStops(first || {}));
  // some pictures are made for a wide tile, background and all (cars and their parts come 1024 x 800; the rest are
  // square): those fill the tile, alone, instead of
  // sitting as a dark box in the middle of it
  box.addEventListener('load', (ev) => {
    const im = ev.target; if (im.tagName !== 'IMG' || !im.parentElement?.classList.contains('sx-arts')) return;
    if (im.naturalWidth > im.naturalHeight * 1.2 && !im.parentElement.classList.contains('cover')) { im.parentElement.classList.add('cover'); im.classList.add('lead'); }
  }, true);
  // what fills a row stretching can't: Polaris's own tile, the time to the next shop and what the wishlist does
  const STAR = '<svg viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M256 20 L292 220 L492 256 L292 292 L256 492 L220 292 L20 256 L220 220 Z"/></svg>';
  const filler = (g) => `<aside class="sx-fill" style="--g:${g.toFixed(3)}" aria-label="Polaris">${STAR}<span class="sx-fill-l">Next shop in</span><b class="sx-fill-cd">${esc(fmtCountdown(Math.max(0, nextRotation() - Date.now())))}</b><small>Star anything on your wishlist and Polaris tells you the day it's back.</small></aside>`;
  function tile(e, i, tracks, scale = 1) {
    const first = e.brItems?.[0];
    const badges = badgeOf.get(e.offerId);
    const owned = locker.size && ownedEntry(e);
    const price = e.finalPrice < 0 || e.finalPrice === 0 ? 'Free' : e.regularPrice > e.finalPrice ? `<s>${e.regularPrice.toLocaleString()}</s>${vbucks(e.finalPrice)}` : vbucks(e.finalPrice);
    const img = entryImage(e);
    const w = tracks ? 1 : Math.min(tileSpan(e), perRow);
    const g = w * scale;   // its share of the row once the row is stretched to the full width
    const items = allItems(e).length;
    const sub = e.tracks?.[0]?.artist || (items > 1 ? `${items} items` : first?.type?.displayValue || '');
    const tint = hex(e.colors?.textBackgroundColor, 0.92) || 'rgba(10,12,24,.9)';
    const [fx, tier] = fxOf(first, tracks);
    return `<article class="sx-tile w${w}${owned ? ' owned' : ''}" data-offer="${esc(e.offerId)}" data-fx="${fx}" data-tier="${tier}" data-c="${tileRGB(e, first)}" tabindex="0" style="--w:${w};--g:${g.toFixed(3)};--i:${Math.min(i, 30)};--rc:${first ? rarityColor(first) : '#5b6b9a'};--tint:${tint};background:${tileBg(e)}" aria-label="${esc(entryName(e))}">
      ${art(e, img, w, tracks, scale)}
      <span class="sx-shine" aria-hidden="true"></span>
      <div class="sx-tags">${tag(badges.filter(b => b !== 'LAST DAY'))}${tracks ? '' : leaves(e, badges)}${owned ? '<span class="sx-tag owned">✓ Owned</span>' : ''}</div>
      ${first ? `<button class="wl-btn sx-wl ${wished.has(first.id) ? 'on' : ''}" data-wl="${esc(first.id)}" title="Wishlist">★</button>` : ''}
      <div class="sx-foot"><h3>${esc(entryName(e))}</h3>${sub && w > 1 ? `<small>${esc(sub)}</small>` : ''}<div class="sx-price">${price}</div></div>
    </article>`;
  }

  // ---- a tile follows the pointer a little, like the locker in game
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.addEventListener('pointermove', (ev) => {
    if (calm) return; const t = ev.target.closest('.sx-tile'); if (!t) return;
    const r = t.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
    t.style.setProperty('--rx', (-y * 7).toFixed(2) + 'deg'); t.style.setProperty('--ry', (x * 9).toFixed(2) + 'deg'); t.style.setProperty('--sx', ((x + 0.5) * 100).toFixed(1) + '%');
  });
  box.addEventListener('pointerout', (ev) => { const t = ev.target.closest('.sx-tile'); if (t && !t.contains(ev.relatedTarget)) { t.style.removeProperty('--rx'); t.style.removeProperty('--ry'); } });
  box.addEventListener('click', (ev) => { if (ev.target.closest('[data-wl]')) return; const t = ev.target.closest('.sx-tile'); if (t) openEntry(entries.find(e => e.offerId === t.dataset.offer)); });
  box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.classList.contains('sx-tile')) openEntry(entries.find(e => e.offerId === ev.target.dataset.offer)); });

  function openEntry(e) {
    if (!e) return;
    const items = allItems(e);
    if (items.length === 1 && e.brItems?.length === 1) return showCosmetic(e.brItems[0], e);
    const first = e.brItems?.[0];
    const worth = (e.brItems || []).reduce((n, i) => n + (single.get(i.id) || 0), 0);
    const allPriced = (e.brItems || []).length > 1 && (e.brItems || []).every(i => single.has(i.id));
    const card = openModal(`
      <div class="modal-l sx-modal-l" style="background:${tileBg(e)}"><img src="${esc(entryImage(e))}" alt=""></div>
      <div class="modal-r"><div class="fn-detail"><div>
        <div class="fn-detail-name">${esc(entryName(e))}</div>
        <div class="fn-detail-type">${first ? rarityPill(first) : ''} ${e.bundle ? 'Bundle' : e.tracks ? 'Jam Track' : esc(e.layout?.name || '')}${locker.size && ownedEntry(e) ? '<span class="d-owned">✓ You own all of it</span>' : ''}</div>
        <div class="fn-item-price">${e.finalPrice <= 0 ? 'Free' : vbucks(e.finalPrice)}${e.regularPrice > e.finalPrice ? ` <s class="grey">${e.regularPrice.toLocaleString()}</s>` : ''}</div>
        ${allPriced && worth > e.finalPrice ? `<div class="sx-save">Saves <b>${(worth - e.finalPrice).toLocaleString()}</b> V-Bucks against buying its items one by one today (${worth.toLocaleString()})</div>` : ''}
        <div class="fn-shop-text">In the shop until ${fmtShopDate(e.outDate)}</div>
        ${e.tracks?.[0] ? `<div class="fn-detail-details"><table class="fn-detail-table"><tr><th>Artist:</th><td>${esc(e.tracks[0].artist)}</td></tr><tr><th>Released:</th><td>${e.tracks[0].releaseYear}</td></tr><tr><th>BPM:</th><td>${e.tracks[0].bpm}</td></tr></table></div>` : ''}
        ${first?.shopHistory?.length ? historyCard(first.shopHistory, first.name) : ''}
        ${items.length > 1 ? `<div class="sx-incl">Includes ${items.length} items</div>
        <div class="bundle-items">${items.map(i => `<div class="item-icon${locker.size && ownsId(locker, i.id) ? ' have' : ''}" data-id="${esc(i.id)}"><div class="item-icon-img"><img src="${esc(i.images?.smallIcon || i.images?.icon || i.albumArt || i.images?.small || '')}" alt=""></div><div class="item-icon-name">${esc(i.name || i.title)}</div>${single.has(i.id) ? `<div class="item-icon-price">${vbucks(single.get(i.id))}</div>` : ''}</div>`).join('')}</div>` : ''}
      </div></div></div>`);
    card.querySelectorAll('.bundle-items .item-icon').forEach(m => m.addEventListener('click', () => { const it = (e.brItems || []).find(i => i.id === m.dataset.id); if (it) showCosmetic(it, e); }));
  }

  // ---- controls
  root.querySelector('.sx-his').onclick = (ev) => {
    const b = ev.target.closest('[data-go]'); if (!b) return;
    const [k, v] = b.dataset.go.split(':');
    if (k === 'o') return openEntry(entries.find(e => e.offerId === v));
    setFilter(v); root.querySelector('#sx-bar').scrollIntoView({ behavior: 'smooth' });
  };
  const setFilter = (f) => { filter = f; root.querySelectorAll('.sx-f').forEach(c => c.classList.toggle('on', c.dataset.f === f)); draw(); };
  root.querySelector('.sx-filters').onclick = (ev) => { const b = ev.target.closest('.sx-f'); if (b) setFilter(b.dataset.f); };
  const qEl = root.querySelector('#q');
  qEl.addEventListener('input', () => { q = qEl.value.trim().toLowerCase(); draw(); });
  const slash = (ev) => { if (ev.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '') && root.isConnected) { ev.preventDefault(); qEl.focus(); } };
  document.addEventListener('keydown', slash);
  root.querySelector('#sort').onchange = (ev) => { sort = ev.target.value; draw(); };
  root.querySelector('#hide-owned')?.addEventListener('change', (ev) => { hideOwned = ev.target.checked; window.fc.store.set('shopHideOwned', hideOwned); draw(); });
  // a new width can fit more or fewer slots in a row
  let lastUnits = 0; const ro = new ResizeObserver(() => { const u = unitsFor(box.clientWidth); if (u !== lastUnits) { lastUnits = u; draw(); } }); ro.observe(box);
  lastUnits = unitsFor(box.clientWidth || 1200);
  draw();
  // a notification about the shop opens on its filter: 'wl' (your wishlist is in) or 'back' (long-lost returns)
  if (window.__navArg && test[window.__navArg]) { const f = window.__navArg; window.__navArg = null; setFilter(f); requestAnimationFrame(() => root.querySelector('#sx-bar')?.scrollIntoView({ block: 'start' })); }

  function openShareShop() {
    const badges = (e) => badgeOf.get(e.offerId) || [];
    const tileOf = (e, f) => { const first = e.brItems?.[0]; return { img: entryImage(e), name: entryName(e), rc: first ? rarityColor(first) : '#3a4466', price: e.finalPrice > 0 ? e.finalPrice.toLocaleString() : 'Free', dim: locker.size && f !== 'mine' ? ownedEntry(e) : false, tag: badges(e).includes('NEW') ? 'New' : badges(e).includes('LAST DAY') && f !== 'last' ? 'Last day' : badges(e).some(b => b.startsWith('BACK')) && f !== 'back' ? 'Back' : '' }; };
    const resets = 'Resets in ' + fmtCountdown(nextRotation() - Date.now()) + '.';
    // one image of the shop, cut down by a test; sections in the game's own order
    const image = (key, label, hint, keep, title, subtitle) => ({ key, group: key === 'v' ? 'This page' : 'Today’s shop', label, hint, build: () => {
      const groups = groupShop(entries.filter(keep));
      const shown = groups.reduce((n, g) => n + g.entries.length, 0);
      const total = groups.reduce((n, g) => n + g.entries.reduce((m, e) => m + Math.max(0, e.finalPrice || 0), 0), 0);
      return { kind: 'list', file: 'shop-' + key, kicker: 'Item shop · ' + dateStr, title, subtitle,
        stats: [{ v: shown.toLocaleString(), k: 'offers' }, { v: total.toLocaleString(), k: 'V-Bucks for all of it' }, { v: groups.reduce((n, g) => n + g.entries.filter(e => badges(e).includes('NEW')).length, 0), k: 'new today' }],
        sections: groups.map(g => ({ title: g.name, count: g.entries.length, items: g.entries.map(e => tileOf(e, key)) })), empty: 'Nothing here today.' };
    } });
    const label = FILTERS.find(f => f[0] === filter)?.[1] || 'All';
    const viewSub = q ? 'Matching “' + q + '”' + (hideOwned ? ', leaving out what I own.' : '.') : hideOwned ? 'Leaving out what I own. ' + resets : resets;
    const offers = (n) => n.toLocaleString() + (n === 1 ? ' offer' : ' offers');
    const choices = [
      image('v', 'This view', 'The filter and search on screen' + (filter === 'all' && !q ? '' : ': ' + (q ? '“' + q + '”' : label)), matches, filter === 'all' ? "Today's item shop" : label, viewSub),
      image('all', 'The whole shop', offers(entries.length) + ', every section', () => true, "Today's item shop", resets),
      hl.news.length ? image('new', 'New today', offers(hl.news.length) + ' never sold before', test.new, 'New in the shop', 'In the item shop for the first time. ' + resets) : null,
      hl.leaving.length ? image('last', 'Leaving today', offers(hl.leaving.length) + ' gone at the reset', test.last, 'Last day in the shop', 'Gone when the shop resets. ' + resets) : null,
      countFor('back') ? image('back', 'Back after a long wait', offers(countFor('back')) + ' not seen for a long while', test.back, 'Back in the shop', 'Returning after a long time away. ' + resets) : null,
      wishedHere.length ? image('wl', 'From my wishlist', wishedHere.length + ' of your wishlist items are in today', test.wl, 'My wishlist is in the shop', resets) : null,
      locker.size ? image('mine', 'What I don’t own yet', offers(entries.filter(e => !ownedEntry(e)).length) + ' with something new for you', (e) => !ownedEntry(e), 'What I still need', 'Offers with at least one item that is not in my locker. ' + resets) : null,
    ];
    openShare({ title: 'Share the item shop', choices });
  }

  return () => { clearInterval(timer); spy?.disconnect(); fxStop?.(); ro.disconnect(); document.removeEventListener('keydown', slash); if (waitCleanup) waitCleanup(); };
}

// Between the reset and the moment Epic serves the new shop: a skeleton that breathes, never yesterday's shop.
// Is this the shop for today? Right after the 00:00 UTC reset fortnite-api can still answer with yesterday's shop, and
// for a few minutes even give it today's date: a shop counts only when it's dated today and its offers aren't the very
// same as the last shop seen on an earlier day (offers by id, remembered for the last few days).
const SEEN = 'polaris.shopSeen';
const dayOf = (iso) => String(iso || '').slice(0, 10);
function seenShops() { try { return JSON.parse(localStorage.getItem(SEEN) || '{}'); } catch { return {}; } }
const isNewShop = (shop) => shopIsNew(shop, new Date().toISOString().slice(0, 10), seenShops());
function rememberShop(shop) {
  const seen = seenShops(); seen[dayOf(shop.date)] = offersOf(shop);
  const keep = Object.keys(seen).sort().slice(-4);
  try { localStorage.setItem(SEEN, JSON.stringify(Object.fromEntries(keep.map((d) => [d, seen[d]])))); } catch { /* storage full */ }
}

// Until today's shop is up: "Fetching the new shop", asking fortnite-api directly every 8 seconds (past any cache), and
// switching over the moment it's the real new shop.
function renderWaiting(root, why = 'reset') {
  const since = Date.now();
  const down = why === 'down';
  const tiles = Array.from({ length: 14 }, (_, i) => `<i class="sxw-t" style="--i:${i};--w:${i % 5 === 0 ? 2 : 1}"></i>`).join('');
  const msg = (min) => down
    ? (min ? `The shop data still isn't answering (${min} min). Polaris keeps trying and shows the shop the moment it's back.` : `The shop data isn't answering right now. Polaris keeps trying and shows the shop the moment it's back.`)
    : (min >= 2 ? `Epic is still putting the new shop up (${min} min). It usually takes a few minutes; Polaris shows it the moment it's live.` : `The shop reset at 00:00 UTC and the new one isn't out yet. Polaris checks every few seconds and shows it the moment it's live.`);
  root.innerHTML = `
    <div class="sxw">
      <div class="sxw-stage" aria-hidden="true"><i class="sxw-halo"></i><svg class="sxw-star" viewBox="0 0 512 512"><defs><linearGradient id="sw-g" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#7df9ff"/><stop offset=".5" stop-color="#2cc9e8"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs><path fill="url(#sw-g)" d="M256 20 L292 220 L492 256 L292 292 L256 492 L220 292 L20 256 L220 220 Z"/></svg></div>
      <h1 class="sxw-h">Fetching the ${down ? '' : 'new '}shop</h1>
      <p class="sxw-p" id="sw-sub" role="status">${msg(0)}</p>
      <div class="sxw-time"><span>Checking for</span><b id="sw-t">0:00</b></div>
      <div class="sxw-grid" aria-hidden="true">${tiles}</div>
    </div>`;
  let live = true, busy = false;
  const sub = root.querySelector('#sw-sub'), t = root.querySelector('#sw-t');
  const check = async () => {
    if (!live || busy) return; busy = true;
    try {
      // Epic's catalog through api.polaris.fm: an unchanged copy answers in a few bytes, so this can ask every 2 seconds
      const r = await shopNow({ fresh: true });
      if (live && isNewShop(r.data)) { live = false; navigate('shop'); }
    } catch { /* still down: the next try */ } finally { busy = false; }
  };
  let shownMin = 0;
  const tick = setInterval(() => {
    const s = Math.round((Date.now() - since) / 1000), m = Math.floor(s / 60);
    if (t) t.textContent = `${m}:${String(s % 60).padStart(2, '0')}`;
    if (sub && m !== shownMin) { shownMin = m; sub.textContent = msg(m); }
  }, 1000);
  const poll = setInterval(check, 2000); check();
  window.fc.onDataChanged?.((kinds) => { if (live && kinds.includes('shop')) check(); });
  return () => { live = false; clearInterval(tick); clearInterval(poll); };
}
