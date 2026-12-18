// The sprite map (Sprites -> Map): pick a sprite and the island glows where it's likeliest to drop, from the game's
// own odds. A sprite chest always holds one sprite (the game's LIST_SpriteChest). A regular chest makes a roll of its own for a sprite on top of its weapon, heals and materials:
// 2% (PKG_Chest_Weapon_*, roll group 4: LIST_Chest_Sprites 0.02 against LIST_Empty 0.98), a rare chest 5%. Which sprite
// it is follows each variant's share of that list (sprites.json loot, with hotfixes, lib/sprites.js lootNow). The
// returning sprites' lists (LIST_Rotating_Chest_Sprites through PKG_Sprites, LIST_AncientSpriteChest through
// PKG_AncientSpriteChest) aren't called by any chest the files show, so no chest is claimed for them. The locked Infinite
// chests roll weapons, shields and heals only (BrightCalm_Reward_L<n>): no sprites. Infinite variants come from the
// sprite chest in each tower and Infinity Vault (BP_ChampionVault_Chest): 3 in 10 roll the level's Infinite variants
// (data/infinite loot.vaultSpriteChest), the rest are ordinary sprite chests. Spots are the map's own markers
// (data/map/markers.json); places to land are the named locations and landmarks, scored by the chance of finding the
// sprite if you open every sprite chest there. Drawn once per pick; the floating sprites are CSS, still while Fortnite runs.
import { esc } from '../app.js';

const CHEST_SPRITE = 0.02, RARE_CHEST_SPRITE = 0.05;
const NEAR = 15000;        // world units: a spot counts towards the nearest place within this
const KIND = {
  sprite_chest: { label: 'Sprite chest', word: 'sprite chest', color: '#ff8fd8' },
  rare_chest: { label: 'Rare chest', word: 'rare chest', color: '#c05cff' },
  chest_sure: { label: 'Chest', word: 'chest', color: '#ffc24d' },
  chest: { label: 'Chest (may spawn)', word: 'chest', color: '#ffc24d' },
};
// 26%, 8.7%, then two significant digits below 1% (0.69%, 0.025%) so small odds keep their size
const pct = (p) => p >= 0.01 ? `${Number((p * 100).toFixed(1))}%` : p >= 1e-6 ? `${Number((p * 100).toPrecision(2))}%` : p > 0 ? '<0.0001%' : '0%';
const MAIN = new Set(['sprite_chest']);   // where sprites really come from; a chest is a 1-in-50 roll

// the chance one spot of each kind gives this sprite (any of its variants), or any sprite at all for null
export function spotOdds(sprite, lootOf, chestSpawn = 0.67) {
  const share = { chest: 0, sprite_chest: 0 };
  if (sprite) for (const v of sprite.variants) { const l = lootOf(v) || {}; for (const k in share) share[k] += Number(l[k]) || 0; }
  else for (const k in share) share[k] = 100;
  const chestShare = Math.min(100, share.chest) / 100;
  return {
    sprite_chest: Math.min(1, share.sprite_chest / 100),
    rare_chest: RARE_CHEST_SPRITE * chestShare,
    chest_sure: CHEST_SPRITE * chestShare,
    chest: CHEST_SPRITE * chestShare * chestSpawn,
  };
}
// places to land, best first: each spot you can open on landing joins the nearest named place or landmark; a place scores
// the chance of at least one of this sprite if you open every chest there. Locked spots (anything in an Infinity Vault or
// Infinite Ruins) never count: you can't land and loot them.
export function bestPlaces(spots, pois, n = 6, any = false) {
  const by = new Map();
  for (const s of spots) {
    if (!(s.p > 0) || s.locked) continue;
    let best = null, bd = NEAR * NEAR;
    for (const q of pois) { const d = (q.x - s.x) ** 2 + (q.y - s.y) ** 2; if (d < bd) { bd = d; best = q; } }
    if (!best) continue;
    const a = by.get(best.name) || { name: best.name, x: best.x, y: best.y, kind: best.kind, miss: 1, spots: [], counts: {} };
    a.miss *= 1 - s.p; a.spots.push(s); a.counts[s.kind] = (a.counts[s.kind] || 0) + 1;
    by.set(best.name, a);
  }
  return [...by.values()].map((a) => ({ ...a, chance: 1 - a.miss, chests: a.spots.filter((s) => s.kind === 'sprite_chest').length }))
    .sort((a, b) => any ? b.chests - a.chests || b.chance - a.chance : b.chance - a.chance).slice(0, n);
}

// Everything known about getting one sprite, as plain lines: each source with how often it gives this sprite and which
// variant you'd likely get from it, then roaming, the game's own hint and the Infinity Vault sprite chest. Meteors are
// in the loot tables but not in the game this season, so they're left out.
const oneIn = (p) => { const n = 1 / p; return n < 1.5 ? 'nearly every' : n >= 1e6 ? `1 in ${Number((n / 1e6).toPrecision(2))} million` : `1 in ${(n < 1000 ? Math.round(n) : Math.round(n / 100) * 100).toLocaleString()}`; };
// below this a chance is a placeholder weight in the files (Fin, Zero Point): it reads as "almost never"
const NEVER = 1e-4;
const article = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
// roamTotal: the spawn weights of every sprite roaming right now added up (a wild sprite is picked by weight: common 1,
// uncommon 0.5, rare 0.1, very rare 0.05), so one sprite's share of the wild ones is its weight over that
// vault: { chance (% of tower and vault sprite chests that are Infinite ones), levels: { level: { variantId: % of those } } }
export function spriteFacts(s, { lootOf, icons, kindColor = {}, live = true, liveVariant = () => true, roamTotal = 0, season = null, vault = null }) {
  if (!live) return '<p class="sf-none">Not in the game right now.</p>';
  const srcs = [
    { key: 'sprite_chest', label: 'Sprite chests', what: 'sprite chest', color: KIND.sprite_chest.color, per: 1, get: (l) => Number(l.sprite_chest) || 0 },
    { key: 'chest', label: 'Chests', what: 'chest', color: KIND.chest.color, per: CHEST_SPRITE, get: (l) => Number(l.chest) || 0 },
    { key: 'rare', label: 'Rare chests', what: 'rare chest', color: KIND.rare_chest.color, per: RARE_CHEST_SPRITE, get: (l) => Number(l.chest) || 0 },
  ];
  const rows = srcs.map((src) => {
    const mix = s.variants.map((v) => ({ v, w: src.get(lootOf(v) || {}) })).filter((x) => x.w > 0);
    const tot = mix.reduce((n, x) => n + x.w, 0), p = src.per * Math.min(100, tot) / 100;
    return { src, p, mix: mix.map((x) => ({ ...x, share: x.w / tot })).sort((a, b) => b.share - a.share) };
  }).filter((r) => r.p > 0).sort((a, b) => b.p - a.p);
  const vname = (v) => v.kind === 'Standard' ? 'Standard' : v.kind;
  const mixHtml = (r) => r.mix.length > 1 ? `<div class="sf-mix">${r.mix.map(({ v, share }) => `<span style="--c:${kindColor[v.kind] || '#9aa3c7'}">${v.icon ? `<img src="${icons}${esc(v.icon)}.png" alt="">` : ''}${esc(vname(v))}<b>${pct(share)}</b></span>`).join('')}</div>` : '';
  const out = rows.map((r) => r.p < NEVER
    ? `<div class="sf-row" style="--c:${r.src.color}"><i></i><div><b>${r.src.label}</b><span>almost never: ${oneIn(r.p)} ${r.src.what}s.</span></div></div>`
    : `<div class="sf-row" style="--c:${r.src.color}"><i></i><div><b>${r.src.label}</b><span>${oneIn(r.p)} ${r.src.what}${r.p < 0.67 ? 's' : ''} gives ${esc(s.name)} (${pct(r.p)}).${r.src.note ? ' ' + r.src.note : ''}</span>${mixHtml(r)}</div></div>`);
  // the game's own hint, unless it's one Epic left from testing ("Spotted in tests!")
  const hint = s.hint && !/\btests?\b|placeholder|todo/i.test(s.hint) ? s.hint.replace(/[.!]+$/, '') : null;
  if (s.spawn) {
    const tier = (s.spawn.tier || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    const share = roamTotal > 0 && s.spawn.weight > 0 ? s.spawn.weight / roamTotal : 0;
    const odds = share && share < NEVER ? `almost never: ${oneIn(share)} wild sprites` : share ? `${oneIn(share)} wild sprites is ${esc(s.name)} (${pct(share)})` : `${article(esc(tier))} spawn`;   // the files' tier names don't say how rare (Cammo is "common" at 1 in 64)
    out.push(`<div class="sf-row" style="--c:#7ed957"><i></i><div><b>Roams the island</b><span>${odds}.</span></div></div>`);
  }
  if (hint) out.push(`<div class="sf-row" style="--c:#7ed957"><i></i><div><b>Hint</b><span>${esc(hint)}.</span></div></div>`);
  // can it be found at all: a source or the wild giving it more than almost never
  const roamShare = s.spawn && roamTotal > 0 ? s.spawn.weight / roamTotal : 0, findable = rows.some((r) => r.p >= NEVER) || roamShare >= NEVER;
  // a returning sprite whose only lists are ones no chest calls in the files: say so instead of guessing a place
  const returning = !rows.length && !s.spawn && s.variants.some((v) => liveVariant(v) && ['chest_rotating', 'ancient_chest'].some((k) => Number((lootOf(v) || {})[k]) > 0));
  if (returning) out.push('<div class="sf-row" style="--c:#9aa3c7"><i></i><div><b>Where it drops</b><span>the game files don’t say. It’s only in the returning sprites’ drop lists, and no chest or spawn on the map uses them in the files.</span></div></div>');
  else if (!findable && !s.variants.some((v) => v.starter)) out.push('<div class="sf-row" style="--c:#ff8a8a"><i></i><div><b>No regular way</b><span>the game files give no chest or wild spawn a real chance of it; it’s one of the hardest to get.</span></div></div>');
  // its Infinite variant: from the sprite chest an Infinity Vault may hold, picked by the lobby's Infinite level
  const inf = s.variants.find((v) => v.kind === 'Infinite' && liveVariant(v));
  if (inf && vault?.levels) {
    const at = Object.entries(vault.levels).map(([L, o]) => [Number(L), (Number(o[inf.id]) || 0) / 100]).filter(([, p]) => p > 0).sort((a, b) => a[0] - b[0]);
    const chest = `each holds a sprite chest${vault.chance ? `, and ${vault.chance >= 10 && vault.chance % 10 === 0 ? `${vault.chance / 10} in 10` : `${vault.chance}%`} of those are Infinite sprite chests` : ''}`;
    if (!at.length) out.push(`<div class="sf-row" style="--c:#9aa3c7"><i></i><div><b>Infinite ${esc(s.name)}</b><span>isn’t in any drop in the game files yet.</span></div></div>`);
    else {
      const [[L1, p1]] = at, [Ln, pn] = at[at.length - 1];
      const odds = p1 < NEVER ? `only at Infinite level ${L1}, and almost never: ${oneIn(p1)} Infinite sprite chests.` : `${pct(p1)} of the Infinite sprite chests from Infinite level ${L1}${Ln !== L1 && Math.abs(pn - p1) > 1e-4 ? `, ${pct(pn)} by level ${Ln}` : ''}.`;
      out.push(`<div class="sf-row" style="--c:#3fe3c5"><i class="ring"></i><div><b>Towers and vaults</b><span>open when an Infinite invades; ${chest}. Infinite ${esc(s.name)} is ${odds}</span></div></div>`);
    }
  }
  // a starter of this season only (Water was C7S3's)
  if ((!season || s.season === season) && s.variants.some((v) => v.starter)) out.push('<div class="sf-row"><i></i><div><b>Starter</b><span>you start the season with it.</span></div></div>');
  return out.length ? `<div class="sf">${out.join('')}</div>` : '<p class="sf-none">Not from chests right now.</p>';
}

// host: an empty element. sprites: the ones you can get now. owned(s): how many of its variants you have.
// fixed: one sprite only (its details window): no picker, the facts and its three best places beside the map.
export async function spriteMap(host, { sprites, lootOf, owned, icons, rarity, kindColor = {}, liveVariant, roamTotal = 0, season = null, fixed = null }) {
  const [markers, inf] = await Promise.all([window.fc.mapMarkers().catch(() => null), window.fc.infiniteData?.().catch(() => null) ?? null]);
  if (!markers?.groups) { host.innerHTML = '<p class="empty">The island map isn’t in this build.</p>'; return () => {}; }
  const F = markers.frame, cats = new Map(markers.groups.flatMap((g) => g.cats).map((c) => [c.key, c]));
  const chestSpawn = (cats.get('chest')?.chance ?? 67) / 100;
  // Infinity Vaults (6) and Infinite Ruins (8) are Infinite structures, locked until they open during a match: never a
  // place to land, and anything inside one is locked. Each has its own landmark, all with the same name.
  const locks = [...(inf?.places?.temples || []), ...(markers.pois || []).filter((q) => /infinit/i.test(q.name))].filter((t) => t.x != null);
  const inVault = (x, y) => locks.some((t) => (t.x - x) ** 2 + (t.y - y) ** 2 < 3000 * 3000);
  const pois = (markers.pois || []).filter((q) => q.kind !== 'island' && !/infinit/i.test(q.name) && !inVault(q.x, q.y));
  const glyph = {}; for (const k of ['sprite_chest', 'extraction']) { const c = cats.get(k); if (c?.icon) { const im = new Image(); im.src = c.icon; glyph[k] = im; } }
  const shrines = (cats.get('extraction')?.points || []).map(([x, y]) => ({ x, y }));
  // towers and Infinity Vaults: locked until an Infinite invades, each with a sprite chest inside
  const vaults = [...(inf?.places?.temples || []), ...(inf?.places?.towers || [])].filter((q) => q.x != null);
  const vault = inf?.loot?.vaultSpriteChest ? { chance: inf.mechanics?.vaultSpriteChestChance, levels: inf.loot.vaultSpriteChest } : null;
  const base = Object.keys(KIND).flatMap((k) => (cats.get(k)?.points || []).map(([x, y]) => ({ kind: k, x, y, locked: inVault(x, y) })));
  const island = new Image(); island.src = '../../data/map/island.jpg';

  let pick = null;   // a sprite, or null for any sprite
  let spots = [], places = [], hover = null, zoom = null;
  host.innerHTML = `<div class="sm${fixed ? ' fixed' : ''}">
    <div class="sm-pick" role="listbox" aria-label="Pick a sprite"${fixed ? ' hidden' : ''}>
      <button class="sm-chip any on" data-s="" role="option"><span class="sm-face"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.2 6.8H21l-5.5 4 2.1 6.7L12 15.4 6.4 19.5l2.1-6.7L3 8.8h6.8z"/></svg></span><b>Any sprite</b></button>
      ${sprites.map((s) => { const got = owned(s); return `<button class="sm-chip" data-s="${esc(s.id)}" role="option" style="--rc:${rarity[s.rarity] || '#9aa3b2'}" title="${esc(s.name)}${got ? '' : ': you don’t have it yet'}"><span class="sm-face">${s.icon ? `<img src="${icons}${esc(s.icon)}.png" alt="">` : ''}${got ? '' : '<i class="sm-new" aria-label="Missing"></i>'}</span><b>${esc(s.name.replace(/ Sprite$/, ''))}</b></button>`; }).join('')}
    </div>
    <div class="sm-body">
      <div class="sm-frame"><div class="sm-stage"><canvas class="sm-map"></canvas><div class="sm-floats"></div></div>
        <div class="sm-tip" hidden></div>
        <button class="sm-out" hidden>Whole island</button>
        <div class="sm-legend"><span><i style="--c:${KIND.sprite_chest.color}"></i>Sprite chest</span><span><i class="sh"></i>Extraction site</span>${vaults.length ? '<span><i class="ring"></i>Tower or vault</span>' : ''}</div></div>
      <aside class="sm-side"></aside>
    </div></div>`;
  const $ = (s) => host.querySelector(s), canvas = $('.sm-map'), stage = $('.sm-stage'), frame = $('.sm-frame'), tip = $('.sm-tip'), side = $('.sm-side'), floats = $('.sm-floats');

  // world -> canvas (0..1 of the canvas), the island cropped to its land like the Infinite page's map
  const pad = Math.round(F.size * 0.03), crop = F.size + 2 * pad;
  const norm = (x, y) => [((x - F.cx + F.span / 2) / F.span * F.size + pad) / crop, ((y - F.cy + F.span / 2) / F.span * F.size + pad) / crop];

  function compute() {
    const odds = spotOdds(pick, lootOf, chestSpawn);
    spots = base.map((s) => ({ ...s, p: odds[s.kind] || 0 }));
    places = odds.sprite_chest >= NEVER ? bestPlaces(spots, pois, 6, !pick) : [];
    return odds;
  }
  function draw() {
    const css = frame.clientWidth || 520, dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(css * dpr);
    if (canvas.width !== W) { canvas.width = W; canvas.height = W; }
    const ctx = canvas.getContext('2d'), u = W / 520;
    ctx.clearRect(0, 0, W, W); ctx.fillStyle = '#0a1a3d'; ctx.fillRect(0, 0, W, W);
    if (island.complete && island.naturalWidth) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(island, F.margin - pad, F.margin - pad, crop, crop, 0, 0, W, W); }
    ctx.fillStyle = 'rgba(6, 8, 26, .5)'; ctx.fillRect(0, 0, W, W);
    // the glow: sprite chests that can give this sprite, brighter the likelier, adding up where they cluster (regular
    // chests are a 1-in-50 roll each: no glow, or the whole island would light up)
    const main = spots.filter((s) => MAIN.has(s.kind) && s.p >= NEVER), max = Math.max(1e-9, ...main.map((s) => s.p));
    const heat = document.createElement('canvas'); heat.width = W; heat.height = W;
    const h = heat.getContext('2d'); h.globalCompositeOperation = 'lighter';
    for (const s of main) {
      // locked ones (anything in an Infinity Vault or Infinite Ruins) only faintly: you can't land and loot them
      const [nx, ny] = norm(s.x, s.y), X = nx * W, Y = ny * W, a = (0.12 + 0.3 * Math.pow(s.p / max, 0.6)) * (s.locked ? 0.35 : 1), r = 30 * u, c = KIND[s.kind].color;
      const g = h.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, hexA(c, a)); g.addColorStop(1, hexA(c, 0));
      h.fillStyle = g; h.beginPath(); h.arc(X, Y, r, 0, 7); h.fill();
    }
    ctx.drawImage(heat, 0, 0);
    // towers and Infinity Vaults: locked until an Infinite invades; their sprite chests can hold Infinite variants
    for (const q of vaults) { const [nx, ny] = norm(q.x, q.y); ctx.beginPath(); ctx.arc(nx * W, ny * W, 26 * u, 0, 7); ctx.setLineDash([4 * u, 4 * u]); ctx.lineWidth = 1.5 * u; ctx.strokeStyle = 'rgba(63, 227, 197, .55)'; ctx.stroke(); ctx.setLineDash([]); }
    // pins: sprite chests (dim where this sprite can't come from), extraction sites
    const pin = (s, color, dim, key) => {
      const [nx, ny] = norm(s.x, s.y), X = nx * W, Y = ny * W, r = (hover === s ? 8 : 5.5) * u;
      ctx.globalAlpha = dim ? 0.35 : 1;
      ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 1.6 * u; ctx.strokeStyle = 'rgba(4, 8, 22, .9)'; ctx.stroke();
      const im = glyph[key]; if (im?.complete && im.naturalWidth && !dim) ctx.drawImage(im, X - r * 0.72, Y - r * 0.72, r * 1.44, r * 1.44);
      ctx.globalAlpha = 1;
    };
    for (const s of shrines) { const [nx, ny] = norm(s.x, s.y), X = nx * W, Y = ny * W, r = 5 * u; ctx.save(); ctx.translate(X, Y); ctx.rotate(Math.PI / 4); ctx.fillStyle = '#f2f4ff'; ctx.strokeStyle = 'rgba(4, 8, 22, .9)'; ctx.lineWidth = 1.5 * u; ctx.fillRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4); ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4); ctx.restore(); }
    for (const s of spots) if (s.kind === 'sprite_chest') pin(s, KIND.sprite_chest.color, !(s.p >= NEVER), 'sprite_chest');
    // the best places, named on the map
    ctx.font = `${Math.round(12 * u)}px fn, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    places.slice(0, 3).forEach((a) => { const [nx, ny] = norm(a.x, a.y), X = nx * W, Y = ny * W + 14 * u; ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(4, 8, 22, .9)'; ctx.strokeText(a.name.toUpperCase(), X, Y); ctx.fillStyle = '#fff'; ctx.fillText(a.name.toUpperCase(), X, Y); });
  }
  // the picked sprite bobbing over its three best places
  function drawFloats() {
    const img = pick?.icon ? `${icons}${esc(pick.icon)}.png` : glyph.sprite_chest?.src;
    floats.innerHTML = img ? places.slice(0, 3).map((a, i) => { const [nx, ny] = norm(a.x, a.y); return `<img class="sm-float" src="${img}" alt="" style="left:${(nx * 100).toFixed(2)}%;top:${(ny * 100).toFixed(2)}%;--d:${i * 0.4}s;--s:${1 - i * 0.15}">`; }).join('') : '';
  }
  function drawSide(odds) {
    const top = places[0]?.chance || 1, topN = places[0]?.chests || 1, list = fixed ? places.slice(0, 3) : places;
    const facts = pick ? spriteFacts(pick, { lootOf, icons, kindColor, liveVariant, roamTotal, season, vault }) : `<div class="sm-per">${[['sprite_chest', odds.sprite_chest], ['rare_chest', odds.rare_chest], ['chest_sure', odds.chest_sure]].map(([k, p]) => `<span style="--c:${KIND[k].color}"><b>${pct(p)}</b>per ${KIND[k].word}</span>`).join('')}</div>`;
    side.innerHTML = `${fixed ? '<div class="sm-k">Where to find it</div>' : `<h3>${pick ? esc(pick.name) : 'Where sprites drop'}</h3>`}${facts}
      ${list.length ? `<div class="sm-k">Best places to land</div><ol class="sm-places">${list.map((a, i) => `<li data-i="${i}"><button><span class="sm-rank">${i + 1}</span><span class="sm-pl"><b>${esc(a.name)}</b><small>${Object.entries(a.counts).filter(([k]) => k !== 'chest' && k !== 'chest_sure').map(([k, n]) => `${n} ${KIND[k].word}${n === 1 ? '' : 's'}`).join(' · ') || `${(a.counts.chest || 0) + (a.counts.chest_sure || 0)} chests`}</small><i class="sm-bar"><i style="width:${Math.max(4, (pick ? a.chance / top : a.chests / topN) * 100).toFixed(1)}%"></i></i></span><span class="sm-ch">${pick ? pct(a.chance) : a.chests}</span></button></li>`).join('')}</ol>
        <p class="sm-note">${pick ? `The percentage is the chance of ${esc(pick.name)} if you open every chest there: sprite chests, rare chests and regular chests. Not every chest spawns every match.` : 'The number is how many sprite chests are there; each one holds a sprite. Not every sprite chest spawns every match. Sprite chests inside Infinity Vaults and Infinite Ruins aren’t counted: those stay locked until an Infinite invades.'}</p>`
        : ''}`;
    side.querySelectorAll('.sm-places li').forEach((li) => {
      const a = places[Number(li.dataset.i)];
      li.onmouseenter = () => { hover = null; stage.style.setProperty('--hx', ''); highlight(a); };
      li.onmouseleave = () => highlight(null);
      li.querySelector('button').onclick = () => zoomTo(a);
    });
  }
  let ring = null;
  function highlight(a) {
    ring?.remove(); ring = null; if (!a) return;
    const [nx, ny] = norm(a.x, a.y); ring = document.createElement('i'); ring.className = 'sm-ring';
    ring.style.left = (nx * 100) + '%'; ring.style.top = (ny * 100) + '%'; floats.append(ring);
  }
  function zoomTo(a) {
    if (!a) { zoom = null; stage.style.transform = ''; $('.sm-out').hidden = true; return; }
    const [nx, ny] = norm(a.x, a.y), k = 2.4;
    const tx = Math.max(-(k - 1), Math.min(0, 0.5 - nx * k)), ty = Math.max(-(k - 1), Math.min(0, 0.5 - ny * k));
    zoom = { k, tx, ty }; stage.style.transform = `translate(${(tx * 100).toFixed(2)}%, ${(ty * 100).toFixed(2)}%) scale(${k})`;
    $('.sm-out').hidden = false;
  }
  $('.sm-out').onclick = () => zoomTo(null);
  function select(id) {
    pick = id ? sprites.find((s) => s.id === id) || null : null;
    host.querySelectorAll('.sm-chip').forEach((b) => b.classList.toggle('on', (b.dataset.s || null) === (pick?.id || null)));
    zoomTo(null); hover = null;
    const odds = compute(); draw(); drawFloats(); drawSide(odds);
  }
  host.querySelectorAll('.sm-chip').forEach((b) => b.onclick = () => select(b.dataset.s));
  // hover a pin: what it is and its chance for the picked sprite
  frame.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width, my = (e.clientY - r.top) / r.height;
    let best = null, bd = (10 / r.width) ** 2;
    for (const s of spots) { if (s.kind === 'chest' || s.kind === 'chest_sure') continue; const [nx, ny] = norm(s.x, s.y), d = (nx - mx) ** 2 + (ny - my) ** 2; if (d < bd) { bd = d; best = s; } }
    for (const s of shrines) { const [nx, ny] = norm(s.x, s.y), d = (nx - mx) ** 2 + (ny - my) ** 2; if (d < bd) { bd = d; best = { ...s, kind: 'extraction' }; } }
    if (best !== hover && !(best?.kind === 'extraction' && hover?.kind === 'extraction' && best.x === hover.x)) { hover = best?.kind === 'extraction' ? null : best; draw(); }
    if (!best) { tip.hidden = true; return; }
    const fr = frame.getBoundingClientRect();
    tip.innerHTML = best.kind === 'extraction' ? '<b>Extraction site</b>' : `<b>${KIND[best.kind].label}</b><span>${best.p > 0 ? `${pct(best.p)} ${pick ? esc(pick.name) : 'a sprite'}` : `no ${pick ? esc(pick.name) : 'sprites'} here`}</span>`;
    tip.style.left = (e.clientX - fr.left) + 'px'; tip.style.top = (e.clientY - fr.top) + 'px'; tip.hidden = false;
  });
  frame.addEventListener('pointerleave', () => { tip.hidden = true; if (hover) { hover = null; draw(); } });
  island.onload = () => draw();
  for (const im of Object.values(glyph)) im.onload = () => draw();
  const ro = new ResizeObserver(() => draw()); ro.observe(frame);
  select(fixed ? fixed.id : null);
  return () => ro.disconnect();
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${a.toFixed(3)})`; }
