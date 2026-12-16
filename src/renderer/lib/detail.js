import { openModal, closeModal, esc, toast } from '../app.js';
import { rarityPill, fmtDate, fmtShopDate, daysAgo, vbucks, rarityBg } from './ui.js';
import { wishlist } from './wishlist.js';
import { lockerIds, ownsId } from './locker.js';
import { loadCosmetics } from './api.js';
import { daysSinceSeen, historyStats } from './shop.js';

// Item view: big render left, dark info panel right.
export async function showCosmetic(item, shopEntry = null) {
  let full = item, all = null;
  try {
    all = await Promise.race([loadCosmetics(), new Promise(r => setTimeout(() => r(null), 1500))]);
    if (all) full = all.find(c => c.id === item.id) || item;
  } catch { /* offline */ }
  // the rest of its set, outfits first: the easiest way to find what goes with it
  const ORDER = ['outfit', 'backpack', 'pickaxe', 'glider', 'emote', 'wrap', 'contrail', 'loadingscreen'];
  const rank = (c) => { const i = ORDER.indexOf(c.type?.value); return i < 0 ? 99 : i; };
  const setMates = full.set?.value && all ? all.filter(c => c.set?.value === full.set.value && c.id !== full.id).sort((a, b) => rank(a) - rank(b)).slice(0, 16) : [];
  const [wished, locker] = await Promise.all([wishlist.has(full.id), lockerIds()]);
  const owned = ownsId(locker, full.id);
  const hist = full.shopHistory || [];
  const last = daysSinceSeen(hist);
  const img = full.images?.featured || full.images?.icon || full.images?.smallIcon || '';
  const intro = full.introduction?.text?.replace(/^Introduced in /, '').replace(/\.$/, '');
  const rows = [
    ['Source:', hist.length ? 'Shop' : (full.gameplayTags ? 'Other' : '—')],
    intro ? ['Introduced in:', intro] : null,
    full.added ? ['Release date:', `${fmtDate(full.added)} (${daysAgo(full.added)})`] : null,
    // with a shop history, its card says when and how often; without one, say so here
    hist.length ? null : ['Last seen:', 'Never in the shop'],
    full.set?.value ? ['Set:', full.set.value] : null,
  ].filter(Boolean);
  const title = (t) => (t || '').toLowerCase().replace(/(^|\s)\w/g, c => c.toUpperCase());
  const vlist = (full.variants || []).filter(v => v.options?.length);
  const stylesHtml = (chs, state, live) => chs.length ? `<div class="styles${live ? ' live' : ''}">${chs.map(ch => `<div class="styles-ch" data-ch="${esc(ch.tag)}">${esc(title(ch.name))}${state ? ` <b>${esc(title(ch.options.find(o => o.tag === state[ch.tag])?.name || ''))}</b>` : ` · ${ch.options.length}`}</div><div class="style-variants">${ch.options.map(o => `<figure title="${esc(o.name)}" data-ch="${esc(ch.tag)}" data-opt="${esc(o.tag)}" class="${state && state[ch.tag] === o.tag ? 'on' : ''}">${o.image ? `<img src="${esc(o.image)}" alt="" loading="lazy">` : `<span class="style-blank">${esc((o.name || '?').slice(0, 2))}</span>`}<figcaption>${esc(title(o.name))}</figcaption></figure>`).join('')}</div>`).join('')}</div>` : '';
  const apiChannels = vlist.map(v => ({ tag: v.channel, name: v.type || v.channel, options: v.options.map(o => ({ tag: o.tag, name: o.name, image: o.image })) }));
  const card = openModal(`
    <div class="modal-l" style="background:${(shopEntry && entryBg(shopEntry)) || rarityBg(full)}">${img ? `<img src="${esc(img)}" alt="">` : '<div class="no-img"><svg viewBox="0 0 24 24"><path d="M12 1.5 14.2 9.8 22.5 12l-8.3 2.2L12 22.5 9.8 14.2 1.5 12l8.3-2.2z"/></svg>No picture yet</div>'}</div>
    <div class="modal-r"><div class="fn-detail"><div>
      <div class="fn-detail-name">${esc(full.name)}</div>
      <div class="fn-detail-type">${rarityPill(full)} ${esc(full.type?.displayValue || '')}${owned ? '<span class="d-owned">✓ In your locker</span>' : ''}</div>
      ${shopEntry ? `<div class="fn-item-price">${vbucks(shopEntry.finalPrice)}</div>` : ''}
      ${shopEntry?.outDate ? `<div><div class="fn-shop-text">Leaves the shop ${fmtShopDate(shopEntry.outDate)}</div></div>` : ''}
      <div class="actions"><button class="button" id="d-wl">${wished ? '★ On your wishlist' : '☆ Add to wishlist'}</button><button class="button-grey" id="d-ask" title="Ask the assistant about this item">Ask about this</button></div>
      ${full.description ? `<div class="fn-detail-desc grey">${esc(full.description)}</div>` : ''}
      <div id="d-styles">${stylesHtml(apiChannels, null, false)}</div>
      <div class="fn-detail-details"><table class="fn-detail-table">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table></div>
      ${hist.length ? historyCard(hist, full.name) : ''}
      ${setMates.length ? `<div class="set-strip"><div class="set-strip-h">More from the ${esc(full.set.value)} set</div><div class="set-strip-row">${setMates.map(c => `<button class="set-mate${ownsId(locker, c.id) ? ' have' : ''}" data-mate="${esc(c.id)}" title="${esc(c.name)} · ${esc(c.type?.displayValue || '')}" style="background:${rarityBg(c)}"><img src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt="" loading="lazy"></button>`).join('')}</div></div>` : ''}
      ${hist.length ? `<details class="hist"><summary>Every day in the shop (${hist.length})</summary><div class="history">${[...hist].reverse().slice(0, 200).map(h => `<span>${fmtShopDate(h)}</span>`).join('')}</div></details>` : ''}
      <div class="id-line">ID: ${esc(full.id)}</div>
    </div></div></div>`);
  card.querySelectorAll('[data-mate]').forEach((b) => { b.onclick = () => { const c = all.find(x => x.id === b.dataset.mate); if (c) showCosmetic(c); }; });
  card.querySelector('#d-ask').onclick = async () => {
    const { openAssistant } = await import('./assistant.js');
    closeModal();
    openAssistant(`Tell me about ${full.name}${full.type?.displayValue ? ` (${full.type.displayValue})` : ''}: when it came out and how often it’s been in the shop.`);
  };
  card.querySelector('#d-wl').onclick = async (e) => {
    const added = await wishlist.toggle(full);
    e.target.textContent = added ? '★ On your wishlist' : '☆ Add to wishlist';
    toast(added ? `Added ${full.name} to wishlist` : `Removed ${full.name} from wishlist`);
    document.querySelectorAll(`[data-wl="${CSS.escape(full.id)}"]`).forEach(b => b.classList.toggle('on', added));
  };
}


// an offer's own colours from the shop (Epic's tile colours), behind its picture
function entryBg(e) {
  const c = e?.colors || {}, h = (v) => (/^[0-9a-f]{6}/i.test(String(v || '')) ? '#' + String(v).slice(0, 6) : null);
  const a = h(c.color1), b = h(c.color2), d = h(c.color3);
  return a && d ? `radial-gradient(120% 95% at 50% 30%, ${a} 0%, ${b && b !== '#000000' ? b : d} 62%, ${d} 100%)` : '';
}

// An item's shop history at a glance: how many visits, when it first sold, how long it usually stays away, and every
// visit as a mark on a timeline from its first day to today. Days in a row count as one visit (lib/shop.js historyStats).
export function historyCard(history, name = '') {
  const s = historyStats(history); if (!s) return '';
  const t = (d) => Date.parse(d + 'T00:00:00Z'), t0 = t(s.first), t1 = Date.now(), span = Math.max(1, t1 - t0);
  const pos = (d) => ((t(d) - t0) / span) * 100;
  const date = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const days = (n) => (n == null ? '–' : n >= 730 ? `${(n / 365).toFixed(1).replace(/\.0$/, '')} years` : n === 1 ? '1 day' : `${n} days`);
  const years = []; for (let y = new Date(t0).getUTCFullYear() + 1; Date.UTC(y, 0, 1) < t1; y++) years.push(y);
  const stat = (k, v, sub = '') => `<div class="hc-s"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  return `<div class="hc" aria-label="${esc(name)} in the shop">
    <div class="hc-h">Shop history</div>
    <div class="hc-stats">
      ${stat('Visits', s.visits.toLocaleString(), `${s.days.toLocaleString()} day${s.days === 1 ? '' : 's'} in all`)}
      ${stat('First sold', date(s.first))}
      ${stat(s.inToday ? 'Before today' : 'Last sold', s.lastBefore ? days(s.sinceLast) + ' ago' : s.inToday ? 'First visit' : date(s.last), s.lastBefore ? date(s.lastBefore) : '')}
      ${stat('Usually away', s.typicalGap != null ? days(s.typicalGap) : '–', s.longestGap ? 'longest ' + days(s.longestGap) : '')}
    </div>
    <div class="hc-line" role="img" aria-label="${s.visits} visits since ${esc(date(s.first))}">
      <i class="hc-track"></i>${years.map(y => `<span class="hc-y" style="left:${((Date.UTC(y, 0, 1) - t0) / span) * 100}%">${y}</span>`).join('')}
      ${s.visitList.map(v => `<i class="hc-v" style="left:${pos(v.start)}%;width:max(4px, ${Math.max(0, pos(v.end) - pos(v.start))}%)" title="${esc(v.start === v.end ? date(v.start) : date(v.start) + ' – ' + date(v.end))}"></i>`).join('')}
      <i class="hc-now" title="Today"></i>
    </div>
  </div>`;
}
