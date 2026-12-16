// Tile backgrounds for the Shop: each drawn once as a still, and the one under the pointer animated (see the worker). The page side only keeps the list: which tiles exist, which are on screen, their
// size and which one the pointer is on. Each tile near the screen gets a canvas whose drawing is handed to a worker
// (lib/tilefx-worker.js), where one WebGL2 shader draws every tile's background off this thread. Tiles far off screen
// give their canvas back, so memory stays small however long the shop is. Without OffscreenCanvas or WebGL2 the tiles
// keep their still gradient, exactly as before.
//
// Each tile carries data-fx (the look: rays, icon, marvel...), data-tier (rarity, for the rays), data-c (its three
// gradient colours as "r,g,b;r,g,b;r,g,b", 0-255).
const OK = typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
let worker = null, alive = false, failed = !OK, tries = 0, nextId = 1, queue = [], flushing = false;
const byTile = new WeakMap(); // tile element -> { id, canvas }
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

function send(op) { queue.push(op.op); if (op.transfer) send.transfer.push(op.transfer); if (!flushing) { flushing = true; queueMicrotask(flush); } }
send.transfer = [];
function flush() { flushing = false; if (!worker || !queue.length) return; const ops = queue, tr = send.transfer; queue = []; send.transfer = []; worker.postMessage({ ops }, tr); }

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
    if (m.ok) { alive = true; flush(); return; }
    for (const id of m.ready || []) document.querySelector(`canvas.sx-fxc[data-fx-id="${id}"]`)?.classList.add('on');
  };
  worker.onerror = (e) => { console.error('[tilefx] worker error:', e.message || e); stopWorker(); };
  worker.postMessage({ init: true, still });
  // nothing moves while the window is hidden or Fortnite is running (the game gets the graphics card)
  const pause = () => send({ op: { pause: document.hidden || document.documentElement.classList.contains('game-on') } });
  document.addEventListener('visibilitychange', pause);
  new MutationObserver(pause).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  pause();
}

// the engine stopped: tiles keep their still gradient; the next Shop visit starts it again
function stopWorker() {
  failed = true; alive = false; queue = []; send.transfer = [];
  try { worker?.terminate(); } catch { /* gone */ } worker = null;
  document.querySelectorAll('canvas.sx-fxc').forEach((c) => c.remove());
  for (const f of resets) f();
}
const resets = new Set();
const rgb = (s) => s.split(';').map((x) => x.split(',').map((n) => Math.min(1, Math.max(0, n / 255))));

function attach(t) {
  if (byTile.has(t) || failed) return;
  const id = nextId++, canvas = document.createElement('canvas');
  canvas.className = 'sx-fxc'; canvas.dataset.fxId = id; canvas.setAttribute('aria-hidden', 'true');
  t.prepend(canvas);
  let off; try { off = canvas.transferControlToOffscreen(); } catch { canvas.remove(); return; }
  byTile.set(t, { id, canvas });
  send({ op: { add: true, id, canvas: off, fx: t.dataset.fx || 'plain', tier: +t.dataset.tier || 0, seed: (id * 0.6180339) % 1, c: rgb(t.dataset.c || '40,50,80;30,36,60;20,24,40'), w: t.offsetWidth, h: t.offsetHeight, dpr: devicePixelRatio, vis: true }, transfer: off });
  // watchdog: a tile not drawn within a few seconds is asked for again, then given a fresh canvas
  let tries = 0;
  const check = () => {
    const b = byTile.get(t); if (!b || b.id !== id || !canvas.isConnected || canvas.classList.contains('on') || failed) return;
    if (++tries <= 2) { send({ op: { redraw: true, id } }); setTimeout(check, 2500); } else { detach(t); attach(t); }
  };
  setTimeout(check, 3000);
}
function detach(t) { const x = byTile.get(t); if (!x) return; byTile.delete(t); x.canvas.remove(); send({ op: { drop: true, id: x.id } }); }

// Watch a container's tiles: call again after the container redraws its tiles. Returns a function that stops it all.
export function tileFx(box, scroller) {
  if (failed) return () => {};
  start();
  if (failed) return () => {};
  const watched = new Set();
  // near the screen: has a canvas; far away: gives it back
  const near = new IntersectionObserver((list) => { for (const x of list) (x.isIntersecting ? attach : detach)(x.target); }, { root: scroller, rootMargin: '1000px 0px' });
  // on screen: drawn every frame
  const vis = new IntersectionObserver((list) => { for (const x of list) { const b = byTile.get(x.target); if (b) send({ op: { vis: x.isIntersecting, id: b.id } }); } }, { root: scroller, rootMargin: '40px 0px' });
  const ro = new ResizeObserver((list) => { for (const x of list) { const b = byTile.get(x.target); if (b) send({ op: { size: true, id: b.id, w: x.contentRect.width, h: x.contentRect.height, dpr: devicePixelRatio } }); } });
  const over = (e) => { const t = e.target.closest?.('.sx-tile'); const b = t && byTile.get(t); if (b) send({ op: { hov: e.type === 'pointerover' ? 1 : 0, id: b.id } }); };
  box.addEventListener('pointerover', over); box.addEventListener('pointerout', over);
  const sync = () => {
    for (const t of watched) if (!t.isConnected) { near.unobserve(t); vis.unobserve(t); ro.unobserve(t); detach(t); watched.delete(t); }
    for (const t of box.querySelectorAll('.sx-tile[data-fx]')) if (!watched.has(t)) { watched.add(t); near.observe(t); vis.observe(t); ro.observe(t); }
  };
  sync();
  // if the engine stops and starts again, every tile here gets a new canvas
  const reset = () => { for (const t of watched) byTile.delete(t); watched.clear(); near.disconnect(); vis.disconnect(); ro.disconnect(); queueMicrotask(() => { if (!box.isConnected) return; start(); if (!failed) sync(); }); };
  resets.add(reset);
  const stop = () => { resets.delete(reset); near.disconnect(); vis.disconnect(); ro.disconnect(); box.removeEventListener('pointerover', over); box.removeEventListener('pointerout', over); for (const t of watched) detach(t); watched.clear(); };
  stop.sync = sync;
  stop.loseContext = () => send({ op: { lose: true } }); // for tests: the graphics card dropping the context
  return stop;
}
