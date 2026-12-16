// Rows that scroll sideways (filter chips, type tabs, section bars) hide their scrollbar, so with a mouse they need
// help: the wheel scrolls them, arrows show at an edge that has more, a mouse drag pans them, the edges fade where the
// row continues, and the selected item is brought into view. Applied to every such row on every page, as it appears.
const ROWS = '.cx-types, .cx-chips, .sx-nav, .uv-tabs, .st-strip, .inf-ladder, .mx-rail, .mx-moments, .vx-big, .uv-rail, .up-rail';
const ARROW = (d) => `<span class="hs-edge hs-${d}" aria-hidden="true"><span class="hs-arrow" role="presentation"><svg viewBox="0 0 24 24"><path d="${d === 'l' ? 'm14.5 6-6 6 6 6' : 'm9.5 6 6 6-6 6'}"/></svg></span></span>`;

function enhance(el) {
  if (el.dataset.hs) return;
  el.dataset.hs = '1';
  el.classList.add('hs');
  // arrows sit on the edges as zero-width sticky items; a grid row would give them a column, so grids get the rest only
  const grid = /grid/.test(getComputedStyle(el).display);
  if (!grid) { el.insertAdjacentHTML('afterbegin', ARROW('l')); el.insertAdjacentHTML('beforeend', ARROW('r')); }
  const left = grid ? null : el.firstElementChild, right = grid ? null : el.lastElementChild;
  const more = () => el.scrollWidth - el.clientWidth > 2;
  const update = () => {
    const can = more() && getComputedStyle(el).overflowX !== 'visible';
    el.classList.toggle('hs-on', can);
    el.classList.toggle('hs-more-l', can && el.scrollLeft > 2);
    el.classList.toggle('hs-more-r', can && el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  };
  const by = (dx) => el.scrollBy({ left: dx, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  left?.firstElementChild.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); by(-el.clientWidth * 0.7); });
  right?.firstElementChild.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); by(el.clientWidth * 0.7); });
  // the wheel: up and down move the row sideways while it can still move that way; then the page scrolls as usual
  el.addEventListener('wheel', (e) => {
    if (!el.classList.contains('hs-on') || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const d = e.deltaY, end = el.scrollWidth - el.clientWidth;
    if ((d > 0 && el.scrollLeft >= end - 1) || (d < 0 && el.scrollLeft <= 1)) return;
    e.preventDefault(); el.scrollLeft += d;
  }, { passive: false });
  // drag with the mouse to pan; a drag never counts as a click on what it started on
  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !el.classList.contains('hs-on') || e.target.closest('.hs-arrow, input, select')) return;
    drag = { x: e.clientX, left: el.scrollLeft, moved: false, id: e.pointerId };
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    // the button was let go somewhere else (outside the row or the window): the drag is over, never stuck
    if (e.buttons === 0) { drag = null; el.classList.remove('hs-drag'); return; }
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; try { el.setPointerCapture(drag.id); } catch { /* fine */ } el.classList.add('hs-drag'); }
    if (drag.moved) el.scrollLeft = drag.left - dx;
  });
  const end = () => { if (drag?.moved) { const stop = (e) => { e.stopPropagation(); e.preventDefault(); }; el.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 0); } drag = null; el.classList.remove('hs-drag'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  el.addEventListener('pointerleave', () => { if (drag && !drag.moved) drag = null; });
  el.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(el);
  // keep the selected item in view, now and whenever the selection moves
  const reveal = () => {
    const on = el.querySelector(':scope > .on, :scope > .active, :scope > [aria-selected="true"], :scope > .is-on'); if (!on || !more()) return;
    const a = on.offsetLeft - el.offsetLeft, b = a + on.offsetWidth;
    if (a < el.scrollLeft + 32) el.scrollLeft = Math.max(0, a - 40); else if (b > el.scrollLeft + el.clientWidth - 32) el.scrollLeft = b - el.clientWidth + 40;
  };
  // only a change to the items counts (the row's own classes change as it scrolls, and must not pull it back)
  new MutationObserver((ms) => { if (ms.some((m) => m.target !== el && !m.target.closest?.('.hs-edge'))) { reveal(); update(); } }).observe(el, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  el.addEventListener('focusin', (e) => { const t = e.target.closest(':scope > *'); if (t && more()) t.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
  requestAnimationFrame(() => { reveal(); update(); });
}

export function initHScroll(root = document.body) {
  const scan = (n) => { if (!(n instanceof Element)) return; if (n.matches(ROWS)) enhance(n); n.querySelectorAll(ROWS).forEach(enhance); };
  scan(root);
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) scan(n); }).observe(root, { childList: true, subtree: true });
}
