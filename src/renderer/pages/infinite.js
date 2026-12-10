import { esc, openModal, closeModal } from '../app.js';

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

export async function renderInfinite(root) {
  const data = await loadData();
  if (!data) { root.innerHTML = '<div class="page-head"><h1>Infinite</h1></div><p class="empty">No Infinite data in this build.</p>'; return; }
  const W = new Map(data.weapons.map(w => [w.id, w]));
  let level = Math.min(10, Math.max(1, (await window.fc.store.get('infiniteLevel', 1)) || 1));
  const L = () => data.levels[level - 1], P = () => data.perLevel[level - 1];
  // radiusByLevel is keyed by wins (0, 2, 3, ...): take the highest key at or below the level
  const trackRadius = (lv) => { const keys = Object.keys(data.mechanics.tracking.radiusByLevel).map(Number).filter(k => k <= lv).sort((a, b) => b - a); return data.mechanics.tracking.radiusByLevel[keys[0] ?? 0]; };
  const m = data.mechanics, buildNo = (data.build || '').replace(/^\+\+Fortnite\+Release-/, '').replace(/-CL-.*/, '');

  root.innerHTML = `
    <div class="page-head"><h1>Infinite<div>Pick the level of the Infinite in your lobby.</div></h1></div>
    <div class="inf-ladder" id="inf-ladder" role="tablist" aria-label="Infinite level"></div>
    <div class="inf-hero" id="inf-hero"></div>
    <h2 id="inf-odds-h">Where it drops</h2>
    <div class="inf-odds" id="inf-odds"></div>
    <h2>Every Infinite weapon <span class="count">${data.weapons.length}</span></h2>
    <div class="inf-weapons" id="inf-weapons"></div>
    <h2>The island</h2>
    <div class="inf-map-wrap"><canvas class="inf-map" id="inf-map" width="840" height="840"></canvas><div class="inf-places" id="inf-places"></div></div>
    <h2>How it works</h2>
    <div class="inf-facts" id="inf-facts"></div>
    <h2>Infinite Royale rewards <span class="count">${esc(data.press.rewardsUnit)}</span></h2>
    <div class="inf-track">${data.press.rewards.map(r => `<div class="inf-step ${r.kind === 'Anchor' ? 'anchor' : 'big'}"><b>${r.at}</b><span>${esc(r.name)}</span></div>`).join('')}</div>
    <p class="sp-foot">Read from the Fortnite ${esc(buildNo)} game files. Odds are the share of one loot roll.</p>`;

  const ladder = root.querySelector('#inf-ladder');
  ladder.innerHTML = data.levels.map(l => `<button class="inf-lv" role="tab" data-lv="${l.level}" title="Level ${l.level}: ${esc(l.weaponsText)}"><b>${l.level}</b><span>${l.weapons.map(id => W.get(id)).filter(Boolean).map(w => w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="">` : '').join('')}${l.sprites.map(s => s.icon ? `<img src="${SPRITE_ICONS}${esc(s.icon)}.png" alt="">` : '').join('')}</span></button>`).join('');
  ladder.querySelectorAll('.inf-lv').forEach(b => b.onclick = () => { level = Number(b.dataset.lv); window.fc.store.set('infiniteLevel', level); draw(); });

  const weaponCard = (w) => `<button class="inf-w" data-w="${esc(w.id)}">
      <span class="inf-w-art">${w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="" loading="lazy">` : `<i>${esc(w.class)}</i>`}</span>
      <span class="inf-w-body"><b>${esc(short(w.name))}</b><small>${esc(w.class)}</small><em>${esc(w.perk)}</em></span></button>`;
  const spriteCard = (s) => `<div class="inf-s" style="--rc:${RARITY[s.rarity] || '#9aa3c7'}"><span class="inf-s-art">${s.icon ? `<img src="${SPRITE_ICONS}${esc(s.icon)}.png" alt="" loading="lazy">` : ''}</span><div><b>${esc(s.name)}</b><small>${esc(s.rarity)} sprite</small>${s.perkDesc ? `<em>${esc(s.perkDesc)}</em>` : ''}</div></div>`;
  const tile = (big, label, sub, cls = '') => `<div class="inf-src ${cls}"><div class="inf-src-big">${big}</div><b>${label}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;

  function draw() {
    const l = L(), p = P();
    ladder.querySelectorAll('.inf-lv').forEach(b => { const on = Number(b.dataset.lv) === level; b.classList.toggle('active', on); b.classList.toggle('below', Number(b.dataset.lv) < level); b.setAttribute('aria-selected', on); });
    const news = l.weapons.map(id => W.get(id)).filter(Boolean);
    const earlier = data.levels.filter(x => x.level < level).flatMap(x => x.weapons).map(id => W.get(id)).filter(Boolean);
    const earlierSprites = data.levels.filter(x => x.level < level).flatMap(x => x.sprites);
    root.querySelector('#inf-hero').innerHTML = `
      <div class="inf-pills"><span><b>${l.maxShield}</b> shield</span><span><b>+${l.overshield ?? 0}</b> overshield</span><span><b>${l.towersOpen}</b>/${data.counts?.towers ?? '?'} towers</span><span><b>${l.templesOpen}</b>/${data.counts?.temples ?? '?'} temples</span></div>
      <div class="inf-new">
        <div class="inf-col"><div class="inf-kicker">New at level ${level}</div>${news.map(weaponCard).join('') || '<p class="inf-note">No new weapon.</p>'}</div>
        <div class="inf-col"><div class="inf-kicker">New sprite</div>${l.sprites.map(spriteCard).join('') || '<p class="inf-note">No new sprite.</p>'}</div>
      </div>
      ${earlier.length || earlierSprites.length ? `<div class="inf-pool"><span>Also in the pool</span>${earlier.map(w => `<button data-w="${esc(w.id)}" title="${esc(short(w.name))} · level ${w.unlockLevel}">${w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="">` : ''}</button>`).join('')}${earlierSprites.map(s => `<i title="${esc(s.name)}">${s.icon ? `<img src="${SPRITE_ICONS}${esc(s.icon)}.png" alt="">` : ''}</i>`).join('')}</div>` : ''}`;

    const poi = data.loot?.poiChests?.minor?.slots?.[0]?.infinite || [], poiAny = poi.reduce((a, x) => a + x.pct, 0);
    const names = news.map(w => short(w.name)).join(' and ');
    root.querySelector('#inf-odds-h').innerHTML = `Where ${esc(names || 'it')} drops <span class="count">at level ${level}</span>`;
    root.querySelector('#inf-odds').innerHTML = [
      tile('100%', 'Tower top', `${l.towersOpen} of ${data.counts?.towers ?? '?'} towers open`, 'best'),
      tile(fmtPct(p.infiniteChest.anyInfinite), 'Infinite chests', `${data.counts.lockedChests} on the island`),
      tile(fmtPct(poiAny), 'Infinite POI chests', `any of the ${data.counts?.infinitePois ?? poi.length} weapons`),
      tile(fmtPct(p.floorLoot.infinitePct), 'Floor loot', 'per weapon on the ground'),
      tile('0%', 'Temple vaults', 'Epics, Legendaries, boss items'),
    ].join('');

    drawMap();
    root.querySelector('#inf-places').innerHTML = `
      <div class="inf-legend"><span><i class="tower"></i>Tower</span><span><i class="temple"></i>Temple</span><span><i class="poi"></i>Infinite POI</span><span><i class="chest"></i>Infinite chest</span></div>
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

  function bindWeaponButtons() { root.querySelectorAll('[data-w]').forEach(b => b.onclick = () => openWeapon(W.get(b.dataset.w))); }

  root.querySelector('#inf-weapons').innerHTML = data.weapons.map(w => `<button class="inf-w small" data-w="${esc(w.id)}">
      <span class="inf-w-art">${w.icon ? `<img src="${ICONS}${esc(w.icon)}" alt="" loading="lazy">` : `<i>${esc(w.class)}</i>`}</span>
      <span class="inf-w-body"><b>${esc(short(w.name))}</b><small>Level ${w.unlockLevel ?? '?'}</small></span></button>`).join('');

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
            ${lv ? tile(fmtPct(pl.infiniteChest.items.find(x => x.id === w.id)?.pct), 'Infinite chests', `level ${lv}`) : ''}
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
  function drawMap() {
    const cv = root.querySelector('#inf-map'); if (!cv) return;
    const ctx = cv.getContext('2d'), F = data.places.frame, IMG = F.size + 2 * F.margin, S = cv.width / IMG;
    const px = (x, y) => [(F.margin + (x - F.cx + F.span / 2) / F.span * F.size) * S, (F.margin + (y - F.cy + F.span / 2) / F.span * F.size) * S];
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#001540'; ctx.fillRect(0, 0, cv.width, cv.height);
    if (imgReady) ctx.drawImage(img, 0, 0, cv.width, cv.height);
    ctx.fillStyle = 'rgba(0,21,64,.35)'; ctx.fillRect(0, 0, cv.width, cv.height);
    for (const [x, y] of data.places.lockedChests) { const [X, Y] = px(x, y); ctx.fillStyle = 'rgba(223,247,255,.75)'; ctx.beginPath(); ctx.arc(X, Y, 3, 0, 7); ctx.fill(); }
    for (const q of data.places.infinitePois) {
      if (q.x == null) continue; const [X, Y] = px(q.x, q.y); const on = q.fromLevel != null && q.fromLevel <= level;
      ctx.beginPath(); ctx.arc(X, Y, 34, 0, 7); ctx.strokeStyle = on ? 'rgba(143,125,255,.95)' : 'rgba(143,125,255,.3)'; ctx.lineWidth = on ? 3 : 1.5; ctx.setLineDash(on ? [] : [4, 4]); ctx.stroke(); ctx.setLineDash([]);
      if (on) { ctx.fillStyle = 'rgba(143,125,255,.14)'; ctx.fill(); }
      ctx.font = '600 13px fn-normal, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = on ? '#eef0fb' : 'rgba(238,240,251,.55)'; ctx.fillText(q.name, X, Y + 52);
    }
    for (const t of data.places.temples) { const [X, Y] = px(t.x, t.y); diamond(ctx, X, Y, 12, '#ffd700'); }
    for (const t of data.places.towers) { const [X, Y] = px(t.x, t.y); ctx.beginPath(); ctx.arc(X, Y, 10, 0, 7); ctx.fillStyle = '#3fe3c5'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#001540'; ctx.stroke(); }
  }
  function diamond(ctx, x, y, r, color) { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#001540'; ctx.stroke(); }

  draw();
  return () => closeModal();
}
