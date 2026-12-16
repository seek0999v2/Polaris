// "What your locker cost": the Epic purchase record, priced. V-Bucks are exact (Epic records them); real-money buys are
// priced at today's Epic Games Store price for the account's country, since Epic keeps no money amounts (src/main/epic.cjs).
// Shown on the Cosmetics page as a section that opens up, in the same look as the rest of the page.
import { esc } from '../app.js';
import { rarityBg, vb } from './ui.js';
import { showCosmetic } from './detail.js';

const plural = (n, w) => `${Number(n).toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const money = (n, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n); } catch { return '$' + Math.round(n).toLocaleString(); } };
const SEG = [['vb', 'Bought with V-Bucks', 'vbucks', '#4f8dfd'], ['rm', 'Real-money bundles', 'money', '#22c49a'], ['free', 'Free from the shop', 'free', '#9a7cf0'], ['gift', 'Gifts', 'gifts', '#ffb03a'], ['other', 'Passes, quests and events', 'other', '#46507a']];

// v: value.json; byId: cosmetic lookup (lowercase ids); open: start unfolded
export function lockerValueHtml(v, byId) {
  const lead = (ids) => { const cs = (ids || []).map((id) => byId.get(String(id).toLowerCase())).filter(Boolean); return cs.find((c) => c.type?.value === 'outfit') || cs[0] || null; };
  const cur = v.money.currency;
  const since = v.since ? new Date(v.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : null;
  const o = v.origin, segs = SEG.filter((s) => o[s[2]] > 0);
  const big = (v.biggest || []).map((b) => ({ b, c: lead(b.ids) })).filter((x) => x.c).slice(0, 10);
  const rows = [...v.money.packs, ...v.money.bundles, ...v.money.unpriced];
  const top = big[0];
  const when = (d) => d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  const perItem = v.vbucks.purchases ? Math.round(v.vbucks.spent / Math.max(1, o.vbucks)) : 0;
  return `
    <button class="vx-head" aria-expanded="false">
      <span class="vx-k">Your locker's value</span>
      <span class="vx-figs">
        <span class="vx-fig main"><b>${vb()}<i data-n="${v.vbucks.spent}">${v.vbucks.spent.toLocaleString()}</i></b><small>V-Bucks spent${since ? ` since ${esc(since)}` : ''}</small></span>
        ${v.money.total ? `<span class="vx-fig"><b>${esc(money(v.money.total, cur))}</b><small>in real money</small></span>` : ''}
        <span class="vx-fig"><b>${o.total.toLocaleString()}</b><small>cosmetics</small></span>
        ${perItem ? `<span class="vx-fig"><b>${vb()}${perItem.toLocaleString()}</b><small>average per bought item</small></span>` : ''}
      </span>
      <span class="vx-bar">${segs.map(([k, l, key, col]) => `<i style="flex-grow:${o[key]};--c:${col}" title="${esc(l)}: ${o[key].toLocaleString()}"></i>`).join('')}</span>
      <span class="vx-more">Details<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></span>
    </button>
    <div class="vx-fold"><div class="vx-in">
      <div class="vx-legend">${segs.map(([k, l, key, col]) => `<span><i style="--c:${col}"></i>${esc(l)}<b>${o[key].toLocaleString()}</b><em>${Math.round(o[key] / o.total * 100)}%</em></span>`).join('')}</div>
      ${big.length ? `<h3 class="vx-h">Biggest V-Bucks buys</h3>
      <div class="vx-big">${big.map(({ b, c }, i) => `<button class="vx-tile" data-c="${esc(c.id)}" style="--bg:${rarityBg(c)};--j:${i}"><span class="vx-img"><img loading="lazy" src="${esc(c.images?.icon || c.images?.smallIcon || '')}" alt=""></span><b>${esc(c.name)}${b.ids.length > 1 ? ` <em>+${b.ids.length - 1}</em>` : ''}</b><span>${vb()}${b.paid.toLocaleString()}${b.date ? ` · ${new Date(b.date).getFullYear()}` : ''}</span></button>`).join('')}</div>` : ''}
      ${rows.length ? `<h3 class="vx-h">Bought with real money<span>${v.money.total ? esc(money(v.money.total, cur)) : ''}</span></h3>
      <div class="vx-rows">${rows.map((b) => { const c = lead(b.ids); return `<div class="vx-row" ${c ? `data-c="${esc(c.id)}"` : ''}><span class="vx-art" ${c ? `style="--bg:${rarityBg(c)}"` : ''}>${c ? `<img loading="lazy" src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt="">` : vb()}</span><span class="vx-row-t"><b>${esc(b.ids.length ? (b.title || c?.name || 'Bundle') : `${b.vb.toLocaleString()} V-Bucks`)}</b><small>${esc(b.ids.length ? [plural(b.ids.length, 'item'), b.price == null ? 'no longer sold, no price on record' : 'last bought ' + when(b.last)].join(' · ') : 'last bought ' + when(b.last))}</small></span><span class="vx-x">${b.count > 1 ? '×' + b.count : ''}</span><span class="vx-p">${b.price != null ? esc(money(b.price * b.count, b.currency || cur)) : '—'}</span></div>`; }).join('')}</div>` : ''}
      <p class="vx-note">V-Bucks from Epic's purchase record, refunds left out${v.vbucks.free ? `, plus ${plural(v.vbucks.free, 'free shop item')}` : ''}. Real-money buys are priced at today's Epic Games Store price, so older ones may have cost a little different. Read-only, worked out on this PC.</p>
    </div></div>`;
}

export function mountLockerValue(el, v, byId) {
  el.innerHTML = lockerValueHtml(v, byId);
  const head = el.querySelector('.vx-head');
  head.onclick = () => { const open = !el.classList.contains('open'); el.classList.toggle('open', open); head.setAttribute('aria-expanded', open); window.fc.store.set('valueOpen', open); };
  window.fc.store.get('valueOpen', false).then((o) => { if (o) { el.classList.add('open'); head.setAttribute('aria-expanded', 'true'); } });
  el.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { const c = byId.get(b.dataset.c.toLowerCase()); if (c) showCosmetic(c); });
}
