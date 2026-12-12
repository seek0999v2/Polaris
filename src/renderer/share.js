// Renders one share card from a payload, waits for its fonts and images, then reports its height so main can capture it.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOGO = '../../build/icon.png';
const CROWN = '<svg viewBox="0 0 24 24"><path d="M3.5 8.5l4.2 3.3L12 5l4.3 6.8 4.2-3.3-1.7 10H5.2z"/></svg>';

function ring(have, total) {
  const pct = total ? Math.max(0, Math.min(1, have / total)) : 0, R = 84, C = 2 * Math.PI * R;
  return `<div class="ring"><svg viewBox="0 0 200 200"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7df9ff"/><stop offset=".55" stop-color="#2cc9e8"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>
    <circle cx="100" cy="100" r="${R}" class="ring-bg"/><circle cx="100" cy="100" r="${R}" class="ring-fg" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}"/></svg>
    <div class="ring-txt"><b>${Math.round(pct * 100)}<small>%</small></b><span>${have.toLocaleString()} of ${total.toLocaleString()}</span></div></div>`;
}

function render(p) {
  const card = document.getElementById('card');
  const stats = (p.stats || []).filter(s => s && s.v != null && s.v !== '');
  const tile = (it) => `<figure class="t ${it.mastered ? 'm' : ''} ${it.dim ? 'dim' : ''}" style="--rc:${esc(it.rc || '#3a4466')}">
      ${it.img ? `<img src="${esc(it.img)}" alt="">` : ''}
      ${it.tag ? `<span class="t-tag">${esc(it.tag)}</span>` : ''}${it.price != null ? `<span class="t-price${it.money ? ' money' : ''}">${esc(it.price)}</span>` : ''}${it.mastered ? `<span class="t-crown">${CROWN}</span>` : ''}
      <figcaption>${esc(it.name || '')}</figcaption></figure>`;
  const rows = (s) => `<section class="sec">${s.title ? `<h2>${esc(s.title)}${s.count != null ? `<span>${esc(s.count)}</span>` : ''}</h2>` : ''}<div class="rows ${s.cols === 2 ? 'two' : ''}">${s.rows.map(r => `<div class="row ${r.done ? 'done' : ''}">${r.img ? `<img src="${esc(r.img)}" alt="">` : ''}<div class="row-main"><div class="row-top">${r.tag ? `<i class="row-tag" style="--tc:${esc(r.tagColor || '#7df9ff')}">${esc(r.tag)}</i>` : ''}<b>${esc(r.label)}</b><span class="row-v ${r.dir > 0 ? 'up' : r.dir < 0 ? 'down' : ''}">${esc(r.value ?? '')}</span></div>${r.sub ? `<div class="row-sub">${esc(r.sub)}</div>` : ''}${r.bar != null ? `<div class="row-bar"><i style="width:${Math.round(Math.max(0, Math.min(1, r.bar)) * 100)}%"></i></div>` : ''}</div></div>`).join('')}</div>${s.more > 0 ? `<div class="rows-more">and ${s.more.toLocaleString()} more</div>` : ''}</section>`;
  const image = (s) => `<section class="sec">${s.title ? `<h2>${esc(s.title)}</h2>` : ''}<div class="bigimg"><img src="${esc(s.src)}" alt=""></div>${s.legend?.length ? `<div class="legend">${s.legend.map(l => `<span>${l.icon ? `<img src="${esc(l.icon)}" alt="">` : `<i style="background:${esc(l.color || '#7df9ff')}"></i>`}<b>${esc(l.label)}</b>${l.count != null ? `<em>${esc(l.count)}</em>` : ''}</span>`).join('')}</div>` : ''}</section>`;
  const bars = (s) => { const max = Math.max(1, ...s.bars.map(b => b.value)); return `<section class="sec">${s.title ? `<h2>${esc(s.title)}</h2>` : ''}<div class="chart"><div class="chart-bars">${s.bars.map(b => `<div class="cb ${b.best ? 'best' : ''}"><i style="height:${(b.value / max * 100).toFixed(1)}%"></i>${b.best ? `<em>${esc(b.value)}</em>` : ''}</div>`).join('')}</div><div class="chart-x">${s.bars.map((b, i) => `<span>${i % Math.ceil(s.bars.length / 12) === 0 || i === s.bars.length - 1 ? esc(b.label) : ''}</span>`).join('')}</div></div>${s.caption ? `<p class="cap">${esc(s.caption)}</p>` : ''}</section>`; };
  const VSTATE = { have: 'Have it', mastered: 'Mastered', missing: 'Still to find', need: 'To find', want: 'On my wishlist' };
  const chip = (v) => `<div class="vv ${v.state}"><div class="vc ${v.state}">${v.img ? `<img src="${esc(v.img)}" alt="">` : ''}${v.state === 'mastered' ? `<em>${CROWN}</em>` : v.want ? '<em class="star">★</em>' : ''}</div><span>${esc(v.label)}</span></div>`;
  const sprites = (s) => !s.sprites?.length ? '' : `<section class="sec">
      ${s.title ? `<h2>${esc(s.title)}<span>${(s.count ?? s.sprites.length).toLocaleString()}</span></h2>` : ''}
      ${s.legend?.length ? `<div class="sp-legend">${s.legend.map(k => `<span><i class="vc ${k}"></i>${VSTATE[k]}</span>`).join('')}</div>` : ''}
      <div class="spg">${s.sprites.map(sp => `<div class="spc" style="--rc:${esc(sp.rc || '#9aa3c7')}">
        <div class="spc-art">${sp.img ? `<img src="${esc(sp.img)}" alt="">` : ''}</div>
        <div class="spc-body"><div class="spc-h"><b>${esc(sp.name)}</b>${sp.meta ? `<span>${esc(sp.meta)}</span>` : ''}</div><div class="spc-vars">${sp.variants.map(chip).join('')}</div></div>
      </div>`).join('')}${s.more > 0 ? `<div class="spc more" data-n="${s.more}"><b>+${s.more.toLocaleString()}</b>more sprites</div>` : ''}</div>
    </section>`;
  // a locker wall: hundreds of small tiles, grouped by rarity or series
  const wtile = (it) => `<figure class="w trim${it.dim ? ' dim' : ''}${it.mastered ? ' m' : ''}" style="--rc:${esc(it.rc || '#3a4466')}">${it.img ? `<img src="${esc(it.img)}" alt="" loading="eager">` : ''}${it.tag ? `<span class="w-tag">${esc(it.tag)}</span>` : ''}${it.price != null ? `<span class="w-price${it.money ? ' money' : ''}">${esc(it.price)}</span>` : ''}<figcaption>${esc(it.name || '')}</figcaption></figure>`;
  const wall = (s) => !s.items?.length ? '' : `<section class="sec wall-sec">${s.title ? `<h3 style="--rc:${esc(s.rc || '#9aa3c7')}">${esc(s.title)}<span>${(s.count ?? s.items.length).toLocaleString()}</span></h3>` : ''}${s.legend?.length ? `<div class="wall-legend">${s.legend.map(g => `<span style="--rc:${esc(g.rc)}"><i></i>${esc(g.label)}<b>${g.count.toLocaleString()}</b></span>`).join('')}</div>` : ''}<div class="wall" style="--cols:${Number(p.cols) || 12}">${s.items.map(wtile).join('')}${s.more > 0 ? `<figure class="w more" data-n="${s.more}"><b>+${s.more.toLocaleString()}</b><span>more</span></figure>` : ''}</div></section>`;
  // completed sets: the set's outfit big, the rest of its pieces small beside it
  const SETMAX = p.phone ? 6 : 10;
  const setCard = (st) => `<div class="set trim" style="--rc:${esc(st.rc || '#3a4466')}"><div class="set-hero">${st.img ? `<img src="${esc(st.img)}" alt="">` : ''}</div>
    <div class="set-body"><div class="set-h"><b>${esc(st.name)}</b><span>${st.count} of ${st.count}</span></div>
    <div class="set-items">${st.items.slice(0, SETMAX).map(it => `<i style="--rc:${esc(it.rc || '#3a4466')}">${it.img ? `<img src="${esc(it.img)}" alt="">` : ''}</i>`).join('')}${st.items.length > SETMAX ? `<i class="n">+${st.items.length - SETMAX}</i>` : ''}</div></div></div>`;
  const sets = (s) => !s.sets?.length ? '' : `<section class="sec wall-sec">${s.title ? `<h3 style="--rc:${esc(s.rc || '#9aa3c7')}">${esc(s.title)}<span>${(s.count ?? s.sets.length).toLocaleString()}</span></h3>` : ''}<div class="sets" style="--scols:${Number(s.cols) || 4}">${s.sets.map(setCard).join('')}</div></section>`;
  const anySection = (s) => s.type === 'sets' ? sets(s) : s.type === 'wall' ? wall(s) : s.type === 'sprites' ? sprites(s) : s.type === 'rows' ? (s.rows?.length ? rows(s) : '') : s.type === 'image' ? image(s) : s.type === 'bars' ? (s.bars?.length ? bars(s) : '') : section(s);
  const section = (s) => !s.items?.length ? '' : `<section class="sec">
      ${s.title ? `<h2>${esc(s.title)}<span>${(s.count ?? s.items.length).toLocaleString()}</span></h2>` : ''}
      <div class="grid" style="--gcols:${Number(p.gcols) || 8}">${s.items.map(tile).join('')}${s.more > 0 ? `<figure class="t more" data-n="${s.more}"><b>+${s.more.toLocaleString()}</b><figcaption>more</figcaption></figure>` : ''}</div>
    </section>`;
  const side = p.lineup?.length ? `<div class="lineup">${[3, 1, 0, 2, 4].map(i => p.lineup[i]).filter(Boolean).map((f, i) => `<div class="fig p${[3, 1, 0, 2, 4][i]}" style="--rc:${esc(f.rc || '#8b5cf6')}"><img src="${esc(f.img)}" alt=""></div>`).join('')}</div>`
    : p.progress?.total ? ring(p.progress.have, p.progress.total) : '';
  card.className = `kind-${p.kind || 'list'}${p.phone ? ' phone' + (p.fixed ? '' : ' tall') : ''} theme-${/^[a-z]+$/.test(p.theme || '') ? p.theme : 'polaris'}${p.nonames ? ' nonames' : ''}${(p.cols || 0) >= (p.phone ? 9 : 26) ? ' tiny' : ''}`;
  if (p.width) for (const el of [document.documentElement, document.body, card]) el.style.width = Number(p.width) + 'px';
  card.innerHTML = `
    <div class="glow g1"></div><div class="glow g2"></div><div class="sky"></div>
    <header class="top">
      <div class="brand"><img src="${LOGO}" alt=""><b>Polaris</b></div>
      <div class="top-r">${p.footer ? `<span class="who">${esc(p.footer.replace(/^by /, ''))}</span>` : ''}<span>${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span></div>
    </header>
    <section class="hero ${side ? 'has-side' : ''}">
      <div class="hero-l">
        ${p.kicker ? `<div class="kicker">${esc(p.kicker)}</div>` : ''}
        <h1>${esc(p.title || 'Polaris')}</h1>
        ${p.subtitle ? `<p class="sub">${esc(p.subtitle)}</p>` : ''}
        ${stats.length ? `<div class="stats">${stats.map(s => `<div class="stat"><b>${esc(s.v)}</b><span>${esc(s.k)}</span></div>`).join('')}</div>` : ''}
      </div>
      ${side ? `<div class="hero-r">${side}</div>` : ''}
    </section>
    ${p.phone ? '<div class="fill">' : ''}${(p.sections || []).map(anySection).join('')}
    ${p.empty && !(p.sections || []).some(s => s.items?.length || s.sets?.length || s.sprites?.length || s.rows?.length || s.bars?.length || s.src) ? `<p class="empty">${esc(p.empty)}</p>` : ''}${p.phone ? '</div>' : ''}
    <footer class="foot"><span>Made with <b>Polaris</b>, the free Fortnite companion</span><span>Not affiliated with Epic Games</span></footer>`;
}

// Phone size: the card is a fixed 9:16. Whatever does not fit is dropped, and the last tile left says how many more.
function trim() {
  const fill = document.querySelector('.fill'); if (!fill) return 0;
  let extra = 0; fill.querySelectorAll('.w.more[data-n]').forEach(m => { extra += Number(m.dataset.n) || 0; });
  const all = [...fill.querySelectorAll('.trim')], bottom = fill.getBoundingClientRect().bottom;
  if (extra) { fill.querySelectorAll('.w.more[data-n]').forEach(m => m.remove()); }
  for (const el of all) if (el.getBoundingClientRect().bottom > bottom + 0.5) el.remove();
  fill.querySelectorAll('.sec').forEach(s => { if (!s.querySelector('.trim')) s.remove(); });
  const left = [...fill.querySelectorAll('.trim')], hidden = all.length - left.length;
  if ((hidden > 0 || extra > 0) && left.length) {
    const last = left[left.length - 1], more = document.createElement('div');
    more.className = last.classList.contains('set') ? 'set more' : 'w more';
    more.innerHTML = `<b>+${(hidden + extra + 1).toLocaleString()}</b><span>more</span>`;
    last.replaceWith(more);
  }
  return hidden;
}

// Try a few tile heights and keep the one that leaves the least empty space under the last row.
const FITS = [{ ar: .86, seth: 104 }, { ar: .9, seth: 112 }, { ar: .94, seth: 120 }, { ar: .98, seth: 128 }, { ar: 1.03, seth: 136 }, { ar: .82, seth: 96 }, { ar: .78, seth: 144 }, { ar: .74, seth: 152 }];
function phoneFit(p0) {
  const card = document.getElementById('card');
  let p = p0;
  if (p0.fitAll) {
    // the fewest columns that show every tile; past 20 the tiles are too small to see, so the rest becomes "+N more"
    for (let cols = p0.cols || 5; cols <= 20; cols++) {
      p = { ...p0, cols };
      const hid = FITS.map(f => { render(p); card.style.setProperty('--ar', f.ar); card.style.setProperty('--seth', f.seth + 'px'); return trim(); });
      if (hid.some(h => h === 0)) break;
    }
  }
  const apply = (f) => { render(p); card.style.setProperty('--ar', f.ar); card.style.setProperty('--seth', f.seth + 'px'); return trim(); };
  const left = () => { const fill = document.querySelector('.fill'); if (!fill) return 0; const els = fill.querySelectorAll('.trim, .more'); if (!els.length) return 0;
    return fill.getBoundingClientRect().bottom - Math.max(...[...els].map(el => el.getBoundingClientRect().bottom)); };
  let best = null;
  for (const f of FITS) { const hid = apply(f); const l = left(); if (!best || hid < best.hid || (hid === best.hid && l < best.l - 1)) best = { f, l, hid }; }
  apply(best.f);
}

async function settle() {
  const imgs = [...document.images];
  await Promise.race([
    Promise.all([document.fonts.ready, ...imgs.map(i => i.complete ? null : new Promise(r => { i.onload = r; i.onerror = () => { i.closest('.t, .fig, .w, .set-hero, .set-items i')?.classList.add('noimg'); const p = i.parentNode; i.remove(); if (p?.classList.contains('spc-art')) p.textContent = ''; r(); }; }))]),
    new Promise(r => setTimeout(r, Math.min(120000, 9000 + imgs.length * 60))),
  ]);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}

window.fc.share.onPayload(async (p) => {
  render(p);
  if (p.phone && p.fixed) { await document.fonts.ready; phoneFit(p); }
  await settle();
  window.fc.share.ready(Math.ceil(document.getElementById('card').getBoundingClientRect().height));
});
