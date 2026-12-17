import { esc, setShare, navigate } from '../app.js';
import { openShare } from '../lib/share.js';
import { rarityBg } from '../lib/ui.js';
import { spriteStatus, reached, DROP_TIME, seasonDrops, withLive } from '../lib/sprites.js';
import { recapFor, recapHtml } from '../lib/recap.js';

// Updates: every patch and hotfix, down to the numbers (data/updates/updates.json, built by tools/mapmine/build-updates.cjs
// from the hotfix payloads the game caches and the game files), plus what's coming (the season's sprite drop calendar,
// data/sprites). One entry per client build or hotfix, newest first, on a timeline; each entry opens on its biggest
// changes, then every section as a card: weapons, sprite drops, storm, loot, sprite and game values, island, cosmetics.
const RCOL = { Common: '#9aa3b2', Uncommon: '#5fd35f', Rare: '#4da3ff', Epic: '#c05cff', Legendary: '#ffb347', Mythic: '#ffd700', Exotic: '#3fe3c5', Infinite: '#9ff3ff', All: '#9aa3b2' };
let cache = null;
async function loadData() { if (!cache) cache = await window.fc.updatesData(); return cache; }

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const n = (v, unit = '', scale = 1) => v == null ? '—' : typeof v === 'number' ? `${Math.round(v * scale * 100) / 100}${unit}` : esc(String(v));
const kindName = (e) => (e.kind === 'update' ? (e.launch ? 'Release' : 'Game update') : 'Hotfix');
// a value that changed: before, after, and which way it went (green when better for the player, red when worse)
const chg = (b, a, dir = 0, unit = '', scale = 1, fresh = false) => {
  if (b == null) return `<span class="uv-v"><b>${n(a, unit, scale)}</b><em class="uv-now">${fresh ? 'now' : 'set'}</em></span>`;
  const up = typeof a === 'number' && typeof b === 'number' ? a > b : null, good = up == null || !dir ? '' : (dir > 0) === up ? 'buff' : 'nerf';
  return `<span class="uv-v ${good}"><s>${n(b, unit, scale)}</s><i>→</i><b>${n(a, unit, scale)}</b>${good ? `<em>${up ? '▲' : '▼'}</em>` : ''}</span>`;
};

function summary(e) {
  if (e.kind === 'update') {
    const parts = [];
    if (e.counts?.weapons) parts.push(`${e.counts.weapons} weapon${e.counts.weapons > 1 ? 's' : ''} changed`);
    if (e.newWeapons?.length) parts.push(`${e.newWeapons.length} new weapon${e.newWeapons.length > 1 ? 's' : ''}`);
    if (e.cosmetics?.count) parts.push(`${e.cosmetics.count} cosmetics added`);
    if (e.map) parts.push(e.map.cats?.length || e.map.added?.length || e.map.removed?.length ? 'island changed' : 'island unchanged');
    return parts.join(' · ') || (e.launch ? 'Season launch build' : 'Client update');
  }
  const c = e.counts || {}, parts = [];
  if (c.weapons) parts.push(`${c.weapons} weapon${c.weapons > 1 ? 's' : ''}`);
  if (c.storm) parts.push('storm');
  if (c.loot) parts.push(`${c.loot} loot`);
  if (c.sprites) parts.push(`${c.sprites} sprite values`);
  if (c.game) parts.push(`${c.game} game values`);
  return parts.join(' · ') || `${c.stats} values`;
}

// ---- building blocks: a section card (open, or folded with a one-line summary), and lists that show their first rows
let secN = 0;
const card = ({ id, nav, title, count, sub = '', body, folded = false }) => `<section class="uv-card${folded ? ' uv-fold' : ''}" id="sec-${id}" data-nav="${esc(nav || title)}" style="--i:${secN++}">
  <header class="uv-card-h"${folded ? ' role="button" tabindex="0" aria-expanded="false"' : ''}><h2>${title}</h2>${count != null ? `<span class="uv-count">${count}</span>` : ''}${sub ? `<span class="uv-sub">${sub}</span>` : ''}${folded ? '<span class="uv-chev" aria-hidden="true"></span>' : ''}</header>
  ${folded ? `<div class="uv-fold-c"><div class="uv-fold-in">${body}</div></div>` : body}
</section>`;
const LIMIT = 12;
const rowsList = (items, render, cls = '') => items.length <= LIMIT ? `<ul class="uv-rows ${cls}">${items.map(render).join('')}</ul>`
  : `<ul class="uv-rows ${cls}">${items.slice(0, LIMIT).map(render).join('')}</ul><div class="uv-more-c"><ul class="uv-rows ${cls}">${items.slice(LIMIT).map(render).join('')}</ul></div><button class="uv-more" data-more>Show all ${items.length}<span>${items.length - LIMIT} more</span></button>`;
const scopeTag = (r) => r.scope ? `<small class="uv-scope">${esc(r.scope)}</small>` : '';

// ---- weapons: one card per weapon, each changed stat with its value for every rarity (no wide tables)
let ART = new Map(), ARTBASE = '';
// for a weapon Polaris has no art for: a plain weapon glyph
const WPH = '<i class="uv-wph"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h13l2-2h3v4h-3l-1 1H11l-2 6H6l1.5-5H3z"/><path d="M11 12v2"/></svg></i>';
const artFor = (name) => ART.get(String(name).replace(/^Infinite /, '').toLowerCase()) || null;
function weaponsHtml(ws) {
  if (!ws?.length) return '';
  const body = `<div class="uv-weapons">${ws.map((w, wi) => {
    const rs = w.rarities.length ? w.rarities : ['All'], art = artFor(w.name);
    return `<article class="uv-weapon" style="--j:${wi}">
      <header>${art ? `<img src="${ARTBASE}${esc(art)}" alt="">` : WPH}<div><h3>${esc(w.name)}</h3><span class="uv-rars">${w.scope ? `<small class="uv-scope">${esc(w.scope)}</small>` : ''}${rs.map(r => `<i style="--c:${RCOL[r] || '#9aa3b2'}">${esc(r)}</i>`).join('')}</span></div></header>
      <ul>${w.stats.map(s => `<li><span class="uv-lbl">${esc(s.label)}</span><span class="uv-chips">${rs.map(r => { const v = s.byRarity[r]; return v ? `<span class="uv-chip"${rs.length > 1 ? ` style="--c:${RCOL[r] || '#9aa3b2'}"` : ''}>${rs.length > 1 ? `<i></i>` : ''}${chg(v.before, v.after, s.dir, s.unit, s.scale, v.fresh)}</span>` : ''; }).join('')}</span></li>`).join('')}</ul>
    </article>`;
  }).join('')}</div>`;
  return card({ id: 'weapons', title: 'Weapons', count: ws.length, body });
}

// ---- storm: a phase table per mode, folded
function stormHtml(rows) {
  if (!rows?.length) return '';
  const modes = [...new Set(rows.map(r => r.mode || 'Battle Royale'))];
  const block = (mode) => {
    const rs = rows.filter(r => (r.mode || 'Battle Royale') === mode);
    const whats = [...new Set(rs.map(r => r.what))];
    const phases = [...new Set(rs.map(r => r.phase).filter(p => p != null))].sort((a, b) => a - b);
    const byKey = new Map(rs.map(r => [`${r.what}|${r.phase}`, r]));
    const flat = rs.filter(r => r.phase == null);
    return `<h4 class="uv-h4">${esc(mode)}</h4>${phases.length ? `<div class="uv-scroll"><table class="uv-table"><thead><tr><th>Phase</th>${whats.map(w => `<th>${esc(w)}</th>`).join('')}</tr></thead><tbody>${phases.map(p => `<tr><td>${p}</td>${whats.map(w => { const r = byKey.get(`${w}|${p}`); return `<td>${r ? chg(r.before, r.after, 0, /Time/.test(w) ? 's' : '', 1, r.fresh) : '<span class="uv-dim">—</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : ''}${flat.length ? rowsList(flat, r => `<li><span class="uv-nm">${esc(r.what)}</span>${chg(r.before, r.after, 0, '', 1, r.fresh)}</li>`) : ''}`;
  };
  const phases = new Set(rows.map(r => `${r.mode}|${r.phase}`)).size;
  return card({ id: 'storm', title: 'Storm', count: rows.length, folded: true, sub: `${phases} phases changed in ${modes.length === 1 ? esc(modes[0]) : modes.map(esc).join(' and ')}`, body: modes.map(block).join('') });
}

// ---- loot: per pool; the same change to the same item once, with how many times; folded
function lootHtml(rows) {
  if (!rows?.length) return '';
  const groups = new Map();
  for (const r of rows) { const g = `${r.pool || 'Loot'} · ${r.source || ''}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  const isAdd = (r) => r.col === 'Weight' && typeof r.after === 'number' && r.after > 0 && r.before === 0, isOut = (r) => r.col === 'Weight' && r.after === 0 && (r.before == null || r.before > 0);
  const line = (r) => r.summary ? `<span class="uv-dot" style="--c:#9aa3b2"></span><span class="uv-nm">${esc(r.item)}</span><span class="uv-what">items not in the readable files</span>`
    : `<span class="uv-dot" style="--c:${RCOL[r.rarity] || '#9aa3b2'}"></span><span class="uv-nm">${esc(r.item || r.row)}${r.rarity ? ` <small>${esc(r.rarity)}</small>` : ''}</span>${isOut(r) ? '<span class="uv-tag out">Removed</span>' : isAdd(r) ? '<span class="uv-tag in">Added</span>' : `<span class="uv-what">${esc(r.col === 'Weight' ? 'weight' : r.col)}</span>${chg(r.before, r.after, 0, '', 1, r.fresh)}`}`;
  const squash = (rs) => { const m = new Map(); for (const r of rs) { const k = line(r); const x = m.get(k); if (x) x.n++; else m.set(k, { html: k, n: 1 }); } return [...m.values()]; };
  const adds = rows.filter(isAdd).length, outs = rows.filter(isOut).length;
  return card({ id: 'loot', title: 'Loot pool', count: rows.length, folded: true, sub: `<b class="in">+${adds}</b> added · <b class="out">−${outs}</b> removed · ${rows.length - adds - outs} re-weighted · ${groups.size} pools`,
    body: [...groups].map(([g, rs]) => `<h4 class="uv-h4">${esc(g)}</h4>${rowsList(squash(rs), (x) => `<li>${x.n > 1 ? x.html.replace(/(<span class="uv-nm">[\s\S]*?)<\/span>/, `$1 <em class="uv-x">×${x.n}</em></span>`) : x.html}</li>`, 'loot')}`).join('') });
}

// ---- a list of values; the same change listed more than once shows once, with how many
const listHtml = (id, title, rows, label, note = '') => {
  if (!rows?.length) return '';
  const li = (r) => `<span class="uv-nm">${esc(label(r))}${r.col && !/^\d/.test(r.col) && r.col !== 'Weight' ? ` <small>${esc(r.col.replace(/^\w+\./, ''))}</small>` : ''}${r.time != null ? ` <small>at ${r.time}</small>` : ''}${scopeTag(r)}`;
  const tail = (r) => `</span>${chg(r.before, r.after, 0, '', 1, r.fresh)}`;
  const m = new Map(); for (const r of rows) { const k = li(r) + tail(r); const x = m.get(k); if (x) x.n++; else m.set(k, { r, n: 1 }); }
  const items = [...m.values()];
  return card({ id, title, count: items.length, body: note + rowsList(items, (x) => `<li>${li(x.r)}${x.n > 1 ? ` <em class="uv-x">×${x.n}</em>` : ''}${tail(x.r)}</li>`, 'two') });
};

function mapHtml(m) {
  if (!m) return '';
  // what's on the map, by its own categories (chests, ammo, vending machines...), before and after this version
  if (Array.isArray(m.cats)) {
    const rows = m.cats.map((c) => `<li><span class="uv-nm">${esc(c.name)}</span>${chg(c.before, c.after)}<span class="uv-dd ${c.after > c.before ? 'up' : 'down'}">${c.after > c.before ? '+' : '−'}${Math.abs(c.after - c.before).toLocaleString()}</span></li>`).join('');
    const rest = m.other ? `<p class="uv-note">Everything else on the island (trees, buildings, decorations) changed in ${m.other.toLocaleString()} kinds of object; the Map page shows the island as it is now.</p>` : '';
    return card({ id: 'island', title: 'Island', count: m.cats.length || null, body: (rows ? `<ul class="uv-rows uv-cats">${rows}</ul>` : '<p class="uv-note">Same chests, loot, vehicles, NPCs and everything else on the map as before.</p>') + rest });
  }
  // an entry saved by an older read: just how much changed, never the raw object list
  const n = (m.added?.length || 0) + (m.removed?.length || 0);
  return card({ id: 'island', title: 'Island', body: `<p class="uv-note">${n ? `${n.toLocaleString()} kinds of object were added or removed and ${(m.moved || 0).toLocaleString()} moved. The Map page shows the island as it is now.` : `No changes to the island in the readable game files.`}</p>` });
}

function cosmeticsHtml(c, launch) {
  if (!c?.count) return '';
  // Epic also drops content between client patches: the day each batch entered the files
  const days = new Map();
  for (const i of c.items) { const d = fmtDate(i.added); if (!days.has(d)) days.set(d, []); days.get(d).push(i); }
  let k = 0;
  const fig = (i) => `<figure title="${esc(i.name)} · ${esc(i.rarity || '')}" style="--k:${Math.min(k++, 30)};background:${rarityBg(/series/i.test(i.rarity || '') ? { series: { value: i.rarity } } : { rarity: String(i.rarity || 'common').toLowerCase() })}">${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ''}<figcaption>${esc(i.name)}</figcaption></figure>`;
  return card({ id: 'cosmetics', nav: 'Cosmetics', title: 'Added to the game files', count: c.count, sub: Object.entries(c.byType).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, n2]) => `${n2} ${esc(t.toLowerCase())}${n2 === 1 ? '' : 's'}`).join(' · '),
    body: `<p class="uv-note">First seen in the game files ${launch ? 'between this build and the next patch' : 'with this build'}, by day. Being in the files says nothing about the Item Shop: some are out, some aren't yet.</p>
      ${[...days].map(([d, items]) => `<h4 class="uv-h4">${esc(d)} <span>${items.length}</span></h4><div class="uv-cos">${items.map(fig).join('')}</div>`).join('')}
      ${c.count > c.items.length ? `<p class="uv-note">Showing ${c.items.length} of ${c.count}; the Cosmetics page has them all.</p>` : ''}` });
}

// ---- sprites: what an update did to them, and what's coming
let SP = null, SPICONS = '';
const spIcon = (sp, cls = 'uv-spi') => sp?.icon ? `<img class="${cls}" src="${SPICONS}${esc(sp.icon)}.png" alt="" title="${esc(sp.name)}" loading="lazy">` : '';
const dropDay = (day) => new Date(day + DROP_TIME);
// whole days from today to that day, on this PC's calendar (tomorrow is 1, whatever the hour)
const daysTo = (day) => { const t = new Date(), a = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()), [y, m, d] = day.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - a) / 864e5); };
const whenText = (day) => { const d = dropDay(day); return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} your time`; };
// a sprite by the name a hotfix row uses ("Burdie Sprite (Infinite variant)")
const spriteOf = (item) => { const m = /^(.+?) sprite \((.+?) variant\)$/i.exec(String(item || '')); if (!m || !SP) return null; const nm = m[1].toLowerCase(); const sp = SP.sprites.find(x => x.name.toLowerCase() === nm || x.name.toLowerCase() === nm + ' sprite' || x.codename?.toLowerCase() === nm); return sp ? { sp, variant: m[2] } : null; };
// sprite value names from the files, in words
const spriteWords = (name) => String(name || '').replace(/^Sprite Extraction Gameplay XPPer (\w)/i, (m, c) => 'Sprite XP per ' + c.toLowerCase()).replace(/^Extraction Variant Rarity /i, 'Variant chance weight: ').replace(/Dupe Extract/i, 'duplicate extract').replace(/\belim\b/i, 'elimination').replace(/^Water (\w+)$/i, 'Water Sprite: $1 odds');
// what's coming, from the season's drop calendar (lib/sprites.js seasonDrops) and the drops that are leaving
function calendar() {
  if (!SP?.rotations) return null;
  const now = Date.now(), drops = seasonDrops(SP, now);
  const coming = drops.filter(d => d.state === 'coming'), tba = drops.filter(d => d.state === 'tba');
  const rot = Object.entries(SP.rotations);
  const leaving = rot.filter(([, r]) => r.until && !reached(r.until, now) && (!r.from || reached(r.from, now)));
  const leaveDays = [...new Set(leaving.map(([, r]) => r.until))].sort();
  return { next: coming[0] || null, then: coming[1] || null, coming, tba,
    leaves: leaveDays.map(day => ({ day, label: leaving.filter(([, r]) => r.until === day).map(([, r]) => r.label).join(' & '), sprites: leaving.filter(([, r]) => r.until === day).flatMap(([k]) => SP.sprites.filter(x => x.rotation === k)) })),
    live: SP.sprites.filter(x => spriteStatus(x, SP.rotations, now) === 'live').length };
}
// a drop in words: "4 new sprites", "8-Bit, Jackrabbit… back, 3 new sprites"
const dropWhat = (d) => [d.known.length ? `${d.known.length} back` : '', d.newSprites ? `${d.newSprites} new sprite${d.newSprites === 1 ? '' : 's'}` : '', d.newVariants ? `${d.newVariants} new variant${d.newVariants === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
const dropWhen = (d) => { const dt = dropDay(d.date), days = daysTo(d.date); const day = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); return d.update ? `${day}, with the v${esc(d.update)} update` : `${day}, ${dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} your time`; };
// the sprite calendar as one timeline: each date with what arrives and what leaves that day, then what has no date yet
function comingUp(cal) {
  if (!cal) return '';
  const stops = new Map();
  const at = (day) => { if (!stops.has(day)) stops.set(day, { day, known: [], fresh: 0, variants: 0, update: null, out: [] }); return stops.get(day); };
  for (const d of cal.coming || []) { const x = at(d.date); x.known.push(...d.known); x.fresh += d.newSprites; x.variants += d.newVariants; x.update = x.update || d.update; }
  for (const l of cal.leaves) at(l.day).out.push(...l.sprites);
  const dated = [...stops.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
  const later = cal.tba.reduce((a, d) => ({ known: [...a.known, ...d.known], fresh: a.fresh + d.newSprites, variants: a.variants + d.newVariants }), { known: [], fresh: 0, variants: 0 });
  if (!dated.length && !later.known.length && !later.fresh) return '';
  const nm = (sp) => esc(sp.name.replace(/ Sprite$/, ''));
  const icons = (list, cls = '') => list.length ? `<span class="sc-ics ${cls}">${list.slice(0, 7).map(sp => `<span title="${esc(sp.name)}">${spIcon(sp, 'sc-ic')}</span>`).join('')}${list.length > 7 ? `<em>+${list.length - 7}</em>` : ''}</span>` : '';
  const names = (list) => list.length > 4 ? `${list.slice(0, 3).map(nm).join(', ')} and ${list.length - 3} more` : list.map(nm).join(', ');
  const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const arrives = (x) => {
    // named sprites from this season are new (Winterfest's Pepp, Chiri...), older ones come back from the vault
    const cur = SP?.seasons?.at(-1)?.key, isNew = (sp) => cur && sp.season === cur, back = x.known.filter((sp) => !isNew(sp)).length, named = x.known.length - back;
    const parts = [back ? count(back, 'sprite') + ' return' : '', named + x.fresh ? count(named + x.fresh, 'new sprite') : '', x.variants ? count(x.variants, 'new variant') : ''].filter(Boolean);
    if (!parts.length) return '';
    return `<div class="sc-in"><span class="sc-tag in">Arrives</span><b>${parts.join(' · ')}</b>${icons(x.known)}${x.fresh && !x.known.length ? `<small>Names and looks come with ${x.update ? `v${esc(x.update)}` : 'the update'}.</small>` : x.known.length ? `<small>${names(x.known)}${x.fresh ? `, plus ${count(x.fresh, 'brand-new one')}` : ''}</small>` : ''}</div>`;
  };
  const leaves = (x) => x.out.length ? `<div class="sc-in out"><span class="sc-tag out">Leaves</span><b>${count(x.out.length, 'sprite')} vaulted</b>${icons(x.out, 'dim')}<small>${names(x.out)}</small></div>` : '';
  const col = (x, i) => {
    const d = dropDay(x.day), days = daysTo(x.day);
    const rel = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
    return `<button class="sc-stop ${i === 0 ? 'next' : ''}" data-go="sprites" style="--j:${i}">
      <span class="sc-when"><b>${esc(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</b><span>${rel} · ${esc(d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}${x.update ? ` · v${esc(x.update)}` : ''}</span></span>
      <span class="sc-dot"></span>
      ${arrives(x)}${leaves(x)}
    </button>`;
  };
  const laterCol = (later.known.length || later.fresh || later.variants) ? `<button class="sc-stop later" data-go="sprites" style="--j:${dated.length}">
      <span class="sc-when"><b>Later</b><span>No dates yet</span></span>
      <span class="sc-dot"></span>
      ${arrives(later)}
    </button>` : '';
  return `<section class="sc">
    <div class="sc-head"><span class="sc-k">Sprite calendar</span><span class="sc-live">${cal.live} in the loot pool now</span></div>
    <div class="sc-track" style="--n:${dated.length + (laterCol ? 1 : 0)}">${dated.map(col).join('')}${laterCol}</div>
  </section>`;
}
// a hotfix's sprite changes, per sprite: which variants went into or out of which chests, and odds that moved
function spritesHtml(e) {
  if (!SP) return '';
  const per = new Map();
  for (const l of e.loot || []) {
    const hit = spriteOf(l.item); if (!hit) continue;
    const k = hit.sp.id; if (!per.has(k)) per.set(k, { sp: hit.sp, lines: [] });
    const added = typeof l.after === 'number' && l.after > 0 && l.before === 0, removed = l.after === 0 && (l.before == null || l.before > 0);
    const where = /Rotating_Chest/i.test(l.row || '') ? 'rotating chests' : /AncientSpriteChest/i.test(l.row || '') ? 'Ancient Sprite Chests' : /SpriteChest/i.test(l.row || '') ? 'Sprite Chests' : /Meteor/i.test(l.row || '') ? 'meteors' : /Chest/i.test(l.row || '') ? 'chests' : (l.source || 'loot');
    per.get(k).lines.push(`<span class="${added ? 'in' : removed ? 'out' : ''}"><b>${esc(hit.variant)}</b> ${added ? `added to ${where}` : removed ? `taken out of ${where}` : `in ${where}: ${typeof l.before === 'number' && l.before > 0 && typeof l.after === 'number' ? (l.after < l.before ? `${Math.round((1 - l.after / l.before) * 100)}% rarer` : `${Math.round((l.after / l.before) * 10) / 10}× as common`) : 'odds changed'}`}</span>`);
  }
  if (!per.size) return '';
  return card({ id: 'spritedrops', nav: 'Sprite drops', title: 'Sprite drops', count: per.size, sub: 'which sprites went into or out of chests', body: `<div class="uv-sprites">${[...per.values()].map(({ sp, lines }, i) => `<div class="uv-sprite" style="--j:${i}">${spIcon(sp, 'uv-sprite-i')}<div><b>${esc(sp.name)}</b><small>${esc(sp.rarity || '')}${sp.perk?.name ? ` · ${esc(sp.perk.name)}` : ''}</small>${[...new Set(lines)].map(x => `<p>${x}</p>`).join('')}</div></div>`).join('')}</div>` });
}
// when every Sprite XP reward moved by the same factor, say it in one line
function spriteXpNote(e) {
  const seen = new Set(), xp = (e.sprites || []).filter(r => /XPPer/i.test(r.name) && typeof r.before === 'number' && r.before > 0 && typeof r.after === 'number' && !seen.has(r.name) && seen.add(r.name));
  if (xp.length < 3) return '';
  const f = xp.map(r => r.after / r.before), same = f.every(x => Math.abs(x - f[0]) < 1e-6);
  return same && f[0] !== 1 ? `<p class="uv-callout"><b>${f[0] === 2 ? 'Every Sprite XP reward doubled' : `Every Sprite XP reward ×${Math.round(f[0] * 100) / 100}`}</b> ${xp.slice(0, 4).map(r => `${esc(spriteWords(r.name).replace('Sprite XP per ', ''))} ${n(r.before)} → ${n(r.after)}`).join(' · ')}${xp.length > 4 ? '…' : ''}</p>` : '';
}
function seasonSpritesHtml(e) {
  if (!SP || !e.launch) return '';
  const key = SP.seasons?.at(-1)?.key, list = SP.sprites.filter(x => x.season === key);
  if (!list.length) return '';
  return card({ id: 'newsprites', nav: 'New sprites', title: 'New sprites this season', count: list.length, body: `<div class="uv-sprites">${list.map((sp, i) => `<div class="uv-sprite" style="--j:${i}">${spIcon(sp, 'uv-sprite-i')}<div><b>${esc(sp.name)}</b><small>${esc(sp.rarity || '')}${sp.perk?.name ? ` · ${esc(sp.perk.name)}` : ''}</small><p>${esc(sp.perk?.desc || sp.desc || '')}</p></div></div>`).join('')}</div>` });
}

// The biggest weapon changes in an entry: one per weapon and stat (its largest move across rarities), biggest first,
// split into buffs and nerfs by the stat's direction (more damage is good, a longer reload is not)
export function biggestChanges(e, max = 4) {
  const best = new Map();
  for (const w of e.weapons || []) for (const st of w.stats || []) for (const [rar, v] of Object.entries(st.byRarity || {})) {
    if (typeof v.before !== 'number' || typeof v.after !== 'number' || v.before === v.after || !st.dir) continue;
    const rel = (v.after - v.before) / Math.max(1e-9, Math.abs(v.before)), k = `${w.name}|${st.label}`;
    if (Math.abs(rel) < 0.01) continue; // a rounding, not a change worth a card
    if (!best.has(k) || Math.abs(rel) > Math.abs(best.get(k).rel)) best.set(k, { name: w.name, stat: st.label, rar, before: v.before, after: v.after, unit: st.unit, scale: st.scale, rel, good: (v.after - v.before) * st.dir > 0 });
  }
  const all = [...best.values()].sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel));
  // one card per weapon (its biggest move), so one weapon's near-identical stats (damage, damage at mid range) don't fill the row
  const pick = (list) => { const per = new Map(), out = []; for (const x of list) { const c = per.get(x.name) || 0; if (c < 1) { out.push(x); per.set(x.name, c + 1); } if (out.length >= max) break; } return out; };
  return { buffs: pick(all.filter(x => x.good)), nerfs: pick(all.filter(x => !x.good)) };
}
function bigCard(x, i) {
  const pct = Math.round(x.rel * 100), art = artFor(x.name), times = Math.abs(x.after / (x.before || 1));
  return `<div class="uv-big ${x.good ? 'buff' : 'nerf'}" style="--j:${i}">${art ? `<img src="${ARTBASE}${esc(art)}" alt="">` : WPH}
    <div><span class="uv-big-t">${x.good ? '▲ Buff' : '▼ Nerf'} · ${esc(x.stat)}</span><b>${esc(x.name)}</b>
    <span class="uv-big-v"><s>${n(x.before, x.unit, x.scale)}</s><i>→</i><strong>${n(x.after, x.unit, x.scale)}</strong><em>${x.before && times >= 2 ? `${Math.round(times * 10) / 10}×` : `${pct > 0 ? '+' : ''}${pct}%`}</em>${x.rar && x.rar !== 'All' ? `<small style="color:${RCOL[x.rar] || '#9aa3b2'}">${esc(x.rar)}</small>` : ''}</span></div></div>`;
}

function entryHtml(e) {
  secN = 0;
  const c = e.counts || {};
  const tiles = e.kind === 'update'
    ? [[e.counts?.weapons, 'weapons changed'], [e.newWeapons?.length, 'new weapons'], [e.cosmetics?.count, 'cosmetics added'], [e.counts?.loot, 'loot weights']]
    : [[c.weapons, 'weapons'], [c.storm, 'storm values'], [c.loot, 'loot weights'], [c.sprites, 'sprite values'], [c.game, 'game values']];
  const big = biggestChanges(e);
  const head = `<header class="uv-entry ${e.kind}">
      <div><span class="uv-kind ${e.kind}">${kindName(e)}</span><h2>v${esc(e.version || '?')}</h2><p>${fmtDate(e.date)} · ${fmtTime(e.date)}${e.cl ? ` · CL ${esc(e.cl)}` : ''}</p>
        ${e.kind === 'update' ? `<a class="uv-epic" href="https://www.fortnite.com/news" target="_blank" rel="noopener">Epic's patch notes ↗</a>` : ''}</div>
      <div class="uv-tiles">${tiles.filter(([v]) => v).map(([v, k], i) => `<div style="--j:${i}"><b data-count="${Number(v)}">0</b><span>${k}</span></div>`).join('')}</div>
    </header>
    ${e.first ? '<p class="uv-note uv-first">First snapshot: everything the live hotfix changes compared with the game files of this build. From here on, each hotfix shows only what moved.</p>' : ''}
    ${big.buffs.length || big.nerfs.length ? `<section class="uv-bigs"><h3>Biggest changes</h3><div class="uv-bigs-g">${[...big.buffs, ...big.nerfs].map(bigCard).join('')}</div></section>` : ''}
    <nav class="uv-tabs" id="uv-tabs"><span class="uv-tabs-ind"></span></nav>`;
  const extraWeapons = `${e.newWeapons?.length ? card({ id: 'new', nav: 'New weapons', title: 'New weapons', count: e.newWeapons.length, body: rowsList(e.newWeapons, w => `<li><span class="uv-dot" style="--c:${RCOL[w.rarity] || '#9aa3b2'}"></span><span class="uv-nm">${esc(w.name)}${w.rarity ? ` <small>${esc(w.rarity)}</small>` : ''}</span><span class="uv-tag in">In the files</span></li>`) }) : ''}${e.goneWeapons?.length ? card({ id: 'gone', nav: 'Removed', title: 'Removed weapons', count: e.goneWeapons.length, body: rowsList(e.goneWeapons, w => `<li><span class="uv-dot" style="--c:${RCOL[w.rarity] || '#9aa3b2'}"></span><span class="uv-nm">${esc(w.name)}</span><span class="uv-tag out">Gone</span></li>`) }) : ''}`;
  if (e.kind === 'update') {
    const tables = e.counts ? extraWeapons + weaponsHtml(e.weapons) + stormHtml(e.storm) + lootHtml(e.loot) + listHtml('sprite-values', 'Sprite values', e.sprites, r => spriteWords(r.name)) + listHtml('game-values', 'Game values', e.game, r => r.what) + (!e.counts.stats && !e.newWeapons?.length ? `<p class="uv-note">Game tables unchanged (${e.tablesCompared} compared with the previous build).</p>` : '') : '';
    return head + (e.launch ? '<p class="uv-note">Recorded before Polaris could read game files: the cosmetics and sprites of this build are listed.</p>' : tables + mapHtml(e.map)) + seasonSpritesHtml(e) + cosmeticsHtml(e.cosmetics, e.launch);
  }
  return head + weaponsHtml(e.weapons) + spritesHtml(e) + stormHtml(e.storm) + lootHtml(e.loot) + listHtml('sprite-values', 'Sprite values', e.sprites, r => spriteWords(r.name), spriteXpNote(e)) + listHtml('game-values', 'Game values', e.game, r => r.what);
}

// numbers that count up to their value
function countUp(root) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll('[data-count]').forEach((el, i) => {
    const to = +el.dataset.count; if (calm) { el.textContent = to.toLocaleString(); return; }
    const t0 = performance.now() + i * 60, dur = 900;
    const step = (now) => { const f = Math.max(0, Math.min(1, (now - t0) / dur)), e2 = 1 - Math.pow(1 - f, 3); el.textContent = Math.round(to * e2).toLocaleString(); if (f < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

export async function renderUpdates(root) {
  const data = await loadData();
  try { SP = await withLive(await window.fc.spritesData()); SPICONS = SP?.iconBase || '../../data/sprites/icons/'; } catch { SP = null; }
  // weapon art from this season's Infinite data (the same weapon families), for the weapon cards
  try { const inf = await window.fc.infiniteData(); ARTBASE = inf?.iconBase || '../../data/infinite/icons/'; ART = new Map((inf?.weapons || []).flatMap(w => [[w.baseName.toLowerCase(), w.icon], [w.name.replace(/^Infinite /, '').toLowerCase(), w.icon]]).filter(x => x[1])); } catch { /* cards without art */ }
  if (!data?.entries?.length) { root.innerHTML = '<div class="page-head"><h1>Updates</h1></div><p class="empty">No update data in this build.</p>'; return; }
  const entries = data.entries, cal = calendar();
  const version = (data.build || entries[0].version || '').replace(/^\+\+Fortnite\+Release-/, '').replace(/-CL-.*/, '');
  let cur = 0;
  root.innerHTML = `
    <section class="uv-hero">
      <div class="uv-hero-l"><h1>Updates</h1><p>Every patch and hotfix of Fortnite v${esc(version || entries[0].version)}, down to the numbers, straight from the game files.</p>
        <div class="uv-hero-chips"><span><b>${entries.filter(e => e.kind === 'hotfix').length}</b> hotfix${entries.filter(e => e.kind === 'hotfix').length === 1 ? '' : 'es'}</span><span><b>${entries.filter(e => e.kind === 'update').length}</b> game update${entries.filter(e => e.kind === 'update').length === 1 ? '' : 's'}</span><span>latest <b>${esc(fmtDate(entries[0].date))}</b></span>${cal ? `<span><b>${cal.live}</b> sprites in the game</span>` : ''}</div></div>
      ${cal?.next ? (() => { const dd = Math.max(0, daysTo(cal.next.date)); return `<button class="uv-count-big" data-go="sprites"><span>Next sprite drop</span><b>${dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : dd}</b><small>${dd > 1 ? 'days · ' : ''}${esc(dropWhat(cal.next))}${cal.next.update ? ` with v${esc(cal.next.update)}` : ''}</small></button>`; })() : ''}
    </section>
    <div id="uv-new-slot"></div>
    ${comingUp(cal)}
    <div class="uv-main">
      <nav class="uv-rail"><span class="uv-rail-ind"></span>${entries.map((e, i) => `<button class="uv-node ${e.kind}" data-i="${i}" style="--j:${i}"><i class="uv-node-dot"></i><span class="uv-node-k">${kindName(e)}</span><b>v${esc(e.version || '?')}</b><span class="uv-node-d">${fmtDate(e.date)}</span><span class="uv-node-s">${esc(summary(e))}</span></button>`).join('')}</nav>
      <article class="uv-body" id="uv-body"></article>
    </div>`;
  root.addEventListener('click', (ev) => { if (ev.target.closest('[data-go="sprites"]')) navigate('sprites'); });
  // what's new in the newest version (lib/recap.js), under the hero; a "what's new" alert scrolls to it
  {
    const recapRec = await window.fc.recap?.().catch(() => null);
    const rv = entries[0].version;
    const r = recapFor(rv, entries, { biggest: biggestChanges, spriteData: SP, recap: recapRec });
    const slot = root.querySelector('#uv-new-slot');
    if (r && slot && (r.cosmetics.count || r.sprites.length || r.weapons.top.length || r.tuned)) {
      const weaponImg = (name) => { const a = artFor(name); return a ? `<img src="${ARTBASE}${esc(a)}" alt="">` : WPH; };
      slot.outerHTML = recapHtml(r, { spriteImg: (sp) => spIcon(sp, 'nw-spi'), weaponImg });
      // a "what's new" alert lands here
      if (window.__navArg === 'recap') { window.__navArg = null; const el = root.querySelector('#uv-new'); requestAnimationFrame(() => { el?.scrollIntoView({ block: 'start', behavior: 'smooth' }); el?.classList.add('ping'); }); }
    }
  }
  const body = root.querySelector('#uv-body'), rail = root.querySelector('.uv-rail'), railInd = rail.querySelector('.uv-rail-ind');
  const scroller = document.getElementById('content');
  let seenObs = null, spyObs = null;
  const moveInd = (ind, el, vertical) => { if (!el) return; if (vertical) { ind.style.transform = `translateY(${el.offsetTop}px)`; ind.style.height = el.offsetHeight + 'px'; } else { ind.style.transform = `translateX(${el.offsetLeft}px)`; ind.style.width = el.offsetWidth + 'px'; } ind.style.opacity = 1; };
  const draw = () => {
    rail.querySelectorAll('.uv-node').forEach((b, i) => b.classList.toggle('on', i === cur));
    moveInd(railInd, rail.querySelector('.uv-node.on'), true);
    body.classList.remove('in'); void body.offsetWidth;
    body.innerHTML = entryHtml(entries[cur]); body.classList.add('in');
    countUp(body);
    // folded sections open and close smoothly; "Show all" opens the rest of a list
    body.querySelectorAll('.uv-fold > .uv-card-h').forEach(h => { const t = () => { const s = h.parentElement; s.classList.toggle('open'); h.setAttribute('aria-expanded', s.classList.contains('open')); }; h.onclick = t; h.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); t(); } }; });
    body.querySelectorAll('[data-more]').forEach(b => { b.onclick = () => { b.previousElementSibling.classList.add('open'); b.remove(); }; });
    // cards rise in as they come into view
    seenObs?.disconnect();
    seenObs = new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { x.target.classList.add('seen'); seenObs.unobserve(x.target); } }, { root: scroller, rootMargin: '0px 0px -6% 0px' });
    body.querySelectorAll('.uv-card').forEach(s => seenObs.observe(s));
    // the section tabs: jump to a section (a folded one opens), and follow the page
    const secs = [...body.querySelectorAll('[data-nav]')], tabs = body.querySelector('#uv-tabs'), ind = tabs.querySelector('.uv-tabs-ind');
    tabs.insertAdjacentHTML('beforeend', secs.length > 1 ? secs.map(x => `<button data-to="${x.id}">${esc(x.dataset.nav)}</button>`).join('') : '');
    if (secs.length < 2) tabs.remove();
    tabs.onclick = (ev) => { const b = ev.target.closest('[data-to]'); const sec = b && body.querySelector('#' + b.dataset.to); if (!sec) return; if (sec.classList.contains('uv-fold')) sec.classList.add('open'); sec.classList.add('seen'); scroller.scrollTo({ top: sec.offsetTop - 70, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
    spyObs?.disconnect();
    const vis = new Map();
    spyObs = new IntersectionObserver((xs) => {
      for (const x of xs) vis.set(x.target.id, x.isIntersecting ? x.boundingClientRect.top : null);
      const top = [...vis].filter(([, t]) => t != null).sort((a, b) => a[1] - b[1])[0];
      const btn = top && tabs.querySelector(`[data-to="${top[0]}"]`);
      tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
      if (btn) moveInd(ind, btn, false);
    }, { root: scroller, rootMargin: '-90px 0px -60% 0px' });
    secs.forEach(s => spyObs.observe(s));
  };
  rail.onclick = (ev) => { const b = ev.target.closest('.uv-node'); if (!b) return; cur = +b.dataset.i; draw(); const top = root.querySelector('.uv-main').offsetTop - 10; if (scroller.scrollTop > top) scroller.scrollTo({ top, behavior: 'smooth' }); };

  const num = (v) => v == null ? '—' : typeof v === 'number' ? (Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : String(Math.round(v * 100) / 100)) : String(v);
  setShare(() => {
    const e = entries[cur], c = e.counts || {};
    const rows = [];
    const RC = { Common: '#9aa3b2', Uncommon: '#7ed957', Rare: '#4da3ff', Epic: '#c05cff', Legendary: '#ffb347', Mythic: '#ffd700', Infinite: '#7df9ff' };
    const byName = new Map(); for (const w of e.weapons || []) { if (!byName.has(w.name)) byName.set(w.name, []); byName.get(w.name).push(...(w.stats || [])); }
    for (const [name, wstats] of byName) {
      const ch = [];
      for (const st of wstats) for (const [rar, v] of Object.entries(st.byRarity || {})) {
        if (v.before == null || v.after == null || v.before === v.after || typeof v.before !== 'number') continue;
        ch.push({ st, rar, v, rel: Math.abs(v.after - v.before) / Math.max(1e-9, Math.abs(v.before)) });
      }
      if (!ch.length) continue;
      const dmg = ch.filter(x => /^damage$/i.test(x.st.label)); const top = (dmg.length ? dmg : ch).sort((a, b) => b.rel - a.rel)[0];
      const stats = new Set(ch.map(x => x.st.label));
      const better = (top.v.after - top.v.before) * (top.st.dir || 1) > 0;
      rows.push({ label: name, sub: top.st.label + (stats.size > 1 ? ', plus ' + (stats.size - 1) + ' other stat' + (stats.size > 2 ? 's' : '') : '') + (ch.length > 1 ? ' across rarities' : ''), tag: top.rar, tagColor: RC[top.rar] || '#9aa3c7', value: num(top.v.before) + ' → ' + num(top.v.after), dir: better ? 1 : -1 });
    }
    const game = (e.game || []).filter(g => g.before != null && g.after != null && g.before !== g.after).map(g => ({ label: g.what || g.row, sub: g.scope || '', value: num(g.before) + ' → ' + num(g.after) }));
    const list = rows.length ? rows : game;
    openShare({ title: 'Share this update', choices: [{ key: 'u', group: 'Updates', label: (e.kind === 'update' ? 'Update ' : 'Hotfix ') + 'v' + (e.version || '?'), hint: 'Every number that changed, biggest first', build: () => ({ kind: 'list', file: 'update-' + (e.version || 'x'), kicker: (e.kind === 'update' ? 'Update' : 'Hotfix') + ' · ' + fmtDate(e.date), title: 'v' + (e.version || '?') + ' ' + (e.kind === 'update' ? 'update' : 'hotfix'), subtitle: 'Straight from the game files, down to the numbers.', stats: [{ v: rows.length || c.weapons || 0, k: 'weapons changed' }, { v: c.loot || 0, k: 'loot weights' }, { v: c.storm || 0, k: 'storm values' }, { v: c.sprites || 0, k: 'sprite values' }, e.cosmetics?.count ? { v: e.cosmetics.count, k: 'cosmetics added' } : null].filter(s => s && (s.v || !e.cosmetics?.count)),
      sections: [list.length ? { type: 'rows', title: rows.length ? 'Weapons changed' : 'Changes', count: list.length, cols: 2, rows: list, more: 0 } : null,
        e.cosmetics?.items?.length ? { title: 'Added to the game files', count: e.cosmetics.count, items: e.cosmetics.items.map(i => ({ name: i.name, img: i.image, rc: RCOL[i.rarity] || '#9aa3b2' })), more: Math.max(0, e.cosmetics.count - e.cosmetics.items.length) } : null].filter(Boolean), empty: 'No changes in this entry.' }) }] });
  });
  draw();
  return () => { seenObs?.disconnect(); spyObs?.disconnect(); };
}
