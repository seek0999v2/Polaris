// Wrapped as a story: full-screen slides, one stat each, tapped or played through like a year-in-review should be.
// Every number on a slide is a number from the page (wrapped-lib); nothing here is invented, only said out loud.
import { esc } from '../app.js';

const DUR = 6500; // ms per slide
const fmt = (n) => Math.round(n || 0).toLocaleString();
const hrs = (m) => (m || 0) / 60;
const one = (n, w, many) => `${fmt(n)} ${n === 1 ? w : (many || w + 's')}`;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// small drawings the slides share: the gift bow, the Victory umbrella, a V-Bucks coin
const BOW = '<svg class="ws-bow" viewBox="0 0 200 150" aria-hidden="true"><path d="M100 72C78 30 26 6 14 30 2 54 40 84 100 72z" fill="var(--bowA)"/><path d="M100 72c22-42 74-66 86-42 12 24-26 54-86 42z" fill="var(--bowA)"/><path d="M100 72C80 46 42 32 34 46c-8 14 24 30 66 26zM100 72c20-26 58-40 66-26 8 14-24 30-66 26z" fill="var(--bowB)"/><path d="M92 76l-28 62 24-9 10 17 6-66zM108 76l28 62-24-9-10 17-6-66z" fill="var(--bowA)"/><rect x="85" y="57" width="30" height="30" rx="10" fill="var(--bowB)"/></svg>';
const UMBRELLA = '<svg class="ws-icon umb" viewBox="0 0 120 120" aria-hidden="true"><path d="M60 16C30 16 8 38 6 64c8-8 16-8 24 0 8-8 18-8 26 0 8-8 18-8 26 0 8-8 16-8 24 0 0 0 0 0 8 0C112 38 90 16 60 16z" fill="currentColor"/><path d="M58 64v32a10 10 0 0 1-20 0" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M60 16V6" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg>';
const COIN = '<svg class="ws-coin" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#2c6cf0"/><circle cx="20" cy="20" r="14" fill="#5b98ff"/><path d="M12.5 11h5l2.5 8 2.5-8h5L21 30h-2z" fill="#fff"/></svg>';
const RARE = { common: '#7d8896', uncommon: '#4fa83d', rare: '#2f8fe8', epic: '#a04be6', legendary: '#e8832f', mythic: '#d9a92b', exotic: '#2fb9d0' };
const tile = (c) => (c?.series?.colors?.[0] ? '#' + String(c.series.colors[0]).slice(0, 6) : RARE[String(c?.rarity?.value || '').toLowerCase()] || '#7d8896');
// a big number with two outlined echoes stacked behind it
const big = (n, cls = '') => `<div class="ws-num ${cls}" style="--d:1"><span class="e2" aria-hidden="true">${fmt(n)}</span><span class="e1" aria-hidden="true">${fmt(n)}</span><span class="v" data-n="${n}">0</span></div>`;
const sticker = (html, cls, style) => `<div class="ws-stk ${cls || ''}" style="${style || ''}">${html}</div>`;

// the slides for a year: only the ones its numbers can carry
function slides(d) {
  const { w, name, hero, seasonImg, outfits } = d;
  const t = w.total, has = w.hasStats && !w.partial, out = [];
  const ranked = w.seasons.slice().sort((a, b) => (b.level || 0) - (a.level || 0) || (b.wins || 0) - (a.wins || 0));
  const top = ranked[0];
  const modes = (has ? w.modes : []).filter((m) => m.minutes > 0);
  const lead = modes[0];
  const leadShare = lead && t.minutes ? lead.minutes / t.minutes : 0;
  const asOf = w.live ? `So far, as of ${new Date(w.built).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'The whole year';

  out.push({ cls: 's-ink intro', html: `
    <div class="ws-gift" aria-hidden="true"><i class="l"></i><i class="r"></i>${BOW}</div>
    <div class="ws-bg rings"></div>
    <div class="ws-rb v"></div><div class="ws-rb h"></div>${BOW}
    ${hero ? `<img class="ws-cut intro" src="${esc(hero.img)}" alt="" style="--d:3">` : ''}
    <div class="ws-copy">
      <span class="ws-pill">${esc(name || 'Your account')}</span>
      <div class="ws-year" style="--d:1"><span class="e2" aria-hidden="true">${w.year}</span><span class="e1" aria-hidden="true">${w.year}</span><span class="v">${w.year}</span></div>
      <p class="ws-lead" style="--d:2">Your year in Fortnite,<br>unwrapped.</p>
      <p class="ws-small" style="--d:2">${asOf}</p>
    </div>` });

  if (has) {
    const days = hrs(t.minutes) / 24;
    out.push({ cls: 's-blue hours', html: `
      <div class="ws-bg stripes"></div>
      <div class="ws-sun"><i></i><i></i><i></i></div>
      <div class="ws-rb d1"></div>
      <div class="ws-copy">
        <p class="ws-kick">You spent</p>
        ${big(Math.round(hrs(t.minutes)))}
        <p class="ws-unit" style="--d:2">hours in the storm</p>
        <p class="ws-sub" style="--d:3">${lead ? `${fmt(hrs(lead.minutes))} of them in ${esc(lead.mode)}. ` : ''}About ${fmt(t.minutes / Math.max(1, t.matches))} minutes a match.</p>
      </div>
      ${days >= 1 ? sticker(`<b>${days.toFixed(1)}</b><small>days straight</small>`, 'gold round', '--r:-8deg;right:10cqw;top:58cqh;--d:4') : ''}` });

    const per = t.matches > 780 ? Math.ceil(t.matches / 600) : 1;
    const cells = Math.ceil(t.matches / per), wins = Math.min(cells, Math.round(t.wins / per));
    out.push({ cls: 's-gold wins', html: `
      <div class="ws-bg dots"></div>
      ${UMBRELLA}
      <div class="ws-copy">
        <p class="ws-kick">${one(t.matches, 'match', 'matches')}, and</p>
        ${big(t.wins, 'ink')}
        <p class="ws-unit" style="--d:2">${t.wins === 1 ? 'Victory Royale' : 'Victory Royales'}</p>
        <div class="ws-waffle" style="--d:3;--cols:${Math.ceil(Math.sqrt(cells * 1.6))}">${Array.from({ length: wins }, (_, k) => `<i class="w" style="--k:${k}"></i>`).join('')}${'<i></i>'.repeat(cells - wins)}</div>
        <p class="ws-sub" style="--d:4">Each square is ${per === 1 ? 'a match' : per + ' matches'}. The dark ones are wins.</p>
      </div>
      ${t.wins ? sticker(`<small>a win every</small><b>${(t.matches / t.wins).toFixed(1)}</b><small>matches</small>`, 'coral round', '--r:9deg;right:7cqw;top:15cqh;--d:3') : ''}` });

    out.push({ cls: 's-coral kills', html: `
      <div class="ws-scope"><i></i><i></i><i></i><b></b><b></b></div>
      <div class="ws-rb d2"></div>
      <div class="ws-copy">
        <p class="ws-kick">You took out</p>
        ${big(t.kills)}
        <p class="ws-unit" style="--d:2">${t.kills === 1 ? 'player' : 'players'}</p>
        <div class="ws-chips" style="--d:3">
          ${t.matches ? `<div><b>${(t.kills / t.matches).toFixed(1)}</b><span>a match</span></div>` : ''}
          <div><b>${fmt(t.outlived)}</b><span>players outlived</span></div>
        </div>
      </div>` });

    if (modes.length) {
      const shown = modes.slice(0, 5);
      out.push({ cls: 's-lime modes', html: `
        <div class="ws-bg halftone"></div>
        <div class="ws-copy">
          <p class="ws-kick">Where you played</p>
          <div class="ws-title" style="--d:1">${leadShare >= 0.5 ? `${esc(lead.mode)}<br>was home.` : 'A bit of<br>everything.'}</div>
          <div class="ws-modes" style="--d:2">${shown.map((m, i) => { const p = m.minutes / t.minutes * 100; return `<div class="ws-mode ${i ? '' : 'lead'}" style="--i:${i}"><div><b>${esc(m.mode)}</b><span>${p >= 1 ? Math.round(p) + '%' : '&lt;1%'}</span></div><i><u style="--p:${Math.max(p, 1.5).toFixed(1)}%"></u></i></div>`; }).join('')}</div>
          <p class="ws-sub" style="--d:3">Share of your ${fmt(hrs(t.minutes))} hours.${w.inputs[0] && w.inputs[0].minutes / t.minutes > 0.6 ? ` Mostly on ${esc(w.inputs[0].label.toLowerCase())}.` : ''}</p>
        </div>` });
    }
  }

  if (top) {
    const img = seasonImg(top.n), nm = top.name || top.label;
    const row = (esc(nm) + ' · ').repeat(4);
    out.push({ cls: 's-pink season', html: `
      <div class="ws-echo" aria-hidden="true"><span>${row}</span><span>${row}</span><span>${row}</span><span>${row}</span></div>
      <div class="ws-rb h low"></div>
      ${img ? `<figure class="ws-art"><img src="${esc(img)}" alt="${esc(nm)} key art"></figure>` : ''}
      <div class="ws-copy">
        <p class="ws-kick">Your biggest season</p>
        <div class="ws-title big" style="--d:1">${esc(nm)}</div>
        ${top.name ? `<p class="ws-small dark" style="--d:1">${esc(top.label)}</p>` : ''}
        <div class="ws-facts" style="--d:2">
          <div><b data-n="${top.level || 0}">0</b><span>level</span></div>
          ${top.wins != null ? `<div><b data-n="${top.wins}">0</b><span>${top.wins === 1 ? 'win' : 'wins'}</span></div>` : ''}
          ${top.pass != null ? `<div><b>${fmt(top.pass)}</b><span>pass tier</span></div>` : ''}
        </div>
      </div>
      ${ranked.length > 1 ? sticker(`<b>${fmt(w.levels)}</b><small>levels across ${w.seasons.length} seasons</small>`, 'ink', '--r:-5deg;left:7cqw;bottom:8cqh;--d:3') : ''}` });
  }

  if (w.locker.added) {
    const pics = outfits.slice(-6).reverse();
    out.push({ cls: 's-blue locker', html: `
      <div class="ws-bg stripes"></div>
      <div class="ws-copy">
        <p class="ws-kick">Into the locker</p>
        ${big(w.locker.added)}
        <p class="ws-unit" style="--d:2">new ${w.locker.added === 1 ? 'item' : 'items'}${outfits.length ? `, ${one(outfits.length, 'outfit')}` : ''}</p>
      </div>
      ${pics.length ? `<div class="ws-tiles">${pics.map((c, i) => `<figure style="--i:${i};--t:${tile(c)};--r:${[-4, 3, -2, 5, -5, 2, -3, 4, -1][i % 9]}deg"><img src="${esc(c.images?.icon || c.images?.smallIcon || '')}" alt="" title="${esc(c.name)}"></figure>`).join('')}</div>` : ''}
      ${w.vbucks.spent ? sticker(`${COIN}<b>${fmt(w.vbucks.spent)}</b><small>V-Bucks spent</small>`, 'snow row', '--r:-3deg;left:8cqw;bottom:6cqh;--d:4') : ''}` });
  }

  out.push({ cls: 's-ink end', end: true, html: `
    <div class="ws-bg rings"></div>
    <div class="ws-end">
      <div class="ws-card-wrap"><canvas class="ws-card" width="1080" height="1920"></canvas></div>
      <div class="ws-end-acts"><button class="ws-btn main" data-act="save">Save image</button><button class="ws-btn" data-act="copy">Copy</button><button class="ws-btn" data-act="replay">Replay</button></div>
    </div>` });
  return out;
}

function countUp(el) {
  const to = Number(el.dataset.n) || 0;
  if (reduced() || to < 2) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), len = 1100;
  const step = (t) => { const k = Math.min(1, (t - t0) / len), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to * e); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
  requestAnimationFrame(step);
  setTimeout(() => { if (el.isConnected) el.textContent = fmt(to); }, len + 200); // the real number, even if frames stall
}

// d: { w, name, hero: { img } | null, seasonImg(n), outfits: [cosmetic], drawCard(canvas), onSave(canvas), onCopy(canvas) }
export function playStory(d) {
  document.getElementById('wr-story')?.remove();
  const list = slides(d);
  const el = document.createElement('div');
  el.id = 'wr-story'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `Your ${d.w.year} Fortnite Wrapped`);
  el.innerHTML = `<div class="ws-stage">
    <div class="ws-bars">${list.map(() => '<i><b></b></i>').join('')}</div>
    <button class="ws-x" title="Close" aria-label="Close">✕</button>
    <div class="ws-slot"></div>
    <button class="ws-tap prev" aria-label="Previous"></button><button class="ws-tap next" aria-label="Next"></button>
  </div>`;
  document.body.append(el);
  const slot = el.querySelector('.ws-slot'), bars = [...el.querySelectorAll('.ws-bars b')], stage = el.querySelector('.ws-stage');
  let i = -1, elapsed = 0, last = 0, paused = false, raf = 0, holdTimer = 0;

  function show(n) {
    const back = n < i;
    if (n < 0) n = 0;
    if (n === i) return;
    if (n >= list.length) return;
    i = n; elapsed = 0;
    bars.forEach((b, k) => { b.style.width = k < i ? '100%' : '0%'; });
    const s = list[i];
    const node = document.createElement('div');
    node.className = `ws-slide ${s.cls}`; node.innerHTML = s.html;
    stage.dataset.tone = /s-gold|s-lime|s-pink/.test(s.cls) ? 'light' : 'dark';
    const prev = slot.lastElementChild;
    node.classList.add(back ? 'from-left' : 'from-right');
    if (prev && !reduced()) { prev.classList.add('leaving'); slot.append(node); for (const old of [...slot.children].slice(0, -2)) old.remove(); setTimeout(() => { if (prev.isConnected) prev.remove(); }, 650); }
    else slot.replaceChildren(node);
    if (!prev) node.classList.add('first');
    void node.offsetWidth; node.classList.add('in');
    node.querySelectorAll('[data-n]').forEach((x) => setTimeout(() => countUp(x), reduced() ? 0 : 250));
    el.querySelector('.ws-tap.next').hidden = !!s.end;
    if (s.end) {
      bars[i].style.width = '100%';
      const c = node.querySelector('.ws-card');
      d.drawCard(c).catch((e) => console.error('wrapped card', e));
      node.querySelector('[data-act="save"]').onclick = (e) => { e.stopPropagation(); d.onSave(c); };
      node.querySelector('[data-act="copy"]').onclick = (e) => { e.stopPropagation(); d.onCopy(c); };
      node.querySelector('[data-act="replay"]').onclick = (e) => { e.stopPropagation(); show(0); };
    }
  }
  function tick(now) {
    if (!el.isConnected) return;
    const s = list[i];
    const dt = last ? Math.min(100, now - last) : 0; last = now;
    if (s && !s.end) {
      if (!paused && !document.hidden) elapsed += dt;
      const k = Math.min(1, elapsed / DUR);
      bars[i].style.width = (k * 100).toFixed(2) + '%';
      if (k >= 1 && !paused) show(i + 1);
    }
    raf = requestAnimationFrame(tick);
  }
  function close() { cancelAnimationFrame(raf); document.removeEventListener('keydown', key, true); el.classList.add('out'); setTimeout(() => el.remove(), reduced() ? 0 : 180); }
  function key(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); show(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(i - 1); }
  }
  // hold anywhere to pause, tap the left side to go back, anywhere else to go on
  let downAt = 0;
  for (const side of el.querySelectorAll('.ws-tap')) {
    side.addEventListener('pointerdown', () => { downAt = performance.now(); holdTimer = setTimeout(() => { paused = true; el.classList.add('paused'); }, 220); });
    side.addEventListener('pointerup', () => { clearTimeout(holdTimer); const wasHold = performance.now() - downAt > 220; paused = false; el.classList.remove('paused'); if (!wasHold) show(side.classList.contains('prev') ? i - 1 : i + 1); });
    side.addEventListener('pointerleave', () => { clearTimeout(holdTimer); paused = false; el.classList.remove('paused'); });
  }
  el.querySelector('.ws-x').onclick = close;
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  document.addEventListener('keydown', key, true);
  show(0); raf = requestAnimationFrame(tick);
  return { close, show, count: list.length };
}
