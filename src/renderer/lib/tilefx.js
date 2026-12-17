// Shop tile backgrounds. Every tile gets
//  - a base: its gradient plus the still parts of its look, drawn once by the worker (lib/tilefx-worker.js) into a
//    canvas in the tile
//  - moving layers: textures (rays, specks, stars, snow, embers...) drawn once per look and colour by the worker and
//    shared by every tile using them, moved only by CSS transform and opacity. The graphics card's compositor runs
//    those on its own, so the page does no work per frame however many tiles move side by side.
// Only tiles near the screen have any of this (it is built and taken down as you scroll), only tiles on screen move,
// and nothing moves while the window is hidden or Fortnite runs. Without OffscreenCanvas or WebGL2 the tiles keep their
// plain gradient, as before.
//
// Each tile carries data-fx (the look: rays, icon, marvel...), data-tier (rarity 1-5), data-c (its three gradient
// colours as "r,g,b;r,g,b;r,g,b", 0-255).
const OK = typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
let worker = null, failed = !OK, tries = 0, nextId = 1, queue = [], flushing = false;
const byTile = new WeakMap(); // tile element -> { id, canvas, layers }
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

function send(op) { queue.push(op.op); if (op.transfer) send.transfer.push(op.transfer); if (!flushing) { flushing = true; queueMicrotask(flush); } }
send.transfer = [];
function flush() { flushing = false; if (!worker || !queue.length) return; const ops = queue, tr = send.transfer; queue = []; send.transfer = []; worker.postMessage({ ops }, tr); }

// ---- shared textures: asked for once per look and colour, then set on every layer that wants them
const texUrl = new Map(), texWant = new Map();
function useTex(el, t) {
  const key = `${t.k}:${t.w}x${t.h}:${t.col.join(',')}:${t.seed || 0}`;
  const url = texUrl.get(key);
  if (url) { el.style.backgroundImage = `url(${url})`; return; }
  if (!texWant.has(key)) { texWant.set(key, new Set()); send({ op: { tex: { key, k: t.k, w: t.w, h: t.h, col: t.col, seed: t.seed || 0 } } }); }
  texWant.get(key).add(el);
}

function start() {
  // a failed start is tried again on the next Shop visit (a few times), not given up for the whole session
  if (failed && OK && !worker && tries < 3) failed = false;
  if (worker || failed) return;
  tries++;
  try {
    // the same version stamp as this file, so the website never pairs a new page with an old worker
    worker = new Worker(new URL('./tilefx-worker.js' + new URL(import.meta.url).search, import.meta.url));
  } catch { failed = true; return; }
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.failed) { console.error('[tilefx] off:', m.failed); stopWorker(); return; }
    if (m.ok) { flush(); return; }
    if (m.tex) {
      if (m.url) texUrl.set(m.tex, m.url); else console.error('[tilefx] texture failed:', m.err);
      for (const el of texWant.get(m.tex) || []) if (m.url && el.isConnected) el.style.backgroundImage = `url(${m.url})`;
      texWant.delete(m.tex);
      return;
    }
    for (const id of m.ready || []) document.querySelector(`canvas.sx-fxc[data-fx-id="${id}"]`)?.classList.add('on');
  };
  worker.onerror = (e) => { console.error('[tilefx] worker error:', e.message || e); stopWorker(); };
  worker.postMessage({ init: true });
  // nothing moves while Fortnite runs (the game gets the graphics card); hidden windows don't draw anyway
  const watchGame = () => document.body.classList.toggle('fx-hold', document.documentElement.classList.contains('game-on'));
  new MutationObserver(watchGame).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  watchGame();
}

// the engine stopped: tiles keep their plain gradient; the next Shop visit starts it again
function stopWorker() {
  failed = true; queue = []; send.transfer = []; texWant.clear();
  try { worker?.terminate(); } catch { /* gone */ } worker = null;
  document.querySelectorAll('canvas.sx-fxc, .sx-fxl').forEach((c) => c.remove());
  for (const f of resets) f();
}
const resets = new Set();
const rgb = (s) => s.split(';').map((x) => x.split(',').map((n) => Math.min(1, Math.max(0, n / 255))));

// ---- each look's moving layers. Sizes are in tile pixels at a 240px-tall tile (k scales them); textures in their own px.
const W = [1, 1, 1], B = [0, 0, 0], GOLD = [1, .84, .5], AMBER = [.8, .53, .12], DCB = [.7, .9, 1], PURP = [.78, .55, 1], EMBER = [1, .72, .3], ICE = [.42, .56, .7];
// One slow motion per tile at most: the items are the point, the background is atmosphere. Rarity shows through light
// and colour (fainter to brighter rays, gold from legendary), not through more things moving; only mythic adds a
// second element. Series keep one signature each.
function layersFor(fx, tier, light) {
  const ac = light ? B : W, f = light ? .6 : 1; // light tiles: a deeper shade instead of white light
  const L = [];
  if (fx === 'rays') {
    const gold = tier >= 4, rc = gold ? (light ? AMBER : GOLD) : ac;
    const o = [.07, .1, .13, .17, .19][tier - 1] * (light ? .8 : 1);
    L.push({ type: 'spin', tex: { k: 1, w: 512, h: 512, col: rc }, d: 150, o, s: 'cover' });
    if (tier >= 5) L.push({ type: 'spin', tex: { k: 19, w: 512, h: 512, col: W }, d: 60, dir: -1, o: light ? .14 : .2, s: 1 });
  } else if (fx === 'icon') L.push({ type: 'ripple', tex: { k: 7, w: 256, h: 256, col: W }, d: 4.2, o: light ? .3 : .32, s: 1.3 }); // a white ring reads softly even on pale tiles
  else if (fx === 'marvel') L.push({ type: 'drift', tex: { k: 9, w: 144, h: 144, col: ac }, t: 144, dx: 1, dy: -1, d: 24, o: .16 * f, mask: 'up', rot: -28 });
  else if (fx === 'dc') L.push({ type: 'drift', tex: { k: 10, w: 256, h: 256, col: light ? B : DCB }, t: 256, dx: 1, d: 5, o: .3 * f, rot: -35, mask: 'up' });
  else if (fx === 'stars') L.push({ type: 'drift', tex: { k: 11, w: 240, h: 240, col: W, seed: 2 }, t: 200, dx: -1, dy: 1, d: 110, o: .7 });
  else if (fx === 'gaming') L.push({ type: 'twinkle', tex: { k: 12, w: 240, h: 240, col: ac, seed: 1 }, t: 240, d: 3.2, o: .16 * f });
  else if (fx === 'frozen') L.push({ type: 'drift', tex: { k: 13, w: 256, h: 256, col: light ? ICE : W, seed: 2 }, t: 260, dy: 1, d: 20, o: .7 });
  else if (fx === 'slurp') L.push({ type: 'wave', tex: { k: 14, w: 256, h: 48, col: light ? B : W }, t: 256, y: .66, d: 12, o: .4 * f });
  else if (fx === 'lava') L.push({ type: 'drift', tex: { k: 17, w: 256, h: 256, col: EMBER }, t: 240, dy: -1, d: 9, o: .75, mask: 'up' });
  else if (fx === 'dark') L.push({ type: 'spin', tex: { k: 18, w: 512, h: 512, col: light ? B : PURP, seed: 1 }, d: 160, o: .45 * f, s: 'cover' });
  else if (fx === 'gold') L.push({ type: 'twinkle', tex: { k: 6, w: 256, h: 256, col: light ? AMBER : GOLD, seed: 4 }, t: 190, d: 3.6, o: .7 });
  // common: still
  return L;
}

// Keyframes with literal values, made once each. (A keyframe that reads a CSS variable can't run on the compositor:
// the page would step it every frame. Every Shop tile is the same height, so there are only a handful of these.)
let kfSheet = null; const kfMade = new Set();
function kf(name, body) {
  if (!kfMade.has(name)) {
    kfMade.add(name);
    if (!kfSheet) { const st = document.createElement('style'); st.dataset.tilefx = ''; document.head.append(st); kfSheet = st.sheet; }
    kfSheet.insertRule(`@keyframes ${name} { ${body} }`, kfSheet.cssRules.length);
  }
  return name;
}
const n2 = (v) => Math.round(v * 100) / 100;
function keyframesFor(L, tp) {
  const o = n2(L.o);
  switch (L.type) {
    case 'drift': case 'wave': { const dx = Math.round((L.dx || 0) * tp), dy = Math.round((L.dy || 0) * tp); return kf(`fl-d${dx}_${dy}`.replace(/-/g, 'm'), `from { transform: translate3d(0,0,0); } to { transform: translate3d(${dx}px,${dy}px,0); }`); }
    case 'breathe': return kf(`fl-b${o * 100 | 0}`, `from { transform: scale(.95); opacity: ${n2(o * .45)}; } to { transform: scale(1.05); opacity: ${o}; }`);
    case 'ripple': return kf(`fl-r${o * 100 | 0}`, `from { transform: scale(.22); opacity: ${o}; } 70% { opacity: ${n2(o * .5)}; } to { transform: scale(1); opacity: 0; }`);
    case 'twinkle': return kf(`fl-t${o * 100 | 0}`, `from { opacity: 0; } to { opacity: ${o}; }`);
    case 'blink': case 'eq': return kf(`fl-k${o * 100 | 0}`, `0%, 49% { opacity: ${o}; } 50%, 100% { opacity: 0; }`);
    case 'flicker': return kf(`fl-f${o * 100 | 0}`, `0%, 90%, 100% { opacity: 0; } 91% { opacity: ${o}; } 93% { opacity: 0; } 95% { opacity: ${n2(o * .7)}; } 97% { opacity: 0; }`);
    case 'shoot': return kf(`fl-s${o * 100 | 0}`, `0%, 85% { transform: translate(-120%,0) rotate(16deg); opacity: 0; } 87% { opacity: ${o}; } 100% { transform: translate(280%,0) rotate(16deg); opacity: 0; }`);
    default: return null; // spin and scan have fixed keyframes in the stylesheet
  }
}

// builds the layers in tile pixels (w x h); spinning ones are squares around the item big enough to cover the tile
function buildLayers(t, w, h, seed) {
  const fx = t.dataset.fx || 'plain', tier = +t.dataset.tier || 0;
  const [r, g, b] = (t.dataset.c || '').split(';')[0].split(',').map(Number);
  const light = .299 * r + .587 * g + .114 * b > 140;
  const k = h / 240, cx = w / 2, cy = h * (+t.dataset.cy || .38); // the item's centre (the item popout sets its own)
  const box = document.createElement('div'); box.className = 'sx-fxl'; box.setAttribute('aria-hidden', 'true');
  if (light) box.classList.add('lt');
  for (const L of layersFor(fx, tier, light)) {
    const el = document.createElement('i'); el.className = 'fl fl-' + L.type;
    const st = el.style; let host = box;
    st.setProperty('--o', Math.min(.6, L.o * (+t.dataset.boost || 1))); st.setProperty('--d', L.d + 's'); // a big stage (the item popout) carries its look more strongly
    st.setProperty('--dl', -((seed * 7.31 + (L.dl || 0) / L.d) % 1) * L.d + 's'); // each tile at its own point in the loop
    if (L.dir === -1) st.animationDirection = 'reverse';
    if (L.type === 'spin' || L.type === 'breathe' || L.type === 'ripple' || L.type === 'flicker') {
      const cover = 2 * Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
      const size = L.s === 'cover' ? cover : h * L.s;
      Object.assign(st, { width: size + 'px', height: size + 'px', left: cx - size / 2 + 'px', top: cy - size / 2 + 'px' });
    } else if (L.type === 'drift' || L.type === 'twinkle' || L.type === 'blink') {
      const tp = (L.t || 240) * k; // displayed size of one texture tile
      st.backgroundSize = `${tp}px ${tp}px`;
      if (L.type === 'drift') st.setProperty('--p', tp + 'px');
      if (L.rot || L.mask) {
        host = document.createElement('b'); host.className = 'fw' + (L.mask ? ' m-' + L.mask : '');
        if (L.rot) host.style.transform = `rotate(${L.rot}deg) scale(1.7)`;
        box.append(host);
      }
    } else if (L.type === 'wave') {
      const tp = (L.t || 256) * k, hh = (L.hgt || L.tex.h) * k;
      Object.assign(st, { top: h * L.y - hh / 2 + 'px', height: hh + 'px', width: `calc(100% + ${tp}px)`, backgroundSize: `${tp}px ${hh}px` });
      L.dx = -1; L.dy = 0;
      if (L.hgt) { st.top = h - hh + 'px'; }
    } else if (L.type === 'eq') {
      const hh = 72 * k * .9;
      Object.assign(st, { height: hh + 'px', backgroundSize: `${144 * k}px ${hh}px` });
    }
    const name = keyframesFor(L, L.type === 'wave' ? (L.t || 256) * k : (L.t || 240) * k);
    if (name) st.animationName = name;
    if (L.type === 'wave') { /* wave drifts left by one texture tile */ }
    if (L.tex) useTex(el, L.tex);
    host.append(el);
  }
  return box;
}

function attach(t) {
  if (byTile.has(t) || failed) return;
  const id = nextId++, canvas = document.createElement('canvas');
  canvas.className = 'sx-fxc'; canvas.dataset.fxId = id; canvas.setAttribute('aria-hidden', 'true');
  const w = t.offsetWidth, h = t.offsetHeight, seed = (id * 0.6180339) % 1;
  const layers = calm ? null : buildLayers(t, w, h, seed);
  if (layers) t.prepend(layers);
  t.prepend(canvas);
  let off; try { off = canvas.transferControlToOffscreen(); } catch { canvas.remove(); layers?.remove(); return; }
  byTile.set(t, { id, canvas, layers, w, h, seed });
  send({ op: { add: true, id, canvas: off, fx: t.dataset.fx || 'plain', tier: +t.dataset.tier || 0, seed, c: rgb(t.dataset.c || '40,50,80;30,36,60;20,24,40'), w, h, dpr: devicePixelRatio }, transfer: off });
  // watchdog: a base not drawn within a few seconds is asked for again, then given a fresh canvas
  let n = 0;
  const check = () => {
    const b = byTile.get(t); if (!b || b.id !== id || !canvas.isConnected || canvas.classList.contains('on') || failed) return;
    if (++n <= 2) { send({ op: { redraw: true, id } }); setTimeout(check, 2500); } else { detach(t); attach(t); }
  };
  setTimeout(check, 3000);
}
function detach(t) { const x = byTile.get(t); if (!x) return; byTile.delete(t); x.canvas.remove(); x.layers?.remove(); send({ op: { drop: true, id: x.id } }); }
function resize(t, w, h) {
  const x = byTile.get(t); if (!x || (Math.abs(x.w - w) < 1 && Math.abs(x.h - h) < 1)) return;
  x.w = w; x.h = h;
  if (x.layers) { const fresh = buildLayers(t, w, h, x.seed); x.layers.replaceWith(fresh); x.layers = fresh; }
  send({ op: { size: true, id: x.id, w, h, dpr: devicePixelRatio } });
}

// Watch a container's tiles: call .sync() after the container redraws its tiles. Returns a function that stops it all.
export function tileFx(box, scroller) {
  if (failed) return () => {};
  start();
  if (failed) return () => {};
  const watched = new Set();
  // near the screen: has a base and layers; far away: gives them back
  const near = new IntersectionObserver((list) => { for (const x of list) (x.isIntersecting ? attach : detach)(x.target); }, { root: scroller, rootMargin: '700px 0px' });
  // on screen: its layers move
  const vis = new IntersectionObserver((list) => { for (const x of list) x.target.classList.toggle('vis', x.isIntersecting); }, { root: scroller, rootMargin: '30px 0px' });
  const ro = new ResizeObserver((list) => { for (const x of list) resize(x.target, x.target.offsetWidth, x.target.offsetHeight); });
  const sync = () => {
    for (const t of watched) if (!t.isConnected) { near.unobserve(t); vis.unobserve(t); ro.unobserve(t); detach(t); watched.delete(t); }
    for (const t of box.querySelectorAll('.sx-tile[data-fx]')) if (!watched.has(t)) { watched.add(t); near.observe(t); vis.observe(t); ro.observe(t); }
  };
  sync();
  // if the engine stops and starts again, every tile here gets a new base
  const reset = () => { for (const t of watched) byTile.delete(t); watched.clear(); near.disconnect(); vis.disconnect(); ro.disconnect(); queueMicrotask(() => { if (!box.isConnected) return; start(); if (!failed) sync(); }); };
  resets.add(reset);
  const stop = () => { resets.delete(reset); near.disconnect(); vis.disconnect(); ro.disconnect(); for (const t of watched) detach(t); watched.clear(); };
  stop.sync = sync;
  stop.loseContext = () => send({ op: { lose: true } }); // for tests: the graphics card dropping the context
  return stop;
}

// ---- the look an item gets, shared by the Shop's tiles and the item popout
// series -> look; the rarity sets how rich it is (series items too: a legendary Lava item glows more than a rare one)
const SERIES_FX = { CreatorCollabSeries: 'icon', MarvelSeries: 'marvel', DCUSeries: 'dc', ColumbusSeries: 'stars', PlatformSeries: 'gaming', CrewSeries: 'gold', GoldenSeries: 'gold', FrozenSeries: 'frozen', CUBESeries: 'dark', ShadowSeries: 'dark', SlurpSeries: 'slurp', LavaSeries: 'lava' };
export function lookOf(item, tracks = false) {
  if (tracks) return ['rays', 2];
  const tier = { uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5, exotic: 5, transcendent: 5 }[String(item?.rarity?.backendValue || item?.rarity?.value || '').replace('EFortRarity::', '').toLowerCase()];
  const k = SERIES_FX[item?.series?.backendValue]; if (k) return [k, tier || 3];
  return tier ? ['rays', tier] : ['plain', 0];
}
// three gradient colours as "r,g,b;r,g,b;r,g,b": an offer's own shop colours when it has them, else the item's
// series or rarity stops ("#rrggbb" x3, from lib/ui.js rarityStops)
const rgbOf = (v) => { const x = String(v || '').replace('#', '').slice(0, 6); if (!/^[0-9a-f]{6}$/i.test(x)) return null; const n = parseInt(x, 16); return `${n >> 16},${(n >> 8) & 255},${n & 255}`; };
export function colorsOf(entry, stops) {
  const c = entry?.colors || {}; let a = rgbOf(c.color1), b = rgbOf(c.color2), d = rgbOf(c.color3);
  if (!a || !d) [a, b, d] = (stops || []).map(rgbOf);
  if (!a || !d) return '40,50,80;30,36,60;20,24,40';
  if (!b || b === '0,0,0') b = d;
  return `${a};${b};${d}`;
}

// One big stage (the item popout's picture side) with the same base and moving layers as a Shop tile. The element
// carries data-fx, data-tier, data-c and optionally data-cy. Returns a stop function; it also lets go by itself once the
// element leaves the page (the popout closing).
export function fxStage(el) {
  start();
  if (failed) return () => {};
  attach(el); el.classList.add('vis');
  const ro = new ResizeObserver(() => resize(el, el.offsetWidth, el.offsetHeight)); ro.observe(el);
  const iv = setInterval(() => { if (!el.isConnected) stop(); }, 1500);
  function stop() { clearInterval(iv); ro.disconnect(); detach(el); }
  return stop;
}
