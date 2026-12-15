// Players: Fortnite's live player counts, straight from Epic's Discovery (the lobby's own "X playing" numbers), read by
// api.polaris.fm at random 8-16 minute gaps and kept as history (server/src/players.ts). Island pictures, creators, tags
// and release dates come from Epic's links service. The same for everyone; nothing about the viewer is sent.
import { esc } from '../app.js';

const num = (n) => Number(n || 0).toLocaleString();
const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.0+$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n ?? 0));
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m === 1 ? '1 min ago' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const RANGES = [['24h', '1D'], ['7d', '1W'], ['30d', '1M'], ['all', 'ALL']];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SERIES = [{ k: 1, name: 'In matches', cls: 'a' }, { k: 2, name: 'Battle Royale', cls: 'b' }, { k: 4, name: 'Creator islands', cls: 'c' }];
const img = (src, cls = '') => (src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="${cls} noimg"></span>`);

// a number that counts up to its value
function countUp(el, to, from = 0) {
  if (reduced() || !el) { if (el) el.textContent = num(to); return; }
  const t0 = performance.now(), dur = 1100;
  const step = (now) => { const f = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - f, 3); el.textContent = num(Math.round(from + (to - from) * e)); if (f < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

// squarified treemap: rectangles close to square, biggest first
function squarify(items, W, H) {
  const total = items.reduce((n, x) => n + x.players, 0) || 1, scale = (W * H) / total, out = [];
  let r = { x: 0, y: 0, w: W, h: H }, row = [];
  const nodes = items.map((it) => ({ ...it, a: it.players * scale }));
  const worst = (rw, s) => { const sum = rw.reduce((n, x) => n + x.a, 0), mx = Math.max(...rw.map((x) => x.a)), mn = Math.min(...rw.map((x) => x.a)); return Math.max((s * s * mx) / (sum * sum), (sum * sum) / (s * s * mn)); };
  const lay = (rw) => {
    const sum = rw.reduce((n, x) => n + x.a, 0);
    if (r.w >= r.h) { const cw = sum / r.h; let yy = r.y; for (const n of rw) { const hh = n.a / cw; out.push({ ...n, x: r.x, y: yy, w: cw, h: hh }); yy += hh; } r = { x: r.x + cw, y: r.y, w: r.w - cw, h: r.h }; }
    else { const rh = sum / r.w; let xx = r.x; for (const n of rw) { const ww = n.a / rh; out.push({ ...n, x: xx, y: r.y, w: ww, h: rh }); xx += ww; } r = { x: r.x, y: r.y + rh, w: r.w, h: r.h - rh }; }
  };
  for (let i = 0; i < nodes.length;) {
    const s = Math.min(r.w, r.h);
    if (!row.length || worst([...row, nodes[i]], s) <= worst(row, s)) { row.push(nodes[i]); i++; } else { lay(row); row = []; }
  }
  if (row.length) lay(row);
  return out;
}

export async function renderPlayers(root) {
  root.classList.add('pl');
  let range = '24h', timer = 0, alive = true, last = null, shown = { 1: true, 2: true, 4: false };
  const offs = [];
  root.innerHTML = '<div class="pl-wait"><i></i>Asking Epic who’s playing…</div>';

  async function load(first) {
    const d = await window.fc.players(range).catch(() => ({ error: 'offline' }));
    if (!alive || !root.isConnected) return;
    if (d.error || !d.now) { root.innerHTML = `<div class="pl-hero"><div class="pl-kicker">Fortnite player count</div><p class="pl-empty">${d.error === 'offline' ? 'Couldn’t reach Polaris’s server. Check your connection.' : 'Polaris hasn’t counted yet. Check back in a few minutes.'}</p></div>`; return; }
    const prev = last; last = d;
    if (first || !root.querySelector('.pl-hero')) paint(d); else { paintHero(d, prev); paintChart(d); }
  }

  function paint(d) {
    root.innerHTML = `
      <section class="pl-hero" id="pl-hero"></section>
      <section class="pl-card pl-chartcard">
        <div class="pl-card-h"><h2>Players over time</h2><div class="pl-seg pl-ranges">${RANGES.map(([k, l]) => `<button data-r="${k}">${l}</button>`).join('')}</div></div>
        <div class="pl-chart" id="pl-chart"></div>
        <div class="pl-overview" id="pl-overview"></div>
        <div class="pl-legend" id="pl-legend"></div>
      </section>
      <section class="pl-card pl-mosaiccard">
        <div class="pl-card-h"><h2>Where everyone is right now</h2><small>Every mode and island on Discovery, sized by players. Click one to copy its code.</small></div>
        <div class="pl-mosaic" id="pl-mosaic"></div>
      </section>
      <div class="pl-splits" id="pl-splits"></div>
      <div class="pl-grid">
        <section class="pl-card pl-list" data-list="top"><div class="pl-card-h"><h2>Most played islands</h2><span class="pl-cols"><i>Now</i><i>Peak</i></span></div><ol></ol><button class="pl-more">More</button></section>
        <section class="pl-card pl-list" data-list="creators"><div class="pl-card-h"><h2>Top creators</h2><span class="pl-cols"><i>Now</i><i>Islands</i></span></div><ol></ol><button class="pl-more">More</button></section>
        <section class="pl-card pl-list" data-list="releases"><div class="pl-card-h"><h2>Popular releases</h2><span class="pl-cols"><i>Now</i><i>Out</i></span></div><ol></ol><button class="pl-more">More</button></section>
        <section class="pl-card pl-list" data-list="fresh"><div class="pl-card-h"><h2>New &amp; updated</h2><span class="pl-cols"><i>Now</i><i>Peak</i></span></div><ol></ol><button class="pl-more">More</button></section>
      </div>
      <section class="pl-card pl-modescard"><div class="pl-card-h"><h2>Epic’s modes</h2><span class="pl-cols"><i>Now</i><i>Peak</i></span></div><div class="pl-modes" id="pl-modes"></div></section>
      <div class="pl-grid">
        <section class="pl-card"><div class="pl-card-h"><h2>Most played genres</h2><small>players on islands with each tag</small></div><div class="pl-bars" id="pl-genres"></div></section>
        <section class="pl-card"><div class="pl-card-h"><h2>Average by day</h2><small>players in matches</small></div><div class="pl-bars" id="pl-weekdays"></div></section>
      </div>
      <section class="pl-card"><div class="pl-card-h"><h2>When people play</h2><small>average players in matches by weekday and hour (your time)</small></div><div class="pl-heat" id="pl-heat"></div></section>
      <section class="pl-card"><div class="pl-card-h"><h2>Day by day</h2></div><div class="pl-table" id="pl-days"></div></section>
      <p class="pl-foot" id="pl-foot"></p>`;
    paintHero(d, null);
    paintChart(d);
    paintMosaic(d);
    paintSplits(d);
    paintLists(d);
    paintModes(d);
    const TAG = { pvp: 'PvP', pve: 'PvE', tdm: 'TDM', ffa: 'FFA', '1v1': '1v1', '2v2': '2v2', '3v3': '3v3', '4v4': '4v4', rpg: 'RPG', fps: 'FPS' };
    paintBars(root.querySelector('#pl-genres'), d.genres.slice(0, 10).map((g) => ({ name: TAG[g.tag.toLowerCase()] || g.tag.replace(/\b\w/g, (c) => c.toUpperCase()), v: g.players })));
    paintWeekdays(d);
    paintHeat(d);
    paintDays(d);
    root.querySelector('#pl-foot').innerHTML = `Straight from Epic: the live “playing” counts Fortnite’s own Discover page shows, read every 8–16 minutes since ${d.since ? new Date(d.since).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : 'today'}. It counts players in matches on every mode and island Discovery lists (${num(d.now.islands)} islands now), which is nearly everyone in a match; Epic doesn’t publish how many are in the lobby. Pictures, creators and tags come from Epic’s island listings.`;
    root.querySelector('.pl-ranges').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.dataset.r === range) return; range = b.dataset.r; root.querySelectorAll('.pl-ranges button').forEach((x) => x.classList.toggle('on', x === b)); load(false); };
    root.querySelectorAll('.pl-ranges button').forEach((x) => x.classList.toggle('on', x.dataset.r === range));
    root.addEventListener('click', copyCode);
  }

  async function copyCode(e) {
    const el = e.target.closest('[data-code]'); if (!el || !/^\d{4}-\d{4}-\d{4}$/.test(el.dataset.code)) return;
    try { await navigator.clipboard.writeText(el.dataset.code); } catch { return; }
    const t = document.createElement('div'); t.className = 'pl-copied'; t.textContent = `Copied ${el.dataset.code}`;
    document.body.append(t); setTimeout(() => t.remove(), 1400);
  }

  // ---- the big numbers
  function paintHero(d, prev) {
    const n = d.now, br = n.modes.find((m) => m.code === 'experience_br');
    const bg = (d.mosaic || []).filter((m) => m.img && !m.epic).slice(0, 6).map((m) => `<i style="background-image:url('${esc(m.img)}')"></i>`).join('');
    const hero = root.querySelector('#pl-hero');
    hero.innerHTML = `
      <div class="pl-hero-bg" aria-hidden="true">${bg}</div>
      <div class="pl-hero-in">
        <div class="pl-kicker"><span class="pl-live"><i></i>Live</span> Fortnite player count <span class="pl-upd">updated ${esc(ago(n.t))}</span></div>
        <div class="pl-main"><b id="pl-total">${num(prev?.now.total ?? 0)}</b><span>players in matches right now</span></div>
        <div class="pl-stats">
          <div class="pl-s br"><b>${num(br?.players || 0)}</b><span>in Battle Royale</span></div>
          <div class="pl-s ugc"><b>${num(n.creative)}</b><span>on creator islands</span></div>
          <div class="pl-s pk"><b>${num(d.peak24)}</b><span>24-hour peak</span></div>
          <div class="pl-s at"><b>${num(d.peak?.v || 0)}</b><span>peak since ${d.peak?.t ? new Date(d.peak.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'counting began'}</span></div>
        </div>
      </div>`;
    countUp(hero.querySelector('#pl-total'), n.total, prev?.now.total ?? Math.round(n.total * 0.86));
  }

  // ---- the chart: series toggles, a hover readout, and an overview strip below to zoom into part of the range
  function paintChart(d) {
    const box = root.querySelector('#pl-chart'), ov = root.querySelector('#pl-overview'), legend = root.querySelector('#pl-legend');
    const all = d.range === 'all', pts = d.series;
    const series = all ? [{ k: 1, name: 'Daily peak', cls: 'a' }, { k: 5, name: 'Daily average', cls: 'b' }] : SERIES;
    legend.innerHTML = series.map((s) => `<button class="${s.cls}${shown[s.k] || all ? ' on' : ''}" data-k="${s.k}"><i></i>${s.name}</button>`).join('');
    if (pts.length < 2) { box.innerHTML = '<div class="pl-soon">Polaris started counting recently. This fills in with every reading (every 8–16 minutes).</div>'; ov.innerHTML = ''; return; }
    let win = [0, pts.length - 1];
    const draw = () => {
      const view = pts.slice(win[0], win[1] + 1), active = series.filter((s) => all || shown[s.k]);
      const t0 = view[0][0], t1 = view.at(-1)[0];
      const max = Math.max(1, ...view.flatMap((p) => active.map((s) => p[s.k] || 0))) * 1.08;
      const W = 1000, H = 300, X = (t) => ((t - t0) / Math.max(1, t1 - t0)) * W, Y = (v) => H - (v / max) * H;
      const path = (k) => view.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[k] || 0).toFixed(1)}`).join('');
      const grid = [0.25, 0.5, 0.75, 1].map((f) => `<line x1="0" x2="${W}" y1="${Y((max / 1.08) * f)}" y2="${Y((max / 1.08) * f)}"/>`).join('');
      const ylab = [0.25, 0.5, 0.75, 1].map((f) => `<span style="top:${(Y((max / 1.08) * f) / H) * 100}%">${short(Math.round((max / 1.08) * f))}</span>`).join('');
      const xn = 5, xlab = Array.from({ length: xn }, (_, i) => { const tt = t0 + ((t1 - t0) * i) / (xn - 1); return `<span style="left:${(i / (xn - 1)) * 100}%">${esc(new Date(tt * 60000).toLocaleString(undefined, all || t1 - t0 > 2 * 1440 ? { month: 'short', day: 'numeric' } : { hour: 'numeric', minute: '2-digit' }))}</span>`; }).join('');
      box.innerHTML = `<div class="pl-y">${ylab}</div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="plga" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffd23f" stop-opacity=".32"/><stop offset="1" stop-color="#ffd23f" stop-opacity="0"/></linearGradient></defs><g class="g">${grid}</g>${active.find((s) => s.k === 1) ? `<path class="area" d="${path(1)}L${W},${H}L0,${H}Z"/>` : ''}${active.map((s) => `<path class="ln ${s.cls}" d="${path(s.k)}"/>`).join('')}</svg><div class="pl-x">${xlab}</div><div class="pl-cross" hidden>${active.map((s) => `<i class="${s.cls}"></i>`).join('')}</div><div class="pl-tip" hidden></div>`;
      const tip = box.querySelector('.pl-tip'), cross = box.querySelector('.pl-cross');
      box.onpointermove = (e) => {
        const r = box.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
        let bi = 0; for (let i = 1; i < view.length; i++) if (Math.abs(X(view[i][0]) - x) < Math.abs(X(view[bi][0]) - x)) bi = i;
        const p = view[bi], px = (X(p[0]) / W) * 100;
        cross.hidden = false; cross.style.left = px + '%';
        [...cross.children].forEach((dot, i) => { dot.style.top = (Y(p[active[i].k] || 0) / H) * 100 + '%'; });
        tip.hidden = false; tip.style.left = Math.min(84, Math.max(10, px)) + '%';
        tip.innerHTML = `<small>${esc(new Date(p[0] * 60000).toLocaleString(undefined, all ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</small>${active.map((s) => `<div class="${s.cls}"><i></i>${esc(s.name)}<b>${num(p[s.k] || 0)}</b></div>`).join('')}`;
      };
      box.onpointerleave = () => { tip.hidden = true; cross.hidden = true; };
    };
    // the overview: the whole range small, with a window you can drag, stretch or click to move
    const OW = 1000, OH = 46, ot0 = pts[0][0], ot1 = pts.at(-1)[0], omax = Math.max(1, ...pts.map((p) => p[1]));
    const ox = (t) => ((t - ot0) / Math.max(1, ot1 - ot0)) * OW, oy = (v) => OH - (v / omax) * (OH - 4);
    ov.innerHTML = `<svg viewBox="0 0 ${OW} ${OH}" preserveAspectRatio="none"><path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${ox(p[0]).toFixed(1)},${oy(p[1]).toFixed(1)}`).join('')}L${OW},${OH}L0,${OH}Z"/></svg><div class="pl-win"><i class="l"></i><i class="r"></i></div>`;
    const wEl = ov.querySelector('.pl-win');
    const place = () => { wEl.style.left = (ox(pts[win[0]][0]) / OW) * 100 + '%'; wEl.style.width = ((ox(pts[win[1]][0]) - ox(pts[win[0]][0])) / OW) * 100 + '%'; };
    const idxAt = (clientX) => { const r = ov.getBoundingClientRect(), t = ot0 + ((clientX - r.left) / r.width) * (ot1 - ot0); let bi = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i][0] - t) < Math.abs(pts[bi][0] - t)) bi = i; return bi; };
    let drag = null;
    ov.onpointerdown = (e) => {
      ov.setPointerCapture(e.pointerId);
      const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : e.target === wEl ? 'move' : 'jump';
      if (mode === 'jump') { const span = win[1] - win[0], c = idxAt(e.clientX); win = [Math.max(0, Math.min(pts.length - 1 - span, c - (span >> 1))), 0]; win[1] = win[0] + span; place(); draw(); }
      drag = { mode, x: idxAt(e.clientX), w: [...win] };
    };
    ov.onpointermove = (e) => {
      if (!drag) return; const i = idxAt(e.clientX), dlt = i - drag.x;
      if (drag.mode === 'l') win = [Math.min(drag.w[1] - 1, Math.max(0, drag.w[0] + dlt)), drag.w[1]];
      else if (drag.mode === 'r') win = [drag.w[0], Math.max(drag.w[0] + 1, Math.min(pts.length - 1, drag.w[1] + dlt))];
      else { const span = drag.w[1] - drag.w[0], s = Math.max(0, Math.min(pts.length - 1 - span, drag.w[0] + dlt)); win = [s, s + span]; }
      place(); draw();
    };
    ov.onpointerup = () => { drag = null; };
    legend.onclick = (e) => { const b = e.target.closest('button'); if (!b || all) return; const k = +b.dataset.k; if (Object.values(shown).filter(Boolean).length === 1 && shown[k]) return; shown[k] = !shown[k]; b.classList.toggle('on', shown[k]); draw(); };
    place(); draw();
  }

  // ---- the mosaic: every mode and island, sized by players, with their pictures
  function paintMosaic(d) {
    const box = root.querySelector('#pl-mosaic');
    const items = (d.mosaic || []).filter((m) => m.players > 0).sort((a, b) => b.players - a.players);
    const lay = () => {
      const W = box.clientWidth || 1000, H = Math.max(360, Math.min(620, W * 0.52));
      box.style.height = H + 'px';
      const tiles = squarify(items, W, H), total = items.reduce((n, x) => n + x.players, 0);
      box.innerHTML = tiles.map((t, i) => {
        const big = t.w > 150 && t.h > 90, mid = t.w > 70 && t.h > 46;
        return `<button class="pl-tile${t.epic ? ' epic' : ''}${big ? ' big' : mid ? ' mid' : ''}" data-code="${esc(t.code)}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;--d:${Math.min(i, 40) * 18}ms" title="${esc(`${t.title || t.code}${t.creator ? ' by ' + t.creator : ''}: ${num(t.players)} playing (${pct(t.players, total)}%)`)}">
          ${t.img && t.w > 14 && t.h > 10 ? `<span class="pl-tile-img" style="background-image:url('${esc(t.img)}')"></span>` : ''}
          ${mid ? `<span class="pl-tile-t"><b>${esc(t.title || t.code)}</b><em>${short(t.players)}${big ? ` · ${pct(t.players, total)}%` : ''}</em></span>` : ''}
        </button>`;
      }).join('');
    };
    lay();
    const ro = new ResizeObserver(() => lay()); ro.observe(box); offs.push(() => ro.disconnect());
  }

  // ---- the splits
  function paintSplits(d) {
    const n = d.now, br = n.modes.find((m) => m.code === 'experience_br')?.players || 0, top10 = d.top.slice(0, 10).reduce((s, i) => s + i.players, 0);
    const split = (title, a, b, an, bn) => `<section class="pl-card pl-split"><h2>${title}</h2><div class="pl-sbar"><i class="sa" style="width:${pct(a, a + b)}%"></i><i class="sb" style="width:${pct(b, a + b)}%"></i></div>
      <div class="pl-sv"><div><b>${pct(a, a + b)}%</b><span>${short(a)}</span><em class="sa">${an}</em></div><div><b>${pct(b, a + b)}%</b><span>${short(b)}</span><em class="sb">${bn}</em></div></div></section>`;
    root.querySelector('#pl-splits').innerHTML = split('Epic vs creators', n.epic, n.creative, 'Epic’s modes', 'Creator islands')
      + split('Battle Royale vs the rest', br, n.total - br, 'Battle Royale', 'Everything else')
      + split('Top 10 islands vs the rest', top10, n.creative - top10, 'Top 10 islands', 'Every other island');
  }

  // ---- the four lists
  function paintLists(d) {
    const rel = (p) => { const days = Math.round((Date.now() - Date.parse(p)) / 86400000); return days <= 0 ? 'today' : days === 1 ? '1 day' : `${days} days`; };
    const lists = {
      top: d.top.map((i) => ({ code: i.code, img: i.img, title: i.title || i.code, sub: i.creator ? 'by ' + i.creator : i.code, a: num(i.players), b: num(i.peak) })),
      creators: d.creators.map((c) => ({ img: c.img, title: c.name, sub: `${c.islands} island${c.islands === 1 ? '' : 's'} on Discovery now`, a: num(c.players), b: c.islands, round: true })),
      releases: d.releases.map((i) => ({ code: i.code, img: i.img, title: i.title || i.code, sub: i.creator ? 'by ' + i.creator : '', a: num(i.players), b: rel(i.published) })),
      fresh: d.fresh.map((i) => ({ code: i.code, img: i.img, title: i.title || i.code, sub: i.creator ? 'by ' + i.creator : '', a: num(i.players), b: num(i.peak) })),
    };
    for (const card of root.querySelectorAll('.pl-list')) {
      const rows = lists[card.dataset.list] || [], ol = card.querySelector('ol'), more = card.querySelector('.pl-more');
      let n = 10;
      const fill = () => {
        ol.innerHTML = rows.slice(0, n).map((r, i) => `<li${r.code ? ` data-code="${esc(r.code)}" title="Click to copy ${esc(r.code)}"` : ''}><span class="pl-rank">${i + 1}</span>${img(r.img, 'pl-thumb' + (r.round ? ' round' : ''))}<span class="pl-name"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span><span class="pl-a">${esc(String(r.a))}</span><span class="pl-b">${esc(String(r.b))}</span></li>`).join('') || '<li class="pl-none">Nothing here right now.</li>';
        more.hidden = rows.length <= 10; more.textContent = n > 10 ? 'Less' : 'More';
      };
      more.onclick = () => { n = n > 10 ? 10 : 25; fill(); };
      fill();
    }
  }

  function paintModes(d) {
    const top = d.now.modes[0]?.players || 1;
    root.querySelector('#pl-modes').innerHTML = d.now.modes.map((m) => `<div class="pl-mode">${img(m.img, 'pl-mthumb')}<span class="pl-name"><b>${esc(m.name)}</b><span class="pl-mbar"><i style="width:${(m.players / top) * 100}%"></i></span></span><span class="pl-a">${num(m.players)}</span><span class="pl-b">${num(m.peak)}</span></div>`).join('');
  }

  function paintBars(box, rows) {
    const top = Math.max(1, ...rows.map((r) => r.v || 0));
    box.innerHTML = rows.map((r) => `<div class="pl-bar"><span class="n">${esc(r.name)}</span><span class="t"><i style="width:${r.v ? (r.v / top) * 100 : 0}%"></i></span><span class="v">${r.v == null ? '<em>soon</em>' : num(r.v)}</span></div>`).join('');
  }
  function paintWeekdays(d) {
    // shift UTC weekdays to the viewer's: good enough at day level
    const rows = [1, 2, 3, 4, 5, 6, 0].map((i) => ({ name: DAYS[i], v: d.weekdays[i]?.avg ?? null }));
    paintBars(root.querySelector('#pl-weekdays'), rows);
  }
  function paintHeat(d) {
    const box = root.querySelector('#pl-heat');
    // UTC weekday x hour -> the viewer's local weekday x hour
    const off = -new Date().getTimezoneOffset() / 60, cells = Array(7 * 24).fill(null);
    d.heat.forEach((v, i) => { if (v == null) return; const wd = Math.floor(i / 24), h = i % 24, lh = h + off, nwd = (wd + Math.floor(lh / 24) + 7) % 7, nh = ((lh % 24) + 24) % 24; cells[nwd * 24 + Math.floor(nh)] = v; });
    const vals = cells.filter((v) => v != null), mn = Math.min(...vals), mx = Math.max(...vals);
    const order = [1, 2, 3, 4, 5, 6, 0];
    box.innerHTML = `<div class="pl-heat-g">${order.map((wd) => `<span class="pl-hd">${DAYS[wd].slice(0, 3)}</span>${Array.from({ length: 24 }, (_, h) => { const v = cells[wd * 24 + h]; const f = v == null ? 0 : mx > mn ? (v - mn) / (mx - mn) : 0.5; return `<i class="${v == null ? 'e' : ''}" style="--f:${f.toFixed(3)}" title="${esc(`${DAYS[wd]} ${h}:00 · ${v == null ? 'not counted yet' : num(v) + ' in matches'}`)}"></i>`; }).join('')}`).join('')}<span></span>${Array.from({ length: 24 }, (_, h) => `<span class="pl-hh">${h % 3 === 0 ? (h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : h - 12 + 'p') : ''}</span>`).join('')}</div>
      <p class="pl-dim">${vals.length < 24 ? 'Fills in as Polaris counts through the week. ' : ''}Brighter is busier.</p>`;
  }
  function paintDays(d) {
    const rows = d.days;
    root.querySelector('#pl-days').innerHTML = `<div class="pl-tr pl-th"><span>Day</span><span>Peak</span><span>Change</span><span>Average</span></div>` + rows.map((r, i) => {
      const prev = rows[i + 1], ch = prev ? r.peak - prev.peak : null;
      return `<div class="pl-tr"><span>${esc(new Date(r.d + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}</span><span>${num(r.peak)}</span><span class="${ch == null ? '' : ch >= 0 ? 'up' : 'down'}">${ch == null ? '–' : (ch >= 0 ? '+' : '') + num(ch) + ` (${ch >= 0 ? '+' : ''}${pct(ch, prev.peak)}%)`}</span><span>${num(r.avg)}</span></div>`;
    }).join('');
  }

  await load(true);
  // keep it live while it's open
  timer = setInterval(() => { if (!document.hidden) load(false); }, 120_000);
  return () => { alive = false; clearInterval(timer); offs.forEach((f) => f()); root.removeEventListener('click', copyCode); };
}
