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
  matches: () => head('260px', '200px') + `<div class="gh-split">${block(520, 'sq')}<div>${rows(7, true)}</div></div>`,
};
const PAGE = { shop: 'shop', cosmetics: 'grid', wishlist: 'grid', sprites: 'grid', passes: 'grid', winterfest: 'grid', map: 'map', players: 'players', updates: 'list', patchnotes: 'text', matches: 'matches', infinite: 'list', settings: 'text', account: 'text', stats: 'text', giveaway: 'text', wrapped: 'players' };

export function ghost(page) {
  return `<div class="ghost" aria-busy="true" aria-label="Loading">${(LAYOUTS[PAGE[page]] || LAYOUTS.grid)()}</div>`;
}
