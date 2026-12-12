import { loadCosmetics, api } from '../lib/api.js';
import { esc, scroller, setShare } from '../app.js';
import { cosmeticCard, fmtDate, rarityColor } from '../lib/ui.js';
import { wishlist } from '../lib/wishlist.js';
import { showCosmetic } from '../lib/detail.js';
import { daysSinceSeen } from '../lib/shop.js';
import { openShare } from '../lib/share.js';
import { showcaseChoices } from '../lib/showcase.js';

const TYPES = [['', 'All'], ['outfit', 'Outfits'], ['emote', 'Emotes'], ['pickaxe', 'Pickaxes'], ['backpack', 'Back Blings'], ['glider', 'Gliders'], ['sidekick', 'Sidekicks'], ['shoe', 'Kicks'], ['wrap', 'Wraps'], ['loadingscreen', 'Loadings'], ['music', 'Music'], ['contrail', 'Contrails'], ['spray', 'Sprays'], ['emoji', 'Emoticons'], ['toy', 'Toys'], ['pet', 'Pets'], ['aura', 'Auras'], ['banner', 'Banners']];
const RARITIES = [['', 'Rarity'], ['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare'], ['epic', 'Epic'], ['legendary', 'Legendary'], ['mythic', 'Mythic'], ['icon', 'Icon Series'], ['marvel', 'Marvel'], ['dc', 'DC'], ['starwars', 'Star Wars'], ['gaminglegends', 'Gaming Legends'], ['dark', 'Dark'], ['frozen', 'Frozen'], ['lava', 'Lava'], ['shadow', 'Shadow'], ['slurp', 'Slurp']];
const PAGE = 96;
const state = { q: '', type: 'outfit', rarity: '', sort: 'added', special: '' };

export async function renderCosmetics(root) {
  root.innerHTML = `<div class="page-head"><h1>Cosmetics<div id="cs-sub">Loading cosmetics…</div></h1></div>
    <div class="cats">${TYPES.map(([v, l]) => `<button class="cat-btn ${state.type === v ? 'active' : ''}" data-type="${v}">${l}</button>`).join('')}</div>
    <div class="inputs">
      <div class="search-wrap"><input class="input" id="q" placeholder="Search" value="${esc(state.q)}"></div>
      <select class="filter-select" id="rarity">${RARITIES.map(([v, l]) => `<option value="${v}" ${state.rarity === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select class="filter-select" id="special"><option value="">Any source</option><optgroup label="Your locker"><option value="owned">Everything I own</option><option value="fav">My favourites</option><option value="recent">Added in the last 30 days</option><option value="gift">Gifts I received</option><option value="unseen">Not opened yet</option><option value="notowned">Not in my locker</option></optgroup><optgroup label="The game"><option value="new">Added in latest update</option><option value="unreleased">Unreleased: in the files, not in the shop yet</option><option value="wishlist">My wishlist</option><option value="rarest">Rarest (500+ days)</option><option value="never">Never in shop</option><option value="instore">In shop today</option></optgroup></select>
      <select class="filter-select" id="sort"><option value="added">Newest first</option><option value="got">When I got it</option><option value="name">Name A to Z</option><option value="lastseen">Longest since in shop</option><option value="appearances">Most shop appearances</option><option value="chapter">Oldest season first</option></select>
    </div>
    <div class="locker-items" id="grid">${'<i class="sk-tile"></i>'.repeat(24)}</div><div class="more" id="more"></div>`;
  const jump = await window.fc.store.get('cosmeticsSource', null); if (jump) { state.special = jump; state.type = ''; state.sort = 'got'; window.fc.store.set('cosmeticsSource', null); root.querySelectorAll('.cat-btn').forEach(b => b.classList.toggle('active', b.dataset.type === '')); }
  root.querySelector('#sort').value = state.sort; root.querySelector('#special').value = state.special;

  const [all, wished, locker] = await Promise.all([loadCosmetics(), wishlist.ids().then(ids => new Set(ids)), window.fc.epic.locker().catch(() => null)]);
  const owned = new Set((locker?.ids || []).map(x => String(x).toLowerCase()));
  const isOwned = (c) => owned.has(String(c.id).toLowerCase());
  const lm = (c) => locker?.meta?.[String(c.id).toLowerCase()] || null; // [acquired ms, favourite, gift, opened, archived]
  const recentCut = Date.now() - 30 * 864e5;
  let newIds = null, shopIds = null;
  const byId = new Map(all.map(c => [c.id, c]));
  const now = new Date();
  const lastSeen = new Map();
  const ls = (c) => { if (!lastSeen.has(c.id)) lastSeen.set(c.id, daysSinceSeen(c.shopHistory, now)); return lastSeen.get(c.id); };

  let list = [], shown = 0;
  // Share is only for your own cosmetics: it shares the items in this view that are in your locker, and is hidden
  // when there are none (signed out, or nothing owned here). Browsing the whole catalogue is not something to share.
  const shareMine = async () => {
    const who = (await window.fc.epic.state().catch(() => null))?.account?.displayName || '';
    const typeLabel = (TYPES.find(([v]) => v === state.type) || ['', 'All'])[1];
    const lockerView = ['fav', 'recent', 'gift', 'unseen'].includes(state.special) ? root.querySelector('#special').selectedOptions[0].text : '';
    const view = { key: 'view', group: 'This page', label: 'This view', hint: 'The cosmetics you own in the list on screen', build: () => {
      const snap = list.filter(isOwned);
      return { kind: 'list', file: 'locker-' + (state.type || 'all'), kicker: 'My locker' + (state.type ? ' · ' + typeLabel : ''), title: lockerView || (who ? who + "'s locker" : 'My locker'), subtitle: state.q ? 'Matching “' + state.q + '”' : '',
        stats: [{ v: snap.length.toLocaleString(), k: (state.type ? typeLabel.toLowerCase() : 'items') + ' owned' }, { v: snap.filter(c => ['legendary', 'mythic', 'exotic'].includes(c.rarity?.value)).length.toLocaleString(), k: 'legendary and up' }, { v: snap.filter(c => c.series?.value).length.toLocaleString(), k: 'from a series' }],
        sections: [{ title: '', items: snap.map(c => ({ img: c.images?.icon || c.images?.smallIcon || '', name: c.name, rc: rarityColor(c) })) }], footer: who ? 'by ' + who : '', empty: 'Nothing in your locker here.' };
    } };
    openShare({ title: 'Share your locker', who, choices: [view, ...showcaseChoices({ all, locker, who })] });
  };
  const syncShare = () => setShare(owned.size && list.some(isOwned) ? shareMine : null);
  const grid = root.querySelector('#grid'), more = root.querySelector('#more'), sub = root.querySelector('#cs-sub');

  async function compute() {
    const q = state.q.toLowerCase();
    if ((state.special === 'new' || state.special === 'unreleased') && !newIds) { try { const r = await api.newCosmetics(); newIds = new Set((r.data.items?.br || []).map(i => i.id)); } catch { newIds = new Set(); } }
    if ((state.special === 'instore' || state.special === 'unreleased') && !shopIds) { try { const r = await api.shop(); shopIds = new Set(r.data.entries.flatMap(e => (e.brItems || []).map(i => i.id))); } catch { shopIds = new Set(); } }
    // leaked = added in the latest build, never sold, not in today's shop, not a pass or quest reward
    const isBP = (c) => (c.gameplayTags || []).some(t => /BattlePass|Battlepass|Source\.Season|Quest|Reward|Granted/i.test(t));
    list = all.filter(c => {
      if (state.type && c.type?.value !== state.type) return false;
      if (state.rarity) {
        const key = (c.series?.value || c.rarity?.value || '').toLowerCase().replace(/ series/, '').replace(/[^a-z]/g, '');
        if (key !== state.rarity && c.rarity?.value !== state.rarity) return false;
      }
      if (state.special === 'new' && !newIds.has(c.id)) return false;
      if (state.special === 'unreleased' && (!newIds.has(c.id) || c.shopHistory?.length || shopIds.has(c.id) || isBP(c))) return false;
      if (state.special === 'wishlist' && !wished.has(c.id)) return false;
      if (state.special === 'owned' && !isOwned(c)) return false;
      if (state.special === 'notowned' && isOwned(c)) return false;
      if (state.special === 'fav' && !lm(c)?.[1]) return false;
      if (state.special === 'gift' && !lm(c)?.[2]) return false;
      if (state.special === 'unseen' && !(lm(c) && !lm(c)[3])) return false;
      if (state.special === 'recent' && !(lm(c)?.[0] > recentCut)) return false;
      if (state.special === 'instore' && !shopIds.has(c.id)) return false;
      if (state.special === 'never' && (c.shopHistory?.length)) return false;
      if (state.special === 'rarest') { const d = ls(c); if (d === null || d < 500) return false; }
      if (q && !(`${c.name} ${c.set?.value || ''} ${c.description || ''}`.toLowerCase().includes(q))) return false;
      return true;
    });
    const sorters = {
      got: (a, b) => (lm(b)?.[0] || 0) - (lm(a)?.[0] || 0) || Date.parse(b.added) - Date.parse(a.added),
      added: (a, b) => Date.parse(b.added) - Date.parse(a.added) || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
      lastseen: (a, b) => (ls(b) ?? -1) - (ls(a) ?? -1),
      appearances: (a, b) => (b.shopHistory?.length || 0) - (a.shopHistory?.length || 0),
      chapter: (a, b) => (a.introduction?.backendValue ?? 999) - (b.introduction?.backendValue ?? 999) || Date.parse(a.added) - Date.parse(b.added),
    };
    list.sort(sorters[state.sort] || sorters.added);
    sub.textContent = `Showing ${list.length.toLocaleString()} of ${all.length.toLocaleString()} cosmetics`;
    if (root.isConnected) syncShare();
    grid.innerHTML = ''; shown = 0; drawMore();
  }

  function extraFor(c) {
    if (state.special === 'unreleased') return 'Not in the shop yet';
    if (state.sort === 'lastseen' || state.special === 'rarest') { const d = ls(c); return d === null ? 'Never sold' : d === 0 ? 'In shop today' : `${d}d ago`; }
    if (state.sort === 'appearances') return `${c.shopHistory?.length || 0}× in shop`;
    if (state.sort === 'chapter' && c.introduction) return `C${c.introduction.chapter} S${c.introduction.season}`;
    return '';
  }

  function drawMore() {
    const slice = list.slice(shown, shown + PAGE);
    grid.insertAdjacentHTML('beforeend', slice.map((c, i) => cosmeticCard(c, { owned: isOwned(c),  wished: wished.has(c.id), extra: extraFor(c), index: i })).join(''));
    shown += slice.length;
    more.innerHTML = shown < list.length ? `<button class="button-grey" id="morebtn">Show more (${(list.length - shown).toLocaleString()} left)</button>` : (list.length ? '' : '<div class="empty">No cosmetics match.</div>');
    more.querySelector('#morebtn')?.addEventListener('click', drawMore);
  }

  grid.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-wl]');
    if (btn) { e.preventDefault(); e.stopPropagation(); const item = byId.get(btn.dataset.wl); const added = await wishlist.toggle(item); btn.classList.toggle('on', added); if (added) wished.add(item.id); else wished.delete(item.id); return; }
    const card = e.target.closest('.item-icon'); if (card) showCosmetic(byId.get(card.dataset.id));
  });

  const onScroll = () => { if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 700 && shown < list.length) drawMore(); };
  scroller.addEventListener('scroll', onScroll);

  let t = null;
  root.querySelector('#q').addEventListener('input', (e) => { state.q = e.target.value.trim(); clearTimeout(t); t = setTimeout(compute, 150); });
  root.querySelectorAll('.cat-btn').forEach(b => b.addEventListener('click', () => { root.querySelectorAll('.cat-btn').forEach(x => x.classList.remove('active')); b.classList.add('active'); state.type = b.dataset.type; compute(); }));
  for (const id of ['rarity', 'sort', 'special']) root.querySelector('#' + id).addEventListener('change', (e) => { state[id] = e.target.value; compute(); });
  await compute();
  return () => scroller.removeEventListener('scroll', onScroll);
}
