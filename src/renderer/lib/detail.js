import { openModal, closeModal, esc, toast } from '../app.js';
import { rarityPill, fmtDate, fmtShopDate, daysAgo, vbucks } from './ui.js';
import { wishlist } from './wishlist.js';
import { lockerIds, ownsId } from './locker.js';
import { loadCosmetics } from './api.js';
import { daysSinceSeen } from './shop.js';

// Item view: big render left, dark info panel right.
export async function showCosmetic(item, shopEntry = null) {
  let full = item;
  try {
    const all = await Promise.race([loadCosmetics(), new Promise(r => setTimeout(() => r(null), 1500))]);
    if (all) full = all.find(c => c.id === item.id) || item;
  } catch { /* offline */ }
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
    ['Last seen:', !hist.length || last === null ? 'Never in the shop' : last === 0 ? 'In the shop today' : `${fmtShopDate(hist[hist.length - 1])} (${last} day${last === 1 ? '' : 's'} ago)`],
    ['Occurrences:', String(hist.length)],
    full.set?.value ? ['Set:', full.set.value] : null,
  ].filter(Boolean);
  const title = (t) => (t || '').toLowerCase().replace(/(^|\s)\w/g, c => c.toUpperCase());
  const vlist = (full.variants || []).filter(v => v.options?.length);
  const stylesHtml = (chs, state, live) => chs.length ? `<div class="styles${live ? ' live' : ''}">${chs.map(ch => `<div class="styles-ch" data-ch="${esc(ch.tag)}">${esc(title(ch.name))}${state ? ` <b>${esc(title(ch.options.find(o => o.tag === state[ch.tag])?.name || ''))}</b>` : ` · ${ch.options.length}`}</div><div class="style-variants">${ch.options.map(o => `<figure title="${esc(o.name)}" data-ch="${esc(ch.tag)}" data-opt="${esc(o.tag)}" class="${state && state[ch.tag] === o.tag ? 'on' : ''}">${o.image ? `<img src="${esc(o.image)}" alt="" loading="lazy">` : `<span class="style-blank">${esc((o.name || '?').slice(0, 2))}</span>`}<figcaption>${esc(title(o.name))}</figcaption></figure>`).join('')}</div>`).join('')}</div>` : '';
  const apiChannels = vlist.map(v => ({ tag: v.channel, name: v.type || v.channel, options: v.options.map(o => ({ tag: o.tag, name: o.name, image: o.image })) }));
  const card = openModal(`
    <div class="modal-l">${img ? `<img src="${esc(img)}" alt="">` : '<div class="no-img"><svg viewBox="0 0 24 24"><path d="M12 1.5 14.2 9.8 22.5 12l-8.3 2.2L12 22.5 9.8 14.2 1.5 12l8.3-2.2z"/></svg>No picture yet</div>'}</div>
    <div class="modal-r"><div class="fn-detail"><div>
      <div class="fn-detail-name">${esc(full.name)}</div>
      <div class="fn-detail-type">${rarityPill(full)} ${esc(full.type?.displayValue || '')}${owned ? '<span class="d-owned">✓ In your locker</span>' : ''}</div>
      ${shopEntry ? `<div class="fn-item-price">${vbucks(shopEntry.finalPrice)}</div>` : ''}
      ${shopEntry?.outDate ? `<div><div class="fn-shop-text">Leaves the shop ${fmtShopDate(shopEntry.outDate)}</div></div>` : ''}
      <div class="actions"><button class="button" id="d-wl">${wished ? '★ On your wishlist' : '☆ Add to wishlist'}</button><button class="button-grey" id="d-ask" title="Ask the assistant about this item">Ask about this</button></div>
      ${full.description ? `<div class="fn-detail-desc grey">${esc(full.description)}</div>` : ''}
      <div id="d-styles">${stylesHtml(apiChannels, null, false)}</div>
      <div class="fn-detail-details"><table class="fn-detail-table">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table></div>
      ${hist.length ? `<details class="hist"><summary>Shop history (${hist.length} days)</summary><div class="history">${[...hist].reverse().slice(0, 200).map(h => `<span>${fmtShopDate(h)}</span>`).join('')}</div></details>` : ''}
      <div class="id-line">ID: ${esc(full.id)}</div>
    </div></div></div>`);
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

