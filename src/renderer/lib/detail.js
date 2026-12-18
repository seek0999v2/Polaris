import { openModal, closeModal, esc, toast } from '../app.js';
import { fmtDate, fmtShopDate, daysAgo, vbucks, rarityBg, rarityStops } from './ui.js';
import { wishlist } from './wishlist.js';
import { lockerIds, ownsId } from './locker.js';
import { loadCosmetics, api, shopNow } from './api.js';
import { daysSinceSeen, historyStats, entryName, allItems } from './shop.js';
import { fxStage, lookOf, colorsOf } from './tilefx.js';

// Where an item comes from and what it does, from its gameplay tags (Epic's own flags)
const SOURCE = { ItemShop: 'Item Shop', SeasonShop: 'Season Shop', DefaultItem: 'Default item', Starter: 'Starter pack', 'BattlePass.Paid': 'Battle Pass', 'BattlePass.Free': 'Battle Pass (free)', BattlePass: 'Battle Pass', Promo: 'Promotion', Platform: 'Platform exclusive', Event: 'Event', Quest: 'Quest reward', Starter: 'Starter pack', Crew: 'Fortnite Crew', Lego: 'LEGO', Festival: 'Festival', RocketPass: 'Rocket Pass', Twitch: 'Twitch drop', Bundle: 'Bundle' };
const FLAG = { Reactive: 'Reactive', 'Reactive.WeaponFire': 'Reacts to firing', 'Reactive.Elim': 'Reacts to eliminations', 'Emote.Traversal': 'Traversal (move while emoting)', Traversal: 'Traversal (move while emoting)', Synced: 'Synced with friends', BuiltInEmote: 'Built-in emote', HasUpgradeQuests: 'Upgrade quests', Animated: 'Animated', Enlightened: 'Enlightened style', Transformation: 'Transforms', AdjustableHeight: 'Adjustable height' };
// "Season12.BattlePass.Paid" -> Battle Pass, "Season1.SeasonShop" -> Season Shop, "Platform.Samsung" -> Samsung exclusive
function sourceOf(t) {
  const r = t.replace(/^Season\d+\./, '');
  if (/^BattlePass\.Free/i.test(r)) return 'Battle Pass (free)';
  if (/^BattlePass/i.test(r)) return 'Battle Pass';
  let m;
  if ((m = /^Platform\.(.+)$/i.exec(r))) return `${words(m[1])} exclusive`;
  if ((m = /^Promo\.(.+)$/i.exec(r))) return `Promotion (${words(m[1])})`;
  return SOURCE[r] || SOURCE[r.split('.')[0]] || words(r);
}
const words = (k) => String(k).split('.').pop().replace(/([a-z])([A-Z])/g, '$1 $2');
function tagInfo(tags = []) {
  const src = [], flags = [], kind = [];
  for (const t of tags) {
    let m;
    if ((m = /^Cosmetics\.Source\.(.+)$/.exec(t))) src.push(sourceOf(m[1]));
    else if ((m = /^Cosmetics\.UserFacingFlags\.(.+)$/.exec(t)) && !/^HasVariants/.test(m[1])) flags.push(FLAG[m[1]] || words(m[1]));
    else if ((m = /^Cosmetics\.EmoteType\.(.+)$/.exec(t))) kind.push(words(m[1]));
  }
  return { source: [...new Set(src)], flags: [...new Set(flags)], kind: [...new Set(kind)] };
}
// "Rare", "Marvel Series", "Icon Series": the rarity in words, as Fortnite writes it
const rarityWord = (it) => { const v = it.series?.value || it.rarity?.displayValue || ''; return v.toLowerCase().replace(/(^|\s)\w/g, (c) => c.toUpperCase()); };
export const itemLink = (id) => `https://polaris.fm/i/${encodeURIComponent(String(id).toLowerCase())}`;
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const left = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h >= 48 ? `${Math.floor(h / 24)} days` : `${h}h ${String(m).padStart(2, '0')}m ${String(x).padStart(2, '0')}s`; };

// Item view: the item on a live stage in its rarity's or series' look (the same engine as the Shop's tiles), and
// beside it everything worth knowing: where it is right now (in the shop, for how long, at what price, in which bundles,
// or when it was last there), whether you own it and since when, what it does, where it came from, its styles, its
// shop history and the rest of its set.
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
  const [wished, locker, myLocker, shop, fxOn] = await Promise.all([
    wishlist.has(full.id), lockerIds(),
    window.fc.epic?.locker ? window.fc.epic.locker().catch(() => null) : null,
    Promise.race([shopNow().catch(() => null), new Promise(r => setTimeout(() => r(null), 1200))]),
    window.fc.store?.get ? window.fc.store.get('shopFx', true) : true,
  ]);
  const owned = ownsId(locker, full.id);
  const meta = myLocker?.meta?.[String(full.id).toLowerCase()] || null; // [got ms, favourite, gift, opened, archived]
  const hist = full.shopHistory || [];
  const stats = historyStats(hist);
  const img = full.images?.featured || full.images?.icon || full.images?.smallIcon || '';
  const intro = full.introduction?.chapter ? `Chapter ${full.introduction.chapter}, Season ${full.introduction.season}` : full.introduction?.text?.replace(/^Introduced in /, '').replace(/\.$/, '');
  const tags = tagInfo(full.gameplayTags || []);
  const stops = rarityStops(full);
  const [fx, tier] = lookOf(full);

  // today's offers with this item: the cheapest one on its own (or the one you came from), the rest as bundles
  const offers = (shop?.data?.entries || []).filter(e => allItems(e).some(i => i.id === full.id));
  const solo = (shopEntry && offers.find(e => e.offerId === shopEntry.offerId)) || shopEntry || offers.filter(e => allItems(e).length === 1).sort((a, b) => a.finalPrice - b.finalPrice)[0] || null;
  const bundles = offers.filter(e => e !== solo && allItems(e).length > 1);
  const inShop = !!(solo || bundles.length);
  const leaves = [solo, ...bundles].map(e => e && Date.parse(e.outDate)).filter(Boolean).sort((a, b) => a - b)[0] || null;

  const status = (() => {
    if (inShop) {
      const p = solo ? `<div class="dx-price">${vbucks(solo.finalPrice)}${solo.regularPrice > solo.finalPrice ? `<s>${solo.regularPrice.toLocaleString()}</s><em>−${Math.round((1 - solo.finalPrice / solo.regularPrice) * 100)}%</em>` : ''}</div>` : '';
      const b = bundles.map(e => `<li>${solo ? 'Also in' : 'In'} <b>${esc(entryName(e))}</b> with ${plural(allItems(e).length - 1, 'other item')}, ${vbucks(e.finalPrice)}</li>`).join('');
      return `<section class="dx-status in"><div class="dx-st-h"><i class="dx-dot"></i>In the Item Shop now${leaves ? `<span>leaves in <b id="dx-left" data-at="${leaves}">${left(leaves - Date.now())}</b></span>` : ''}</div>${p}${b ? `<ul class="dx-bundles">${b}</ul>` : ''}</section>`;
    }
    if (stats) {
      const since = stats.sinceLast ?? daysSinceSeen(hist);
      return `<section class="dx-status out"><div class="dx-st-h">Not in the shop today</div><div class="dx-big">Last sold ${since != null ? (since === 1 ? 'yesterday' : `${plural(since, 'day')} ago`) : fmtShopDate(stats.last)}</div><div class="dx-sub">${esc(fmtShopDate(stats.last))} · ${plural(stats.visits, 'visit')} since ${esc(fmtShopDate(stats.first))}${stats.typicalGap != null ? ` · usually away about ${plural(stats.typicalGap, 'day')}` : ''}</div></section>`;
    }
    return `<section class="dx-status never"><div class="dx-st-h">Never sold in the Item Shop</div><div class="dx-big">${esc(tags.source.filter(x => x !== 'Item Shop').join(' · ') || 'Not a shop item')}</div></section>`;
  })();

  const mine = owned ? `<div class="dx-mine"><b>✓ In your locker</b>${meta?.[0] ? `<span>since ${esc(fmtDate(new Date(meta[0]).toISOString()))}</span>` : ''}${meta?.[1] ? '<span>★ favourite</span>' : ''}${meta?.[2] ? '<span>a gift</span>' : ''}</div>` : '';
  const chips = [...tags.kind.map(k => `${k} emote`), ...tags.flags].map(c => `<li>${esc(c)}</li>`).join('');
  const vlist = (full.variants || []).filter(v => v.options?.length);
  const facts = [
    ['Type', full.type?.displayValue],
    ['Rarity', rarityWord(full) || null],
    ['Set', full.set?.value],
    ['Introduced', intro],
    ['Added to the game', full.added ? `${fmtDate(full.added)} · ${daysAgo(full.added)}` : null],
    ['Comes from', tags.source.join(', ') || (hist.length ? 'Item Shop' : null)],
  ].filter(([, v]) => v);
  const title = (t) => (t || '').toLowerCase().replace(/(^|\s)\w/g, c => c.toUpperCase());
  const stylesHtml = (chs, state, live) => chs.length ? `<div class="styles${live ? ' live' : ''}">${chs.map(ch => `<div class="styles-ch" data-ch="${esc(ch.tag)}">${esc(title(ch.name))}${state ? ` <b>${esc(title(ch.options.find(o => o.tag === state[ch.tag])?.name || ''))}</b>` : ` · ${ch.options.length}`}</div><div class="style-variants">${ch.options.map(o => `<figure title="${esc(o.name)}" data-ch="${esc(ch.tag)}" data-opt="${esc(o.tag)}" class="${state && state[ch.tag] === o.tag ? 'on' : ''}">${o.image ? `<img src="${esc(o.image)}" alt="" loading="lazy">` : `<span class="style-blank">${esc((o.name || '?').slice(0, 2))}</span>`}<figcaption>${esc(title(o.name))}</figcaption></figure>`).join('')}</div>`).join('')}</div>` : '';
  const apiChannels = vlist.map(v => ({ tag: v.channel, name: v.type || v.channel, options: v.options.map(o => ({ tag: o.tag, name: o.name, image: o.image })) }));
  const bg = (shopEntry && entryBg(shopEntry)) || rarityBg(full);

  const card = openModal(`
    <div class="modal-l dx-stage" style="background:${bg};--ac:${esc(stops[0])}" data-fx="${fx}" data-tier="${tier}" data-c="${colorsOf(shopEntry, stops)}" data-cy=".46" data-boost="1.9">
      <i class="dx-rays" aria-hidden="true" style="--t:${tier}"></i>
      <i class="dx-spot" aria-hidden="true"></i>
      <i class="dx-floor" aria-hidden="true"></i>
      ${img ? `<img class="dx-art" src="${esc(img)}" alt="${esc(full.name)}">` : '<div class="no-img"><svg viewBox="0 0 24 24"><path d="M12 1.5 14.2 9.8 22.5 12l-8.3 2.2L12 22.5 9.8 14.2 1.5 12l8.3-2.2z"/></svg>No picture yet</div>'}
    </div>
    <div class="modal-r dx" style="--ac:${esc(stops[0])}"><div class="fn-detail"><div>
      <div class="dx-kind" style="--rc:${esc(stops[0])}">${esc([rarityWord(full), full.type?.displayValue].filter(Boolean).join(' '))}</div>
      <div class="dx-name">${esc(full.name)}</div>
      ${full.description ? `<p class="dx-desc">${esc(full.description)}</p>` : ''}
      ${mine}
      ${status}
      <div class="dx-actions"><button class="button" id="d-wl">${wished ? '★ On your wishlist' : '☆ Wishlist'}</button>
        <button class="dx-act" id="d-ask" title="Ask the assistant about this item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10H9l-5 4z"/></svg>Ask</button>
        <button class="dx-act" id="d-link" title="Copy a link to this item: polaris.fm/i/${esc(String(full.id).toLowerCase())}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>Copy link</button>
        ${full.showcaseVideo ? `<button class="dx-act" id="d-video" title="Opens the showcase video on YouTube in your browser"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>Showcase</button>` : ''}</div>
      ${chips ? `<ul class="dx-feats">${chips}</ul>` : ''}
      <dl class="dx-facts">${facts.map(([k, v], i) => `<div${facts.length % 2 && i === facts.length - 1 ? ' class="dx-wide"' : ''}><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}<div class="dx-id"><dt>ID</dt><dd><button id="d-id" title="Copy the ID">${esc(full.id)}</button></dd></div></dl>
      <div id="d-styles">${stylesHtml(apiChannels, null, false)}</div>
      ${hist.length ? historyCard(hist, full.name) : ''}
      ${setMates.length ? `<div class="set-strip"><div class="set-strip-h">More from the ${esc(full.set.value)} set</div><div class="set-strip-row">${setMates.map(c => `<button class="set-mate${ownsId(locker, c.id) ? ' have' : ''}" data-mate="${esc(c.id)}" title="${esc(c.name)} · ${esc(c.type?.displayValue || '')}" style="background:${rarityBg(c)}"><img src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt="" loading="lazy"></button>`).join('')}</div></div>` : ''}
      ${hist.length ? `<details class="hist"><summary>Every day in the shop (${hist.length})</summary><div class="history">${[...hist].reverse().slice(0, 200).map(h => `<span>${fmtShopDate(h)}</span>`).join('')}</div></details>` : ''}
    </div></div></div>`);
  // the live background: only when Shop backgrounds are on (Settings), like the Shop itself
  // on the website the address shows the item while it's open (copy it from there too); closing puts the page's own back
  if (window.__web && !/^#i\//.test(location.hash)) window.__hashBeforeItem = location.hash;
  if (window.__web) history.replaceState(null, '', `#i/${encodeURIComponent(String(full.id).toLowerCase())}`);
  const stage = card.querySelector('.dx-stage');
  if (fxOn !== false) requestAnimationFrame(() => { if (stage.isConnected) fxStage(stage); });
  const tick = card.querySelector('#dx-left');
  if (tick) { const iv = setInterval(() => { if (!tick.isConnected) { clearInterval(iv); return; } tick.textContent = left(+tick.dataset.at - Date.now()); }, 1000); }
  card.querySelectorAll('[data-mate]').forEach((b) => { b.onclick = () => { const c = all.find(x => x.id === b.dataset.mate); if (c) showCosmetic(c); }; });
  card.querySelector('#d-video')?.addEventListener('click', () => window.fc.open(`https://www.youtube.com/watch?v=${encodeURIComponent(full.showcaseVideo)}`));
  // every item has one link for good (polaris.fm/i/<id>): nothing is made per share, so everyone copies the same one
  card.querySelector('#d-link').onclick = async () => { const u = itemLink(full.id); try { await navigator.clipboard.writeText(u); toast('Link copied: ' + u.replace('https://', '')); } catch { toast(u); } };
  card.querySelector('#d-id').onclick = async () => { try { await navigator.clipboard.writeText(full.id); toast('ID copied'); } catch { /* no clipboard */ } };
  card.querySelector('#d-ask').onclick = async () => {
    const { openAssistant } = await import('./assistant.js');
    closeModal();
    openAssistant(`Tell me about ${full.name}${full.type?.displayValue ? ` (${full.type.displayValue})` : ''}: when it came out and how often it’s been in the shop.`);
  };
  card.querySelector('#d-wl').onclick = async (e) => {
    const added = await wishlist.toggle(full);
    e.target.textContent = added ? '★ On your wishlist' : '☆ Wishlist';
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
