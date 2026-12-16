// Passes: every Battle Pass since Chapter 1 and every Music Pass, and the LEGO and OG passes the account had.
// The list shows each season by its key art; a pass opens over its own key art with a big preview of the selected
// reward on the left and the rewards as rarity cards on the right, eight to a page. Signed in, it shows how far you
// got, whether you bought it, what you claimed (this season, with dates), what you have, what you missed, and styles.
import { esc } from '../app.js';
import { fmtDate, rarityColors, rarityPill, rarityBg } from '../lib/ui.js';
import { loadCosmetics } from '../lib/api.js';
import { showCosmetic } from '../lib/detail.js';
import { FAMILY, FAMILY_ORDER, TIER_LABEL, buildCatalog, allPasses, passTitle, cover, styleCount } from '../lib/passes.js';

const PER_PAGE = 8;
let view = { family: 'battle', key: null, item: null, q: '' };
let offKeys = () => {}; // the open pass's arrow-key paging; only one at a time
let offSlash = () => {}; // the list's "/" shortcut; removed when the list or the page goes away

export async function renderPasses(root) {
  view.key = null; // each visit starts at the list; the pass type you picked stays
  offKeys();
  root.innerHTML = '<div class="page-head"><h1>Passes<div>Loading every pass…</div></h1></div>';
  const [cosmetics, epic, career, locker] = await Promise.all([
    loadCosmetics(),
    window.fc.epic.state().catch(() => null),
    window.fc.epic.career?.().catch(() => null) ?? null,
    window.fc.epic.locker().catch(() => null),
  ]);
  const signedIn = !!epic?.connected;
  const account = signedIn && career ? { career: career.seasons || [], passes: career.passes || null } : null;
  const owned = new Set((signedIn ? locker?.ids || [] : []).map((x) => String(x).toLowerCase()));
  const styles = (signedIn && locker?.styles) || {};
  const catalog = buildCatalog(cosmetics);
  const byId = new Map(cosmetics.map((c) => [c.id.toLowerCase(), c]));
  const passes = allPasses(catalog, account, byId);
  // anything claimed this season counts as yours, even a kind the locker list doesn't carry
  for (const x of account?.passes?.current || []) for (const o of x.claimed || []) for (const id of o.items) owned.add(id);
  const has = (c) => owned.has(c.id.toLowerCase());
  const got = (p) => p.items.filter((x) => has(x.c)).length;
  const art = (p, big) => (p.art ? (big ? p.art.hero : p.art.card) : '');

  // ---------- the list ----------
  function levelBadge(p) {
    if (!p.mine) return signedIn ? '<div class="pz-lv none"><span>Not played</span></div>' : '';
    return `<div class="pz-lv"><small>Level</small><b>${p.mine.level ?? '?'}</b>${p.mine.bought ? '<i>Bought</i>' : ''}</div>`;
  }
  function progress(p) {
    if (!p.items.length) return '<div class="pz-prog"><span>Reward list not public</span></div>';
    if (!signedIn) return `<div class="pz-prog"><span>${p.items.length} rewards</span></div>`;
    const n = got(p), left = p.items.length - n;
    return `<div class="pz-prog"><div class="pz-track"><i style="width:${Math.round(n / p.items.length * 100)}%"></i></div><span>${n}/${p.items.length}${left ? ` · ${left} ${p.current ? 'to go' : 'missed'}` : ' · all of them'}</span></div>`;
  }
  // a few of the season's outfits, so a season is recognisable at a glance
  const faces = (p, n = 3) => p.items.filter((x) => x.c.type?.value === 'outfit').sort((a, b) => (a.tier === 'paid' ? 0 : 1) - (b.tier === 'paid' ? 0 : 1)).slice(0, n)
    .map((x) => `<span style="background:${rarityBg(x.c)}"><img src="${esc(x.c.images?.smallIcon || x.c.images?.icon || '')}" alt="" loading="lazy"></span>`).join('');
  function artCard(p, hero = false) {
    const t = passTitle(p.family, p.n, catalog), img = art(p, hero), c = cover(p.items);
    return `<button class="pz-card${hero ? ' hero' : ''}${p.current ? ' now' : ''}" data-key="${esc(p.key)}">
      <div class="pz-art">${img ? `<img loading="lazy" src="${esc(img)}" alt="">` : c ? `<img class="pz-render" loading="lazy" src="${esc(c)}" alt="">` : `<span class="pz-fam">${esc(FAMILY[p.family].name)}</span>`}</div>
      <div class="pz-shade"></div>
      ${levelBadge(p)}
      ${p.items.length && !hero ? `<div class="pz-faces">${faces(p)}</div>` : ''}
      <div class="pz-text">${p.current ? '<em>Running now</em>' : ''}<b>${esc(t.title)}</b><span>${esc(t.sub)}</span>${progress(p)}</div>
    </button>`;
  }
  function list() {
    offKeys();
    const fams = FAMILY_ORDER.filter((f) => passes.some((p) => p.family === f));
    if (!fams.includes(view.family)) view.family = fams[0];
    const now = passes.filter((p) => p.current);
    const [lead, ...others] = now;
    root.innerHTML = `
      <div class="page-head"><h1>Passes<div>Every Battle Pass since Chapter 1 and every Music Pass${signedIn ? ', plus every LEGO and OG Pass on your account' : ''}.</div></h1></div>
      ${signedIn ? '' : '<div class="ps-signin"><div><b>See your own passes</b><span>Sign in with Epic to see the level you reached in every season, what you bought and claimed, what you missed and which styles you unlocked.</span></div><button class="button" id="ps-login">Sign in</button></div>'}
      ${lead ? `<div class="pz-now${others.length ? '' : ' solo'}">${artCard(lead, true)}${others.length ? `<div class="pz-side">${others.map((p) => artCard(p)).join('')}</div>` : ''}</div>` : ''}
      <div class="pz-bar">
        <div class="ps-chips">${fams.map((f) => `<button class="chip${f === view.family ? ' on' : ''}" data-fam="${f}">${esc(FAMILY[f].name)} <span class="n">${passes.filter((p) => p.family === f).length}</span></button>`).join('')}</div>
        <label class="sx-search pz-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="pz-q" placeholder="Which pass had… (try Peely)" value="${esc(view.q)}" autocomplete="off"><kbd>/</kbd></label>
      </div>
      <div class="pz-chapters" id="pz-chapters"></div>
      <div id="pz-body"></div>`;
    root.querySelector('#ps-login')?.addEventListener('click', () => document.querySelector('#acc-btn')?.click());
    root.querySelectorAll('[data-fam]').forEach((b) => { b.onclick = () => { view.family = b.dataset.fam; view.q = ''; list(); }; });
    const body = root.querySelector('#pz-body'), chapters = root.querySelector('#pz-chapters'), qEl = root.querySelector('#pz-q');
    const open = (key, item = null) => { view.key = key; view.item = item; detail(); document.getElementById('content')?.scrollTo(0, 0); };
    // one click handler for the whole page (this list is redrawn often)
    root.__pzOpen = open;
    if (!root.__pzClick) { root.__pzClick = true; root.addEventListener('click', (e) => { const b = e.target.closest('[data-key]'); if (b && !e.target.closest('.pv')) root.__pzOpen(b.dataset.key, b.dataset.item || null); }); }
    // the passes of this kind, Battle Passes grouped by chapter, newest first
    function grid() {
      const mine = passes.filter((p) => p.family === view.family);
      const groups = new Map();
      for (const p of mine) {
        const t = passTitle(p.family, p.n, catalog).title, m = /^Chapter (\d+)/.exec(t);
        // Chapter 2 Remix came out between Chapters 5 and 6: its own group, where it happened
        const g = p.family !== 'battle' ? '' : /remix/i.test(t) ? 'Chapter 2 Remix' : m ? `Chapter ${m[1]}` : 'Earlier';
        if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p);
      }
      let i = 0;
      body.innerHTML = [...groups].map(([g, ps]) => `<section class="pz-ch" ${g ? `id="ch-${esc(g.replace(/\s+/g, '-'))}"` : ''}>${g ? `<header><h2>${esc(g)}</h2><span>${ps.length} season${ps.length === 1 ? '' : 's'}${signedIn ? ` · you played ${ps.filter((p) => p.mine).length}` : ''}</span></header>` : ''}
        <div class="pz-grid">${ps.map((p) => artCard(p).replace('class="pz-card', `style="--i:${Math.min(i++, 16)}" class="pz-card`)).join('')}</div></section>`).join('');
      chapters.innerHTML = groups.size > 1 ? [...groups.keys()].map((g) => `<button data-ch="ch-${esc(g.replace(/\s+/g, '-'))}">${esc(g.replace('Chapter ', 'Ch. ').replace(' Remix', ' Remix'))}</button>`).join('') : '';
    }
    chapters.onclick = (e) => { const b = e.target.closest('[data-ch]'); const sec = b && root.querySelector('#' + b.dataset.ch); if (sec) document.getElementById('content').scrollTo({ top: sec.offsetTop - 70, behavior: 'smooth' }); };
    // every reward of every pass, searched by name: which pass had it, on which track
    function search(q) {
      const words = q.toLowerCase();
      const hits = [];
      for (const p of passes) for (const x of p.items) if (x.c.name?.toLowerCase().includes(words)) hits.push({ p, x });
      hits.sort((a, b) => (a.x.c.name.toLowerCase().startsWith(words) ? 0 : 1) - (b.x.c.name.toLowerCase().startsWith(words) ? 0 : 1) || b.p.n - a.p.n);
      chapters.innerHTML = '';
      body.innerHTML = hits.length ? `<div class="pz-hits-h">${hits.length} reward${hits.length === 1 ? '' : 's'} in ${new Set(hits.map((h) => h.p.key)).size} pass${new Set(hits.map((h) => h.p.key)).size === 1 ? '' : 'es'}</div>
        <div class="pz-hits">${hits.slice(0, 80).map(({ p, x }) => { const t = passTitle(p.family, p.n, catalog); return `<button class="pz-hit" data-key="${esc(p.key)}" data-item="${esc(x.c.id)}">
          <span class="pz-hit-img" style="background:${rarityBg(x.c)}"><img src="${esc(x.c.images?.smallIcon || x.c.images?.icon || '')}" alt="" loading="lazy"></span>
          <span class="pz-hit-t"><b>${esc(x.c.name)}</b><small>${esc(x.c.type?.displayValue || '')} · ${esc(TIER_LABEL[x.tier])} track</small></span>
          <span class="pz-hit-p">${art(p) ? `<img src="${esc(art(p))}" alt="" loading="lazy">` : ''}<span><b>${esc(t.title)}</b><small>${esc(t.sub)}</small></span></span>
          ${signedIn ? `<span class="pz-hit-own ${has(x.c) ? 'y' : ''}">${has(x.c) ? '✓ Yours' : 'Not yours'}</span>` : ''}
        </button>`; }).join('')}</div>` : `<div class="sx-none"><b>No pass had that</b><span>Nothing called “${esc(q)}” was a Battle Pass or Music Pass reward. Try the Cosmetics tab: it may be from the shop.</span></div>`;
    }
    const run = () => { view.q = qEl.value.trim(); if (view.q.length >= 2) search(view.q); else grid(); };
    let tq = 0; qEl.oninput = () => { clearTimeout(tq); tq = setTimeout(run, 120); };
    const slash = (ev) => { if (!root.isConnected || view.key) { offSlash(); return; } if (ev.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { ev.preventDefault(); qEl.focus(); } };
    offSlash(); document.addEventListener('keydown', slash); offSlash = () => { document.removeEventListener('keydown', slash); offSlash = () => {}; };
    run();
  }

  // ---------- one pass ----------
  function detail() {
    const p = passes.find((x) => x.key === view.key);
    if (!p) { view.key = null; return list(); }
    const t = passTitle(p.family, p.n, catalog);
    const mine = p.mine;
    const claimedAt = new Map(); for (const o of mine?.claimed || []) for (const id of o.items) if (!claimedAt.has(id)) claimedAt.set(id, o.at);
    const tiers = ['paid', 'free', 'bonus'].filter((tier) => p.items.some((x) => x.tier === tier));
    let tier = tiers[0], page = 0;
    const firstOutfit = p.items.find((x) => x.tier === 'paid' && x.c.type?.value === 'outfit') || p.items[0];
    let sel = firstOutfit?.c || null;
    // opened from a search: that reward, on its track and page
    const wanted = view.item && p.items.find((x) => x.c.id === view.item);
    if (wanted) { tier = wanted.tier; sel = wanted.c; page = Math.floor(p.items.filter((x) => x.tier === tier).indexOf(wanted) / PER_PAGE); }
    view.item = null;
    // the seasons either side, in the list's order
    const same = passes.filter((x) => x.family === p.family), at = same.indexOf(p);
    const newer = same[at - 1], older = same[at + 1];

    const status = (c) => {
      const id = c.id.toLowerCase(), when = claimedAt.get(id), s = styleCount(c, styles[id]);
      if (!signedIn) return null;
      if (when) return { cls: 'claimed', text: `Claimed ${fmtDate(when)}`, s };
      if (has(c)) return { cls: 'claimed', text: 'In your locker', s };
      return p.current ? { cls: 'todo', text: 'Not claimed yet', s } : { cls: 'missed', text: 'Missed', s };
    };
    const n = got(p);
    const facts = [];
    if (mine) facts.push(['Level', String(mine.level ?? '?')], ['Pass', mine.bought ? 'Bought' : 'Free']);
    else if (signedIn) facts.push(['Your account', 'Didn’t play it']);
    if (signedIn && p.items.length) facts.push(['Rewards', `${n}/${p.items.length}`]);
    const styleTot = p.items.reduce((a, x) => { const s = styleCount(x.c, styles[x.c.id.toLowerCase()]); if (s && has(x.c)) { a[0] += s[0]; a[1] += s[1]; } return a; }, [0, 0]);
    if (styleTot[1]) facts.push(['Styles', `${styleTot[0]}/${styleTot[1]}`]);
    const bg = art(p, true) || cover(p.items);

    root.innerHTML = `
      <div class="pv${art(p, true) ? '' : ' no-art'}">
        <div class="pv-bg">${bg ? `<img src="${esc(bg)}" alt="">` : ''}</div><div class="pv-veil"></div>
        <div class="pv-top">
          <div class="pv-navs"><button class="pv-back" id="ps-back">← Passes</button>${older ? `<button class="pv-step" id="pv-older" title="${esc(passTitle(older.family, older.n, catalog).title)}">‹ ${esc(passTitle(older.family, older.n, catalog).title)}</button>` : ''}${newer ? `<button class="pv-step" id="pv-newer" title="${esc(passTitle(newer.family, newer.n, catalog).title)}">${esc(passTitle(newer.family, newer.n, catalog).title)} ›</button>` : ''}</div>
          <div class="pv-title"><span>${esc(t.sub)}${p.current ? ' · running now' : ''}</span><h1>${esc(t.title)}</h1></div>
          <dl class="pv-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        </div>
        ${p.items.length ? `<div class="pv-body">
          <div class="pv-preview" id="pv-preview"></div>
          <div class="pv-rewards">
            <div class="pv-tabs">${tiers.map((x) => `<button data-tier="${x}">${esc(TIER_LABEL[x])} <span>${p.items.filter((y) => y.tier === x).length}</span></button>`).join('')}</div>
            <div class="pv-page" id="pv-page"></div>
            <div class="pv-nav"><button id="pv-prev" aria-label="Previous page">‹</button><span id="pv-num"></span><button id="pv-next" aria-label="Next page">›</button></div>
          </div>
        </div>` : `<p class="pv-empty">${p.family === 'battle' || p.family === 'music' ? 'No rewards are listed for this pass yet.' : 'This pass’s reward list isn’t published anywhere Polaris can read. Your level and purchase above come from your Epic account.'}</p>`}
        ${p.items.length ? `<p class="pv-note">${p.family === 'lego' ? 'Only rewards that are also Fortnite cosmetics are listed. LEGO building kits and decor from the pass aren’t in the cosmetics catalogue.' : `Rewards come from the cosmetics catalogue${mine?.claimed?.length ? ' and what you claimed' : ''}, sorted by type rather than in the pass’s own page order${p.current ? '; rewards nobody has tagged yet aren’t here' : ''}.`}</p>` : ''}
      </div>`;
    root.querySelector('#ps-back').onclick = () => { view.key = null; list(); document.getElementById('content')?.scrollTo(0, 0); };
    const go = (x) => { if (!x) return; view.key = x.key; detail(); document.getElementById('content')?.scrollTo(0, 0); };
    root.querySelector('#pv-older')?.addEventListener('click', () => go(older));
    root.querySelector('#pv-newer')?.addEventListener('click', () => go(newer));
    if (!p.items.length) return;

    const preview = root.querySelector('#pv-preview'), grid = root.querySelector('#pv-page');
    function paintPreview() {
      if (!sel) { preview.innerHTML = ''; return; }
      const st = status(sel), img = sel.images?.featured || sel.images?.icon || '';
      preview.innerHTML = `<div class="pv-pre">
        <div class="pv-pre-img${sel.images?.featured ? '' : ' icon'}">${img ? `<img src="${esc(img)}" alt="">` : ''}</div>
        <div class="pv-pre-info">
          <div class="pv-pre-type">${rarityPill(sel)} <span>${esc(sel.type?.displayValue || '')}</span></div>
          <h2>${esc(sel.name)}</h2>
          ${st ? `<div class="pv-pre-st ${st.cls}">${esc(st.text)}${st.s ? ` · styles ${st.s[0]}/${st.s[1]}` : ''}</div>` : ''}
          <button class="button-grey" id="pv-more">Details</button>
        </div></div>`;
      preview.querySelector('#pv-more').onclick = () => showCosmetic(sel);
    }
    function paintPage(dir = 0) {
      const items = p.items.filter((x) => x.tier === tier);
      const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
      page = Math.max(0, Math.min(pages - 1, page));
      const slice = items.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);
      grid.className = 'pv-page';
      void grid.offsetWidth;
      grid.className = `pv-page ${dir > 0 ? 'from-right' : dir < 0 ? 'from-left' : 'from-below'}`;
      grid.innerHTML = slice.map(({ c }, i) => {
        const [fg, bgc] = rarityColors(c), st = status(c);
        return `<button class="pv-card ${st?.cls || ''}${sel && sel.id === c.id ? ' sel' : ''}" data-id="${esc(c.id)}" style="--fg:${fg};--bg:${bgc};--i:${i}">
          <div class="pv-card-img">${c.images?.icon ? `<img loading="lazy" src="${esc(c.images.icon)}" alt="">` : ''}</div>
          ${st?.cls === 'claimed' ? '<span class="pv-mark" title="Yours"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : st?.cls === 'missed' ? '<span class="pv-tag">Missed</span>' : ''}
          <div class="pv-card-name">${esc(c.name)}</div>
        </button>`;
      }).join('');
      root.querySelector('#pv-num').textContent = `${page + 1} / ${pages}`;
      root.querySelector('#pv-prev').disabled = page === 0;
      root.querySelector('#pv-next').disabled = page >= pages - 1;
      root.querySelectorAll('[data-tier]').forEach((b) => b.classList.toggle('on', b.dataset.tier === tier));
      grid.querySelectorAll('.pv-card').forEach((b) => {
        b.onclick = () => { sel = byId.get(b.dataset.id.toLowerCase()) || sel; grid.querySelectorAll('.pv-card').forEach((x) => x.classList.toggle('sel', x === b)); paintPreview(); };
        b.ondblclick = () => { const c = byId.get(b.dataset.id.toLowerCase()); if (c) showCosmetic(c); };
      });
    }
    root.querySelectorAll('[data-tier]').forEach((b) => { b.onclick = () => { tier = b.dataset.tier; page = 0; paintPage(); }; });
    root.querySelector('#pv-prev').onclick = () => { page--; paintPage(-1); };
    root.querySelector('#pv-next').onclick = () => { page++; paintPage(1); };
    const keys = (e) => {
      if (!root.isConnected) { document.removeEventListener('keydown', keys); return; }
      if (document.querySelector('#modal:not(.hidden)') || /input|textarea/i.test(document.activeElement?.tagName || '')) return;
      if (e.key === 'ArrowRight' && !root.querySelector('#pv-next').disabled) { page++; paintPage(1); }
      if (e.key === 'ArrowLeft' && !root.querySelector('#pv-prev').disabled) { page--; paintPage(-1); }
    };
    offKeys(); document.addEventListener('keydown', keys); offKeys = () => document.removeEventListener('keydown', keys);
    paintPreview(); paintPage();
  }

  list();
  // leaving the page lets go of everything it hooked to the document (otherwise the old page stays in memory)
  return () => { offSlash(); offKeys(); offKeys = () => {}; };
}
