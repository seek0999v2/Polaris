// Hover info, Polaris-style: every title="" in the app shows as our own tooltip (instant, readable, placed so it never
// runs off screen) instead of the browser's slow grey box. Pages keep writing title="" as before; the first time the
// pointer reaches an element (or a page changes its title) the text moves to data-tip, so the grey box never appears.
let box = null, cur = null, timer = 0, lastHide = 0;

function adopt(el) {
  if (!el.hasAttribute('title')) return;
  const v = el.getAttribute('title');
  el.removeAttribute('title');
  if (v) { el.dataset.tip = v; if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', v); }
  else delete el.dataset.tip;
  if (el === cur) { if (v) place(el); else hide(); }
}
function place(el) {
  // "Name · detail; detail · hint" reads as a bold first line and one line per detail
  const parts = el.dataset.tip.split(' · ');
  box.replaceChildren();
  if (parts.length > 1) { const b = document.createElement('b'); b.textContent = parts.shift(); box.append(b); }
  for (const p of parts) for (const line of p.split(/;\s+/)) { const d = document.createElement('span'); d.textContent = line; box.append(d); }
  box.classList.remove('below');
  const r = el.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, gap = 8;
  let top = r.top - h - gap, below = false;
  if (top < 52) { top = r.bottom + gap; below = true; } // under the top bar's height, show it underneath
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  box.style.setProperty('--ax', `${Math.round(Math.max(12, Math.min(w - 12, r.left + r.width / 2 - left)))}px`);
  box.classList.toggle('below', below);
}
function show(el) {
  clearTimeout(timer);
  // moving from one tooltip to the next shows it straight away; the first one waits a moment so passing over isn't noisy
  const wait = Date.now() - lastHide < 400 || box.classList.contains('on') ? 0 : 160;
  cur = el;
  timer = setTimeout(() => { if (cur !== el || !el.isConnected || !el.dataset.tip) return; place(el); box.classList.add('on'); }, wait);
}
function hide() {
  clearTimeout(timer);
  if (box?.classList.contains('on')) lastHide = Date.now();
  cur = null; box?.classList.remove('on');
}

export function initTips() {
  if (box) return;
  box = document.createElement('div'); box.className = 'tip'; box.setAttribute('role', 'tooltip'); box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  const find = (t) => t instanceof Element ? t.closest('[title], [data-tip]') : null;
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = find(e.target); if (!el) { if (cur) hide(); return; }
    adopt(el);
    if (el !== cur && el.dataset.tip) show(el);
  }, true);
  document.addEventListener('pointerout', (e) => { if (cur && !(e.relatedTarget instanceof Node && cur.contains(e.relatedTarget))) hide(); }, true);
  document.addEventListener('focusin', (e) => { const el = find(e.target); if (el && el.matches(':focus-visible')) { adopt(el); if (el.dataset.tip) show(el); } });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('scroll', hide, true); addEventListener('blur', hide);
  // a page that sets or changes a title later (a status that updates) is adopted at once
  new MutationObserver((ms) => { for (const m of ms) if (m.type === 'attributes' && m.target instanceof Element && m.target.hasAttribute('title')) adopt(m.target); })
    .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['title'] });
}
