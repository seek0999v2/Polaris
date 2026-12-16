// "What's new in vX": what a Fortnite version changed, in one section at the top of Updates. Every number comes from the
// Updates data (the game files diffed build against build) and the sprite data; a row only shows when it has something.
import { esc } from '../app.js';

const fmt = (n) => Math.round(n || 0).toLocaleString();
const val = (v, unit = '', scale = 1) => v == null ? '—' : typeof v === 'number' ? `${Math.round(v * scale * 100) / 100}${unit}` : String(v);
const RT = { 'Icon Series': '#18b5c4', 'Marvel Series': '#c4302e', 'DC Series': '#3765d4', 'Star Wars Series': '#20305b', 'Gaming Legends Series': '#4a3fae', legendary: '#e8832f', epic: '#a04be6', rare: '#2f8fe8', uncommon: '#4fa83d', common: '#7d8896' };
const tint = (r) => RT[r] || RT[String(r || '').toLowerCase()] || '#5a6aa8';
const ORDER = ['Outfit', 'Back Bling', 'Pickaxe', 'Glider', 'Emote', 'Wrap', 'Contrail'];

// Everything a version changed, from the Updates entries that share its version number.
// biggest: the Updates page's weapon-change picker; spriteData: sprites.json; recap: { version, newSprites } from the app.
export function recapFor(version, entries, { biggest, spriteData, recap }) {
  const mine = entries.filter((e) => e.version === version);
  if (!mine.length) return null;
  const upd = mine.find((e) => e.kind === 'update' && e.cosmetics) || mine.find((e) => e.kind === 'update') || null;
  const sum = (k) => mine.reduce((t, e) => t + (e.counts?.[k] || 0), 0);
  const changes = biggest({ weapons: mine.flatMap((e) => e.weapons || []) }, 3);
  const cos = upd?.cosmetics?.items || [];
  const sprites = (recap?.version === version ? recap.newSprites || [] : []).map((id) => spriteData?.sprites?.find((s) => s.id === id)).filter(Boolean);
  return {
    version, date: upd?.date || mine[mine.length - 1].date, hotfixes: mine.filter((e) => e.kind === 'hotfix').length,
    cosmetics: { count: upd?.cosmetics?.count || 0, byType: upd?.cosmetics?.byType || {}, items: [...cos].sort((a, b) => (ORDER.indexOf(a.type) + 1 || 9) - (ORDER.indexOf(b.type) + 1 || 9)).filter((c) => c.image) },
    weapons: { changed: sum('weapons'), top: [...changes.buffs, ...changes.nerfs].sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel)).slice(0, 3), added: upd?.newWeapons || [] },
    tuned: sum('loot') + sum('storm') + sum('game') + sum('sprites'),
    sprites, map: upd?.map && (upd.map.added?.length || upd.map.removed?.length) ? upd.map : null,
  };
}

export function recapHtml(r, { spriteImg, weaponImg }) {
  const day = new Date(r.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const stats = [[r.cosmetics.count, 'new cosmetics'], [r.sprites.length, r.sprites.length === 1 ? 'new sprite' : 'new sprites'], [r.weapons.changed, 'weapons changed'], [r.weapons.added.length, 'new weapons'], [r.tuned, 'numbers tuned']].filter((x) => x[0]);
  const types = Object.entries(r.cosmetics.byType).slice(0, 4).map(([t, n]) => `${n} ${t.toLowerCase()}${n === 1 || /s$/.test(t) ? '' : 's'}`).join(', ');
  const shown = r.cosmetics.items.slice(0, 12), more = r.cosmetics.count - shown.length;
  return `<section class="nw" id="uv-new">
    <div class="nw-top">
      <div class="nw-title"><span class="nw-k">What's new</span><b>v${esc(r.version)}</b><span class="nw-d">Out ${esc(day)}${r.hotfixes ? ` · ${r.hotfixes} hotfix${r.hotfixes === 1 ? '' : 'es'} since` : ''}</span></div>
      <div class="nw-stats">${stats.map(([n, l]) => `<div><b>${fmt(n)}</b><span>${esc(l)}</span></div>`).join('')}</div>
    </div>
    ${r.sprites.length ? `<div class="nw-row"><span class="nw-l">New sprites</span><div class="nw-sprites">${r.sprites.map((sp) => `<span class="nw-sp">${spriteImg(sp)}<b>${esc(sp.name.replace(/ Sprite$/, ''))}</b></span>`).join('')}</div></div>` : ''}
    ${shown.length ? `<div class="nw-row"><span class="nw-l">New cosmetics<small>${esc(types)}</small></span><div class="nw-cos">${shown.map((c) => `<span class="nw-c" style="--t:${tint(c.rarity)}" title="${esc(c.name)} · ${esc(c.type)}"><img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy"></span>`).join('')}${more > 0 ? `<span class="nw-c nw-more">+${more}</span>` : ''}</div></div>` : ''}
    ${r.weapons.top.length ? `<div class="nw-row"><span class="nw-l">Biggest changes</span><div class="nw-moves">${r.weapons.top.map((x) => { const pct = Math.round(x.rel * 100), times = Math.abs(x.after / (x.before || 1)); return `<div class="nw-mv ${x.good ? 'buff' : 'nerf'}">${weaponImg(x.name)}<span><b>${esc(x.name)}</b><small>${x.good ? 'Buff' : 'Nerf'} · ${esc(x.stat)}</small></span><span class="nw-v"><s>${esc(val(x.before, x.unit, x.scale))}</s> ${esc(val(x.after, x.unit, x.scale))}<em>${x.before && times >= 2 ? `${Math.round(times * 10) / 10}×` : `${pct > 0 ? '+' : ''}${pct}%`}</em></span></div>`; }).join('')}</div></div>` : ''}
    ${r.map ? `<div class="nw-row"><span class="nw-l">On the island</span><p class="nw-p">${r.map.added.length ? `New: ${r.map.added.slice(0, 6).map((a) => esc(a.label || a.name || a)).join(', ')}.` : ''} ${r.map.removed.length ? `Gone: ${r.map.removed.slice(0, 6).map((a) => esc(a.label || a.name || a)).join(', ')}.` : ''}</p></div>` : ''}
  </section>`;
}
