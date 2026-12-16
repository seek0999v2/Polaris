// Ghost loading: while a page fetches what it shows, it shows grey shapes in its own layout (cards for the shop,
// the map and its side list, rows for lists), so it never looks empty or stuck. One sheen sweeps across all of
// them together (styles.css .gh). They fade in only after a moment, so a fast page never flickers.
const line = (w, h = 12, cls = '') => `<i class="gh${cls ? ' ' + cls : ''}" style="width:${w};height:${h}px"></i>`;
const head = (title = '220px', sub = '150px') => `<div class="gh-head">${line(title, 30, 'r8')}${line(sub, 12)}</div>`;
const chips = (n = 7) => `<div class="gh-chips">${Array.from({ length: n }, (_, i) => line(`${56 + ((i * 37) % 50)}px`, 30, 'pill')).join('')}</div>`;
const card = () => `<div class="gh-card"><i class="gh gh-img"></i>${line('72%', 11)}${line('44%', 10)}</div>`;
const cards = (n, cls = '') => `<div class="gh-cards ${cls}">${Array.from({ length: n }, card).join('')}</div>`;
const row = (thumb = true) => `<div class="gh-row">${thumb ? '<i class="gh gh-thumb"></i>' : ''}<span>${line('58%', 12)}${line('34%', 10)}</span>${line('64px', 14)}</div>`;
const rows = (n, thumb) => `<div class="gh-rows">${Array.from({ length: n }, () => row(thumb)).join('')}</div>`;
const block = (h, cls = '') => `<i class="gh gh-block ${cls}" style="height:${h}px"></i>`;

const LAYOUTS = {
  shop: () => head('260px', '170px') + `<div class="gh-center">${line('320px', 22, 'r8')}</div>` + chips(9) + `<div class="gh-sec">${line('120px', 16)}</div>` + cards(6) + `<div class="gh-sec">${line('150px', 16)}</div>` + cards(6),
  grid: () => head() + chips() + cards(18),
  map: () => head('120px', '240px') + `<div class="gh-split">${block(560, 'sq')}<div>${line('100%', 36, 'r8')}${rows(8, false)}</div></div>`,
  players: () => block(300, 'r22') + block(380, 'r18') + block(420, 'r18') + `<div class="gh-two">${block(520, 'r18')}${block(520, 'r18')}</div>`,
  list: () => head('200px', '260px') + rows(9, true),
  text: () => head('180px', '260px') + `<div class="gh-text">${Array.from({ length: 12 }, (_, i) => line(`${[96, 88, 92, 70, 84, 60][i % 6]}%`, 12)).join('')}</div>`,
  // Wrapped: the title and year tabs, then the play button, the tall card and its buttons on the left, and the numbers,
  // the seasons and how you played on the right ('wrappedBody' is the part under the tabs, for a year that's loading)
  wrapped: () => `<div class="gh-wtop">${line('300px', 34, 'r8')}<span class="gh-wyears">${Array.from({ length: 10 }, () => line('56px', 32, 'r8')).join('')}</span></div>` + LAYOUTS.wrappedBody(),
  wrappedBody: () => `<div class="gh-wgrid">
    <div class="gh-wleft">${block(70, 'r18 gh-wplay')}${block(0, 'r18 gh-wcard')}<span class="gh-wbtns">${line('110px', 34, 'r8')}${line('110px', 34, 'r8')}</span></div>
    <div class="gh-wright">
      <div class="gh-wbox">${line('170px', 20, 'r8')}<div class="gh-wstats">${Array.from({ length: 8 }, () => `<span>${line('70%', 26, 'r8')}${line('50%', 10)}</span>`).join('')}</div></div>
      <div class="gh-wbox">${line('210px', 20, 'r8')}${Array.from({ length: 5 }, () => `<div class="gh-wseason"><i class="gh gh-wthumb"></i><span>${line('46%', 13)}${line('64%', 10)}</span>${line('44px', 22, 'r8')}${line('54px', 22, 'r8')}${line('40px', 22, 'r8')}</div>`).join('')}</div>
      <div class="gh-wbox">${line('190px', 20, 'r8')}${Array.from({ length: 4 }, (_, i) => `<div class="gh-wbar"><span>${line(['120px', '150px', '110px', '90px'][i], 13)}${line('150px', 11)}</span>${line(['100%', '22%', '16%', '9%'][i], 8, 'pill')}</div>`).join('')}</div>
    </div>
  </div>`,
  matches: () => head('260px', '200px') + `<div class="gh-split">${block(520, 'sq')}<div>${rows(7, true)}</div></div>`,
};
const PAGE = { shop: 'shop', cosmetics: 'grid', wishlist: 'grid', sprites: 'grid', passes: 'grid', winterfest: 'grid', map: 'map', players: 'players', updates: 'list', patchnotes: 'text', matches: 'matches', infinite: 'list', settings: 'text', account: 'text', stats: 'text', giveaway: 'text', wrapped: 'wrapped' };

export function ghost(page) {
  return `<div class="ghost" aria-busy="true" aria-label="Loading">${(LAYOUTS[PAGE[page] || page] || LAYOUTS.grid)()}</div>`;
}
