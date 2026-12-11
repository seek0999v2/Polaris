import { esc, toast, openModal, closeModal, navigate } from '../app.js';

// Sprites locker: every extractable sprite and variant read from the game files (data/sprites/sprites.json),
// with your own collection kept locally (store key "sprites": { owned: { variantId: {at, level} }, want: [variantId] }).
let ICONS = '../../data/sprites/icons/'; // swapped for the mined folder when the data came from the user's game files
const RARITY = { Common: '#9aa3b2', Uncommon: '#7ed957', Rare: '#4da3ff', Epic: '#c05cff', Legendary: '#ffb347', Mythic: '#ffd700' };
const KIND_COLOR = { Standard: '#9aa3c7', Infinite: '#3fe3c5', Gold: '#ffd700', Gummy: '#ff8fd8', Galaxy: '#8f7dff', Gem: '#5ad0ff', Holofoil: '#c0f0ff', Quack: '#ffe066', Cube: '#c05cff', 'Cheat Master': '#ff6b7a', 'Loot Hacker': '#7ed957', Reaper: '#b8b8c8', 'Trick or Treat': '#ff9f43', Cursed: '#9d4edd', Fortune: '#ffd700', 'Liquid Gold': '#ffc24d', Special: '#3fe3c5' };
const LOOT_LABEL = { chest: 'Chests', chest_rotating: 'Chests, rotating pool', sprite_chest: 'Sprite chests', ancient_chest: 'Infinite chests', meteor: 'Meteors' };
const KIND_SHORT = { Standard: 'Base', Holofoil: 'Holo', 'Cheat Master': 'Cheat', 'Loot Hacker': 'Hacker', 'Trick or Treat': 'Treat', 'Liquid Gold': 'Liquid' };
const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'date to be announced';
const icon = (v) => v.icon ? `<img src="${ICONS}${esc(v.icon)}.png" alt="" loading="lazy">` : '<i class="sp-noicon"></i>';

let cacheData = null;
async function loadData() { if (!cacheData) { cacheData = await window.fc.spritesData(); ICONS = cacheData?.iconBase || '../../data/sprites/icons/'; } return cacheData; }
window.fc.onDataChanged?.((k) => { if (k.includes('sprites')) cacheData = null; });

export async function renderSprites(root) {
  const [data, coll0, epic0] = await Promise.all([loadData(), window.fc.store.get('sprites', null), window.fc.epic.state().catch(() => null)]);
  if (!data) { root.innerHTML = '<div class="page-head"><h1>Sprites</h1></div><p class="empty">Sprite data is missing. Pick your Fortnite folder in Settings and run Update now, or reinstall Polaris.</p>'; return; }
  const coll = { owned: {}, want: [], ...(coll0 || {}) };
  const save = () => window.fc.store.set('sprites', coll);
  // variants the Epic account reports join the collection (they stay if the account is disconnected later)
  let epic = epic0;
  const mergeEpic = (st) => {
    epic = st; const got = st?.account?.sprites?.owned; if (!st?.connected || !got) return false;
    let added = 0; for (const [id, info] of Object.entries(got)) if (!coll.owned[id]) { coll.owned[id] = { at: (info.at || '').slice(0, 10), src: 'epic' }; added++; } else if (!coll.owned[id].src) coll.owned[id].src = 'epic';
    if (added) save(); return added > 0;
  };
  mergeEpic(epic0);
  const fromEpic = (id) => coll.owned[id]?.src === 'epic';
  const status = (s) => !s.rotation ? 'vaulted' : s.enabled ? 'live' : 'coming';
  const rot = (s) => data.rotations[s.rotation];
  const owns = (id) => !!coll.owned[id];
  const allVariants = data.sprites.flatMap(s => s.variants.map(v => ({ ...v, sprite: s })));
  const ownedCount = () => allVariants.filter(v => owns(v.id)).length;
  const spriteOwned = (s) => s.variants.filter(v => owns(v.id)).length;
  const liveSprites = data.sprites.filter(s => status(s) === 'live');
  const liveVariants = liveSprites.flatMap(s => s.variants);
  const today = new Date().toISOString().slice(0, 10);

  const currentSeason = data.seasons[data.seasons.length - 1]?.key;
  let view = { status: 'all', avail: 'any', season: 'all', kind: 'all', rarity: 'all', q: '', sort: 'dex', mode: 'list', drops: false, ...((await window.fc.store.get('spritesView', null)) || {}) };
  if (view.status === 'live' || view.status === 'coming') { view.avail = view.status; view.status = 'all'; }
  if (view.tab) { view.status = { live: 'live', coming: 'coming', mine: 'owned', want: 'want' }[view.tab] || 'all'; delete view.tab; delete view.owned; }
  const saveView = () => window.fc.store.set('spritesView', view);
  const kinds = [...new Set(allVariants.map(v => v.kind))].sort((x, y) => allVariants.filter(v => v.kind === y).length - allVariants.filter(v => v.kind === x).length);

  root.innerHTML = `
    <div class="page-head"><h1>Sprites<div id="sp-sub"></div></h1></div>
    <div class="sp-hero" id="sp-hero"></div>
    <div class="sp-pills" id="sp-seasons">
      <button class="pill" data-season="all">All seasons</button>
      ${data.seasons.slice().reverse().map(s => `<button class="pill" data-season="${esc(s.key)}" title="${esc(s.name)}">${s.key === currentSeason ? 'Current' : esc(s.short.replace(/^(C\d+)/, '$1 '))}</button>`).join('')}
    </div>
    <div class="sp-pills" id="sp-status">
      <button class="pill" data-status="all">All</button>
      <button class="pill" data-status="owned">Owned</button>
      <button class="pill" data-status="missing">Missing</button>
      <button class="pill" data-status="mastered" title="Every variant owned">★ Mastered</button>
      <button class="pill" data-status="want">★ Wishlist</button>
      <i class="sp-sep"></i>
      <button class="pill" data-avail="any">Any time</button>
      <button class="pill" data-avail="live" title="In the loot pool right now">Obtainable now</button>
      <button class="pill" data-avail="coming" title="Unvaults later this season">Coming</button>
      <button class="pill" data-avail="vaulted">Vaulted</button>
    </div>
    <div class="inputs sp-inputs">
      <div class="search-wrap"><input class="input" id="sp-q" placeholder="Search sprites, variants, perks" value="${esc(view.q)}"></div>
      <select class="filter-select" id="sp-kind"><option value="all">Every variant</option>${kinds.map(k => `<option>${esc(k)}</option>`).join('')}</select>
      <select class="filter-select" id="sp-rarity"><option value="all">All rarities</option>${Object.keys(RARITY).filter(r => r !== 'Common').map(r => `<option>${r}</option>`).join('')}</select>
      <select class="filter-select" id="sp-sort"><option value="dex">Dex order</option><option value="name">Name</option><option value="rarity">Rarity</option><option value="progress">Least collected</option><option value="newest">Newest season</option></select>
      <div class="seg" id="sp-mode"><button data-mode="list" title="Checklist">${'<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>'}</button><button data-mode="grid" title="Cards">${'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'}</button></div>
      <button class="button-grey" id="sp-drops" title="When each unvault drop is live">Drops</button>
    </div>
    <div class="sp-calendar" id="sp-cal" hidden></div>
    <div id="sp-grid"></div>
    <p class="sp-foot">Read from the Fortnite ${esc((data.build || '').replace(/^\+\+Fortnite\+Release-/, '').replace(/-CL-.*/, ''))} game files. Dates follow Epic's calendar. Click a variant to mark it owned, click the sprite for details, odds and wishlist.</p>`;

  const sub = root.querySelector('#sp-sub'), grid = root.querySelector('#sp-grid');
  const sel = (id) => root.querySelector(id);
  sel('#sp-kind').value = view.kind; sel('#sp-rarity').value = view.rarity; sel('#sp-sort').value = view.sort;

  function renderHead() {
    const n = ownedCount(), live = liveVariants.filter(v => owns(v.id)).length, mastered = data.sprites.filter(s => spriteOwned(s) === s.variants.length).length;
    sub.textContent = `${data.counts.sprites} sprites, ${data.counts.variants} variants. ${liveSprites.length} obtainable right now.`;
    const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
    sel('#sp-hero').innerHTML = `
      <div class="sp-hstat"><div class="v">${n}<span>/${data.counts.variants}</span></div><div class="k">variants owned</div><div class="bar"><i style="width:${pct(n, data.counts.variants)}%"></i></div></div>
      <div class="sp-hstat"><div class="v">${mastered}<span>/${data.counts.sprites}</span></div><div class="k">sprites mastered</div><div class="bar"><i style="width:${pct(mastered, data.counts.sprites)}%"></i></div></div>
      <div class="sp-hstat"><div class="v">${live}<span>/${liveVariants.length}</span></div><div class="k">obtainable now</div><div class="bar"><i style="width:${pct(live, liveVariants.length)}%"></i></div></div>
      <div class="sp-hstat"><div class="v">${coll.want.length}</div><div class="k">on your wishlist</div></div>
      <div class="sp-hacts">${epicLine()}<button class="button-grey btn-sm" id="sp-export" title="Save your collection as a JSON file you can import again">Export</button><button class="button-grey btn-sm" id="sp-import">Import</button></div>`;
    sel('#sp-export').onclick = exportColl; sel('#sp-import').onclick = importColl;
    const es = sel('#sp-epic-sync'); if (es) es.onclick = async () => { es.disabled = true; es.textContent = 'Syncing…'; try { await window.fc.epic.sync(); } catch (e) { toast('Could not sync with Epic right now.'); } es.disabled = false; es.textContent = 'Sync'; };
    const ec = sel('#sp-epic-connect'); if (ec) ec.onclick = () => navigate('settings');
    const flags = Object.entries(data.rotations).sort((a, b) => a[1].order - b[1].order);
    sel('#sp-cal').innerHTML = flags.map(([flag, r]) => {
      const list = data.sprites.filter(s => s.rotation === flag);
      if (!list.length) return '';
      const live = list.some(s => s.enabled);
      const when = r.from && r.until ? `${fmtDate(r.from)} – ${fmtDate(r.until)}` : r.from ? `from ${fmtDate(r.from)}` : 'date to be announced';
      const left = r.until && live ? Math.max(0, Math.ceil((new Date(r.until) - new Date(today)) / 864e5)) : null;
      return `<div class="sp-rot ${live ? 'live' : ''}"><div class="sp-rot-h"><b>${esc(r.label)}</b><span>${esc(when)}${left != null ? ` · ${left} day${left === 1 ? '' : 's'} left` : ''}</span></div><div class="sp-rot-list">${list.map(s => `<button class="sp-mini ${spriteOwned(s) === s.variants.length ? 'done' : spriteOwned(s) ? 'part' : ''}" data-open="${esc(s.id)}" title="${esc(s.name)}">${icon(s)}</button>`).join('')}</div></div>`;
    }).join('');
    sel('#sp-cal').querySelectorAll('[data-open]').forEach(b => b.onclick = () => openSprite(data.sprites.find(s => s.id === b.dataset.open)));
  }

  function epicLine() {
    const a = epic?.account, sp = a?.sprites;
    if (!epic?.connected || !a) return '<button class="sp-epic-cta" id="sp-epic-connect" title="Connect your Epic account in Settings and the sprites you own tick themselves">Connect Epic account</button>';
    const n = Object.keys(sp?.owned || {}).length, unk = sp?.unknown?.length || 0;
    return `<span class="sp-epic" title="${esc(a.displayName || '')}: ${n} variants found on your account${unk ? `. ${unk} older-season sprite${unk === 1 ? '' : 's'} on your account ${unk === 1 ? 'is' : 'are'} no longer in the game files, so ${unk === 1 ? 'it' : 'they'} cannot be shown` : ''}"><i></i>${n} from Epic · ${a.lastSync ? timeAgoShort(a.lastSync) : 'not synced'}</span><button class="button-grey btn-sm" id="sp-epic-sync">Sync</button>`;
  }
  const timeAgoShort = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  window.fc.epic.onState((st) => { if (!root.isConnected) return; const changed = mergeEpic(st); if (changed) { renderHead(); renderGrid(); } else renderHead(); });

  // which variants of a sprite the current view shows (the status and kind filters work per variant, like a checklist)
  function visibleVariants(s) {
    return s.variants.filter(v => {
      if (view.kind !== 'all' && v.kind !== view.kind) return false;
      if (view.avail === 'live' && v.enabled === false) return false;
      if (view.status === 'owned' && !owns(v.id)) return false;
      if (view.status === 'missing' && owns(v.id)) return false;
      if (view.status === 'want' && !coll.want.includes(v.id)) return false;
      return true;
    });
  }
  function filtered() {
    const q = view.q.trim().toLowerCase();
    const R = Object.keys(RARITY), S = data.seasons.map(x => x.key);
    const list = data.sprites.filter(s => {
      const st = status(s);
      if (view.avail !== 'any' && st !== view.avail) return false;
      if (view.status === 'mastered' && spriteOwned(s) !== s.variants.length) return false;
      if (view.season !== 'all' && s.season !== view.season) return false;
      if (view.rarity !== 'all' && s.rarity !== view.rarity) return false;
      if (q && ![s.name, s.codename, s.perk?.name, s.perk?.desc, s.desc, ...s.variants.map(v => v.name + ' ' + v.kind)].join(' ').toLowerCase().includes(q)) return false;
      return visibleVariants(s).length > 0;
    });
    const dex = (a, b) => (a.dex ?? 999) - (b.dex ?? 999);
    const sorters = { dex, name: (a, b) => a.name.localeCompare(b.name), rarity: (a, b) => R.indexOf(b.rarity) - R.indexOf(a.rarity) || dex(a, b), progress: (a, b) => spriteOwned(a) / a.variants.length - spriteOwned(b) / b.variants.length || dex(a, b), newest: (a, b) => S.indexOf(b.season) - S.indexOf(a.season) || dex(a, b) };
    return list.sort(sorters[view.sort] || dex);
  }

  const vchip = (v, s, i = 0) => {
    const on = owns(v.id), c = KIND_COLOR[v.kind] || '#9aa3c7', want = coll.want.includes(v.id);
    const lbl = KIND_SHORT[v.kind] || v.kind;
    const where = v.loot ? Object.entries(v.loot).sort((a, b) => b[1] - a[1]).slice(0, 1).map(([k, p]) => `${p}% ${LOOT_LABEL[k] || k}`)[0] : v.kind === 'Infinite' ? 'Infinite POIs' : v.weight === 0 ? 'Event or quest' : '';
    return `<button class="sp-v ${on ? 'on' : ''} ${want ? 'want' : ''} ${v.enabled ? '' : 'off'} ${fromEpic(v.id) ? 'epic' : ''}" data-own="${esc(v.id)}" style="--c:${c};--j:${i}" title="${esc(v.name)}${where ? ' · ' + esc(where) : ''}${on ? ' · owned, click to unmark' : ' · click when you have it'}"><i>${icon(v)}</i><span>${esc(lbl)}</span></button>`;
  };
  function renderGrid() {
    root.querySelectorAll('[data-season]').forEach(b => b.classList.toggle('active', b.dataset.season === view.season));
    root.querySelectorAll('[data-status]').forEach(b => b.classList.toggle('active', b.dataset.status === view.status));
    root.querySelectorAll('[data-avail]').forEach(b => b.classList.toggle('active', b.dataset.avail === view.avail));
    root.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === view.mode));
    sel('#sp-drops').classList.toggle('active', view.drops); sel('#sp-cal').hidden = !view.drops;
    const list = filtered();
    if (!list.length) { grid.className = ''; grid.innerHTML = `<p class="empty">${view.status === 'owned' ? 'Nothing collected yet. Click the variants you have.' : view.status === 'want' ? 'Your wishlist is empty. Star a variant in a sprite\'s details.' : view.status === 'missing' ? (view.avail === 'live' ? 'You own every variant that is obtainable right now.' : 'Nothing missing here. Nice.') : view.status === 'mastered' ? 'No sprite fully collected yet. Mastered means every variant owned.' : 'Nothing matches these filters.'}</p>`; return; }
    if (view.mode === 'grid') {
      grid.className = 'sp-grid';
      grid.innerHTML = list.map((s, i) => {
        const st = status(s), got = spriteOwned(s), r = rot(s);
        const tag = st === 'live' ? (r?.until ? `Until ${fmtDate(r.until)}` : 'All season') : st === 'coming' ? (r?.from ? `From ${fmtDate(r.from)}` : 'Later this season') : 'Vaulted';
        return `<div class="sp-card ${st} ${got === s.variants.length ? 'done' : ''}" data-open="${esc(s.id)}" style="--i:${i};--rc:${RARITY[s.rarity] || RARITY.Common}">
          <div class="sp-card-top"><span class="sp-tag ${st}">${esc(tag)}</span>${s.dex != null ? `<span class="sp-dex">#${s.dex}</span>` : ''}</div>
          <div class="sp-art">${icon(s)}</div>
          <div class="sp-name">${esc(s.name)}</div>
          <div class="sp-perk">${esc(s.perk?.name || s.rarity)}</div>
          <div class="sp-vars">${s.variants.map(v => `<i class="${owns(v.id) ? 'on' : ''} ${coll.want.includes(v.id) ? 'want' : ''}" style="--c:${KIND_COLOR[v.kind] || '#9aa3c7'}" title="${esc(v.name)}${owns(v.id) ? ' · owned' : ''}"></i>`).join('')}<span>${got}/${s.variants.length}</span></div>
        </div>`;
      }).join('');
    } else {
      grid.className = 'sp-rows';
      grid.innerHTML = list.map((s, i) => {
        const st = status(s), got = spriteOwned(s), r = rot(s), all = got === s.variants.length;
        const tag = st === 'live' ? (r?.until ? `until ${fmtDate(r.until)}` : 'all season') : st === 'coming' ? (r?.from ? `from ${fmtDate(r.from)}` : 'later this season') : 'vaulted';
        return `<div class="sp-row ${st} ${all ? 'done' : ''}" style="--i:${i};--rc:${RARITY[s.rarity] || RARITY.Common}">
          <button class="sp-row-art" data-open="${esc(s.id)}" title="${esc(s.name)}: details, odds, wishlist">${icon(s)}${all ? '<b class="sp-crown" title="Every variant owned">★</b>' : ''}</button>
          <div class="sp-row-body">
            <div class="sp-row-h"><button class="sp-row-name" data-open="${esc(s.id)}">${esc(s.name)}</button><span class="sp-row-meta"><span class="sp-st ${st}">${esc(tag)}</span>${s.dex != null ? ` · #${s.dex}` : ''} · ${got}/${s.variants.length}</span></div>
            <div class="sp-row-vars">${visibleVariants(s).map((v, j) => vchip(v, s, j)).join('')}</div>
          </div>
        </div>`;
      }).join('');
    }
    grid.querySelectorAll('[data-open]').forEach(c => c.onclick = () => openSprite(data.sprites.find(s => s.id === c.dataset.open)));
    grid.querySelectorAll('[data-own]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      const id = b.dataset.own, had = owns(id);
      if (had) delete coll.owned[id]; else coll.owned[id] = { at: today };
      b.classList.toggle('on', !had); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); save(); renderHead();
      const row = b.closest('.sp-row'), s = data.sprites.find(x => x.variants.some(v => v.id === id));
      if (row && s) { const got = spriteOwned(s); row.classList.toggle('done', got === s.variants.length); row.querySelector('.sp-row-meta').lastChild.textContent = ` · ${got}/${s.variants.length}`; const cr = row.querySelector('.sp-crown'); if (got === s.variants.length && !cr) row.querySelector('.sp-row-art').insertAdjacentHTML('beforeend', '<b class="sp-crown" title="Every variant owned">★</b>'); else if (got !== s.variants.length && cr) cr.remove(); }
      if (view.status === 'owned' || view.status === 'missing') { setTimeout(() => b.classList.add('gone'), 320); setTimeout(renderGrid, 600); }
    });
  }

  function perkScale(s) {
    const rows = Object.entries(data.perkScaling || {}).filter(([k]) => k.toLowerCase().startsWith((s.codename + 'sprite').toLowerCase()) || k.toLowerCase().startsWith(s.codename.toLowerCase() + '.'));
    if (!rows.length) return '';
    const fmt = (k, v) => /Percentage|Chance|Reduction$/.test(k) && v <= 1 ? `${Math.round(v * 100)}%` : /Duration/.test(k) ? `${v}s` : String(v);
    return `<div class="sp-scale">${rows.map(([k, pts]) => `<div><b>${esc(k.split('.').slice(1).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2'))}</b> ${pts.map(([lv, v]) => `Lv ${lv}: ${fmt(k, v)}`).join(' · ')}</div>`).join('')}</div>`;
  }

  function openSprite(s) {
    if (!s) return;
    const st = status(s), r = rot(s);
    const when = st === 'live' ? (r?.until ? `Obtainable now, until ${fmtDate(r.until)}` : 'Obtainable all season') : st === 'coming' ? (r?.from ? `Arrives ${fmtDate(r.from)}${r.until ? `, leaves ${fmtDate(r.until)}` : ''}` : 'Coming later this season, date to be announced') : 'Not in this season\'s rotation';
    const spawn = s.spawn ? `Roams the island as a ${s.spawn.tier.toLowerCase()} spawn (weight ${s.spawn.weight}).` : s.season === 'ch8s1' && s.id === 'Nox' ? 'Your starter sprite; it does not roam.' : s.hint ? s.hint + '.' : '';
    const card = openModal(`<div class="modal-r sp-modal" style="--rc:${RARITY[s.rarity] || RARITY.Common}">
      <div class="sp-modal-head"><div class="sp-modal-art">${icon(s)}</div>
        <div><div class="fn-detail-name">${esc(s.name)}</div>
          <div class="fn-detail-type"><span class="rarity-pill" style="color:#0b0e17;background:${RARITY[s.rarity] || RARITY.Common}">${esc(s.rarity)}</span>${s.dex != null ? `Dex #${s.dex} · ` : ''}${esc(data.seasons.find(x => x.key === s.season)?.name || s.season)}${s.secret ? ' · secret' : ''}</div>
          <div class="sp-when ${st}">${esc(when)}</div></div></div>
      ${s.perk?.name ? `<div class="sp-boon"><b>${esc(s.perk.name)}</b> ${esc(s.perk.desc || s.desc || '')}</div>` : s.desc ? `<div class="sp-boon">${esc(s.desc)}</div>` : ''}
      ${perkScale(s)}
      ${spawn ? `<p class="fn-detail-desc">${esc(spawn)}</p>` : ''}
      <table class="fn-detail-table sp-vtable"><thead><tr><th>Variant</th><th>Found in</th><th>Summon</th><th>Have</th><th>Want</th></tr></thead><tbody>
      ${s.variants.map(v => {
        const lootAll = v.loot ? Object.entries(v.loot).sort((a, b) => b[1] - a[1]) : [];
        const loot = v.loot ? lootAll.slice(0, 1).map(([k, p]) => `<span class="sp-lt"><b>${p < 0.1 ? '<0.1' : p}%</b> ${esc(LOOT_LABEL[k] || k)}</span>`).join('') + (lootAll.length > 1 ? `<span class="sp-lt dim" title="${esc(lootAll.slice(1).map(([k, p]) => `${p}% ${LOOT_LABEL[k] || k}`).join(' · '))}">+${lootAll.length - 1}</span>` : '') : `<span class="sp-lt dim">${esc(v.kind === 'Infinite' ? 'Infinite POIs only, never a wild roll' : v.chance != null && v.chance > 0 ? `${v.chance}% of this sprite's rolls` : v.kind === 'Special' ? 'Special event' : v.weight === 0 ? 'Event or quest only' : 'Not in the loot tables')}</span>`;
        return `<tr class="${owns(v.id) ? 'owned' : ''}"><td><span class="sp-vicon">${icon(v)}</span><b style="color:${KIND_COLOR[v.kind] || '#9aa3c7'}">${esc(v.kind)}</b> ${esc(v.name)}${v.starter ? ' <span class="sp-starter">starter</span>' : ''}${v.perk?.name ? `<div class="sp-vperk">${esc(v.perk.name)}: ${esc(v.perk.desc || '')}</div>` : ''}</td>
          <td class="sp-loot">${loot}</td><td>${v.cost != null ? v.cost.toLocaleString() : '—'}</td>
          <td><label class="toggle sm"><input type="checkbox" data-own="${esc(v.id)}" ${owns(v.id) ? 'checked' : ''}><i></i></label></td>
          <td><button class="wl-btn inline ${coll.want.includes(v.id) ? 'on' : ''}" data-want="${esc(v.id)}" title="Wishlist">★</button></td></tr>`;
      }).join('')}</tbody></table>
      <div class="id-line">Summon = Sprite Dust at the Megadex. Odds = share of that chest's sprite roll.</div>
      <div class="fn-detail actions sp-acts"><button class="button-grey btn-sm" id="sp-all">Mark all owned</button><button class="button-grey btn-sm" id="sp-none">Clear</button></div>
    </div>`);
    const refresh = () => { save(); renderHead(); renderGrid(); };
    card.querySelectorAll('[data-own]').forEach(i => i.onchange = () => { if (i.checked) coll.owned[i.dataset.own] = { at: today }; else delete coll.owned[i.dataset.own]; i.closest('tr').classList.toggle('owned', i.checked); refresh(); });
    card.querySelectorAll('[data-want]').forEach(b => b.onclick = () => { const id = b.dataset.want; const k = coll.want.indexOf(id); if (k >= 0) coll.want.splice(k, 1); else coll.want.push(id); b.classList.toggle('on', k < 0); refresh(); });
    card.querySelector('#sp-all').onclick = () => { for (const v of s.variants) coll.owned[v.id] = coll.owned[v.id] || { at: today }; card.querySelectorAll('[data-own]').forEach(i => { i.checked = true; i.closest('tr').classList.add('owned'); }); refresh(); toast(`${s.name}: every variant marked owned`); };
    card.querySelector('#sp-none').onclick = () => { for (const v of s.variants) delete coll.owned[v.id]; card.querySelectorAll('[data-own]').forEach(i => { i.checked = false; i.closest('tr').classList.remove('owned'); }); refresh(); };
  }

  root.querySelectorAll('[data-season]').forEach(b => b.onclick = () => { view.season = b.dataset.season; saveView(); renderGrid(); });
  root.querySelectorAll('[data-status]').forEach(b => b.onclick = () => { view.status = b.dataset.status; saveView(); renderGrid(); });
  root.querySelectorAll('[data-avail]').forEach(b => b.onclick = () => { view.avail = b.dataset.avail; saveView(); renderGrid(); });
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { view.mode = b.dataset.mode; saveView(); renderGrid(); });
  sel('#sp-drops').onclick = () => { view.drops = !view.drops; saveView(); renderGrid(); };
  sel('#sp-q').oninput = (e) => { view.q = e.target.value; saveView(); renderGrid(); };
  for (const k of ['kind', 'rarity', 'sort']) sel('#sp-' + k).onchange = (e) => { view[k] = e.target.value; saveView(); renderGrid(); };
  async function exportColl() {
    const blob = new Blob([JSON.stringify({ app: 'polaris', kind: 'sprites', exported: new Date().toISOString(), ...coll }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `polaris-sprites-${today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Collection exported');
  }
  function importColl() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json';
    inp.onchange = async () => { try { const j = JSON.parse(await inp.files[0].text()); if (!j.owned || typeof j.owned !== 'object') throw new Error('not a Polaris sprites file'); Object.assign(coll.owned, j.owned); for (const id of j.want || []) if (!coll.want.includes(id)) coll.want.push(id); await save(); renderHead(); renderGrid(); toast(`Imported ${Object.keys(j.owned).length} owned variants`); } catch (e) { toast('Import failed: ' + e.message); } };
    inp.click();
  }
  renderHead(); renderGrid();
  return () => closeModal();
}
