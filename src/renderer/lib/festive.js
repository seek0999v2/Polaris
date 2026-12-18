// The festive look, Dec 1 to Jan 6 (Settings -> Festive look turns it off). A winter cabin rather than decorations:
//  - string lights: glass bulbs on a wire that droops between hooks under the header, each glow breathing on its own
//  - snowflakes: real six-armed crystals near the eye (soft, slow, swaying) and fine snow far away
//  - snow settled on the app: an uneven drift on top of every shop tile and page banner (static, so free)
//  - a proper Santa hat on the Polaris star
// Everything moves only by transform and opacity (the graphics card's compositor runs it; the page does no work per
// frame), nothing moves while Fortnite runs (body.fx-hold), and reduced motion keeps it all still.
const inSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
const rnd = (a, b) => a + Math.random() * (b - a);
const NS = 'http://www.w3.org/2000/svg';

// one crystal: six arms, each with two pairs of side branches; drawn once, used by every near flake
const CRYSTAL = (() => {
  const arm = 'M0 0V-46M0-18L-9-27M0-18L9-27M0-31L-7-38M0-31L7-38';
  const arms = Array.from({ length: 6 }, (_, i) => `<path d="${arm}" transform="rotate(${i * 60})"/>`).join('');
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round">${arms}</g><circle r="6" fill="#fff"/></svg>`;
})();

const HAT = `<svg class="xm-hat" viewBox="0 0 64 52" aria-hidden="true"><defs>
  <linearGradient id="xmh-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5468"/><stop offset=".55" stop-color="#d8203a"/><stop offset="1" stop-color="#8f0f22"/></linearGradient>
  <radialGradient id="xmh-w" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#eef1f8"/><stop offset="1" stop-color="#c9d1e3"/></radialGradient></defs>
  <path d="M9 37C13 22 22 9 36 6c9-2 16 3 17 12 1 6-1 11-4 15-2-6-6-10-11-10-7 0-12 6-15 14z" fill="url(#xmh-r)"/>
  <path d="M36 6c7-1 13 2 15 8-4-3-9-4-14-2-6 2-11 8-14 15 1-10 6-19 13-21z" fill="#fff" opacity=".18"/>
  <path d="M5 37c5-3 12-4 20-4s15 2 20 4c2 1 2 7 0 8-6-2-12-3-20-3S10 43 5 45c-2-1-2-7 0-8z" fill="url(#xmh-w)"/>
  <circle cx="52" cy="35" r="6.5" fill="url(#xmh-w)"/></svg>`;

let built = false, ro = null, mo = null;
// snow settled on each page banner (the *-hero sections), added as pages draw
const HERO = '.sx-hero, .cx-hero, .sp-hero, .uv-hero, .pl-hero, .ix-hero, .inf-hero, .wf-hero, .gw-hero, .acc-hero';
function caps(root = document) { for (const h of root.querySelectorAll(HERO)) if (!h.querySelector(':scope > .xm-cap')) h.insertAdjacentHTML('beforeend', '<i class="xm-cap" aria-hidden="true"></i>'); }
function lights() {
  const header = document.getElementById('header'); if (!header) return;
  header.querySelector('.xm-wire')?.remove();
  const W = header.clientWidth, span = 168, hooks = Math.ceil(W / span) + 1, sag = 13, top = 2;
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'xm-wire'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${W} 40`); svg.setAttribute('preserveAspectRatio', 'none');
  let d = '', bulbs = '';
  const COLORS = ['#ffd27a', '#ff6a5c', '#7bf0b0', '#ffd27a', '#7fc8ff', '#ff9ad5'];
  let n = 0;
  for (let i = 0; i < hooks; i++) {
    const x0 = i * span, x1 = x0 + span;
    d += `M${x0} ${top}Q${x0 + span / 2} ${top + sag * 2} ${x1} ${top}`;
    for (const t of [.2, .5, .8]) {
      // a point on the quadratic curve, and its slope (bulbs hang plumb, the cap follows the wire a little)
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * (x0 + span / 2) + t * t * x1;
      const y = (1 - t) * (1 - t) * top + 2 * (1 - t) * t * (top + sag * 2) + t * t * top;
      const c = COLORS[n % COLORS.length], tilt = (t - .5) * -22, delay = -rnd(0, 6).toFixed(2), dur = rnd(2.6, 4.8).toFixed(2);
      bulbs += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${tilt.toFixed(1)})">
        <circle class="xm-glow" r="11" fill="${c}" style="animation-duration:${dur}s;animation-delay:${delay}s"/>
        <rect x="-2.6" y="0" width="5.2" height="4.4" rx="1" fill="#3b4256"/>
        <path d="M-3.4 4c-1.6 3.6-2 7.6-.4 10.4C-2.4 16.2-.8 17 0 17s2.4-.8 3.8-2.6c1.6-2.8 1.2-6.8-.4-10.4z" fill="${c}"/>
        <path d="M-1.6 6.4c-.8 2.2-.9 4.6-.1 6.2" stroke="#fff" stroke-width="1.1" stroke-linecap="round" fill="none" opacity=".6"/></g>`;
      n++;
    }
  }
  svg.innerHTML = `<path d="${d}" fill="none" stroke="#1d2233" stroke-width="1.6"/>${bulbs}`;
  header.append(svg);
}
function snow() {
  if (document.getElementById('xm-snow')) return;
  const box = document.createElement('div'); box.id = 'xm-snow'; box.setAttribute('aria-hidden', 'true');
  let html = '';
  // far: fine snow, small and slow; near: crystals, soft and swaying, few
  for (let i = 0; i < 34; i++) html += `<i class="f far" style="--x:${rnd(0, 100).toFixed(1)}vw;--s:${rnd(2, 4).toFixed(1)}px;--d:${rnd(18, 30).toFixed(1)}s;--dl:-${rnd(0, 30).toFixed(1)}s;--sw:${rnd(8, 22).toFixed(0)}px;--o:${rnd(.25, .55).toFixed(2)}"><b></b></i>`;
  for (let i = 0; i < 14; i++) html += `<i class="f mid" style="--x:${rnd(0, 100).toFixed(1)}vw;--s:${rnd(9, 15).toFixed(0)}px;--d:${rnd(14, 22).toFixed(1)}s;--dl:-${rnd(0, 22).toFixed(1)}s;--sw:${rnd(20, 40).toFixed(0)}px;--o:${rnd(.45, .75).toFixed(2)};--r:${rnd(-180, 180).toFixed(0)}deg"><b>${CRYSTAL}</b></i>`;
  for (let i = 0; i < 5; i++) html += `<i class="f near" style="--x:${rnd(0, 100).toFixed(1)}vw;--s:${rnd(24, 38).toFixed(0)}px;--d:${rnd(11, 16).toFixed(1)}s;--dl:-${rnd(0, 16).toFixed(1)}s;--sw:${rnd(40, 70).toFixed(0)}px;--o:${rnd(.3, .5).toFixed(2)};--r:${rnd(-180, 180).toFixed(0)}deg"><b>${CRYSTAL}</b></i>`;
  box.innerHTML = html;
  document.body.prepend(box);
}
function build() {
  if (built) return; built = true;
  const logo = document.querySelector('.header-logo');
  if (logo && !logo.querySelector('.xm-hat')) logo.insertAdjacentHTML('afterbegin', HAT);
  lights(); snow(); caps();
  const page = document.getElementById('page'); if (page) { let q = false; mo = new MutationObserver(() => { if (!q) { q = true; requestAnimationFrame(() => { q = false; caps(page); }); } }); mo.observe(page, { childList: true, subtree: true }); }
  let t = 0; ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(lights, 200); }); ro.observe(document.getElementById('header'));
}
function teardown() { built = false; ro?.disconnect(); ro = null; mo?.disconnect(); mo = null; document.querySelectorAll('.xm-wire, .xm-hat, #xm-snow, .xm-cap').forEach((e) => e.remove()); }

export async function initFestive() { apply(await window.fc.store.get('festive', true)); }
export function apply(want) {
  const on = !!want && inSeason();
  document.body.classList.toggle('festive', on);
  if (on) build(); else teardown();
}
export const festiveSeason = inSeason;
