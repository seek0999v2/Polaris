import { esc, setShare } from '../app.js';
import { openShare } from '../lib/share.js';

// Updates: every patch and hotfix, down to the numbers (data/updates/updates.json, built by tools/mapmine/build-updates.cjs
// from the hotfix payloads the game caches and the game files). One entry per client build or hotfix, newest first.
const RCOL = { Common: '#9aa3b2', Uncommon: '#5fd35f', Rare: '#4da3ff', Epic: '#c05cff', Legendary: '#ffb347', Mythic: '#ffd700', Exotic: '#3fe3c5', Infinite: '#dff7ff', All: '#9aa3b2' };
let cache = null;
async function loadData() { if (!cache) cache = await window.fc.updatesData(); return cache; }

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const n = (v, unit = '', scale = 1) => v == null ? '—' : typeof v === 'number' ? `${Math.round(v * scale * 100) / 100}${unit}` : esc(String(v));
const delta = (b, a, dir) => {
  if (typeof b !== 'number' || typeof a !== 'number' || dir === 0) return '';
  const up = a > b; const good = dir > 0 ? up : !up;
  return `<i class="d ${good ? 'buff' : 'nerf'}">${up ? '▲' : '▼'}</i>`;
};
const cell = (b, a, dir = 0, unit = '', scale = 1, fresh = false) => b == null
  ? `<span class="chg new"><b>${n(a, unit, scale)}</b><small>${fresh ? 'now' : 'set'}</small></span>`
  : `<span class="chg"><s>${n(b, unit, scale)}</s><span class="arr">→</span><b>${n(a, unit, scale)}</b>${delta(b, a, dir)}</span>`;

function summary(e) {
  if (e.kind === 'update') {
    const parts = [];
    if (e.counts?.weapons) parts.push(`${e.counts.weapons} weapon${e.counts.weapons > 1 ? 's' : ''} changed`);
    if (e.newWeapons?.length) parts.push(`${e.newWeapons.length} new weapon${e.newWeapons.length > 1 ? 's' : ''}`);
    if (e.counts?.loot) parts.push(`${e.counts.loot} loot weights`);
    if (e.cosmetics?.count) parts.push(`${e.cosmetics.count} cosmetics added to the files`);
    if (e.map) parts.push(e.map.added.length || e.map.removed.length || e.map.moved ? `island changed` : 'island unchanged');
    return parts.join(' · ') || (e.launch ? 'Season launch build' : 'Client update');
  }
  const c = e.counts || {}; const parts = [];
  if (c.weapons) parts.push(`${c.weapons} weapon${c.weapons > 1 ? 's' : ''}`);
  if (c.storm) parts.push('storm timings');
  if (c.loot) parts.push(`${c.loot} loot weights`);
  if (c.sprites) parts.push(`${c.sprites} Sprite values`);
  if (c.game) parts.push(`${c.game} game values`);
  return parts.join(' · ') || `${c.stats} values`;
}

function weaponsHtml(ws) {
  if (!ws?.length) return '';
  return `<section class="up-sec"><h2>Weapons <span class="count">${ws.length}</span></h2><div class="up-weapons">${ws.map(w => {
    const rs = w.rarities.length ? w.rarities : ['All'];
    return `<div class="up-weapon">
      <div class="up-weapon-h"><h3>${esc(w.name)}</h3>${w.scope ? `<small class="scope">${esc(w.scope)}</small>` : ''}<div class="up-rars">${rs.map(r => `<span class="rar" style="--c:${RCOL[r] || '#9aa3b2'}">${esc(r)}</span>`).join('')}</div></div>
      <table class="up-table"><thead><tr><th></th>${rs.map(r => `<th style="color:${RCOL[r] || 'inherit'}">${esc(r)}</th>`).join('')}</tr></thead><tbody>${w.stats.map(s => `<tr><td class="lbl">${esc(s.label)}</td>${rs.map(r => { const v = s.byRarity[r]; return `<td>${v ? cell(v.before, v.after, s.dir, s.unit, s.scale, v.fresh) : '<span class="dim">—</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table>
    </div>`;
  }).join('')}</div></section>`;
}

function stormHtml(rows) {
  if (!rows?.length) return '';
  const modes = [...new Set(rows.map(r => r.mode || 'Battle Royale'))];
  const block = (mode) => {
    const rs = rows.filter(r => (r.mode || 'Battle Royale') === mode);
    const whats = [...new Set(rs.map(r => r.what))];
    const phases = [...new Set(rs.map(r => r.phase).filter(p => p != null))].sort((a, b) => a - b);
    const byKey = new Map(rs.map(r => [`${r.what}|${r.phase}`, r]));
    const flat = rs.filter(r => r.phase == null);
    return `<h4>${esc(mode)}</h4>${phases.length ? `<div class="up-scroll"><table class="up-table storm"><thead><tr><th>Phase</th>${whats.map(w => `<th>${esc(w)}</th>`).join('')}</tr></thead><tbody>${phases.map(p => `<tr><td class="lbl">${p}</td>${whats.map(w => { const r = byKey.get(`${w}|${p}`); return `<td>${r ? cell(r.before, r.after, 0, /Time/.test(w) ? 's' : '', 1, r.fresh) : '<span class="dim">—</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : ''}${flat.length ? fold(flat, r => `<li><span class="nm">${esc(r.what)}</span>${cell(r.before, r.after, 0, '', 1, r.fresh)}</li>`) : ''}`;
  };
  return `<section class="up-sec"><h2>Storm <span class="count">${rows.length}</span></h2>${modes.map(block).join('')}</section>`;
}

function lootHtml(rows) {
  if (!rows?.length) return '';
  const groups = new Map();
  for (const r of rows) { const g = `${r.pool || 'Loot'} · ${r.source || ''}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  const line = (r) => {
    if (r.summary) return `<li><span class="rar-dot" style="--c:#9aa3b2"></span><span class="nm">${esc(r.item)}</span><span class="what">items not in the readable files</span></li>`;
    const removed = r.col === 'Weight' && typeof r.after === 'number' && r.after === 0 && (r.before == null || r.before > 0);
    const added = r.col === 'Weight' && typeof r.after === 'number' && r.after > 0 && typeof r.before === 'number' && r.before === 0;
    return `<li class="${removed ? 'out' : added ? 'in' : ''}"><span class="rar-dot" style="--c:${RCOL[r.rarity] || '#9aa3b2'}"></span><span class="nm">${esc(r.item || r.row)}${r.rarity ? ` <small>${esc(r.rarity)}</small>` : ''}</span><span class="what">${removed ? 'removed from the pool' : added ? 'added to the pool' : esc(r.col === 'Weight' ? 'weight' : r.col)}</span>${removed || added ? '' : cell(r.before, r.after, 0, '', 1, r.fresh)}</li>`;
  };
  return `<section class="up-sec"><h2>Loot pool <span class="count">${rows.length}</span></h2>${[...groups].map(([g, rs]) => `<h4>${esc(g)}</h4>${fold(rs, line, 'loot')}`).join('')}</section>`;
}

const LIMIT = 14;
const fold = (items, render, cls = '') => items.length <= LIMIT ? `<ul class="up-list ${cls}">${items.map(render).join('')}</ul>`
  : `<ul class="up-list ${cls}">${items.slice(0, LIMIT).map(render).join('')}</ul><ul class="up-list ${cls} more hidden">${items.slice(LIMIT).map(render).join('')}</ul><button class="button up-more" data-more>Show all ${items.length}</button>`;
const scopeTag = (r) => r.scope ? ` <small class="scope">${esc(r.scope)}</small>` : '';
const listHtml = (title, rows, label) => !rows?.length ? '' : `<section class="up-sec"><h2>${title} <span class="count">${rows.length}</span></h2>${fold(rows, r => `<li><span class="nm">${esc(label(r))}${r.col && !/^\d/.test(r.col) && r.col !== 'Weight' ? ` <small>${esc(r.col.replace(/^\w+\./, ''))}</small>` : ''}${r.time != null ? ` <small>at ${r.time}</small>` : ''}${scopeTag(r)}</span>${cell(r.before, r.after, 0, '', 1, r.fresh)}</li>`)}</section>`;

function mapHtml(m) {
  if (!m) return '';
  const changed = m.added.length || m.removed.length || m.moved;
  const rows = (list, verb) => list.map(x => `<li><span class="nm">${esc(x.cls.replace(/_C$/, '').replace(/^(BP|B|BGA)_/, '').replace(/_/g, ' '))}</span><span class="what">${verb} ${x.count}: ${esc(Object.entries(x.where).map(([p, c]) => `${c} at ${p}`).join(', '))}</span></li>`).join('');
  return `<section class="up-sec"><h2>Island</h2>${changed ? `<ul class="up-list">${rows(m.added, 'added')}${rows(m.removed, 'removed')}${m.moved ? `<li><span class="nm">Moved</span><span class="what">${m.moved} actors</span></li>` : ''}</ul>` : `<p class="up-note">No changes to the island in the readable game files (${m.total.toLocaleString()} actors, all where they were).</p>`}</section>`;
}

function cosmeticsHtml(c, launch) {
  if (!c?.count) return '';
  // Epic also drops content between client patches: show the day each batch entered the files
  const days = new Map();
  for (const i of c.items) { const d = fmtDate(i.added); if (!days.has(d)) days.set(d, []); days.get(d).push(i); }
  const fig = (i) => `<figure title="${esc(i.name)} · ${esc(i.rarity || '')}" style="--c:${RCOL[i.rarity] || '#9aa3b2'}">${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ''}<figcaption>${esc(i.name)}</figcaption></figure>`;
  return `<section class="up-sec"><h2>Added to the game files <span class="count">${c.count}</span></h2>
    <p class="up-note">Cosmetics first seen in the game files ${launch ? 'between this build and the next patch' : 'with this build'}, by the day they appeared. Being in the files says nothing about the Item Shop: some are out, some are not yet.</p>
    <div class="up-types">${Object.entries(c.byType).map(([t, k]) => `<span class="chip"><span class="n">${k}</span>${esc(t)}</span>`).join('')}</div>
    ${[...days].map(([d, items]) => `<h4>${esc(d)} <span class="count">${items.length}</span></h4><div class="up-cos">${items.map(fig).join('')}</div>`).join('')}
    ${c.count > c.items.length ? `<p class="up-note">Showing ${c.items.length} of ${c.count}; the Cosmetics page has them all (sort by newest).</p>` : ''}
  </section>`;
}

function entryHtml(e) {
  const head = `<div class="up-head">
      <div class="up-kind ${e.kind}">${e.kind === 'update' ? (e.launch ? 'Release' : 'Game update') : 'Hotfix'}</div>
      <div class="up-ver">v${esc(e.version || '?')}</div>
      <div class="up-meta">${fmtDate(e.date)} · ${fmtTime(e.date)}${e.cl ? ` · CL ${esc(e.cl)}` : ''}</div>
      <div class="up-sum">${esc(summary(e))}</div>
      ${e.kind === 'update' ? `<a class="button" href="https://www.fortnite.com/news" target="_blank" rel="noopener">Epic's patch notes ↗</a>` : ''}
    </div>`;
  const tables = (e.counts ? `${e.newWeapons?.length ? `<section class="up-sec"><h2>New weapons <span class="count">${e.newWeapons.length}</span></h2>${fold(e.newWeapons, w => `<li class="in"><span class="rar-dot" style="--c:${RCOL[w.rarity] || '#9aa3b2'}"></span><span class="nm">${esc(w.name)}${w.rarity ? ` <small>${esc(w.rarity)}</small>` : ''}</span><span class="what">added to the game files</span></li>`)}</section>` : ''}${e.goneWeapons?.length ? `<section class="up-sec"><h2>Removed weapons <span class="count">${e.goneWeapons.length}</span></h2>${fold(e.goneWeapons, w => `<li class="out"><span class="rar-dot" style="--c:${RCOL[w.rarity] || '#9aa3b2'}"></span><span class="nm">${esc(w.name)}</span><span class="what">gone from the game files</span></li>`)}</section>` : ''}` + weaponsHtml(e.weapons) + stormHtml(e.storm) + lootHtml(e.loot) + listHtml('Sprites', e.sprites, r => r.name) + listHtml('Game values', e.game, r => r.what) + (!e.counts.stats && !e.newWeapons?.length ? `<p class="up-note">Game tables unchanged (${e.tablesCompared} compared with the previous build).</p>` : '') : '<p class="up-note">No previous build to compare the game tables with.</p>');
  if (e.kind === 'update') return head + (e.launch ? '<p class="up-note">Recorded before Polaris could read game files: only the cosmetics of this build are listed.</p>' : tables + mapHtml(e.map)) + cosmeticsHtml(e.cosmetics, e.launch);
  return head + (e.first ? '<p class="up-note">First snapshot: everything the live hotfix changes compared with the game files of this build. From here on, each hotfix shows only what moved.</p>' : '')
    + weaponsHtml(e.weapons) + stormHtml(e.storm) + lootHtml(e.loot) + listHtml('Sprites', e.sprites, r => r.name) + listHtml('Game values', e.game, r => r.what);
}

export async function renderUpdates(root) {
  const data = await loadData();
  if (!data?.entries?.length) { root.innerHTML = '<div class="page-head"><h1>Updates</h1></div><p class="empty">No update data in this build.</p>'; return; }
  const entries = data.entries;
  let cur = 0;
  root.innerHTML = `
    <div class="page-head"><h1>Updates<div>Every patch and hotfix, down to the numbers, straight from the game files.</div></h1></div>
    <div class="up-wrap">
      <nav class="up-rail">${entries.map((e, i) => `<button class="up-item ${e.kind}" data-i="${i}"><span class="k">${e.kind === 'update' ? 'Update' : 'Hotfix'}</span><b>v${esc(e.version || '?')}</b><span class="d">${fmtDate(e.date)}</span><span class="s">${esc(summary(e))}</span></button>`).join('')}</nav>
      <article class="up-body" id="up-body"></article>
    </div>`;
  const body = root.querySelector('#up-body');
  const draw = () => {
    root.querySelectorAll('.up-item').forEach((b, i) => b.classList.toggle('active', i === cur));
    body.classList.remove('in'); void body.offsetWidth;
    body.innerHTML = entryHtml(entries[cur]); body.classList.add('in');
    body.querySelectorAll('[data-more]').forEach(b => { b.onclick = () => { b.previousElementSibling.classList.remove('hidden'); b.remove(); }; });
  };
  root.querySelectorAll('.up-item').forEach(b => { b.onclick = () => { cur = +b.dataset.i; draw(); }; });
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
      const dmg = ch.filter(c => /^damage$/i.test(c.st.label)); const top = (dmg.length ? dmg : ch).sort((a, b) => b.rel - a.rel)[0];
      const stats = new Set(ch.map(c => c.st.label));
      const better = (top.v.after - top.v.before) * (top.st.dir || 1) > 0;
      rows.push({ label: name, sub: top.st.label + (stats.size > 1 ? ', plus ' + (stats.size - 1) + ' other stat' + (stats.size > 2 ? 's' : '') : '') + (ch.length > 1 ? ' across rarities' : ''), tag: top.rar, tagColor: RC[top.rar] || '#9aa3c7', value: num(top.v.before) + ' → ' + num(top.v.after), dir: better ? 1 : -1 });
    }
    const game = (e.game || []).filter(g => g.before != null && g.after != null && g.before !== g.after).map(g => ({ label: g.what || g.row, sub: g.scope || '', value: num(g.before) + ' → ' + num(g.after) }));
    const list = rows.length ? rows : game;
    const MAXR = Infinity; // the share studio cuts the highlights version
    openShare({ title: 'Share this update', choices: [{ key: 'u', group: 'Updates', label: (e.kind === 'update' ? 'Update ' : 'Hotfix ') + 'v' + (e.version || '?'), hint: 'Every number that changed, biggest first', build: () => ({ kind: 'list', file: 'update-' + (e.version || 'x'), kicker: (e.kind === 'update' ? 'Update' : 'Hotfix') + ' · ' + fmtDate(e.date), title: 'v' + (e.version || '?') + ' ' + (e.kind === 'update' ? 'update' : 'hotfix'), subtitle: 'Straight from the game files, down to the numbers.', stats: [{ v: rows.length || c.weapons || 0, k: 'weapons changed' }, { v: c.loot || 0, k: 'loot weights' }, { v: c.storm || 0, k: 'storm values' }, { v: c.sprites || 0, k: 'sprite values' }, e.cosmetics?.count ? { v: e.cosmetics.count, k: 'cosmetics added' } : null].filter(s => s && (s.v || !e.cosmetics?.count)),
      sections: [list.length ? { type: 'rows', title: rows.length ? 'Weapons changed' : 'Changes', count: list.length, cols: 2, rows: list.slice(0, MAXR), more: Math.max(0, list.length - MAXR) } : null,
        e.cosmetics?.items?.length ? { title: 'Added to the game files', count: e.cosmetics.count, items: e.cosmetics.items.map(i => ({ name: i.name, img: i.image, rc: RCOL[i.rarity] || '#9aa3b2' })), more: Math.max(0, e.cosmetics.count - e.cosmetics.items.length) } : null].filter(Boolean), empty: 'No changes in this entry.' }) }] });
  });
  draw();
}
