import { api } from '../lib/api.js';
import { esc, toast, setShare } from '../app.js';
import { openShare } from '../lib/share.js';
import { tierFor, makeTiers } from '../lib/cluster.js';

// The map image is the game's own minimap texture (data/map/island.jpg) with an ocean margin on every side.
// markers.json carries the frame it was fitted to: image X follows world X, image Y follows world Y (1 unit = 1 cm).
const FALLBACK_FRAME = { cx: 9750, cy: 1375, span: 290750, size: 2048, margin: 512 };
let F = FALLBACK_FRAME, IMG = F.size + 2 * F.margin, UNIT = F.span / F.size; // world units per image pixel
const toPx = (loc) => ({ x: F.margin + (loc.x - F.cx + F.span / 2) / F.span * F.size, y: F.margin + (loc.y - F.cy + F.span / 2) / F.span * F.size });
const toWorld = (px, py) => ({ x: (px - F.margin) / F.size * F.span + F.cx - F.span / 2, y: (py - F.margin) / F.size * F.span + F.cy - F.span / 2 });
const LETTERS = 'ABCDEFGHIJ';
const cellOf = (px, py) => { const gx = (px - F.margin) / F.size * 10, gy = (py - F.margin) / F.size * 10; if (gx < 0 || gy < 0 || gx >= 10 || gy >= 10) return 'off grid'; return LETTERS[gx | 0] + ((gy | 0) + 1); };
const metersBetween = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * UNIT / 100;
const fmtM = (m) => m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
const fmtW = (n) => Math.round(n / 100).toLocaleString();
const DEFAULT_ON = new Set(['chest', 'chest_sure', 'sprite_chest', 'rare_chest', 'infinite_chest', 'vault', 'npc_joey', 'npc_brite', 'npc_peely']);
const PRESETS = {
  loot: ['chest', 'chest_sure', 'rare_chest', 'infinite_chest', 'vault', 'vault_chest', 'tower', 'ammo', 'cannon'],
  sprites: ['sprite_chest', 'extraction', 'vending', 'infinite_chest', 'vault'],
  heal: ['slurp_barrel', 'slurp_truck', 'slurp_tank', 'slurp_pipe', 'slurp_pool', 'campfire', 'produce', 'mushroom', 'mushroom_ring', 'ice', 'shield'],
  move: ['sports_car_sure', 'sports_car', 'suv_sure', 'suv', 'launchpad', 'zipline', 'ascender', 'rift', 'riftgate', 'geyser', 'gas', 'service', 'reboot'],
  npcs: ['npc_joey', 'npc_brite', 'npc_peely', 'npc_aria', 'npc_asher', 'npc_rosie', 'npc_drake', 'npc_thor', 'npc_vexx'],
  infinite: ['tower', 'vault', 'vault_chest', 'infinite_chest'],
};
const SETTINGS = { size: 1, opacity: 1, labels: true, landmarks: true, grid: true, cluster: true, chanceRings: false, pct: true, glow: true, inertia: true, labelSize: 1 };
// short layer names for the panel; the full name (with "· possible" etc.) stays in tooltips and the selection card
const SHORT = { chest_sure: 'Guaranteed chests', chest: 'Chests', ammo: 'Ammo boxes', sprite_chest: 'Sprite chests', vault_chest: 'Vault chests', sports_car_sure: 'Guaranteed sports cars', sports_car: 'Sports cars', suv_sure: 'Guaranteed SUVs', suv: 'SUVs', fishing: 'Fishing spots', vending: 'Vending machines', warmup: 'Warm-up floor loot', slurp_pipe: 'Slurp pipes', slurp_pool: 'Slurp pools', llama: 'Llamas', clam: 'Giant loot clams', shield: 'Shield bottles' };
const RANGES = ['size', 'opacity', 'labelSize'], CHECKS = ['labels', 'landmarks', 'grid', 'cluster', 'chanceRings', 'pct', 'glow', 'inertia'];
const chanceText = (c) => c == null ? '' : `${c}% per match`;
// legend swatch: the in-game icon when the layer has one, else a coloured shape
const sw = (c, cls = '') => c.icon ? `<i class="ic ic-${esc(c.style)} ${c.spawn === 'chance' ? 'chance' : ''} ${cls}" style="--c:${esc(c.color)}"><img src="${c.icon}" alt=""></i>` : `<i class="sw sw-${esc(c.shape)} ${cls}" style="--c:${esc(c.color)}"></i>`;

export async function renderMap(root) {
  const [apiMap, pins0, userLayers, markers, catState, settings0] = await Promise.all([
    api.map().catch(() => null), window.fc.store.get('mapPins', []), window.fc.mapLayers().catch(() => []), window.fc.mapMarkers().catch(() => null), window.fc.store.get('mapCats', null), window.fc.store.get('mapSettings', null),
  ]);
  if (markers?.frame) { F = { ...FALLBACK_FRAME, ...markers.frame }; IMG = F.size + 2 * F.margin; UNIT = F.span / F.size; }
  const cfg = { ...SETTINGS, ...(settings0 || {}) };
  const saveCfg = () => window.fc.store.set('mapSettings', cfg);
  // named places: the game's own marker table (offline, exact), else fortnite-api's list
  const gamePois = (markers?.pois || []).map((p, i) => ({ id: 'poi:' + i, name: p.name, kind: p.kind, desc: p.note, loc: { x: p.x, y: p.y, z: 0 }, ...toPx(p) }));
  const pois = gamePois.length ? gamePois : (apiMap?.data?.pois || []).filter(p => p.name).map(p => ({ id: p.id, name: p.name, kind: /UnNamed|Landmark/i.test(p.id) ? 'landmark' : 'named', loc: p.location, ...toPx(p.location) }));
  let pins = pins0;
  const named = pois.filter(p => p.kind === 'named').length, landmarks = pois.filter(p => p.kind === 'landmark').length;

  // marker categories (from data/map/markers.json, produced by tools/mapmine)
  const cats = [];
  for (const g of markers?.groups || []) for (const c of g.cats) {
    const cat = { ...c, label: SHORT[c.key] || c.name, group: g.key, groupName: g.name, pts: c.points.map(([x, y, z, ar]) => ({ ...toPx({ x, y }), loc: { x, y, z }, ar: ar ? ar / UNIT : 0 })) };
    if (c.lines) cat.segs = c.lines.map(([x1, y1, x2, y2]) => [toPx({ x: x1, y: y1 }), toPx({ x: x2, y: y2 })]);
    if (c.icon) { cat.img = new Image(); cat.img.onload = () => drawCanvas(); cat.img.src = c.icon; }
    cats.push(cat);
  }
  const catOn = new Map(cats.map(c => [c.key, catState ? !!catState[c.key] : DEFAULT_ON.has(c.key)]));
  // another page asked for a preset (the Infinite page's island opens here)
  const wanted = await window.fc.store.get('mapPreset', null);
  if (wanted && PRESETS[wanted]) { for (const k of catOn.keys()) catOn.set(k, PRESETS[wanted].includes(k)); window.fc.store.set('mapPreset', null); window.fc.store.set('mapCats', Object.fromEntries(catOn)); }
  const totalMarkers = cats.reduce((n, c) => n + c.count, 0);
  const buildShort = markers?.build?.match(/Release-([\d.]+)/)?.[1];
  const sure = cats.filter(c => c.spawn === 'guaranteed').reduce((n, c) => n + c.count, 0), maybe = cats.filter(c => c.spawn === 'chance').reduce((n, c) => n + c.count, 0);

  root.innerHTML = `
    <div class="page-head map-head"><h1>Map<div>${named} named locations, ${landmarks} landmarks${totalMarkers ? `, ${totalMarkers.toLocaleString()} markers from the v${esc(buildShort || '?')} game files` : ''}. The island is ${(F.span / 100 / 1000).toFixed(1)} km across.</div></h1></div>
    <div class="map-shell">
      <aside class="map-side">
        <div class="side-top">
          <div class="search-wrap"><input class="input" id="q" placeholder="Find a place or layer"></div>
          <div class="presets">
            <button class="pchip" data-preset="loot" title="Chests, vaults, ammo, cannons">Loot</button>
            <button class="pchip" data-preset="sprites" title="Sprite chests, extraction sites, vending machines, Infinite chests and vaults">Sprites</button>
            <button class="pchip" data-preset="heal" title="Slurp, campfires, produce, mushrooms, shields">Healing</button>
            <button class="pchip" data-preset="move" title="Cars, launch pads, ziplines, rifts, stations, reboot vans">Mobility</button>
            <button class="pchip" data-preset="npcs" title="Bosses and NPCs">NPCs</button>
            <button class="pchip" data-preset="infinite" title="Towers, temples, vault chests and Infinite chests">Infinite</button>
            <span class="grow"></span>
            <button class="pchip ghost" id="all-on" title="Show every layer">All</button>
            <button class="pchip ghost" data-preset="none" title="Hide every layer">None</button>
          </div>
        </div>
        <div id="sel"></div>
        <div class="map-list" id="list"></div>
        <div class="map-foot" title="${markers ? esc(`${sure.toLocaleString()} guaranteed and ${maybe.toLocaleString()} possible spawns read from the game files of ${markers.build} (${new Date(markers.extracted).toLocaleDateString()}). Chance per match comes from the game's own spawn tables.${markers.missing?.length ? ` Not in the readable files for this build: ${markers.missing.join(', ').toLowerCase()}.` : ''}`) : ''}">${markers ? `${totalMarkers.toLocaleString()} markers from the v${esc(buildShort || '?')} game files, ${esc(new Date(markers.extracted).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}` : 'Map data is missing. Pick your Fortnite folder in Settings and run Update now, or reinstall Polaris.'} · <button class="link-btn" id="openlayers">your layers folder</button></div>
      </aside>
      <div class="map-stage" id="stage">
        <div class="map-world" id="world" style="--s:1;width:${IMG}px;height:${IMG}px">
          <img class="map-img" src="../../data/map/${esc(F.image || 'island.jpg')}" alt="" draggable="false" style="width:${IMG}px;height:${IMG}px">
          <svg class="map-grid" viewBox="0 0 ${IMG} ${IMG}" id="grid" style="width:${IMG}px;height:${IMG}px"></svg>
          <svg class="map-draw" viewBox="0 0 ${IMG} ${IMG}" id="draw" style="width:${IMG}px;height:${IMG}px"></svg>
        </div>
        <canvas class="map-canvas" id="cv"></canvas>
        <div class="map-tip" id="tip" hidden></div>
        <div class="map-hud">
          <div class="map-rail">
            <div class="rail-group"><button class="rb" id="zin" title="Zoom in (+)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></button><button class="rb" id="zout" title="Zoom out (−)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg></button></div>
            <button class="rb" id="fit" title="Fit the island (F)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
            <button class="rb" data-tool="measure" title="Measure between two points (M)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 17 3l4 4L7 21zM8 12l2 2M11 9l2 2M14 6l2 2"/></svg></button>
            <button class="rb" data-tool="pin" title="Drop a pin (P)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg></button>
            <button class="rb" id="random" title="Random drop spot (R)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/></svg></button>
            <button class="rb" id="gear" title="Map settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>
          </div>
          <div class="map-coords" id="coords"><b>—</b></div>
          <div class="map-settings" id="settings" hidden>
            <div class="ms-title">Map settings<span class="grow"></span><button class="link-btn" id="ms-reset">Reset</button><button class="ms-x" id="ms-close" title="Close">×</button></div>
            <div class="ms-sec">Markers</div>
            <label class="ms-row"><span>Size</span><input type="range" id="ms-size" min="0.6" max="1.8" step="0.05" value="${cfg.size}"></label>
            <label class="ms-row"><span>Opacity</span><input type="range" id="ms-opacity" min="0.3" max="1" step="0.05" value="${cfg.opacity}"></label>
            <label class="ms-row"><span>Name size</span><input type="range" id="ms-labelSize" min="0.7" max="1.6" step="0.05" value="${cfg.labelSize}"></label>
            <div class="ms-sec">Show</div>
            <div class="ms-grid">
              <label class="ms-check"><input type="checkbox" id="ms-labels" ${cfg.labels ? 'checked' : ''}><span>Place names</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-landmarks" ${cfg.landmarks ? 'checked' : ''}><span>Landmarks</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-grid" ${cfg.grid ? 'checked' : ''}><span>A–J grid</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-cluster" ${cfg.cluster ? 'checked' : ''}><span>Group markers</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-glow" ${cfg.glow ? 'checked' : ''}><span>Marker shadows</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-chanceRings" ${cfg.chanceRings ? 'checked' : ''}><span>Ring on possible spawns</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-pct" ${cfg.pct ? 'checked' : ''}><span>Spawn chance in cards</span></label>
              <label class="ms-check"><input type="checkbox" id="ms-inertia" ${cfg.inertia ? 'checked' : ''}><span>Glide after dragging</span></label>
            </div>
            <div class="ms-keys"><b>+ −</b> zoom <b>←↑↓→</b> pan <b>F</b> fit <b>G</b> grid <b>L</b> names <b>M</b> measure <b>P</b> pin <b>R</b> random <b>Esc</b> cancel</div>
          </div>
        </div>
      </div>
    </div>`;

  const stage = root.querySelector('#stage'), world = root.querySelector('#world');
  const draw = root.querySelector('#draw'), coords = root.querySelector('#coords'), list = root.querySelector('#list'), selBox = root.querySelector('#sel');
  const cv = root.querySelector('#cv'), ctx = cv.getContext('2d'), tip = root.querySelector('#tip'), settingsEl = root.querySelector('#settings');

  // ---------- grid (A–J across, 1–10 down) over the island texture ----------
  const cell = F.size / 10, M = F.margin;
  root.querySelector('#grid').innerHTML = [...Array(11)].map((_, i) => `<line x1="${M + i * cell}" y1="${M}" x2="${M + i * cell}" y2="${M + F.size}"/><line x1="${M}" y1="${M + i * cell}" x2="${M + F.size}" y2="${M + i * cell}"/>`).join('')
    + [...Array(10)].map((_, i) => `<text x="${M + i * cell + cell / 2}" y="${M + cell * 0.12}">${LETTERS[i]}</text><text x="${M + cell * 0.08}" y="${M + i * cell + cell / 2}">${i + 1}</text>`).join('');
  const applyCfg = () => {
    spriteCache.clear();
    world.classList.toggle('hide-grid', !cfg.grid); world.classList.toggle('hide-labels', !cfg.labels); world.classList.toggle('hide-landmarks', !cfg.landmarks);
    world.style.setProperty('--ls', cfg.labelSize); drawCanvas(); renderList();
  };

  // ---------- DOM points: locations, pins, user layers ----------
  const hidden = new Set();
  let all = [];
  function buildPoints() {
    all = [
      ...pois.map(p => ({ ...p, layer: p.kind === 'island' ? 'named' : p.kind })),
      ...pins.map(p => ({ id: 'pin:' + p.id, name: p.name, kind: 'pin', layer: 'pins', loc: { x: p.x, y: p.y, z: 0 }, pin: p, ...toPx(p) })),
      ...userLayers.flatMap(L => (L.points || []).map((pt, i) => ({ id: `u:${L.file}:${i}`, name: pt.name || L.name, kind: 'user', layer: 'u:' + L.file, color: L.color, desc: pt.desc, loc: { x: pt.x, y: pt.y, z: pt.z || 0 }, ...toPx(pt) }))),
    ];
  }
  const byId = (id) => all.find(p => p.id === id);
  let q = '', selected = null;
  const collapsed = new Set();

  // ---------- sidebar: layers + locations ----------
  function renderList() {
    const f = q.trim().toLowerCase();
    let html = '';
    const groups = [];
    for (const c of cats) { let g = groups.find(x => x.key === c.group); if (!g) groups.push(g = { key: c.group, name: c.groupName, cats: [] }); g.cats.push(c); }
    for (const g of groups) {
      const vis = g.cats.filter(c => !f || c.name.toLowerCase().includes(f) || g.name.toLowerCase().includes(f));
      if (!vis.length) continue;
      const on = g.cats.filter(c => catOn.get(c.key)).length;
      const open = f || !collapsed.has(g.key);
      const lead = g.cats.find(c => catOn.get(c.key)) || g.cats[0];
      html += `<h4 class="grp ${open ? 'open' : ''} ${on ? 'lit' : ''}" data-grp="${esc(g.key)}"><span class="tw"></span>${sw(lead, 'gi')}<span class="gn">${esc(g.name)}</span><span class="gc"><b>${on}</b>/${g.cats.length}</span><button class="eye ${on === g.cats.length ? 'on' : ''}" data-all="${esc(g.key)}" title="${on === g.cats.length ? 'Hide all' : 'Show all'}"></button></h4>`;
      if (open) html += `<div class="map-cats">${vis.map(c => `<button class="cat ${catOn.get(c.key) ? 'on' : ''}" data-cat="${esc(c.key)}" style="--c:${esc(c.color)}" title="${esc(c.name)}${esc(c.sub ? ' · ' + c.sub : '')} · ${c.count.toLocaleString()} on the map${c.chance != null ? ` · ${esc(chanceText(c.chance))}` : ''}">${sw(c)}<span class="nm">${esc(c.label)}${cfg.pct && c.chance != null && c.spawn === 'chance' ? `<i class="pct">${esc(String(c.chance))}%</i>` : ''}</span><span class="n">${c.count.toLocaleString()}</span></button>`).join('')}</div>`;
    }
    const locGroups = [['named', 'Named locations'], ['landmark', 'Landmarks'], ['pins', 'My pins'], ...userLayers.map(L => ['u:' + L.file, L.name])];
    for (const [k, label] of locGroups) {
      const items = all.filter(p => p.layer === k && (!f || p.name.toLowerCase().includes(f)));
      if (!items.length) continue;
      const open = f || !collapsed.has(k);
      html += `<h4 class="grp ${open ? 'open' : ''} ${hidden.has(k) ? '' : 'lit'}" data-grp="${esc(k)}"><span class="tw"></span><span class="gn">${esc(label)}</span><span class="gc"><b>${items.length}</b></span><button class="eye ${hidden.has(k) ? '' : 'on'}" data-layer="${esc(k)}" title="${hidden.has(k) ? 'Show' : 'Hide'}"></button></h4>`;
      if (open) html += items.sort((a, b) => a.name.localeCompare(b.name)).map(p => `<div class="row ${selected === p.id ? 'sel' : ''}" data-id="${esc(p.id)}"><span class="nm">${esc(p.name)}</span><span>${cellOf(p.x, p.y)}</span></div>`).join('');
    }
    list.innerHTML = html || '<p class="empty">Nothing matches.</p>';
    list.querySelectorAll('.row').forEach(el => {
      el.onmouseenter = () => hl(el.dataset.id); el.onmouseleave = () => hl(null);
      el.onclick = () => { select(el.dataset.id); flyTo(byId(el.dataset.id)); };
    });
    list.querySelectorAll('h4.grp').forEach(h => h.onclick = (e) => { if (e.target.closest('.eye')) return; const k = h.dataset.grp; collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k); renderList(); });
    list.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { catOn.set(b.dataset.cat, !catOn.get(b.dataset.cat)); saveCats(); renderList(); drawCanvas(); });
    list.querySelectorAll('[data-all]').forEach(b => b.onclick = () => { const g = cats.filter(c => c.group === b.dataset.all); const allOn = g.every(c => catOn.get(c.key)); g.forEach(c => catOn.set(c.key, !allOn)); saveCats(); renderList(); drawCanvas(); });
    list.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => { const k = b.dataset.layer; hidden.has(k) ? hidden.delete(k) : hidden.add(k); renderList(); drawCanvas(); });
    root.querySelectorAll('[data-preset]').forEach(b => { const keys = (PRESETS[b.dataset.preset] || []).filter(k => catOn.has(k)); b.classList.toggle('active', keys.length > 0 && keys.every(k => catOn.get(k))); });
  }
  const saveCats = () => window.fc.store.set('mapCats', Object.fromEntries(catOn));
  root.querySelector('#all-on').onclick = () => { for (const k of catOn.keys()) catOn.set(k, true); saveCats(); renderList(); drawCanvas(); };
  root.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    const keys = PRESETS[b.dataset.preset];
    if (!keys) { for (const k of catOn.keys()) catOn.set(k, false); }
    else { const have = keys.filter(k => catOn.has(k)); const allOn = have.every(k => catOn.get(k)); for (const k of have) catOn.set(k, !allOn); }
    saveCats(); renderList(); drawCanvas();
  });

  let hoverId = null; // list row or canvas hover, by point id
  function hl(id) { hoverId = id; list.querySelectorAll('.row.hl').forEach(m => m.classList.remove('hl')); if (id) list.querySelector(`.row[data-id="${CSS.escape(id)}"]`)?.classList.add('hl'); drawCanvas(); }
  let selMarker = null; // selected canvas marker {cat, pt}
  let selGroup = null; // selected group of markers (breakdown in the panel)
  function select(id, marker = null, group = null) {
    selected = id; selMarker = marker; selGroup = group;
    list.querySelectorAll('.row.sel').forEach(m => m.classList.remove('sel'));
    drawCanvas();
    if (group) {
      const rows = group.by.map(([cat, n]) => `<div class="grp-row">${sw(cat)}<span class="nm">${esc(cat.name)}</span><span class="n">${n}</span></div>`).join('');
      selBox.innerHTML = `<div class="map-sel"><button class="sel-x" title="Close">×</button><div class="name">${group.n} markers here</div><div class="kv">${esc(group.near ? `Near ${group.near}` : `Grid ${cellOf(group.x, group.y)}`)} · zoom in to split them up</div><div class="grp-list">${rows}</div>
        <div class="acts"><button class="button btn-sm" id="zoomgrp">Zoom in</button></div></div>`;
      selBox.querySelector('#zoomgrp').onclick = () => zoomToGroup(group);
      selBox.querySelector('.sel-x').onclick = () => select(null);
      return;
    }
    const p = marker ? { ...marker.pt, name: marker.cat.name, kind: 'marker' } : id && byId(id);
    if (!p) { selBox.innerHTML = ''; return; }
    if (id) { list.querySelector(`.row[data-id="${CSS.escape(id)}"]`)?.classList.add('sel'); list.querySelector(`.row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }); }
    const c = marker?.cat;
    const spawnLine = c ? (c.spawn === 'chance' ? `Possible spawn${c.chance != null ? `, ${chanceText(c.chance)}` : ', not every match'}` : c.spawn === 'guaranteed' ? 'Spawns every match' : c.island ? 'On the warm-up island, before the Battle Bus' : 'Fixed position') : '';
    const poiKind = p.kind === 'named' ? pois.find(x => x.id === p.id)?.kind : null;
    const kind = p.kind === 'named' ? (poiKind === 'island' ? 'Warm-up island' : 'Named location') : p.kind === 'landmark' ? 'Landmark' : p.kind === 'pin' ? 'Your pin' : p.kind === 'marker' ? (c.sub ? `${c.sub} · ${c.groupName}` : c.groupName) : userLayers.find(L => 'u:' + L.file === p.layer)?.name || 'Layer point';
    const nearest = all.filter(o => o.kind === 'named' && o.id !== p.id).map(o => ({ o, d: metersBetween(o, p) })).sort((a, b) => a.d - b.d)[0];
    selBox.innerHTML = `<div class="map-sel"><button class="sel-x" title="Close">×</button><div class="name">${marker ? sw(marker.cat, 'big') : ''}${esc(p.name)}</div><div class="kv">${esc(kind)} · grid ${cellOf(p.x, p.y)}</div>
      ${spawnLine ? `<div class="kv ${c.spawn === 'guaranteed' ? 'sure' : c.spawn === 'chance' ? 'maybe' : ''}">${esc(spawnLine)}</div>` : ''}
      <div class="kv">Position ${fmtW(p.loc.x)} m, ${fmtW(p.loc.y)} m${p.loc.z ? ` · elevation ${fmtW(p.loc.z)} m` : ''}</div>
      ${nearest && p.kind !== 'named' ? `<div class="kv">${fmtM(nearest.d)} from ${esc(nearest.o.name)}</div>` : ''}
      ${p.desc ? `<div class="kv">${esc(p.desc)}</div>` : ''}${p.ar ? `<div class="kv">Several inside a ${fmtM(p.ar * 2 * UNIT / 100)} wide area; exact spots are not in the readable files.</div>` : ''}
      <div class="acts"><button class="button-grey btn-sm" id="measure-from">Measure from here</button><button class="button-grey btn-sm" id="copy">Copy coordinates</button>${p.kind === 'pin' ? '<button class="button-red btn-sm" id="delpin">Delete pin</button>' : ''}</div></div>`;
    selBox.querySelector('.sel-x').onclick = () => select(null);
    selBox.querySelector('#measure-from').onclick = () => { setTool('measure'); measurePts = [{ x: p.x, y: p.y }]; drawMeasure(); toast('Click a second point'); };
    selBox.querySelector('#copy').onclick = async () => { await navigator.clipboard.writeText(`${p.name}: X ${Math.round(p.loc.x)}, Y ${Math.round(p.loc.y)}${p.loc.z ? `, Z ${Math.round(p.loc.z)}` : ''} (${cellOf(p.x, p.y)})`); toast('Coordinates copied'); };
    selBox.querySelector('#delpin')?.addEventListener('click', async () => { pins = pins.filter(x => x.id !== p.pin.id); await window.fc.store.set('mapPins', pins); select(null); rebuild(); toast('Pin removed'); });
  }
  function rebuild() { buildPoints(); renderList(); drawCanvas(); }

  // ---------- canvas: markers, groups, names, pins ----------
  let drawn = [], drawnPts = []; // this frame's hit targets: marker groups, then places (names, landmarks, pins, layer points)
  const SHAPE = {
    square(g, x, y, r) { g.beginPath(); g.roundRect(x - r, y - r, 2 * r, 2 * r, r * 0.35); },
    circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); },
    diamond(g, x, y, r) { g.beginPath(); g.moveTo(x, y - r * 1.15); g.lineTo(x + r * 1.15, y); g.lineTo(x, y + r * 1.15); g.lineTo(x - r * 1.15, y); g.closePath(); },
    dot(g, x, y, r) { g.beginPath(); g.arc(x, y, r * 0.55, 0, Math.PI * 2); },
  };
  // Every marker look is rendered once to an offscreen canvas and then blitted, so a frame is a few hundred drawImage calls.
  // Art icons (chests, cars…) are drawn as the game draws them: the artwork itself with a dark outline and a shadow, no disc.
  // Glyph icons sit on a coloured disc, faces in a ring. Keyed by layer, size, spawn kind, glow and pixel ratio.
  const spriteCache = new Map();
  function sprite(cat, D, dpr) {
    const img = cat.img, ready = !!(img && img.complete && img.naturalWidth);
    const chance = cat.spawn === 'chance', sure = cat.spawn === 'guaranteed';
    const key = `${cat.key}|${D}|${chance ? 1 : 0}|${cfg.chanceRings ? 1 : 0}|${cfg.glow ? 1 : 0}|${ready ? 1 : 0}|${dpr}`;
    let sp = spriteCache.get(key); if (sp) return sp;
    const pad = 10, half = D / 2 + pad, S = Math.ceil(half * 2 * dpr);
    const oc = document.createElement('canvas'); oc.width = oc.height = S;
    const g = oc.getContext('2d'); g.scale(dpr, dpr); g.lineJoin = 'round';
    const shadow = () => { if (cfg.glow) { g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 5; g.shadowOffsetY = 2; } };
    if (ready && cat.style === 'art') {
      const sz = D, ox = half - sz / 2, oy = half - sz / 2;
      if (sure) { g.beginPath(); g.arc(half, half, D / 2 + 2, 0, Math.PI * 2); g.fillStyle = 'rgba(255,216,77,.28)'; g.fill(); g.strokeStyle = '#ffd84d'; g.lineWidth = 1.5; g.stroke(); }
      shadow();
      // silhouette outline: the artwork stamped in black around itself
      g.filter = 'brightness(0)';
      for (let i = 0; i < 8; i++) { const an = i / 8 * Math.PI * 2; g.drawImage(img, ox + Math.cos(an) * 1.4, oy + Math.sin(an) * 1.4, sz, sz); g.shadowColor = 'transparent'; }
      g.filter = 'none';
      if (chance) g.globalAlpha = .92;
      g.drawImage(img, ox, oy, sz, sz); g.globalAlpha = 1;
      if (chance && cfg.chanceRings) { g.beginPath(); g.arc(half, half, D / 2 + 2, 0, Math.PI * 2); g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]); }
    } else if (ready) {
      const glyph = cat.style === 'glyph', r = D / 2;
      shadow(); g.beginPath(); g.arc(half, half, r, 0, Math.PI * 2);
      g.fillStyle = glyph ? cat.color : 'rgba(10,13,22,.92)'; g.fill(); g.shadowColor = 'transparent';
      g.lineWidth = 2; g.strokeStyle = glyph ? 'rgba(8,10,18,.95)' : cat.color; g.stroke();
      g.save(); g.beginPath(); g.arc(half, half, r - 1, 0, Math.PI * 2); g.clip();
      const sz = r * (cat.style === 'face' ? 2.1 : 1.3);
      g.drawImage(img, half - sz / 2, half - sz / 2, sz, sz); g.restore();
    } else {
      shadow(); SHAPE[cat.shape || 'circle'](g, half, half, D / 2);
      g.fillStyle = cat.color; g.fill(); g.shadowColor = 'transparent';
      g.strokeStyle = 'rgba(8,10,18,.9)'; g.lineWidth = 2; g.stroke();
    }
    sp = { c: oc, half };
    if (spriteCache.size > 600) spriteCache.clear();
    spriteCache.set(key, sp);
    return sp;
  }
  // one pool of every point of every layer that is on; regrouped only when the set of layers changes
  let pool = null;
  function getPool() {
    const key = cats.filter(c => catOn.get(c.key)).map(c => c.key).join('|');
    if (pool && pool.key === key) return pool;
    const pts = []; for (const c of cats) if (catOn.get(c.key)) for (const p of c.pts) pts.push({ x: p.x, y: p.y, cat: c, pt: p });
    pool = { key, pts, T: makeTiers(pts), tier: null, prevTier: null, t0: 0 };
    return pool;
  }
  // what a group holds: [layer, count] by count, rarer layers first on ties; the first is the icon it shows
  function describe(c, pts) {
    if (c.by) return c;
    const m = new Map(); for (const i of c.pts) { const cat = pts[i].cat; m.set(cat, (m.get(cat) || 0) + 1); }
    c.by = [...m].sort((a, b) => b[1] - a[1] || a[0].count - b[0].count); c.dom = c.by[0][0];
    const near = pois.filter(p => p.kind === 'named').map(p => ({ p, d: Math.hypot(p.x - c.x, p.y - c.y) })).sort((a, b) => a.d - b.d)[0];
    c.near = near && near.d * UNIT / 100 < 260 ? near.p.name : null;
    return c;
  }
  let raf = 0;
  function drawCanvas() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  const TWEEN = 280;
  const onScreen = (x, y, m = 40) => x >= -m && y >= -m && x <= stage.clientWidth + m && y <= stage.clientHeight + m;
  function paint() {
    const dpr = window.devicePixelRatio || 1, W = stage.clientWidth, H = stage.clientHeight;
    if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    drawn = []; drawnPts = [];
    const zoomK = Math.min(1.5, Math.max(0.9, Math.sqrt(s / fitS) * 0.78)); // markers grow gently as you zoom in
    const k = cfg.size * zoomK * fitK(), now = performance.now();
    let animating = false;
    // zipline cables first, under everything
    ctx.lineCap = 'round';
    for (const cat of cats) {
      if (!catOn.get(cat.key) || !cat.segs) continue;
      for (const [a, b] of cat.segs) {
        ctx.beginPath(); ctx.moveTo(tx + a.x * s, ty + a.y * s); ctx.lineTo(tx + b.x * s, ty + b.y * s);
        ctx.strokeStyle = 'rgba(8,10,18,.85)'; ctx.lineWidth = 5 * k; ctx.stroke();
        ctx.strokeStyle = cat.color; ctx.lineWidth = 2.5 * k; ctx.stroke();
      }
    }
    // marker groups: anchored to the image, regrouped only across zoom tiers, tweened from the coarser group
    const P = getPool();
    // group markers that would overlap; a little more generous when zoomed out so the island reads as places, not piles
    const tier = cfg.cluster ? tierFor(s, (36 + 14 * Math.min(1, fitS / s)) * k) : 0;
    if (P.tier == null) { P.tier = tier; P.prevTier = tier; P.t0 = 0; }
    else if (P.tier !== tier) { P.prevTier = P.tier; P.tier = tier; P.t0 = now; }
    const prog = P.t0 ? Math.min(1, (now - P.t0) / TWEEN) : 1, e = 1 - Math.pow(1 - prog, 3);
    if (prog < 1) animating = true;
    for (const c of P.T.tier(tier)) {
      let ix = c.x, iy = c.y;
      if (prog < 1) { const o = P.T.originOf(P.prevTier, c); ix = o.x + (c.x - o.x) * e; iy = o.y + (c.y - o.y) * e; }
      const x = tx + ix * s, y = ty + iy * s;
      if (!onScreen(x, y)) continue;
      describe(c, P.pts);
      const cat = c.dom, base = (cat.style === 'art' ? 30 : cat.style === 'face' ? 28 : cat.img ? 24 : cat.shape === 'dot' ? 14 : 18) * k;
      const D = Math.round((base + (c.n > 1 ? Math.min(10, 2.2 * Math.log2(c.n)) * k : 0)) * 2) / 2;
      drawn.push({ x, y, r: D / 2 + 2, D, cat, c, n: c.n, alpha: prog < 1 && c.n > 1 ? 0.5 + 0.5 * e : 1 });
    }
    drawn.sort((a, b) => a.y - b.y); // lower markers in front, like the island itself
    const hov = hover?.kind === 'group' ? hover.d.c : null;
    for (const d of drawn) {
      const single = d.n === 1 ? P.pts[d.c.pts[0]] : null;
      const isSel = (single && selMarker && selMarker.pt === single.pt) || (selGroup && selGroup === d.c);
      const isHov = hov === d.c;
      const D = isHov || isSel ? d.D * 1.12 : d.D;
      ctx.globalAlpha = cfg.opacity * d.alpha;
      if (single && single.pt.ar) { // several items somewhere inside this area
        ctx.beginPath(); ctx.arc(d.x, d.y, Math.max(D / 2 + 6, single.pt.ar * s), 0, Math.PI * 2);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = d.cat.color; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = d.cat.color; ctx.globalAlpha = .12 * cfg.opacity; ctx.fill(); ctx.globalAlpha = cfg.opacity * d.alpha;
      }
      if (isSel || isHov) { ctx.beginPath(); ctx.arc(d.x, d.y, D / 2 + 4, 0, Math.PI * 2); ctx.fillStyle = isSel ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.2)'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
      const sp = sprite(d.cat, D, dpr);
      ctx.drawImage(sp.c, d.x - sp.half, d.y - sp.half, sp.half * 2, sp.half * 2);
      if (d.n > 1) { // count badge, top right
        const t = String(d.n), fs = Math.round(11 * Math.max(1, k));
        ctx.font = `700 ${fs}px fn-normal, Rubik, sans-serif`;
        const w = Math.max(18, ctx.measureText(t).width + 9), h = fs + 6, bx = d.x + D * 0.36, by = d.y - D * 0.38;
        ctx.beginPath(); ctx.roundRect(bx - w / 2, by - h / 2, w, h, h / 2);
        ctx.fillStyle = '#ff3250'; ctx.fill(); ctx.strokeStyle = 'rgba(8,10,18,.9)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, bx, by + 0.5);
      }
    }
    ctx.globalAlpha = 1;
    drawPlaces(k);
    if (animating) drawCanvas();
  }
  // names, landmarks, pins and layer points are drawn above the markers, with simple collision so labels never pile up
  // on a small map (a phone) markers and names shrink with it, down to about two thirds, so they don't cover the island
  function fitK() { return Math.min(1, Math.max(0.65, Math.min(stage.clientWidth, stage.clientHeight) / 640)); }
  function drawPlaces(k) {
    const ls = cfg.labelSize * fitK(), zoomed = s > fitS * 1.8, close = s > fitS * 4;
    const boxes = [];
    const free = (x, y, w, h) => { for (const b of boxes) if (x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y) return false; return true; };
    const label = (text, x, y, size, fill, weight = 400, family = 'fn, sans-serif', force = false) => {
      ctx.font = `${weight} ${size}px ${family}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const w = ctx.measureText(text).width + 6, h = size + 4, bx = x - w / 2, by = y - h / 2;
      if (!force && !free(bx, by, w, h)) return null;
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = Math.max(3, size * 0.28); ctx.strokeText(text, x, y);
      ctx.fillStyle = fill; ctx.fillText(text, x, y);
      boxes.push({ x: bx, y: by, w, h }); return { x: bx, y: by, w, h };
    };
    const order = [...all].sort((a, b) => (a.kind === 'named' ? 0 : a.kind === 'pin' ? 1 : a.kind === 'user' ? 2 : 3) - (b.kind === 'named' ? 0 : b.kind === 'pin' ? 1 : b.kind === 'user' ? 2 : 3));
    for (const p of order) {
      if (hidden.has(p.layer)) continue;
      if (p.kind === 'landmark' && !cfg.landmarks) continue;
      const x = tx + p.x * s, y = ty + p.y * s; if (!onScreen(x, y, 120)) continue;
      const isSel = selected === p.id, isHov = hoverId === p.id, lit = isSel || isHov;
      let box = null;
      if (p.kind === 'named') {
        if (cfg.labels) box = label(p.name.toUpperCase(), x, y, Math.round((close ? 17 : 15) * ls), lit ? '#9ef3ff' : '#fff', 400, 'fn, sans-serif', true);
        else { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = lit ? '#9ef3ff' : '#fff'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 2; ctx.stroke(); box = { x: x - 8, y: y - 8, w: 16, h: 16 }; }
      } else if (p.kind === 'landmark') {
        if (!zoomed && !lit) continue;
        if (!lit && !free(x - 7, y - 7, 14, 14)) continue;
        ctx.beginPath(); ctx.arc(x, y, lit ? 5 : 3.5, 0, Math.PI * 2); ctx.fillStyle = lit ? '#9ef3ff' : 'rgba(255,255,255,.95)'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 1.5; ctx.stroke();
        box = { x: x - 7, y: y - 7, w: 14, h: 14 };
        if (cfg.labels && (zoomed || lit)) label(p.name, x, y + 12, Math.round(12 * ls), lit ? '#9ef3ff' : 'rgba(255,255,255,.95)', 600, 'fn-normal, Rubik, sans-serif', lit);
      } else if (p.kind === 'pin') {
        const r = lit ? 9 : 7; // teardrop pin
        ctx.beginPath(); ctx.arc(x, y - r - 4, r, Math.PI * 0.75, Math.PI * 2.25); ctx.lineTo(x, y); ctx.closePath();
        ctx.fillStyle = '#9ef3ff'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y - r - 4, r * 0.4, 0, Math.PI * 2); ctx.fillStyle = '#0b0e17'; ctx.fill();
        box = { x: x - r - 2, y: y - 2 * r - 6, w: 2 * r + 4, h: 2 * r + 8 };
        if (cfg.labels) label(p.name, x, y + 10, Math.round(12 * ls), '#fff', 600, 'fn-normal, Rubik, sans-serif', true);
      } else {
        ctx.beginPath(); ctx.roundRect(x - 6, y - 6, 12, 12, 3); ctx.fillStyle = p.color || '#9ef3ff'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 2; ctx.stroke();
        box = { x: x - 8, y: y - 8, w: 16, h: 16 };
        if (cfg.labels && (zoomed || lit)) label(p.name, x, y + 14, Math.round(12 * ls), '#fff', 600, 'fn-normal, Rubik, sans-serif', lit);
      }
      if (box) drawnPts.push({ ...box, p });
    }
  }
  function hitAt(mx, my) {
    for (let i = drawnPts.length - 1; i >= 0; i--) { const b = drawnPts[i]; if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) return { kind: 'place', p: b.p }; }
    for (let i = drawn.length - 1; i >= 0; i--) { const d = drawn[i]; if (Math.hypot(d.x - mx, d.y - my) <= d.r + 2) return { kind: 'group', d }; }
    return null;
  }
  let hover = null;
  function setHover(h) {
    const same = (!h && !hover) || (h && hover && h.kind === hover.kind && (h.kind === 'place' ? h.p === hover.p : h.d.c === hover.d.c));
    if (same) return;
    hover = h; hl(h?.kind === 'place' ? h.p.id : null); if (!h || h.kind !== 'place') drawCanvas();
  }
  function showTip(h, mx, my) {
    if (!h || h.kind === 'place') { tip.hidden = true; return; }
    const d = h.d, P = getPool(), c = d.c;
    let html;
    if (d.n > 1) {
      const top = c.by.slice(0, 3).map(([cat, n]) => `${n} ${esc(cat.name.replace(/ · .*/, '').toLowerCase())}`).join(' · ');
      html = `${sw(d.cat)}<b>${d.n}</b> ${esc(c.near ? `near ${c.near}` : `in ${cellOf(c.x, c.y)}`)}<span>${top}${c.by.length > 3 ? ` · +${c.by.length - 3} more` : ''} · click to zoom</span>`;
    } else {
      const pt = P.pts[c.pts[0]].pt, cat = d.cat;
      const extra = pt.ar ? 'several in this area' : cat.spawn === 'chance' && cat.chance != null ? chanceText(cat.chance) : cat.spawn === 'guaranteed' ? 'every match' : cellOf(pt.x, pt.y);
      html = `${sw(cat)}${esc(cat.name)}<span>${esc(extra)}</span>`;
    }
    tip.hidden = false; tip.innerHTML = html;
    const W = stage.clientWidth; tip.style.left = Math.min(W - tip.offsetWidth - 8, mx + 14) + 'px'; tip.style.top = (my - 10) + 'px';
  }
  // zoom until a group splits: fit its points, and never less than a 1.8× step
  function zoomToGroup(c) {
    const P = getPool(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of c.pts) { const p = P.pts[i]; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const w = stage.clientWidth, h = stage.clientHeight, bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
    const fitBox = Math.min(w * 0.55 / bw, h * 0.55 / bh);
    const ns = clampS(Math.max(s * 1.8, Math.min(fitBox, s * 6)));
    if (ns <= s * 1.01) { select(null, null, c); return; }
    s = ns; tx = w / 2 - (x0 + x1) / 2 * s; ty = h / 2 - (y0 + y1) / 2 * s; animated(apply);
  }
  document.fonts?.load('15px fn').then(() => { spriteCache.clear(); drawCanvas(); }).catch(() => {});

  // ---------- view: pan & zoom ----------
  let s = 1, tx = 0, ty = 0, fitS = 1;
  const MAXZ = 36, MINZ = 0.55;
  const apply = () => { world.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`; world.style.setProperty('--s', s); world.classList.toggle('zoomed', s > fitS * 1.8); world.classList.toggle('close', s > fitS * 5); drawCanvas(); };
  const islandFit = () => { const w = stage.clientWidth, h = stage.clientHeight; return Math.min(w, h) / (F.size * 1.04); };
  function fit(animate) { const w = stage.clientWidth, h = stage.clientHeight; fitS = islandFit(); s = fitS; tx = (w - IMG * s) / 2; ty = (h - IMG * s) / 2; animate ? animated(apply) : apply(); }
  let animTimer = 0;
  function animated(fn) {
    // tween tx/ty/s in JS so the canvas markers move with the image
    stopGlide(); zoomTarget = null; tip.hidden = true; hover = null;
    const from = { s, tx, ty }; fn(); const to = { s, tx, ty }; const t0 = performance.now(), D = 460;
    cancelAnimationFrame(animTimer);
    const step = (now) => { const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3); s = from.s + (to.s - from.s) * e; tx = from.tx + (to.tx - from.tx) * e; ty = from.ty + (to.ty - from.ty) * e; world.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`; world.style.setProperty('--s', s); paint(); if (k < 1) animTimer = requestAnimationFrame(step); else { s = to.s; tx = to.tx; ty = to.ty; apply(); } };
    animTimer = requestAnimationFrame(step);
  }
  const clampS = (v) => Math.min(fitS * MAXZ, Math.max(fitS * MINZ, v));
  function zoomAt(cx, cy, k, animate) {
    const rect = stage.getBoundingClientRect(); const mx = cx - rect.left, my = cy - rect.top;
    const ns = clampS(s * k); const ratio = ns / s;
    tx = mx - (mx - tx) * ratio; ty = my - (my - ty) * ratio; s = ns; animate ? animated(apply) : apply();
  }
  // wheel zoom eases toward a target so trackpads and mice both feel smooth
  let zoomTarget = null, zoomRaf = 0;
  function wheelZoom(cx, cy, k) {
    tip.hidden = true; setHover(null);
    const rect = stage.getBoundingClientRect();
    zoomTarget = { s: clampS((zoomTarget ? zoomTarget.s : s) * k), mx: cx - rect.left, my: cy - rect.top };
    if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomStep);
  }
  function zoomStep() {
    zoomRaf = 0; if (!zoomTarget) return;
    const ns = s + (zoomTarget.s - s) * 0.28, ratio = ns / s;
    tx = zoomTarget.mx - (zoomTarget.mx - tx) * ratio; ty = zoomTarget.my - (zoomTarget.my - ty) * ratio; s = ns;
    if (Math.abs(zoomTarget.s - s) / s < 0.002) { s = zoomTarget.s; zoomTarget = null; }
    apply(); if (zoomTarget) zoomRaf = requestAnimationFrame(zoomStep);
  }
  // inertia after a drag
  let glide = 0, vel = { x: 0, y: 0 };
  function stopGlide() { cancelAnimationFrame(glide); glide = 0; }
  function startGlide() {
    if (!cfg.inertia || Math.hypot(vel.x, vel.y) < 0.15) return;
    let last = performance.now();
    const step = (now) => { const dt = Math.min(40, now - last); last = now; tx += vel.x * dt; ty += vel.y * dt; const f = Math.pow(0.0025, dt / 1000); vel.x *= f; vel.y *= f; apply(); if (Math.hypot(vel.x, vel.y) > 0.02) glide = requestAnimationFrame(step); else glide = 0; };
    glide = requestAnimationFrame(step);
  }
  function flyTo(p, minScale = 2.6) { if (!p) return; const w = stage.clientWidth, h = stage.clientHeight; s = Math.max(s, fitS * minScale); tx = w / 2 - p.x * s; ty = h / 2 - p.y * s; animated(apply); }
  const stagePoint = (e) => { const rect = stage.getBoundingClientRect(); return { x: (e.clientX - rect.left - tx) / s, y: (e.clientY - rect.top - ty) / s, mx: e.clientX - rect.left, my: e.clientY - rect.top }; };

  stage.addEventListener('wheel', (e) => { e.preventDefault(); stopGlide(); wheelZoom(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0018)); }, { passive: false });
  const centerZoom = (k) => { const r2 = stage.getBoundingClientRect(); zoomAt(r2.left + r2.width / 2, r2.top + r2.height / 2, k, true); };
  root.querySelector('#zin').onclick = () => centerZoom(1.7);
  root.querySelector('#zout').onclick = () => centerZoom(1 / 1.7);
  root.querySelector('#fit').onclick = () => fit(true);
  stage.addEventListener('dblclick', (e) => { if (e.target.closest('.map-rail, .map-settings, .map-coords')) return; zoomAt(e.clientX, e.clientY, 2.2, true); });

  let drag = null;
  // two fingers pinch to zoom and pan together; these run before the one-finger drag below and take over while both are down
  const touches = new Map(); let pinch = null;
  const mid = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { drag = null; stage.classList.remove('dragging'); stopGlide(); zoomTarget = null; tip.hidden = true; pinch = mid(); e.stopImmediatePropagation(); }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || touches.size < 2) return;
    const m = mid(); tx += m.x - pinch.x; ty += m.y - pinch.y; zoomAt(m.x, m.y, m.d / pinch.d); pinch = m; e.stopImmediatePropagation();
  });
  const lift = (e) => { if (!touches.delete(e.pointerId)) return; if (pinch) { if (touches.size < 2) pinch = null; drag = null; stage.classList.remove('dragging'); e.stopImmediatePropagation(); } };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);
  stage.addEventListener('pointerdown', (e) => { if (e.button !== 0 || e.target.closest('.map-rail, .map-settings, .map-coords')) return; stopGlide(); zoomTarget = null; drag = { x: e.clientX, y: e.clientY, tx, ty, moved: false, lx: e.clientX, ly: e.clientY, lt: performance.now() }; vel = { x: 0, y: 0 }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    const p = stagePoint(e);
    if (p.x >= 0 && p.y >= 0 && p.x <= IMG && p.y <= IMG) { const w = toWorld(p.x, p.y); coords.innerHTML = `<b>${cellOf(p.x, p.y)}</b> · ${fmtW(w.x)} m, ${fmtW(w.y)} m${measurePts.length === 1 ? ` · ${fmtM(metersBetween(measurePts[0], p))}` : ''}`; }
    if (!drag) { const h = tool ? null : hitAt(p.mx, p.my); setHover(h); showTip(h, p.mx, p.my); stage.classList.toggle('over', !!h); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 4) { drag.moved = true; stage.classList.add('dragging'); tip.hidden = true; }
    if (drag.moved) {
      const now = performance.now(), dt = Math.max(1, now - drag.lt);
      vel = { x: 0.6 * vel.x + 0.4 * (e.clientX - drag.lx) / dt, y: 0.6 * vel.y + 0.4 * (e.clientY - drag.ly) / dt };
      drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
      tx = drag.tx + dx; ty = drag.ty + dy; apply();
    }
  });
  stage.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const wasClick = !drag.moved, stale = performance.now() - drag.lt > 80; drag = null; stage.classList.remove('dragging');
    if (!wasClick) { if (!stale) startGlide(); return; }
    const p = stagePoint(e);
    const h = hitAt(p.mx, p.my);
    if (h?.kind === 'place') { select(h.p.id); if (tool === 'measure') measureClick({ x: h.p.x, y: h.p.y }); return; }
    if (p.x < 0 || p.y < 0 || p.x > IMG || p.y > IMG) return;
    if (tool === 'measure') return measureClick(p);
    if (tool === 'pin') return startPin(p);
    if (h?.kind === 'group') {
      if (h.d.n > 1) { tip.hidden = true; hover = null; select(null, null, h.d.c); zoomToGroup(h.d.c); return; }
      const one = getPool().pts[h.d.c.pts[0]]; select(null, { cat: one.cat, pt: one.pt }); return;
    }
    select(null);
  });
  stage.addEventListener('pointercancel', () => { drag = null; stage.classList.remove('dragging'); });
  stage.addEventListener('pointerleave', () => { coords.innerHTML = '<b>—</b>'; tip.hidden = true; setHover(null); });

  // ---------- settings ----------
  const gear = root.querySelector('#gear');
  gear.onclick = () => { settingsEl.hidden = !settingsEl.hidden; gear.classList.toggle('active', !settingsEl.hidden); };
  root.querySelector('#ms-close').onclick = () => gear.click();
  const syncSettingsUi = () => { for (const k of RANGES) root.querySelector('#ms-' + k).value = cfg[k]; for (const k of CHECKS) root.querySelector('#ms-' + k).checked = cfg[k]; };
  for (const key of RANGES) root.querySelector('#ms-' + key).oninput = (e) => { cfg[key] = +e.target.value; applyCfg(); saveCfg(); };
  for (const key of CHECKS) root.querySelector('#ms-' + key).onchange = (e) => { cfg[key] = e.target.checked; applyCfg(); saveCfg(); };
  root.querySelector('#ms-reset').onclick = () => { Object.assign(cfg, SETTINGS); syncSettingsUi(); applyCfg(); saveCfg(); toast('Map settings reset'); };

  // ---------- tools ----------
  let tool = null, measurePts = [];
  function setTool(t) { tool = tool === t ? null : t; root.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool)); stage.classList.toggle('crosshair', !!tool); if (tool !== 'measure') { measurePts = []; drawMeasure(); } if (tool !== 'pin') pinForm(null); }
  root.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { const t = b.dataset.tool; if (tool === t) setTool(t); else { tool = null; setTool(t); } if (tool === 'measure') toast('Click two points on the map'); if (tool === 'pin') toast('Click where you want the pin'); });
  function measureClick(p) { if (measurePts.length >= 2) measurePts = []; measurePts.push({ x: p.x, y: p.y }); drawMeasure(); if (measurePts.length === 2) toast(`${fmtM(metersBetween(measurePts[0], measurePts[1]))} between the points`); }
  function drawMeasure() {
    if (!measurePts.length) { draw.innerHTML = ''; return; }
    const [a, b] = measurePts;
    draw.innerHTML = `<circle cx="${a.x}" cy="${a.y}"/>${b ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/><circle cx="${b.x}" cy="${b.y}"/><text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 8}">${fmtM(metersBetween(a, b))}</text>` : ''}`;
  }
  let pending = null;
  function startPin(p) { pending = p; pinForm(p); }
  function pinForm(p) {
    if (!p) { pending = null; root.querySelector('#pinform')?.remove(); return; }
    root.querySelector('#pinform')?.remove();
    selBox.insertAdjacentHTML('afterbegin', `<div class="map-sel" id="pinform"><div class="name">New pin at ${cellOf(p.x, p.y)}</div><div class="acts" style="margin-top:8px"><input class="input plain" id="pinname" placeholder="Name it (drop spot, loot route…)" style="width:100%"></div><div class="acts"><button class="button btn-sm" id="pinsave">Save pin</button><button class="button-grey btn-sm" id="pincancel">Cancel</button></div></div>`);
    const input = root.querySelector('#pinname'); input.focus();
    const save = async () => { const name = input.value.trim() || `Pin ${pins.length + 1}`; const w = toWorld(pending.x, pending.y); pins = [...pins, { id: Date.now().toString(36), name, x: w.x, y: w.y }]; await window.fc.store.set('mapPins', pins); pinForm(null); setTool('pin'); rebuild(); select('pin:' + pins[pins.length - 1].id); toast('Pin saved'); };
    root.querySelector('#pinsave').onclick = save; input.onkeydown = (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') pinForm(null); };
    root.querySelector('#pincancel').onclick = () => pinForm(null);
  }
  const randomDrop = () => { const pool = all.filter(p => p.kind === 'named'); const p = pool[Math.floor(Math.random() * pool.length)]; if (!p) return; select(p.id); flyTo(p); toast(`Drop at ${p.name}`); };
  root.querySelector('#random').onclick = randomDrop;
  root.querySelector('#openlayers').onclick = () => window.fc.openMapLayers();
  root.querySelector('#q').addEventListener('input', (e) => { q = e.target.value; renderList(); });
  const onKey = (e) => {
    if (e.target.matches('input, textarea')) return;
    const PAN = 80, key = e.key.toLowerCase();
    if (e.key === 'Escape') { if (tool) setTool(tool); else if (!settingsEl.hidden) gear.click(); else select(null); }
    else if (e.key === '+' || e.key === '=') centerZoom(1.5); else if (e.key === '-') centerZoom(1 / 1.5);
    else if (e.key === 'ArrowLeft') { tx += PAN; apply(); } else if (e.key === 'ArrowRight') { tx -= PAN; apply(); } else if (e.key === 'ArrowUp') { ty += PAN; apply(); } else if (e.key === 'ArrowDown') { ty -= PAN; apply(); }
    else if (key === 'f') fit(true);
    else if (key === 'g') { cfg.grid = !cfg.grid; syncSettingsUi(); applyCfg(); saveCfg(); }
    else if (key === 'l') { cfg.labels = !cfg.labels; syncSettingsUi(); applyCfg(); saveCfg(); }
    else if (key === 'm') root.querySelector('[data-tool="measure"]').click(); else if (key === 'p') root.querySelector('[data-tool="pin"]').click(); else if (key === 'r') randomDrop();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  // share: a clean render of the island with the layers that are switched on and the named places
  async function snapshot() {
    const base = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('map image missing')); i.src = '../../data/map/' + (F.image || 'island.jpg'); });
    const on = cats.filter(cat => catOn.get(cat.key) && !hidden.has(cat.group));
    const named = pois.filter(p => p.kind === 'named' && p.x != null);
    // frame what is on the map (markers and named places), square, with a little sea around it
    const pts = [...on.flatMap(cat => cat.pts), ...named];
    let x0 = F.margin, y0 = F.margin, x1 = F.margin + F.size, y1 = F.margin + F.size;
    if (pts.length > 3) { x0 = Math.min(...pts.map(p => p.x)); x1 = Math.max(...pts.map(p => p.x)); y0 = Math.min(...pts.map(p => p.y)); y1 = Math.max(...pts.map(p => p.y)); }
    const sw = Math.max(x1 - x0, y1 - y0) * 1.1 + 40, sxx = (x0 + x1) / 2 - sw / 2, syy = (y0 + y1) / 2 - sw / 2, W = 1800, K = W / sw;
    const c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d');
    x.fillStyle = '#0b2a5a'; x.fillRect(0, 0, W, W);
    x.imageSmoothingQuality = 'high'; x.drawImage(base, sxx, syy, sw, sw, 0, 0, W, W);
    const at = (p) => [(p.x - sxx) * K, (p.y - syy) * K];
    // layers with lots of markers read as a scatter of dots; the rare ones keep their icon
    const dense = (cat) => cat.pts.length > 60;
    for (const cat of [...on].sort((a, b) => b.pts.length - a.pts.length)) {
      const col = cat.color || '#7df9ff', big = dense(cat);
      for (const pt of cat.pts) {
        const [X, Y] = at(pt); if (X < -20 || Y < -20 || X > W + 20 || Y > W + 20) continue;
        if (big) { x.beginPath(); x.arc(X, Y, 6, 0, 7); x.fillStyle = col; x.fill(); x.lineWidth = 2; x.strokeStyle = 'rgba(4,8,22,.85)'; x.stroke(); continue; }
        x.beginPath(); x.arc(X, Y, 17, 0, 7); x.fillStyle = 'rgba(6,10,24,.8)'; x.fill(); x.lineWidth = 3; x.strokeStyle = col; x.stroke();
        if (cat.img && cat.img.complete && cat.img.naturalWidth) x.drawImage(cat.img, X - 12, Y - 12, 24, 24); else { x.beginPath(); x.arc(X, Y, 7, 0, 7); x.fillStyle = col; x.fill(); }
      }
    }
    x.font = '26px fn-title, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    for (const p of named) { const [X, Y] = at(p); x.lineWidth = 7; x.strokeStyle = 'rgba(4,8,22,.9)'; x.strokeText(p.name.toUpperCase(), X, Y); x.fillStyle = '#fff'; x.fillText(p.name.toUpperCase(), X, Y); }
    return c.toDataURL('image/jpeg', 0.9);
  }
  setShare(() => {
    const on = cats.filter(cat => catOn.get(cat.key) && !hidden.has(cat.group));
    const count = on.reduce((n, cat) => n + cat.count, 0);
    openShare({ title: 'Share the map', choices: [{ key: 'm', label: 'This map', build: async () => ({ kind: 'list', file: 'map', kicker: 'The island · v' + (buildShort || '?'), title: on.length === 1 ? on[0].label : on.length ? 'The island, marked' : 'The island', subtitle: on.length ? count.toLocaleString() + ' markers across ' + on.length + ' layer' + (on.length === 1 ? '' : 's') + ', read from the game files.' : 'Named locations, read from the game files.', sections: [{ type: 'image', src: await snapshot(), legend: on.slice(0, 18).map(cat => ({ icon: cat.icon || '', color: cat.color, label: cat.label, count: cat.count.toLocaleString() })) }] }) }] });
  });
  const ro = new ResizeObserver(() => { const nf = islandFit(); if (Math.abs(s - fitS) < 1e-6) { fitS = nf; fit(false); } else { fitS = nf; drawCanvas(); } });
  ro.observe(stage);

  rebuild();
  applyCfg();
  fit(false);
  return () => { document.removeEventListener('keydown', onKey); ro.disconnect(); cancelAnimationFrame(animTimer); cancelAnimationFrame(raf); cancelAnimationFrame(zoomRaf); stopGlide(); };
}
