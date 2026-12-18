// The festive look, Dec 1 to Jan 6 (Settings -> Festive look turns it off): a string of twinkling lights along the
// header, gentle snow in the gaps between the page's cards, and a little hat on the Polaris star. Everything moves only
// by transform and opacity (the graphics card's compositor runs it, the page does no work per frame), nothing moves
// while Fortnite runs (body.fx-hold) or with reduced motion.
const inSeason = (d = new Date()) => (d.getMonth() === 11) || (d.getMonth() === 0 && d.getDate() <= 6);

let on = false;
function build() {
  const header = document.getElementById('header');
  if (header && !header.querySelector('.xm-lights')) header.insertAdjacentHTML('beforeend', '<div class="xm-lights" aria-hidden="true"><i class="a"></i><i class="b"></i><i class="c"></i></div>');
  const logo = document.querySelector('.header-logo');
  if (logo && !logo.querySelector('.xm-hat')) logo.insertAdjacentHTML('afterbegin', '<svg class="xm-hat" viewBox="0 0 40 32" aria-hidden="true"><path d="M5 25c4-9 9-18 18-20 6-1 9 4 8 11-4-4-8-4-11 0-3 3-6 6-15 9z" fill="#e5364b"/><path d="M3 24c7-2 15-2 24 0 1 0 1 5 0 5-9-2-17-2-24 0-1 0-1-5 0-5z" fill="#f4f1f8"/><circle cx="31" cy="17" r="3.4" fill="#f4f1f8"/></svg>');
  if (!document.getElementById('xm-snow')) document.body.insertAdjacentHTML('afterbegin', '<div id="xm-snow" aria-hidden="true"><i class="s1"></i><i class="s2"></i><i class="s3"></i></div>');
}
function teardown() { document.querySelectorAll('.xm-lights, .xm-hat, #xm-snow').forEach((e) => e.remove()); }

export async function initFestive() {
  const want = await window.fc.store.get('festive', true);
  apply(want);
}
export function apply(want) {
  on = !!want && inSeason();
  document.body.classList.toggle('festive', on);
  if (on) build(); else teardown();
}
export const festiveSeason = inSeason;
