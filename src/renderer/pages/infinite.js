import { esc, openModal, closeModal, navigate, setShare } from '../app.js';
import { openShare } from '../lib/share.js';
import { loadCosmetics } from '../lib/api.js';
import { showCosmetic } from '../lib/detail.js';
import { startInfiniteBg } from '../lib/infinite-bg.js';
import { startInfiniteIntro } from '../lib/infinite-intro.js';

// Infinite: Chapter 8 Season 1's invasion system, read from the game files (data/infinite/infinite.json, built by
// tools/mapmine/build-infinite.cjs). One question per block: pick the invader's level, see what it brings and where it drops.
let ICONS = '../../data/infinite/icons/';
let SPRITE_ICONS = '../../data/sprites/icons/';
const RARITY = { Infinite: '#dff7ff', Legendary: '#ffb347', Epic: '#c05cff', Rare: '#4da3ff', Mythic: '#ffd700', 'Boss item': '#ff8a65' };
const fmtPct = (p) => p == null ? '—' : p >= 10 ? `${Math.round(p)}%` : p > 0 ? `${p.toFixed(1)}%` : '0%';
const fmtNum = (n) => n == null ? '—' : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
const short = (name) => name.replace(/^Infinite /, '');

let cache = null;
async function loadData() { if (!cache) { cache = await window.fc.infiniteData(); ICONS = cache?.iconBase || '../../data/infinite/icons/'; SPRITE_ICONS = cache?.spriteIconBase || '../../data/sprites/icons/'; } return cache; }
window.fc.onDataChanged?.((k) => { if (k.includes('infinite') || k.includes('sprites')) cache = null; });
// ---- the stage at the top, after the game's Infinite Royale screens: blue energy from the left, red from the right, the
// glowing infinity mark, the player's Infinite level and personal best, and the three ways the mode works
// the art is the game's own (Infinite Royale's waiting screen, its universe and island, the Infinite mark and comet
// icon, read from the game files and saved small in data/infinite/ui); still images only, so the page stays light
const UI = '../../data/infinite/ui/';
const SKULL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C6.9 2 3 5.6 3 10.3c0 2.8 1.4 5.1 3.6 6.5V20c0 .9.7 1.6 1.6 1.6h1V19h1.6v2.6h1.6V19h1.6v2.6h1c.9 0 1.6-.7 1.6-1.6v-3.2c2.2-1.4 3.6-3.7 3.6-6.5C21 5.6 17.1 2 12 2zM8.4 14a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4zm7.2 0a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4z"/></svg>';
const RULES = [
  ['win', `<img src="${UI}mark.webp" alt="">`, 'Become an', 'Infinite', 'Win a Battle Royale match and you <b>become an Infinite</b>, starting a run. Every win after that <b>raises your Infinite level</b>; get eliminated and the run is over.'],
  ['elim', SKULL, 'Eliminate', 'Infinites', '<b>Take down an Infinite</b> to work through the eliminations track: cosmetics and Infinite Anchors. <b>No run of your own needed.</b>'],
  ['inv', `<img src="${UI}comet.webp" alt="">`, 'Infinite', 'Invasions', 'The <b>highest Infinite level</b> in a lobby sets its <b>invasion level</b>. The higher it climbs, the more Infinite loot and map changes everyone gets.'],
];
const STAGE = `<section class="ixs">
  <div class="ixs-top">
    <div class="ixs-logo" id="ixs-logo" title="Play the invasion again"></div>
    <div class="ixs-me" id="ixs-me"></div>
  </div>
  <div class="ixs-rules">${RULES.map(([k, icon, a, b, text]) => `<div class="ixs-rule ${k}"><div class="ixs-tag"><i class="ixs-ico">${icon}</i><span>${a}</span><b>${b}</b></div><p>${text}</p></div>`).join('')}</div>
  <p class="ixs-note">Leave for the lobby after a match and your run is saved: you can take a break and pick it up later.</p>
</section>`;
// the player's level and best in the stage (Fortnite's own log on this PC, infinite-log.cjs; not on the website)
async function drawMe(root) {
  const el = root?.querySelector('#ixs-me'); if (!el) return;
  // the website can't see this PC's Fortnite: it says where the numbers are instead
  if (!window.fc.infiniteMe) { el.innerHTML = '<span class="ixs-web"><b>Your Infinite level</b> and personal best show here in the Polaris app, live as you play.</span>'; return; }
  const me = await (window.fc.infiniteMe?.() ?? Promise.resolve(null)).catch(() => null);
  el.innerHTML = me ? `<span class="ixs-lv"><small>Infinite level</small><b>${me.level}</b></span><span class="ixs-pb"><small>Personal best</small><b>${me.best}</b></span><em class="ixs-when">as Fortnite last saw it on this PC, ${esc(new Date(me.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</em>` : '';
}

// a win, a lost run or a fresh account sync: the reward section redraws in place while the page is open
let tracksHost = null, tracksData = null;
window.fc.onDataChanged?.((k) => { if (!(k.includes('infinite-me') || k.includes('epic')) || !tracksHost?.isConnected) return; drawTracks(tracksHost, tracksData).catch(() => {}); drawMe(tracksHost.closest('.ixp')); });

export async function renderInfinite(root) {
  const data = await loadData();
  const GLYPH = {}; try { const mk = await window.fc.mapMarkers(); for (const g of mk?.groups || []) for (const c of g.cats) if (['tower', 'vault', 'infinite_chest'].includes(c.key) && c.icon) { const im = new Image(); im.src = c.icon; im.onload = () => drawMap(); GLYPH[c.key] = im; } } catch { /* plain markers then */ }
  if (!data) { root.innerHTML = '<div class="page-head"><h1>Infinite</h1></div><p class="empty">No Infinite data in this build.</p>'; return; }
  const W = new Map(data.weapons.map(w => [w.id, w]));
  let level = Math.min(10, Math.max(1, (await window.fc.store.get('infiniteLevel', 1)) || 1));
  const L = () => data.levels[level - 1], P = () => data.perLevel[level - 1];
  // radiusByLevel is keyed by wins (0, 2, 3, ...): take the highest key at or below the level
  const trackRadius = (lv) => { const keys = Object.keys(data.mechanics.tracking.radiusByLevel).map(Number).filter(k => k <= lv).sort((a, b) => b - a); return data.mechanics.tracking.radiusByLevel[keys[0] ?? 0]; };
  const m = data.mechanics, buildNo = (data.build || '').replace(/^\+\+Fortnite\+Release-/, '').replace(/-CL-.*/, '');

  root.innerHTML = `<div class="ixp" style="--stage:url(${UI}stage.webp);--space:url(${UI}space.webp);--island:url(${UI}island.webp);--mark:url(${UI}mark.webp)">
    ${STAGE}
    <div id="ix-tracks">${data.tracks?.length ? '' : `<h2>Infinite Royale rewards</h2><div class="ix-track"><i class="ix-track-line"></i>${data.press.rewards.map((r, i) => `<div class="ix-rw ${r.kind === 'Anchor' ? 'anchor' : 'big'}" style="--x:${((i + 0.5) / data.press.rewards.length) * 100}%"><span class="ix-rw-dot">${r.kind === 'Anchor' ? '∞' : '★'}</span><b>${r.at}</b><em>${esc(r.name)}</em><small>${esc(r.kind)}</small></div>`).join('')}</div>`}</div>
    <h2>Invasion levels <span class="count">what each Infinite level brings to the lobby</span></h2>
    <section class="ix-hero" id="ix-hero">
      <div class="ix-plate"><svg class="ix-inf" viewBox="0 0 100 50" aria-hidden="true"><path d="M50 25C40 9 18 9 18 25s22 16 32 0 32-16 32 0-22 16-32 0z"/></svg><b id="ix-num"></b><span>Level</span></div>
      <div class="ix-info" id="ix-info"></div>
      <div class="ix-loot" id="ix-loot"></div>
    </section>
    <div class="inf-ladder" id="inf-ladder" role="tablist" aria-label="Infinite level"></div>
    <h2 id="inf-odds-h">Where to find them</h2>
    <p class="inf-odds-sub" id="inf-odds-sub"></p>
    <div class="inf-odds" id="inf-odds"></div>
    <h2>How an Infinite grows</h2>
    <p class="inf-odds-sub">Every level up to 10, with the one you picked lit up.</p>
    <div class="ix-charts" id="ix-charts"></div>
    <h2>The island</h2>
    <div class="inf-map-wrap"><div class="inf-map-frame"><canvas class="inf-map" id="inf-map" width="1120" height="1120"></canvas><button class="inf-map-open" id="inf-map-open" title="Open the full map with the Infinite layers">Open in Map</button></div><div class="inf-places" id="inf-places"></div></div>
    <h2>In numbers</h2>
    <div class="inf-facts" id="inf-facts"></div>
    <p class="sp-foot">Read from the Fortnite ${esc(buildNo)} game files. Odds are the share of one loot roll.</p></div>`;

  tracksHost = root.querySelector('#ix-tracks'); tracksData = data; drawMe(root);
  // the game's animated Infinite background behind the stage (lib/infinite-bg.js); it stops by itself when the page goes
  startInfiniteBg(root.querySelector('.ixs'), UI);
  // and the game's invasion entrance: the painterly infinity drops in and draws itself, then INVASION / INFINITE (lib/infinite-intro.js)
  startInfiniteIntro(root.querySelector('#ixs-logo'), UI);
  if (data.tracks?.length) drawTracks(tracksHost, data).catch((e) => console.error('reward tracks', e));
  const ladder = root.querySelector('#inf-ladder');
  // the levels on a rail, as the reward tracks are drawn: what each one adds above its number
  ladder.innerHTML = '<i class="ixl-rail" aria-hidden="true"><i></i></i>' + data.levels.map(l => `<button class="inf-lv" role="tab" data-lv="${l.level}" title="Level ${l.level}: ${esc(l.weaponsText)}"><b>${l.level}</b><span>${l.weapons.map(id => W.get(id)).filter(Boolean).map(w => w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="">` : '').join('')}${l.sprites.map(s => s.icon ? `<img src="${SPRITE_ICONS}${esc(s.icon)}.png" alt="">` : '').join('')}</span></button>`).join('');
  ladder.querySelectorAll('.inf-lv').forEach(b => b.onclick = () => { level = Number(b.dataset.lv); window.fc.store.set('infiniteLevel', level); draw(); });

  const tile = (big, label, sub, cls = '') => `<div class="inf-src ${cls}"><div class="inf-src-big">${big}</div><b>${label}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;

  function draw() {
    const l = L(), p = P();
    ladder.querySelectorAll('.inf-lv').forEach(b => { const on = Number(b.dataset.lv) === level; b.classList.toggle('active', on); b.classList.toggle('below', Number(b.dataset.lv) < level); b.setAttribute('aria-selected', on); });
    ladder.querySelector('.ixl-rail > i').style.width = `${((level - 1) / (data.levels.length - 1)) * 100}%`;
    // on a phone the levels scroll sideways: keep the picked one in view
    const act = ladder.querySelector('.inf-lv.active');
    if (act && ladder.scrollWidth > ladder.clientWidth) { const lr = ladder.getBoundingClientRect(), ar = act.getBoundingClientRect(); ladder.scrollLeft += ar.left - lr.left - (lr.width - ar.width) / 2; }
    const news = l.weapons.map(id => W.get(id)).filter(Boolean);
    // the hero: the level, huge, and what an Infinite at that level has
    root.querySelector('#ix-num').textContent = level;
    root.querySelector('#ix-info').innerHTML = `<span class="ix-k"><i>${esc(data.strings?.invasion || 'Invasion')}</i>${level === 10 ? 'Max level' : 'Level'} ${level} Infinite</span>
      <h1>${news.map(w => esc(short(w.name))).join(' & ') || 'Infinite'}</h1>
      <p>${level === 1 ? 'Win a match and you invade the next lobby as one.' : level === 10 ? '9 wins in a row. Level 10 is as high as an Infinite goes.' : `${level - 1} win${level === 2 ? '' : 's'} in a row so far. Win again and the next lobby gets a level ${level + 1}.`}</p>
      <div class="ix-stats"><span><b>${l.maxShield}</b> shield</span><span><b>+${l.overshield ?? 0}</b> overshield</span><span><b>${l.towersOpen}</b>/${data.counts?.towers ?? '?'} towers open</span><span><b>${l.templesOpen}</b>/${data.counts?.temples ?? '?'} temples open</span><span><b>${trackRadius(level)} m</b> tracking circle</span></div>`;
    // what this level brings, at the size the game made the art
    root.querySelector('#ix-loot').innerHTML = [
      ...news.slice(0, 2).map((w) => `<button class="ix-loot-p" data-w="${esc(w.id)}" title="${esc(short(w.name) + (w.perk ? ': ' + w.perk : ''))}">${w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="">` : ''}<span>${esc(short(w.name))}</span></button>`),
      ...l.sprites.slice(0, 1).map((sp) => `<div class="ix-loot-p sprite" title="${esc(sp.name + (sp.perkDesc ? ': ' + sp.perkDesc : ''))}">${sp.icon ? `<img src="${SPRITE_ICONS}${esc(sp.icon)}.png" alt="">` : ''}<span>${esc(sp.name.replace(/^Infinite /, ''))}</span></div>`),
    ].join('');
    paintCharts();
    const poi = data.loot?.poiChests?.minor?.slots?.[0]?.infinite || [], poiAny = poi.reduce((a, x) => a + x.pct, 0);
    const names = news.map(w => short(w.name)).join(' and ');
    root.querySelector('#inf-odds-h').innerHTML = `Where to find them <span class="count">at level ${level}</span>`;
    // what the tower's pickup can be at this level (at 10, any Infinite weapon since the hotfix)
    const towerPool = (p.pedestal || []).map(x => short(x.name)), towerText = towerPool.length > 3 ? `any of the ${towerPool.length} Infinite weapons` : towerPool.length ? towerPool.join(' or ') : names || 'an Infinite weapon';
    root.querySelector('#inf-odds-sub').textContent = `Each number is the chance that one tower pickup, one chest or one weapon on the ground is an Infinite weapon. At this level the tower holds ${towerText}.`;
    const lc = p.lockedChest || {};
    root.querySelector('#inf-odds').innerHTML = [
      tile(fmtPct(p.towerInfinite ?? 100), 'Tower top', `${l.towersOpen} of ${data.counts?.towers ?? '?'} towers open`, 'best'),
      tile(fmtPct(poiAny), 'Infinite POI chests', 'small Infinite POIs; the big ones\u2019 chests never'),
      tile(fmtPct(p.floorLoot.infinitePct), 'Floor loot', 'per weapon on the ground'),
      tile(fmtPct(lc.anyInfinite), 'Infinite chests', lc.anyInfinite ? `${data.counts.lockedChests} on the island` : 'never one: other weapons, shields and heals'),
    ].join('');

    drawMap();
    root.querySelector('#inf-places').innerHTML = `
      <div class="inf-legend"><span><i class="tower">${GLYPH.tower ? `<img src="${GLYPH.tower.src}" alt="">` : ''}</i>Tower</span><span><i class="temple">${GLYPH.vault ? `<img src="${GLYPH.vault.src}" alt="">` : ''}</i>Temple</span><span><i class="poi"></i>Infinite POI</span><span><i class="chest">${GLYPH.infinite_chest ? `<img src="${GLYPH.infinite_chest.src}" alt="">` : ''}</i>Infinite chest</span></div>
      <div class="inf-kicker">Infinite POIs <small>2 switch on each match</small></div>
      <div class="inf-place-list">${data.places.infinitePois.map(q => { const on = q.fromLevel != null && q.fromLevel <= level; return `<div class="inf-place ${on ? 'on' : 'off'}" title="${esc(q.effect)}"><b>${esc(q.name)}</b><small>${on ? 'possible now' : `from level ${q.fromLevel}`}</small><p>${esc(q.effect)}</p></div>`; }).join('')}</div>`;

    root.querySelector('#inf-facts').innerHTML = [
      ['Win', 'and you invade the next lobby as an Infinite'],
      ['Lose', 'and the run ends, unless you pop an Infinite Anchor'],
      [`${m.markedOnLanding.seconds} s`, 'marked for everyone when you land'],
      [`${trackRadius(level)} m`, `tracking radius at level ${level}`],
      [`${m.invadersPerLobby.solo}`, `Infinites per solo lobby, ${m.invadersPerLobby.squad} in squads`],
      ['1', 'Infinite item in your inventory at a time'],
      [`${m.stormSplit.maxZones}`, `zones the storm can split into from phase ${m.stormSplit.phase}`],
      [`+${m.xpBonus}%`, 'XP while you are an Infinite'],
    ].map(([n, t]) => `<div class="inf-fact"><b>${esc(n)}</b><span>${esc(t)}</span></div>`).join('');
    bindWeaponButtons();
  }

  // ---- how an Infinite grows: shields per level, and what the locked Infinite chests give per level (BrightCalm_Reward_L<n>)
  function paintCharts() {
    const max = Math.max(...data.levels.map(x => x.maxShield + (x.overshield || 0)));
    const shield = data.levels.map(x => `<button class="ix-col${x.level === level ? ' on' : ''}" data-lv="${x.level}" title="Level ${x.level}: ${x.maxShield} shield + ${x.overshield} overshield">
      <span class="ix-bar" style="height:${((x.maxShield + x.overshield) / max) * 100}%"><i class="os" style="flex:${x.overshield}"></i><i class="sh" style="flex:${x.maxShield}"></i></span><em>${x.maxShield + x.overshield}</em><b>${x.level}</b></button>`).join('');
    const RC = { Rare: '#4da3ff', Epic: '#c05cff', Legendary: '#ffb347', 'Boss item': '#ff6b81' };
    const vault = data.perLevel.map(p => { const r = p.lockedChest?.rarity || {}; return `<button class="ix-col${p.level === level ? ' on' : ''}" data-lv="${p.level}" title="${esc(`Level ${p.level}: ` + Object.entries(r).map(([k, v]) => `${k} ${v}%`).join(', '))}">
      <span class="ix-bar full">${['Boss item', 'Legendary', 'Epic', 'Rare'].map(k => r[k] ? `<i style="flex:${r[k]};background:${RC[k]}"></i>` : '').join('')}</span><em>${Math.round((r['Boss item'] || 0) + (r.Legendary || 0))}%</em><b>${p.level}</b></button>`; }).join('');
    const lcl = data.perLevel[level - 1].lockedChest || {}, pv = lcl.rarity || {};
    root.querySelector('#ix-charts').innerHTML = `
      <section class="ix-chart"><header><h3>Shield</h3><span><i class="sh"></i>Shield <i class="os"></i>Overshield</span></header><div class="ix-cols">${shield}</div>
        <p>At level ${level}: <b>${L().maxShield + L().overshield}</b> on top of health, ${level < 10 ? `${data.levels[9].maxShield + data.levels[9].overshield - L().maxShield - L().overshield} short of a level 10` : 'the most an Infinite gets'}.</p></section>
      <section class="ix-chart"><header><h3>Infinite chest weapons</h3><span>${Object.entries(RC).map(([k, c]) => `<i style="background:${c}"></i>${k}`).join(' ')}</span></header><div class="ix-cols">${vault}</div>
        <p>At level ${level}, each weapon in an Infinite chest is ${Object.entries(pv).map(([k, v]) => `<b>${v}%</b> ${k.toLowerCase()}`).join(', ')}. The chests open when an Infinite invades${lcl.weaponRolls ? ` and hold ${lcl.weaponRolls === 2 ? 'up to two weapons' : `${lcl.weaponRolls} weapons`}` : ''}, plus shields and heals${(lcl.extras || []).includes('Infinite Anchor') ? ', and can hold an Infinite Anchor' : ''}. The number on each bar is the chance of a Legendary or boss item.</p></section>`;
    root.querySelectorAll('#ix-charts .ix-col').forEach(b => b.onclick = () => { level = Number(b.dataset.lv); window.fc.store.set('infiniteLevel', level); draw(); });
  }

  function bindWeaponButtons() { root.querySelectorAll('[data-w]').forEach(b => b.onclick = () => openWeapon(W.get(b.dataset.w))); }

  function openWeapon(w) {
    if (!w) return;
    const lv = w.unlockLevel, pl = lv ? data.perLevel[lv - 1] : null;
    const poiX = (data.loot?.poiChests?.minor?.slots?.[0]?.infinite || []).find(x => x.id === w.id);
    const row = (k, a, b, unit = '') => `<tr><th>${k}</th><td>${fmtNum(a)}${unit}</td><td class="dim">${fmtNum(b)}${unit}</td><td class="${a != null && b != null ? (a > b ? 'up' : a < b ? 'down' : 'same') : ''}">${a != null && b != null && a !== b ? (a > b ? '+' : '') + fmtNum(Math.round((a - b) * 100) / 100) : ''}</td></tr>`;
    const s = w.stats, t = w.legendary.stats;
    openModal(`<div class="modal-r inf-modal">
      <div class="inf-modal-head"><div class="inf-modal-art">${w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="">` : ''}</div>
        <div><div class="fn-detail-name">${esc(w.name)}</div>
          <div class="fn-detail-type"><span class="rarity-pill inf-pill">Infinite</span>${esc(w.class)}${lv ? ` · from level ${lv}` : ''}</div>
          <p class="fn-detail-desc">${esc(w.perk || w.desc)}</p></div></div>
      <div class="inf-modal-grid">
        <div><div class="inf-kicker">Where it drops</div>
          <div class="inf-odds compact">
            ${lv ? tile(fmtPct(pl.pedestal.find(x => x.id === w.id)?.pct), 'Tower top', `level ${lv}`, 'best') : ''}
            ${tile(poiX ? fmtPct(poiX.pct) : '0%', 'POI chests', 'any level')}
            ${lv ? tile(fmtPct(pl.floorLoot.items.find(x => x.id === w.id)?.pct), 'Floor loot', `level ${lv}`) : ''}
          </div></div>
        <div><div class="inf-kicker">vs ${esc(w.legendary.name || 'Legendary')}</div>
          ${s ? `<table class="fn-detail-table inf-stats"><thead><tr><th></th><th>Infinite</th><th class="dim">Legendary</th><th></th></tr></thead>
            ${row('Damage', s.perShot, t?.perShot)}${s.pellets > 1 ? row('Pellets', s.pellets, t?.pellets) : ''}${row('Headshot', s.headshot, t?.headshot, '×')}${row('Fire rate', s.fireRate, t?.fireRate, '/s')}${row('DPS', s.dps, t?.dps)}${row('Magazine', s.magazine, t?.magazine)}${row('Reload', s.reload, t?.reload, ' s')}
          </table>` : `<p class="fn-detail-desc">${esc(w.legendary.desc || 'A gadget, no weapon stats.')}</p>`}</div>
      </div></div>`);
  }

  const img = new Image(); img.src = '../../data/map/island.jpg';
  let imgReady = false; img.onload = () => { imgReady = true; drawMap(); };
  // The island fills the canvas: the texture's ocean margin is cropped away and everything is drawn at device resolution.
  function drawMap() {
    const cv = root.querySelector('#inf-map'); if (!cv) return;
    const css = cv.clientWidth || 480, dpr = Math.min(3, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(css * dpr)) { cv.width = Math.round(css * dpr); cv.height = Math.round(css * dpr); }
    const ctx = cv.getContext('2d'), F = data.places.frame;
    const pad = Math.round(F.size * 0.03), sx = F.margin - pad, sw = F.size + 2 * pad, S = cv.width / sw;
    const px = (x, y) => [((x - F.cx + F.span / 2) / F.span * F.size + pad) * S, ((y - F.cy + F.span / 2) / F.span * F.size + pad) * S];
    const u = cv.width / 480; // one layout pixel at this canvas size
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#0a1a3d'; ctx.fillRect(0, 0, cv.width, cv.height);
    if (imgReady) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, sx, sx, sw, sw, 0, 0, cv.width, cv.height); }
    // a light vignette so markers and labels sit on top without flattening the art
    const vg = ctx.createRadialGradient(cv.width / 2, cv.height / 2, cv.width * 0.35, cv.width / 2, cv.height / 2, cv.width * 0.75);
    vg.addColorStop(0, 'rgba(5,10,28,0)'); vg.addColorStop(1, 'rgba(5,10,28,.55)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, cv.width, cv.height);
    const glow = (X, Y, r, color) => { const g = ctx.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fill(); };
    const glyph = (key, X, Y, r) => { const im = GLYPH[key]; if (im && im.complete && im.naturalWidth) ctx.drawImage(im, X - r, Y - r, 2 * r, 2 * r); };
    const pin = (X, Y, r, color, soft, key, glyphR) => { glow(X, Y, r * 2.1, soft); ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2 * u; ctx.strokeStyle = 'rgba(4,10,24,.9)'; ctx.stroke(); glyph(key, X, Y, glyphR); };
    for (const [x, y] of data.places.lockedChests) { const [X, Y] = px(x, y); ctx.beginPath(); ctx.arc(X, Y, 5.5 * u, 0, 7); ctx.fillStyle = 'rgba(6,12,28,.75)'; ctx.fill(); ctx.lineWidth = 1 * u; ctx.strokeStyle = 'rgba(63,227,197,.8)'; ctx.stroke(); glyph('infinite_chest', X, Y, 4 * u); }
    for (const q of data.places.infinitePois) {
      if (q.x == null) continue; const [X, Y] = px(q.x, q.y); const on = q.fromLevel != null && q.fromLevel <= level; const R = 30 * u;
      if (on) { glow(X, Y, R * 1.6, 'rgba(143,125,255,.35)'); ctx.fillStyle = 'rgba(143,125,255,.16)'; ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.fill(); }
      ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.strokeStyle = on ? 'rgba(170,155,255,.95)' : 'rgba(143,125,255,.35)'; ctx.lineWidth = (on ? 2.5 : 1.5) * u; ctx.setLineDash(on ? [] : [5 * u, 5 * u]); ctx.stroke(); ctx.setLineDash([]);
    }
    for (const t of data.places.temples) { const [X, Y] = px(t.x, t.y); pin(X, Y, 13 * u, '#ffd700', 'rgba(255,215,0,.45)', 'vault', 9 * u); }
    for (const t of data.places.towers) { const [X, Y] = px(t.x, t.y); pin(X, Y, 13 * u, '#3fe3c5', 'rgba(63,227,197,.5)', 'tower', 9 * u); }
    ctx.font = `${Math.round(13 * u)}px fn, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    for (const q of data.places.infinitePois) {
      if (q.x == null) continue; const [X, Y] = px(q.x, q.y); const on = q.fromLevel != null && q.fromLevel <= level; const R = 30 * u;
      ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(4,8,22,.88)'; ctx.strokeText(q.name.toUpperCase(), X, Y + R + 6 * u);
      ctx.fillStyle = on ? '#ffffff' : 'rgba(238,240,251,.62)'; ctx.fillText(q.name.toUpperCase(), X, Y + R + 6 * u);
    }
  }
  function diamond(ctx, x, y, r, color, lw = 2.5) { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = '#04101f'; ctx.stroke(); }

  setShare(() => {
    const l = L(), p = P();
    const all = data.levels.filter(x => x.level <= level);
    const weapons = all.flatMap(x => x.weapons).map(id => W.get(id)).filter(Boolean);
    const sprites = all.flatMap(x => x.sprites);
    const poi = data.loot?.poiChests?.minor?.slots?.[0]?.infinite || [], poiAny = poi.reduce((a, x) => a + x.pct, 0);
    openShare({ title: 'Share the Infinite', choices: [{ key: 'l', group: 'Infinite', label: 'Level ' + level, hint: 'Weapons, sprites and where to find them at this level', build: () => ({ kind: 'list', file: 'infinite-' + level, kicker: 'Infinite · level ' + level + ' of 10', title: 'Infinite level ' + level, subtitle: 'What an Infinite of this level brings into the lobby.', stats: [{ v: l.maxShield, k: 'shield' }, { v: '+' + (l.overshield ?? 0), k: 'overshield' }, { v: l.towersOpen + ' / ' + (data.counts?.towers ?? '?'), k: 'towers open' }, { v: l.templesOpen + ' / ' + (data.counts?.temples ?? '?'), k: 'temples open' }],
      sections: [
        { title: 'Infinite weapons unlocked so far', count: weapons.length, items: weapons.map(w => ({ img: w.icon ? ICONS + w.icon : '', name: short(w.name), rc: '#7dd3fc', tag: w.unlockLevel === level ? 'New' : '' })) },
        { title: 'Infinite sprites', count: sprites.length, items: sprites.map(sp => ({ img: sp.icon ? SPRITE_ICONS + sp.icon + '.png' : '', name: sp.name, rc: RARITY[sp.rarity] || '#c084fc' })) },
        { type: 'rows', title: 'Where to find them', cols: 2, rows: [
          { label: 'Tower top', value: fmtPct(p.towerInfinite ?? 100), sub: 'Guaranteed. ' + l.towersOpen + ' of ' + (data.counts?.towers ?? '?') + ' towers open.' },
          { label: 'Chest in an Infinite POI', value: fmtPct(poiAny), sub: 'Per chest in a small Infinite POI.' },
          { label: 'Floor loot', value: fmtPct(p.floorLoot.infinitePct), sub: 'Per weapon on the ground.' },
        ] },
      ] }) },
      { key: 'ladder', group: 'Infinite', label: 'Every level', hint: 'All ' + data.levels.length + ' levels: shield, towers, what each one adds', build: () => ({ kind: 'list', file: 'infinite-levels', kicker: 'Infinite · all ' + data.levels.length + ' levels', title: 'The Infinite, level by level', subtitle: 'What each level of the Infinite in your lobby adds, read from the game files.',
        stats: [{ v: data.levels.length, k: 'levels' }, { v: new Set(data.levels.flatMap(x => x.weapons)).size, k: 'Infinite weapons' }, { v: data.levels.at(-1).maxShield, k: 'shield at the top' }],
        sections: [
          { type: 'rows', title: 'Level by level', cols: 2, rows: data.levels.map(x => { const w = x.weapons.map(id => W.get(id)).filter(Boolean); return { label: 'Level ' + x.level, value: x.maxShield + ' shield', img: w[0]?.icon ? ICONS + w[0].icon : '', sub: (w.length ? w.map(v => short(v.name)).join(', ') : 'No new weapons') + ' · ' + x.towersOpen + ' tower' + (x.towersOpen === 1 ? '' : 's') + ', ' + x.templesOpen + ' temple' + (x.templesOpen === 1 ? '' : 's') }; }) },
          { title: 'Every Infinite weapon', items: [...new Set(data.levels.flatMap(x => x.weapons))].map(id => W.get(id)).filter(Boolean).map(w => ({ img: w.icon ? ICONS + w.icon : '', name: short(w.name), rc: '#7dd3fc', tag: 'Lv ' + w.unlockLevel })) },
        ] }) }] });
  });
  root.querySelector('#inf-map-open').onclick = async () => { await window.fc.store.set('mapPreset', 'infinite'); navigate('map'); };
  draw();
  // the island follows the width of its column, so redraw it sharp whenever that changes
  const ro = new ResizeObserver(() => drawMap()); ro.observe(root.querySelector('#inf-map'));
  return () => { ro.disconnect(); closeModal(); };
}

// ---- the reward tracks (Season tab > Infinite), drawn like the game's: a blue band for the win streak, a magenta one
// for eliminations, square reward tiles on a numbered rail that fills to the connected account's progress.
// The steps come from the game files (data.tracks, read with each update); rewards Epic moved afterwards by hotfix come
// from api.polaris.fm (server hotfix.ts); progress and ticks from the account's quests as of its last sync.
const KIND = { AthenaCharacter: 'Outfit', AthenaBackpack: 'Back Bling', AthenaPickaxe: 'Pickaxe', AthenaDance: 'Emote', AthenaItemWrap: 'Wrap', AthenaSpray: 'Spray', AthenaLoadingScreen: 'Loading Screen', AthenaGlider: 'Glider', AthenaMusicPack: 'Music', AthenaSkyDiveContrail: 'Contrail' };
let fixCache = null;
async function questHotfixes() {
  if (fixCache && Date.now() - fixCache.t < 5 * 60e3) return fixCache.v;
  try { const r = await fetch('https://api.polaris.fm/v1/live/quests', { cache: 'no-store' }); fixCache = { t: Date.now(), v: r.ok ? (await r.json()).quests || {} : {} }; }
  catch { fixCache = { t: Date.now(), v: fixCache?.v || {} }; }
  return fixCache.v;
}
async function drawTracks(host, data) {
  const [all, quests, fixes] = await Promise.all([loadCosmetics().catch(() => []), window.fc.epic?.quests?.().catch(() => null) ?? null, questHotfixes()]);
  const cos = new Map((all || []).map((c) => [c.id.toLowerCase(), c]));
  const q = new Map((quests?.quests || []).map((x) => [String(x.id).toLowerCase(), x]));
  const known = data.trackItems || {};
  const resolve = (r) => known[r.id] || (r.kind === 'item' ? { kind: 'item', id: r.id, name: r.id.replace(/_/g, ' ') } : r);
  const stepRewards = (s) => (fixes[s.quest]?.rewards?.length ? fixes[s.quest].rewards.map(resolve) : s.rewards);
  const art = (r) => {
    if (r.kind === 'item') return { img: r.icon ? ICONS + r.icon : '', name: r.name || 'Reward', kind: /anchor/i.test(r.name || '') ? 'Saves a run' : 'Item', item: null };
    const c = cos.get(String(r.kind === 'style' ? r.cosmetic || '' : r.id).toLowerCase());
    if (r.kind === 'style') {
      const opt = (c?.variants || []).flatMap((v) => v.options || []).find((o) => o.tag === r.tag);
      const base = c?.name || r.cosmeticName || '', kind = KIND[r.cosmeticType] || c?.type?.displayValue || 'Item', styled = r.style && r.style !== base;
      return { img: opt?.image || c?.images?.icon || '', name: styled ? r.style : base || r.style || 'Style', kind: styled ? `${kind} style` : kind, base, item: c || null };
    }
    return { img: c?.images?.icon || c?.images?.smallIcon || '', name: c?.name || r.name || r.id, kind: c?.type?.displayValue || KIND[r.type] || 'Item', item: c || null };
  };
  // one tile a step: an item that comes with one of its styles shows as that item, in that style
  const tileOf = (s) => {
    const rs = stepRewards(s), styleOf = (id) => rs.find((x) => x.kind === 'style' && String(x.cosmetic || '').toLowerCase() === String(id).toLowerCase());
    const shown = rs.filter((r) => !(r.kind === 'cosmetic' && styleOf(r.id)));
    const main = shown.find((r) => r.kind !== 'item') || shown[0]; if (!main) return null;
    const a = art(main), withItem = main.kind === 'style' && rs.some((x) => x.kind === 'cosmetic' && x.id.toLowerCase() === String(main.cosmetic || '').toLowerCase());
    const extra = shown.filter((r) => r !== main).map((r) => art(r).name);
    return { ...a, name: withItem && a.item ? a.item.name : a.name, kind: withItem ? `${a.kind.replace(/ style$/, '')} + style` : a.kind, extra, minor: main.kind === 'item' };
  };
  const doneOf = (s) => /^(Claimed|Completed)$/i.test(q.get(s.quest)?.state || '');
  const countOf = (t) => Math.max(0, ...t.steps.flatMap((s) => Object.values(q.get(s.quest)?.progress || {}).map(Number).filter(Number.isFinite)));
  const hasAccount = !!quests && data.tracks.some((t) => t.steps.some((s) => q.has(s.quest)));
  const LABEL = { win: ['Win as an', 'Infinite'], elim: ['Eliminate', 'Infinites'] };
  host.innerHTML = `<div class="ixq">${data.tracks.map((t) => {
    const elim = t.unit === 'Infinites eliminated', key = elim ? 'elim' : 'win', n = t.steps.length;
    const done = t.steps.map(doneOf), count = elim ? countOf(t) : 0;
    // the rail fills to the last step reached, and part of the way to the next by count (eliminations)
    let last = -1; t.steps.forEach((s, i) => { if (done[i] || (elim && count >= s.at)) last = i; });
    const next = t.steps[last + 1], prevAt = last >= 0 ? t.steps[last].at : 0;
    const part = elim && next ? Math.max(0, Math.min(1, (count - prevAt) / (next.at - prevAt))) : 0;
    // the rail runs from the first badge to the last: step i sits at i / (n - 1)
    const fill = hasAccount && last >= 0 ? Math.min(1, (last + part) / (n - 1)) : 0;
    return `<section class="ixq-band ${key}">
      <div class="ixq-label"><svg class="ixq-ico" viewBox="0 0 100 50" aria-hidden="true">${elim ? '<path d="M50 6c-15 0-26 10-26 23 0 7 3 12 8 15v6h36v-6c5-3 8-8 8-15C76 16 65 6 50 6zm-11 28a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm22 0a5 5 0 1 1 0-10 5 5 0 0 1 0 10z"/>' : '<path d="M50 25C40 9 18 9 18 25s22 16 32 0 32-16 32 0-22 16-32 0z"/>'}</svg>
        <span class="ixq-kick">${LABEL[key][0]}</span><b>${LABEL[key][1]}</b><small>to unlock rewards</small>
        ${elim && hasAccount ? `<span class="ixq-count"><b>${count}</b>Infinites eliminated</span>` : ''}</div>
      <ol class="ixq-row" style="--n:${n}"><i class="ixq-rail" aria-hidden="true"><i style="width:${(fill * 100).toFixed(1)}%"></i></i>
        ${t.steps.map((s, i) => {
          const a = tileOf(s); if (!a) return '<li></li>';
          const reached = hasAccount && (done[i] || (elim && count >= s.at));
          return `<li class="ixq-step ${reached ? 'on' : ''} ${done[i] ? 'got' : ''} ${a.minor ? 'minor' : ''}">
            <button class="ixq-tile" ${a.item ? `data-id="${esc(a.item.id)}"` : 'tabindex="-1"'} aria-label="${esc(s.title)}: ${esc(a.name)}">${a.img ? `<img src="${esc(a.img)}" alt="" loading="lazy">` : '<i class="ixq-inf">∞</i>'}${done[i] ? '<i class="ixq-check" aria-label="Earned"></i>' : ''}</button>
            <b class="ixq-num">${s.at}</b>
            <span class="ixq-name">${esc(a.name)}</span><small class="ixq-kind">${esc([a.kind, ...a.extra.map((x) => '+ ' + x)].join(' '))}</small></li>`;
        }).join('')}</ol>
    </section>`;
  }).join('')}</div>
  <p class="ixr-foot">${hasAccount ? 'Your progress and ticks come from your Epic account as of its last sync.' : quests ? 'Your account has no Infinite reward progress yet, as of its last sync.' : 'Connect your Epic account in Settings to see your progress on both tracks.'}${Object.keys(fixes).some((k) => data.tracks.some((t) => t.steps.some((s) => s.quest === k))) ? ' Includes the reward changes Epic made after the update.' : ''}</p>`;
  host.querySelectorAll('.ixq-tile[data-id]').forEach((el) => { el.onclick = () => { const c = cos.get(el.dataset.id.toLowerCase()); if (c) showCosmetic(c); }; });
}
