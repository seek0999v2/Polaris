// Match Review: a replay theater for the matches Fortnite records on this PC (main/replays.cjs reads them).
//  - Matches: pick a match from the rail; the island is the stage. Play the match back (or scrub) and watch the lobby
//    thin out: a Fortnite-style HUD (players left, your eliminations, the clock), a kill feed with weapon icons, pings
//    where things happen, a camera that follows your fights, and the match's big moments picked out. Beside it, your
//    stats against your own average, and a review by Ask that thinks like an FNCS pro.
//  - Your island: every match at once. Where you drop, where you fight, where you go down, and which drops win.
// The website can't read replays: it says so.
import { esc, openModal, toast } from '../app.js';

const FALLBACK_FRAME = { cx: 9750, cy: 1375, span: 290750, size: 2048, margin: 512 };
let F = FALLBACK_FRAME, POIS = [];
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const num = (n) => Number(n || 0).toLocaleString();
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const dayLabel = (t) => { const d = new Date(t), now = new Date(), y = new Date(); y.setDate(now.getDate() - 1); return sameDay(d, now) ? 'Today' : sameDay(d, y) ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };
const timeOf = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// the island map, upscaled 4x into 512 px tiles (data/map/tiles, tools/mapmine/build-island-tiles.py), loaded as you zoom
const TILE_INDEX = import('../../../data/map/tiles/index.js').then((m) => { const x = m.default; for (const L of Object.values(x.levels)) L.set = new Set(L.tiles); return x; }).catch(() => null);
// world (cm) to a share of the island square, and the nearest named place
const onMap = (at) => ({ x: ((at[0] - F.cx + F.span / 2) / F.span) * 100, y: ((at[1] - F.cy + F.span / 2) / F.span) * 100 });
const inside = (p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;
const nearest = (at, named = false) => {
  let best = null, bd = Infinity;
  for (const p of POIS) { if (named && p.kind !== 'named') continue; const d = Math.hypot(p.x - at[0], p.y - at[1]); if (d < bd) { bd = d; best = p; } }
  return best && bd < (named ? 40000 : 25000) ? best : null;
};
const near = (at) => (at ? nearest(at)?.name || '' : '');
const modeText = (m) => (m.mode === 'br' ? (m.builds ? 'Battle Royale' : 'Zero Build') : 'Creative');

// Icons are Fortnite's own (src/renderer/img/fn, from the game's UI: the broadcast kill feed, item types, HUD), drawn as
// masks so CSS can tint them. Weapon icons in the game sit on a diagonal; the feed turns them level, like the game's.
const WPN_OF = { Pistol: 'pistol', Shotgun: 'shotgun', Rifle: 'rifle', LMG: 'rifle', Minigun: 'rifle', SMG: 'smg', Sniper: 'sniper', 'Sniper (no scope)': 'dmr', Bow: 'bow', Trap: 'explosive', Storm: 'storm', 'Storm surge': 'storm', 'Fall damage': 'fall', 'Fell out of the world': 'fall', 'Under the map': 'fall', Melee: 'melee', 'Infinity Blade': 'blade', Grenade: 'explosive', C4: 'explosive', 'Gas grenade': 'explosive', 'Grenade launcher': 'launcher', 'Rocket launcher': 'launcher', 'Ship cannon': 'explosive', Turret: 'rifle', 'Bled out': 'knock' };
const DIAG = new Set(['rifle', 'smg', 'shotgun', 'sniper', 'dmr', 'bow', 'melee', 'blade', 'launcher']);
const fi = (n, cls = '') => `<i class="fi fi-${n}${cls ? ' ' + cls : ''}" aria-hidden="true"></i>`;
const wpn = (cause) => { const n = WPN_OF[cause] || 'skull'; return `<i class="wpn fi fi-${n}${DIAG.has(n) ? ' diag' : ''}" role="img" aria-label="${esc(cause)}" title="${esc(cause)}"></i>`; };
const CROWN_IMG = '<img class="fi-crown" src="img/fn/crown.png" alt="" draggable="false">';
const ICON = {
  alive: fi('alive'),
  elim: fi('elim'),
  crown: CROWN_IMG,
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pl" d="M7 4.5v15l12.5-7.5z" fill="currentColor"/><g class="pa" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></g></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  fit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  follow: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5" fill="currentColor"/><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 3"/></svg>',
  spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.4 6.1 6.1 2.4-6.1 2.4L12 19.5l-2.4-6.1L3.5 11l6.1-2.4z" fill="currentColor"/></svg>',
};

export async function renderMatches(root) {
  root.classList.add('mx');
  if (window.__web || !window.fc.replays) {
    root.innerHTML = `<div class="mx-empty"><div class="mx-title">Match Review</div><b>Match Review is in the Windows app</b><p>It reads the replays Fortnite saves on your PC, so it needs the app. Your matches never leave your PC unless you ask for an AI review.</p><a class="button" href="#download" data-go="download">Get Polaris for Windows</a></div>`;
    return;
  }
  root.innerHTML = '<div class="mx-wait"><i></i>Reading your replays…</div>';
  const [list, markers, epicState] = await Promise.all([window.fc.replays.list().catch((e) => ({ error: e.message })), window.fc.mapMarkers().catch(() => null), window.fc.epic.state().catch(() => null)]);
  if (!root.isConnected) return;
  if (markers?.frame) F = { ...FALLBACK_FRAME, ...markers.frame };
  POIS = (markers?.pois || []).filter((p) => p.name && (p.kind === 'named' || p.kind === 'landmark'));

  if (list.error || !list.exists || !list.matches?.length) {
    root.innerHTML = `<div class="mx-empty"><div class="mx-title">Match Review</div><b>${list.exists ? 'No replays yet' : 'No replays on this PC yet'}</b>
      <p>Fortnite saves a replay of every match when <b>Record Replays</b> is on: in Fortnite, open <b>Settings → Game → Replays</b> and turn on <b>Record Battle Royale Replays</b>. Play a match, then come back here.</p>
      ${list.recording ? '<p class="mx-dim">A match is being recorded right now. It shows up here a few minutes after it ends.</p>' : ''}<button class="button-grey btn-sm" id="mx-how">How it works</button></div>`;
    root.querySelector('#mx-how').onclick = howItWorks;
    return;
  }

  const all = list.matches.filter((m) => !m.error);
  const br = all.filter((m) => m.mode === 'br');
  const dmg = (m) => (m.stats?.weaponDamage || 0) + (m.stats?.otherDamage || 0);
  const avg = (rows, f) => (rows.length ? rows.reduce((n, m) => n + (f(m) || 0), 0) / rows.length : 0);
  const signedIn = !!epicState?.connected;

  root.innerHTML = `
    <div class="mx-top">
      <div class="mx-title">Match Review</div>
      <div class="mx-tabs" role="tablist"><button class="on" data-tab="match" role="tab" aria-selected="true">Matches</button><button data-tab="island" role="tab" aria-selected="false">Your island</button></div>
      <div class="mx-top-r">${signedIn ? '' : '<span class="mx-hint">Sign in with Epic for player names and pro reviews</span>'}<button class="mx-ghost" id="mx-how">How it works</button><button class="mx-ghost icon" id="mx-folder" title="Open the replays folder" aria-label="Open the replays folder">${ICON.folder}</button></div>
    </div>
    <div class="mx-railrow">
      <div class="mx-filters">${[['all', 'All'], ['br', 'BR'], ['wins', 'Wins'], ['other', 'Creative']].map(([k, l], i) => `<button class="${i ? '' : 'on'}" data-f="${k}">${l}</button>`).join('')}</div>
      <div class="mx-rail" id="mx-rail"></div>
    </div>
    <div class="mx-theater" id="mx-theater"></div>`;
  root.querySelector('#mx-how').onclick = howItWorks;
  root.querySelector('#mx-folder').onclick = async () => { const r = await window.fc.replays.folder(); if (r === 'missing') toast('Fortnite hasn’t saved any replays on this PC yet.'); };

  const rail = root.querySelector('#mx-rail'), theater = root.querySelector('#mx-theater'), railRow = root.querySelector('.mx-railrow');
  let filter = 'all', current = null, tab = 'match', stopView = null, loadSeq = 0, routesData = null, routesRunning = false;
  const shown = () => all.filter((m) => filter === 'all' || (filter === 'br' ? m.mode === 'br' : filter === 'wins' ? m.mode === 'br' && m.placement === 1 : m.mode !== 'br'));
  function paintRail() {
    let day = '';
    rail.innerHTML = shown().map((m) => {
      const d = dayLabel(m.at), sep = d !== day ? `<div class="mx-day"><span>${esc(d)}</span></div>` : ''; day = d;
      const win = m.mode === 'br' && m.placement === 1, top = m.mode === 'br' && m.placement <= 10;
      const big = m.mode !== 'br' ? '<span>Creative</span>' : win ? `${ICON.crown}<span>#1</span>` : `<span>#${m.placement ?? '–'}</span>`;
      return sep + `<button class="mx-card${win ? ' win' : top ? ' top' : ''}${m.mode !== 'br' ? ' cr' : ''}${m.file === current ? ' on' : ''}" data-file="${esc(m.file)}" title="${esc(`${dayLabel(m.at)} ${timeOf(m.at)} · ${modeText(m)}`)}">
        <span class="mx-card-p">${big}</span>
        <span class="mx-card-m">${esc(timeOf(m.at))} · ${esc(modeText(m))}</span>
        <span class="mx-card-s">${m.stats ? `<b>${m.stats.eliminations}</b> elim${m.stats.eliminations === 1 ? '' : 's'} · <b>${num(dmg(m))}</b> dmg` : clock(m.lengthMs)}</span></button>`;
    }).join('') || '<p class="mx-dim mx-none">No matches here.</p>';
  }
  root.querySelector('.mx-filters').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; root.querySelectorAll('.mx-filters button').forEach((x) => x.classList.toggle('on', x === b)); paintRail(); rail.scrollLeft = 0; };
  rail.onclick = (e) => { const b = e.target.closest('.mx-card'); if (b) openMatch(b.dataset.file); };
  rail.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { rail.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  rail.onkeydown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const cards = [...rail.querySelectorAll('.mx-card')], i = cards.indexOf(document.activeElement); if (i < 0) return;
    e.preventDefault(); const n = cards[Math.max(0, Math.min(cards.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))]; n.focus(); openMatch(n.dataset.file);
  };
  root.querySelector('.mx-tabs').onclick = (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.tab === tab) return;
    tab = b.dataset.tab; root.querySelectorAll('.mx-tabs button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    railRow.hidden = tab !== 'match'; theater.classList.toggle('tall', tab === 'island');
    if (tab === 'island') { loadSeq++; stopView?.(); stopView = renderIsland(); } else { const f = current; current = null; openMatch(f || all[0].file); }
  };
  paintRail();
  openMatch(all[0].file);
  return () => stopView?.();

  async function openMatch(file) {
    if (file === current && theater.querySelector('.mx-stage:not(.island)')) return;
    current = file; const seq = ++loadSeq;
    for (const b of rail.querySelectorAll('.mx-card')) b.classList.toggle('on', b.dataset.file === file);
    const card = rail.querySelector(`.mx-card[data-file="${CSS.escape(file)}"]`);
    if (card) rail.scrollTo({ left: card.offsetLeft - rail.clientWidth / 2 + card.offsetWidth / 2, behavior: reduced() ? 'auto' : 'smooth' });
    theater.classList.add('loading');
    const st0 = theater.querySelector('.mx-stage');
    if (st0 && !st0.querySelector('.mx-loadcard')) st0.insertAdjacentHTML('beforeend', '<div class="mx-loadcard mx-ui"><i></i><b>Loading replay</b><small>Reading where everyone went</small></div>');
    else if (!st0) theater.innerHTML = '<div class="mx-stage mx-stage-wait"><div class="mx-loadcard"><i></i><b>Loading replay</b><small>Reading where everyone went</small></div></div><aside class="mx-side"></aside>';
    let d; try { d = await window.fc.replays.detail(file); } catch (e) { if (seq === loadSeq) { theater.classList.remove('loading'); theater.innerHTML = `<p class="mx-dim mx-none">This replay couldn't be read (${esc(e.message || e)}).</p>`; } return; }
    if (seq !== loadSeq || !theater.isConnected || tab !== 'match') return;
    stopView?.(); theater.classList.remove('loading');
    stopView = renderMatch(d);
  }

  // ===================================================================================================== one match
  function renderMatch(d) {
    const isBR = d.mode === 'br', total = d.lengthMs || 1, players = d.players || 100;
    const E = d.elims.map((e, k) => ({ ...e, k, q: e.at ? onMap(e.at) : null })).sort((a, b) => a.t - b.t);
    const byK = new Map(E.map((e) => [e.k, e]));
    const mine = E.filter((e) => e.mine), meHit = E.filter((e) => e.me), yours = E.filter((e) => e.mine || e.me);
    const fin = E.filter((e) => !e.knocked).map((e) => e.t);
    const leftAt = (t) => { let lo = 0, hi = fin.length; while (lo < hi) { const m = (lo + hi) >> 1; if (fin[m] <= t) lo = m + 1; else hi = m; } return Math.max(1, players - lo); };
    const others = br.filter((m) => m.file !== d.file).slice(0, 20);
    const killer = d.diedAt != null ? meHit.filter((e) => !e.knocked).at(-1) : null;
    // movement from the replay's network data (main/replays.cjs): every player's path and the storm, on the match clock
    const mv = d.island && d.move?.players?.length ? prepMove(d.move) : null;
    // Your elimination count, the way Fortnite credits it: an elimination goes to whoever knocked the player, unless that
    // knock was over a minute before (they were revived since), else to whoever finished them. This matches the game's
    // own stat in 75 of 77 test matches; at the end of the match the HUD shows the game's own number.
    const creditT = [];
    { const kb = new Map();
      for (const e of E) {
        const v = e.vk;
        if (e.knocked) { if (v) kb.set(v, e); continue; }
        const k = v && kb.get(v), byMe = k && e.t - k.t <= 60000 ? k.mine : e.mine; if (v) kb.delete(v);
        if (byMe && !e.me) creditT.push(e.t);
      } }

    // the big moments, worked out from your fights
    const moments = [];
    const firstElim = mine.find((e) => !e.knocked);
    if (firstElim) moments.push({ t: firstElim.t, k: firstElim.k, kind: 'good', rank: 5, icon: fi('elim'), label: 'First elimination', sub: `${firstElim.victim} · ${firstElim.cause}` });
    for (let i = 0; i < mine.length;) {
      let j = i; while (j + 1 < mine.length && mine[j + 1].t - mine[j].t <= 20000) j++;
      const n = j - i + 1;
      if (n >= 2) {
        const g = mine.slice(i, j + 1), elims = g.filter((e) => !e.knocked).length, word = (c) => ['', '', 'Double', 'Triple', 'Quad'][c];
        const label = elims >= 5 ? `${elims}-elim spree` : elims >= 2 ? `${word(elims)} elim` : elims === 0 ? (n >= 5 ? `${n}-knock spree` : `${word(n)} knock`) : `${n}-fight burst`;
        moments.push({ t: g[0].t, k: g[0].k, kind: 'good', rank: 2, icon: fi('multielim'), label, sub: `${n} fights in ${Math.max(1, Math.round((g.at(-1).t - g[0].t) / 1000))}s${near(g[0].at) ? ' · ' + near(g[0].at) : ''}` });
      }
      i = j + 1;
    }
    for (const e of meHit.filter((x) => !x.knocked)) {
      const backIn = mine.find((m) => m.t > e.t);
      moments.push({ t: e.t, k: e.k, kind: 'bad', rank: 0, icon: '<img src="img/fn/redskull.png" alt="">', label: e.t < 180000 ? 'Out early' : 'Eliminated', sub: `by ${e.killer} · ${e.cause}` });
      if (backIn) moments.push({ t: backIn.t, k: backIn.k, kind: 'good', rank: 4, icon: fi('highlights'), label: 'Back in the game', sub: `${clock(backIn.t - e.t)} after going down` });
    }
    const endgame = mine.find((e) => leftAt(e.t) <= 10);
    if (isBR && endgame) moments.push({ t: endgame.t, k: endgame.k, kind: 'good', rank: 3, icon: fi('alive'), label: 'Endgame fight', sub: `${leftAt(endgame.t)} players left` });
    if (isBR && d.placement === 1) moments.push({ t: total, k: null, kind: 'gold', rank: 1, icon: CROWN_IMG, label: 'Victory Royale', sub: clock(total) });
    if (mv?.me?.landed) { const l = mv.me.landed; moments.push({ t: l.t, k: null, kind: 'good', rank: 6, icon: fi('fall'), label: 'Landed', sub: nearPlace([l.x, l.y]) || 'on the island', at: l }); }
    // one moment per stretch of the match: the most telling one wins when several land within 20 seconds
    const kept = [];
    for (const m of moments.slice().sort((a, b) => a.rank - b.rank)) if (!kept.some((x) => Math.abs(x.t - m.t) < 20000)) kept.push(m);
    moments.length = 0; moments.push(...kept.sort((a, b) => a.t - b.t));

    // ---- layout
    const plaque = !isBR ? `<div class="mx-place cr"><b>Creative</b></div><div class="mx-fate">${mine.filter((e) => !e.knocked).length} eliminations, ${meHit.filter((e) => !e.knocked).length} deaths</div>`
      : d.placement === 1 ? `<div class="mx-place win">${ICON.crown}<b>Victory Royale</b></div><div class="mx-fate">${d.comebacks ? `Went down ${d.comebacks === 1 ? 'once' : d.comebacks + ' times'}, came back, won it` : 'There at the end'}</div>`
      : `<div class="mx-place"><b>#${d.placement ?? '–'}</b><small>/ ${players}</small></div><div class="mx-fate">${killer ? `Out at ${clock(d.diedAt)} · <span class="k">${esc(killer.killer)}</span> ${wpn(killer.cause)}` : 'Still in when the replay ended'}</div>`;
    const tags = [`${dayLabel(d.at)} ${timeOf(d.at)}`, modeText(d), clock(total)];
    theater.innerHTML = `
      <div class="mx-stage${d.island ? '' : ' noisland'}" id="mx-stage" tabindex="0" aria-label="Match map. Scroll or pinch to zoom, drag to move, space to play.">
        ${d.island ? `<div class="mx-world base">${worldImg()}</div>${mv ? '<canvas class="mx-live"></canvas>' : ''}<div class="mx-world">${worldPois()}
          ${mv ? '' : '<svg class="mx-path" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points=""/></svg>'}
          <div class="mx-dots">${E.filter((e) => e.q && inside(e.q)).map((e) => {
            const cls = e.me ? (e.knocked ? 'down' : 'dead') : e.mine ? (e.knocked ? 'knock' : 'kill') : 'lobby' + (e.knocked ? ' kn' : '');
            const tag = e.mine || e.me ? 'button' : 'span';
            return `<${tag} class="mx-dot ${cls}" data-k="${e.k}" style="left:${e.q.x}%;top:${e.q.y}%"${tag === 'button' ? ` aria-label="${esc(`${clock(e.t)} ${e.killer} ${e.knocked ? 'knocked' : 'eliminated'} ${e.victim}`)}"` : ''}><i>${e.me && !e.knocked ? fi('skull') : ''}</i></${tag}>`;
          }).join('')}</div><div class="mx-pings"></div></div>` : '<div class="mx-noisle">Creative islands aren’t on the Battle Royale map.<br>Your fights are in the feed.</div>'}
        <div class="mx-vig"></div>
        <div class="mx-plaque mx-ui">${plaque}<div class="mx-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div></div>
        <div class="mx-hud mx-ui">${isBR ? `<div class="mx-hud-c" title="Players left"><span class="ic">${ICON.alive}</span><b id="mx-alive">${players}</b></div>` : ''}<div class="mx-hud-c you" title="Your eliminations"><span class="ic">${ICON.elim}</span><b id="mx-kills">0</b></div>${mv?.zones.length ? `<div class="mx-hud-c storm" title="Storm"><span class="ic">${fi('storm')}</span><b id="mx-storm"></b></div>` : ''}<div class="mx-hud-c clock"><b id="mx-clock">0:00</b></div></div>
        ${d.island ? `<div class="mx-zoom mx-ui"><button data-z="in" aria-label="Zoom in" title="Zoom in">+</button><button data-z="out" aria-label="Zoom out" title="Zoom out">−</button><button data-z="fit" aria-label="Whole island" title="Whole island">${ICON.fit}</button></div>` : ''}
        <div class="mx-tip" hidden></div>
        <div class="mx-bar mx-ui">
          <button class="mx-play" aria-label="Play the match" title="Play (space)">${ICON.play}</button>
          <button class="mx-speed" title="Playback speed">1×</button>
          <div class="mx-track" tabindex="0" role="slider" aria-label="Match time" aria-valuemin="0" aria-valuemax="${Math.round(total / 1000)}"></div>
          <div class="mx-bar-r">
            <div class="mx-seg" role="group" aria-label="Show"><button class="on" data-l="you">You</button><button data-l="all">Everyone</button></div>
            ${d.island ? `<button class="mx-follow on" aria-pressed="true" title="Follow your fights while playing" aria-label="Follow your fights while playing">${ICON.follow}</button>` : ''}
          </div>
        </div>
      </div>
      <aside class="mx-side">
        <div class="mx-stabs" role="tablist"><button class="on" data-p="feed" role="tab">Feed</button><button data-p="stats" role="tab">Stats</button>${isBR ? `<button data-p="coach" role="tab" class="coach">${ICON.spark}Pro review</button>` : ''}</div>
        <div class="mx-panel" data-p="feed">
          ${moments.length ? `<div class="mx-moments">${moments.map((m, i) => `<button class="mx-mo ${m.kind}" data-i="${i}"><span class="mo-i">${m.icon || ''}</span><b>${esc(m.label)}</b><small>${clock(m.t)} · ${esc(m.sub)}</small></button>`).join('')}</div>` : ''}
          <ol class="mx-feed" id="mx-feed"></ol>
        </div>
        <div class="mx-panel" data-p="stats" hidden>${statsHtml(d, others)}</div>
        ${isBR ? `<div class="mx-panel" data-p="coach" hidden>${coachHtml()}</div>` : ''}
      </aside>`;

    const stage = theater.querySelector('#mx-stage'), side = theater.querySelector('.mx-side'), feed = side.querySelector('#mx-feed');
    const offs = [];
    const view = d.island ? makeStage(stage, { onPick: (k) => pick(k, 'map'), tipHtml: (k) => tipFor(byK.get(+k)), onUserMove: () => { if (playing && follow) setFollow(false); } }) : null;
    if (view) offs.push(view.stop);
    const dots = view ? [...stage.querySelectorAll('.mx-dot')] : [];
    const line = stage.querySelector('.mx-path polyline'), pings = stage.querySelector('.mx-pings');
    const live = mv && view ? makeLive(stage.querySelector('.mx-live'), view, mv, () => time, () => who === 'all', () => time >= total - 1 && !playing) : null;
    if (live) view.onPaint(live.draw);

    // ---- feed
    let who = 'you';
    function paintFeed() {
      const rows = E.filter((e) => who === 'all' || e.mine || e.me);
      feed.innerHTML = rows.map((e) => `<li><button class="mx-kf${e.mine ? ' mine' : e.me ? ' me' : ''}${e.knocked ? ' kn' : ''}" data-k="${e.k}" data-t="${e.t}">
        <span class="t">${clock(e.t)}</span><span class="a">${esc(e.killer)}</span>${wpn(e.cause)}<span class="v">${esc(e.victim)}${e.bot ? '<i class="bot">bot</i>' : ''}</span>${e.knocked ? `<i class="kn-tag" title="Knocked">${fi('knock')}</i>` : ''}</button></li>`).join('')
        || `<li class="mx-dim mx-none">${d.mine === false ? 'Sign in with Epic to see which fights were yours.' : 'You didn’t knock or eliminate anyone, and nobody got you.'}</li>`;
      markFeed();
    }
    const markFeed = () => { for (const b of feed.querySelectorAll('.mx-kf')) b.classList.toggle('later', +b.dataset.t > time); };
    feed.onclick = (e) => { const b = e.target.closest('.mx-kf'); if (b) pick(+b.dataset.k, 'feed'); };
    feed.onpointerover = (e) => { const b = e.target.closest('.mx-kf'); view?.hover(b ? b.dataset.k : null); };
    feed.onpointerleave = () => view?.hover(null);
    side.querySelector('.mx-moments')?.addEventListener('click', (e) => {
      const b = e.target.closest('.mx-mo'); if (!b) return; const m = moments[+b.dataset.i];
      stopPlay(); seek(m.t + 300); if (m.k != null) pick(m.k, 'moment'); else if (m.at && view) view.center(onMap([m.at.x, m.at.y]), 2.6);
    });
    side.querySelector('.mx-stabs').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      side.querySelectorAll('.mx-stabs button').forEach((x) => x.classList.toggle('on', x === b));
      side.querySelectorAll('.mx-panel').forEach((p) => { p.hidden = p.dataset.p !== b.dataset.p; });
    };
    const coachGo = side.querySelector('#mx-ai-go'); if (coachGo) coachGo.onclick = () => aiReview(d, side);
    stage.querySelector('.mx-seg').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      who = b.dataset.l; stage.querySelectorAll('.mx-seg button').forEach((x) => x.classList.toggle('on', x === b));
      stage.classList.toggle('everyone', who === 'all'); paintFeed();
    };

    function pick(k, from) {
      const e = byK.get(k); if (!e) return;
      if (from !== 'moment' && time < e.t) seek(Math.min(total, e.t + 300));
      for (const b of feed.querySelectorAll('.mx-kf')) b.classList.toggle('sel', +b.dataset.k === k);
      const row = feed.querySelector(`.mx-kf[data-k="${k}"]`);
      if (row && from !== 'feed') feed.scrollTo({ top: row.parentElement.offsetTop - feed.clientHeight / 2, behavior: reduced() ? 'auto' : 'smooth' });
      view?.select(k, from !== 'map' && e.q && inside(e.q) ? e.q : null);
    }
    function tipFor(e) {
      if (!e) return '';
      const place = near(e.at);
      return `<div class="mx-tip-h"><span class="t">${clock(e.t)}</span>${e.knocked ? `<i class="kn-tag">${fi('knock')}knocked</i>` : ''}</div>
        <div class="mx-tip-r"><span class="${e.mine ? 'you' : ''}">${esc(e.killer)}</span>${wpn(e.cause)}<span class="${e.me ? 'me' : ''}">${esc(e.victim)}</span></div>
        <small>${esc(e.cause)}${place ? ' · ' + esc(place) : ''}${isBR ? ` · ${leftAt(e.t)} left` : ''}</small>`;
    }

    // ---- time: the HUD, the dots, your path, the feed and the track all follow it
    let time = total, playing = 0, speed = +(localStorage.getItem('mxSpeed') || 1) || 1, follow = true;
    const stormEl = stage.querySelector('#mx-storm');
    const aliveEl = stage.querySelector('#mx-alive'), killsEl = stage.querySelector('#mx-kills'), clockEl = stage.querySelector('#mx-clock');
    const track = stage.querySelector('.mx-track');
    track.innerHTML = trackHtml();
    const head = track.querySelector('.mx-head'), unplayed = track.querySelector('.mx-unplayed'), hov = track.querySelector('.mx-thover');
    function seek(t, { fromPlay = false } = {}) {
      const prev = time; time = Math.max(0, Math.min(total, t));
      for (const el of dots) el.classList.toggle('later', byK.get(+el.dataset.k).t > time);
      const path = yours.filter((e) => e.t <= time && e.q && inside(e.q));
      if (line) line.setAttribute('points', path.map((e) => `${e.q.x.toFixed(2)},${e.q.y.toFixed(2)}`).join(' '));
      if (aliveEl) { const n = String(time >= total && d.placement === 1 ? 1 : leftAt(time)); if (aliveEl.textContent !== n) { aliveEl.textContent = n; if (fromPlay) bump(aliveEl); } }
      const kills = String(time >= total && d.stats ? d.stats.eliminations : creditT.filter((t) => t <= time).length);
      if (killsEl.textContent !== kills) { killsEl.textContent = kills; if (fromPlay) bump(killsEl); }
      clockEl.textContent = clock(time);
      const f = time / total; head.style.left = `${f * 100}%`; unplayed.style.left = `${f * 100}%`;
      track.setAttribute('aria-valuenow', String(Math.round(time / 1000))); track.setAttribute('aria-valuetext', `${clock(time)}, ${leftAt(time)} players left`);
      markFeed(); view?.refreshTip(); live?.draw();
      if (stormEl) { const st = stormAt(mv.zones, time); stormEl.textContent = !st || st.until == null ? '–' : `${st.shrinking ? 'Closing' : 'Moves in'} ${clock(st.until)}`; stormEl.parentElement.classList.toggle('closing', !!st?.shrinking); }
      if (fromPlay && follow && live) { const q = live.focus(time); if (q) view.follow(onMap([q.x, q.y]), 1.9); }
      if (fromPlay && time > prev) {
        // what just happened: a ping on the map, the row lights up in the feed, and the camera follows your fights
        for (const e of E) {
          if (e.t <= prev || e.t > time) continue;
          const yoursE = e.mine || e.me;
          if (!yoursE && who !== 'all') continue;
          if (e.q && inside(e.q) && pings) ping(e);
          const row = feed.querySelector(`.mx-kf[data-k="${e.k}"]`);
          if (row) { row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); feed.scrollTo({ top: row.parentElement.offsetTop - feed.clientHeight + row.offsetHeight + 16, behavior: reduced() ? 'auto' : 'smooth' }); }
          if (yoursE && follow && view && !live && e.q && inside(e.q)) view.center(e.q, 2.4);
        }
      }
    }
    const bump = (el) => { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };
    function ping(e) {
      if (reduced()) return;
      const i = document.createElement('i');
      i.className = `mx-ping ${e.me ? 'me' : e.mine ? 'mine' : 'lobby'}`; i.style.left = `${e.q.x}%`; i.style.top = `${e.q.y}%`;
      i.addEventListener('animationend', () => i.remove()); pings.append(i);
    }
    function trackHtml() {
      const X = (t) => (t / total) * 1000, Y = (n) => 4 + (1 - n / players) * 34;
      let p = `M0,${Y(players)}`, n = players; for (const t of fin) p += `H${X(t).toFixed(1)}V${Y(n = Math.max(1, n - 1)).toFixed(1)}`; p += 'H1000';
      const ticks = yours.map((e) => `<i class="mx-tick ${e.me ? 'me' : e.knocked ? 'kn' : 'kill'}" style="left:${(e.t / total) * 100}%"></i>`).join('');
      const flags = moments.map((m, i) => `<i class="mx-flag ${m.kind}" data-i="${i}" style="left:${(m.t / total) * 100}%"></i>`).join('');
      const bands = (mv?.zones || []).filter((z) => z.finish > 0 && z.start < total).map((z) => `<i class="mx-sband" style="left:${(Math.max(0, z.start) / total) * 100}%;width:${((Math.min(total, z.finish) - Math.max(0, z.start)) / total) * 100}%" title="Storm closing"></i>`).join('');
      return `<svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true">${isBR ? `<path class="area" d="${p}V40H0Z"/><path class="line" d="${p}"/>` : ''}</svg>
        ${bands}<div class="mx-unplayed"></div>${ticks}${flags}<div class="mx-head"><i></i></div><div class="mx-thover" hidden></div>`;
    }
    const tAt = (x) => { const r = track.getBoundingClientRect(); return ((x - r.left) / r.width) * total; };
    let scrub = false;
    track.addEventListener('pointerdown', (e) => { scrub = true; track.setPointerCapture(e.pointerId); stopPlay(); seek(tAt(e.clientX)); });
    track.addEventListener('pointermove', (e) => {
      const t = Math.max(0, Math.min(total, tAt(e.clientX))); if (scrub) seek(t);
      const m = e.target.closest('.mx-flag');
      hov.hidden = false; hov.style.left = `${(t / total) * 100}%`;
      hov.textContent = m ? `${clock(moments[+m.dataset.i].t)} · ${moments[+m.dataset.i].label}` : isBR ? `${clock(t)} · ${leftAt(t)} left` : clock(t);
    });
    const endScrub = () => { scrub = false; };
    track.addEventListener('pointerup', endScrub); track.addEventListener('pointercancel', endScrub);
    track.addEventListener('pointerleave', () => { hov.hidden = true; });
    stage.addEventListener('keydown', (e) => {
      if (e.key === ' ' && (e.target === stage || e.target === track)) { togglePlay(); e.preventDefault(); return; }
      if (e.target !== track) return;
      const step = e.shiftKey ? 60000 : 10000;
      if (e.key === 'ArrowRight') seek(time + step); else if (e.key === 'ArrowLeft') seek(time - step); else if (e.key === 'Home') seek(0); else if (e.key === 'End') seek(total); else return;
      stopPlay(); e.preventDefault();
    });
    const playBtn = stage.querySelector('.mx-play'), speedBtn = stage.querySelector('.mx-speed');
    function stopPlay() { if (playing) cancelAnimationFrame(playing); playing = 0; playBtn.classList.remove('on'); playBtn.setAttribute('aria-label', 'Play the match'); stage.classList.remove('playing'); }
    function togglePlay() {
      if (playing) { stopPlay(); return; }
      if (time >= total - 500) seek(mv?.me ? Math.max(0, mv.me.first - 3000) : 0);
      playBtn.classList.add('on'); playBtn.setAttribute('aria-label', 'Pause'); stage.classList.add('playing');
      let last = performance.now();
      const tick = (now) => {
        seek(time + (now - last) * speed, { fromPlay: true }); last = now; // real time at 1×, like Fortnite's replay viewer
        if (time >= total) { stopPlay(); return; }
        playing = requestAnimationFrame(tick);
      };
      playing = requestAnimationFrame(tick);
    }
    playBtn.onclick = togglePlay;
    const SPEEDS = [1, 2, 4, 8, 16];
    speedBtn.textContent = `${speed}×`;
    speedBtn.onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; speedBtn.textContent = `${speed}×`; localStorage.setItem('mxSpeed', String(speed)); };
    const fb = stage.querySelector('.mx-follow');
    function setFollow(on) { follow = on; if (fb) { fb.classList.toggle('on', on); fb.setAttribute('aria-pressed', String(on)); } }
    if (fb) fb.onclick = () => setFollow(!follow);
    offs.push(stopPlay);

    paintFeed(); seek(total);
    const framed = mv?.me ? Array.from({ length: Math.min(60, mv.me.n) }, (_, i) => { const j = Math.floor((i * (mv.me.n - 1)) / Math.max(1, Math.min(60, mv.me.n) - 1)); return onMap([mv.me.X[j], mv.me.Y[j]]); }).filter(inside) : yours.filter((e) => e.q && inside(e.q)).map((e) => e.q);
    if (view && framed.length) view.frame(framed);
    return () => offs.forEach((f) => f());
  }

  function statsHtml(d, others) {
    if (!d.stats) return '<p class="mx-dim mx-none">This replay has no stats for you.</p>';
    const s = d.stats, has = d.mode === 'br' && others.length >= 3;
    const row = (label, v, shown, a, { lower = false, fmt = (x) => x.toFixed(x < 10 ? 1 : 0), neutral = false } = {}) => {
      const top = Math.max(v, a, 1e-9) * 1.15;
      let cmp = '', cls = 'flat';
      if (has) {
        const diff = v - a, close = Math.abs(diff) < Math.max(0.05 * Math.abs(a), 1e-9);
        cls = close || neutral ? 'flat' : (lower ? diff < 0 : diff > 0) ? 'good' : 'bad';
        cmp = close ? 'About your average' : `${diff > 0 ? '▲' : '▼'} ${fmt(Math.abs(diff))} vs your average`;
      }
      return `<div class="mx-st ${cls}"><div class="mx-st-h"><span>${esc(label)}</span><b>${esc(shown)}</b></div>
        <div class="mx-st-bar"><i style="width:${(v / top) * 100}%"></i>${has ? `<u style="left:${(a / top) * 100}%" title="Your average: ${esc(fmt(a))}"></u>` : ''}</div>${cmp ? `<small>${cmp}</small>` : ''}</div>`;
    };
    const dmgV = s.weaponDamage + s.otherDamage;
    return `<div class="mx-stats">
      ${row('Eliminations', s.eliminations, String(s.eliminations), avg(others, (m) => m.stats?.eliminations))}
      ${row('Damage dealt', dmgV, num(dmgV), avg(others, dmg), { fmt: (x) => num(Math.round(x)) })}
      ${row('Damage taken', s.damageTaken, num(s.damageTaken), avg(others, (m) => m.stats?.damageTaken), { lower: true, fmt: (x) => num(Math.round(x)) })}
      ${row('Accuracy', s.accuracy, `${(s.accuracy * 100).toFixed(1)}%`, avg(others, (m) => m.stats?.accuracy), { fmt: (x) => `${(x * 100).toFixed(1)} pts` })}
      ${row('Assists', s.assists, String(s.assists), avg(others, (m) => m.stats?.assists))}
      ${row('Damage to builds', s.damageToBuilds, num(s.damageToBuilds), avg(others, (m) => m.stats?.damageToBuilds), { fmt: (x) => num(Math.round(x)), neutral: true })}
      ${d.builds ? row('Materials used', s.materialsUsed, `${num(s.materialsUsed)} of ${num(s.materialsGathered)}`, avg(others, (m) => m.stats?.materialsUsed), { fmt: (x) => num(Math.round(x)) }) : row('Revives', s.revives, String(s.revives), avg(others, (m) => m.stats?.revives))}
      ${row('Travelled', s.traveled / 100000, `${(s.traveled / 100000).toFixed(1)} km`, avg(others, (m) => (m.stats?.traveled || 0) / 100000), { fmt: (x) => `${x.toFixed(1)} km`, neutral: true })}
      ${has ? `<p class="mx-dim mx-foot">The tick on each bar is your average over your last ${others.length} Battle Royale matches.</p>` : ''}</div>`;
  }

  function coachHtml() {
    return `<div class="mx-coach">
      <div class="mx-coach-h"><span class="mx-coach-i">${ICON.spark}</span><div><b>Reviewed like an FNCS pro</b><small>Which fights were worth taking, your timing, positioning and endgame, and three things to do next game. Uses one of today's Ask questions.</small></div></div>
      <button class="button" id="mx-ai-go">Review this match</button>
      <div class="mx-ai-out" id="mx-ai-out" hidden></div></div>`;
  }

  async function aiReview(d, side) {
    const box = side.querySelector('#mx-ai-out'), btn = side.querySelector('#mx-ai-go'), wrap = side.querySelector('.mx-coach');
    btn.disabled = true; btn.textContent = 'Reviewing…'; box.hidden = false; wrap.classList.add('busy');
    box.innerHTML = '<div class="mx-ai-wait"><span>Watching your fights, rotations and endgame</span><i></i><i></i><i></i></div>';
    const extra = {};
    d.elims.forEach((e, i) => { if ((e.mine || e.me) && e.at) extra[i] = { place: near(e.at) || undefined, x: Math.round((e.at[0] - F.cx) / 10000), y: Math.round((e.at[1] - F.cy) / 10000) }; });
    const history = br.filter((m) => m.file !== d.file).slice(0, 15).map((m) => ({ placement: m.placement, players: m.players, elims: m.stats?.eliminations || 0, damage: dmg(m), taken: m.stats?.damageTaken || 0, accuracy: m.stats?.accuracy || 0, survived: Math.round((m.diedAt ?? m.lengthMs) / 1000), length: Math.round(m.lengthMs / 1000) }));
    const r = await window.fc.replays.review({ file: d.file, extra, history }).catch((e) => ({ error: e.message }));
    if (!box.isConnected) return;
    btn.disabled = false; btn.textContent = 'Review it again'; wrap.classList.remove('busy');
    if (r.reply) { box.innerHTML = formatReview(r.reply); wrap.classList.add('done'); return; }
    const why = { not_br: 'Pro reviews are for Battle Royale matches.', unreadable: 'This replay couldn’t be read.', epic_sign_in: 'Sign in with Epic (top right) to get a review.', daily_limit: 'That’s today’s Ask questions used up. More tomorrow.', offline: 'Couldn’t reach Polaris’s server. Check your connection.', resting: 'The assistant is resting until next month.', not_eligible: 'Pro reviews are for established Fortnite accounts.' };
    box.innerHTML = `<div class="mx-dim">${esc(why[r.error] || 'The review didn’t come through. Try again in a minute.')}</div>`;
  }

  // ===================================================================================================== your island
  function renderIsland() {
    // your fights per match: from the replay's own owner once the routes are read, else from the Epic account signed in
    const ptsOf = (m) => routesData?.[m.file]?.pts || m.pts || [];
    const games = br.filter((m) => m.island && (routesData?.[m.file] || m.pts?.length));
    if (!games.length && (routesRunning || !routesData)) {
      if (!routesRunning) { routesRunning = true; const off = window.fc.replays.onRoutes?.((p) => { const el = theater.querySelector('#mx-isle-prog'); if (el) el.textContent = p.total ? `${p.done} of ${p.total} matches read` : ''; }); window.fc.replays.routes().then((r) => { routesData = r; }).catch(() => { routesData = {}; }).finally(() => { routesRunning = false; off?.(); if (tab === 'island' && theater.isConnected) { stopView?.(); stopView = renderIsland(); } }); }
      theater.innerHTML = `<div class="mx-none mx-island-empty"><b>Reading where you went in every match</b><p class="mx-dim">Polaris reads each replay's movement once, at low priority. It takes a few minutes the first time.</p><p class="mx-dim" id="mx-isle-prog"></p></div>`;
      return () => {};
    }
    if (!games.length) {
      theater.innerHTML = `<div class="mx-none mx-island-empty"><b>${signedIn ? 'No fights to map yet' : 'Sign in with Epic to map your island'}</b><p class="mx-dim">${signedIn ? 'Play a Battle Royale match with replays on, and where you drop, fight and go down shows up here.' : 'Replays name players by their Epic account, so Polaris needs to know which one is you.'}</p></div>`;
      return () => {};
    }
    const at = (p) => [p[2] * 100, p[3] * 100];
    const fights = [], deaths = [], drops = new Map(), goes = [];
    // your paths, read from every match's movement in the background (the first visit takes a minute or two)
    if (!routesData && !routesRunning) {
      routesRunning = true;
      const off = window.fc.replays.onRoutes?.((p) => { const el = theater.querySelector('#mx-isle-prog'); if (el) el.textContent = p.total ? `Reading where you went in each match: ${p.done} of ${p.total}` : ''; });
      window.fc.replays.routes().then((r) => { routesData = r; }).catch(() => { routesData = {}; }).finally(() => { routesRunning = false; off?.(); if (tab === 'island' && theater.isConnected) { stopView?.(); stopView = renderIsland(); } });
    }
    for (const m of games) {
      for (const p of ptsOf(m)) (p[1] >= 2 ? deaths : fights).push(onMap(at(p)));
      const route = routesData?.[m.file];
      if (route) for (let i = 0; i < route.path.length; i += 2) goes.push(onMap([route.path[i] * 100, route.path[i + 1] * 100]));
      // your drop: where you landed (from your path), else where your first fight was
      const first = route ? [0, 0, route.landed[0], route.landed[1]] : ptsOf(m).slice().sort((a, b) => a[0] - b[0])[0];
      if (!first) continue;
      const place = nearest(at(first), true) || nearest(at(first));
      const key = place ? place.name : 'Out on its own';
      const g = drops.get(key) || { name: key, place, n: 0, wins: 0, sumPlace: 0, sumElims: 0, early: 0, pts: [] };
      g.n++; g.wins += m.placement === 1 ? 1 : 0; g.sumPlace += m.placement || m.players || 100; g.sumElims += m.stats?.eliminations || 0;
      if (m.diedAt != null && m.diedAt < 240000) g.early++;
      g.pts.push(onMap(at(first))); drops.set(key, g);
    }
    const dropList = [...drops.values()].sort((a, b) => b.n - a.n || a.sumPlace / a.n - b.sumPlace / b.n);
    const best = dropList.filter((g) => g.n >= 2).sort((a, b) => a.sumPlace / a.n - b.sumPlace / b.n)[0];
    const deathPlaces = new Map();
    for (const m of games) for (const p of ptsOf(m)) if (p[1] === 3) { const pl = nearest(at(p), true)?.name || 'open ground'; deathPlaces.set(pl, (deathPlaces.get(pl) || 0) + 1); }
    const worst = [...deathPlaces.entries()].sort((a, b) => b[1] - a[1])[0];
    const wins = games.filter((m) => m.placement === 1).length;
    const avgPlace = (g) => (g.sumPlace / g.n).toFixed(1);

    theater.innerHTML = `
      <div class="mx-stage island" id="mx-stage" tabindex="0" aria-label="Your island: where you drop, fight and go down across your matches">
        <div class="mx-world">${worldBase()}<canvas class="mx-heat" width="1536" height="1536"></canvas>
          <div class="mx-drops">${dropList.map((g, i) => { if (!g.place) return ''; const q = onMap([g.place.x, g.place.y]); return inside(q) ? `<button class="mx-drop${g === best ? ' best' : ''}" data-i="${i}" style="left:${q.x}%;top:${q.y}%;--s:${Math.min(1.8, 0.85 + g.n / Math.max(4, games.length / 3)).toFixed(2)}" aria-label="${esc(`${g.name}: ${g.n} drops`)}"><b>${g.n}</b></button>` : ''; }).join('')}</div>
        </div>
        <div class="mx-vig"></div>
        <div class="mx-plaque mx-ui"><div class="mx-place"><b>Your island</b></div><div class="mx-fate">${games.length} Battle Royale matches on this PC</div><div class="mx-fate mx-prog" id="mx-isle-prog">${routesRunning ? 'Reading where you went in each match…' : ''}</div></div>
        <div class="mx-zoom mx-ui"><button data-z="in" aria-label="Zoom in">+</button><button data-z="out" aria-label="Zoom out">−</button><button data-z="fit" aria-label="Whole island">${ICON.fit}</button></div>
        <div class="mx-tip" hidden></div>
        <div class="mx-bar mx-ui island"><div class="mx-seg big" role="group" aria-label="Show">${goes.length ? '<button class="on" data-h="go">Where you go</button>' : ''}<button${goes.length ? '' : ' class="on"'} data-h="fights">Where you win fights</button><button data-h="deaths">Where you go down</button><button data-h="drops">Your drops</button></div></div>
      </div>
      <aside class="mx-side">
        <div class="mx-isum">
          <div><b>${games.length}</b><span>matches</span></div><div><b>${wins}</b><span>wins</span></div>
          <div><b>#${(games.reduce((n, m) => n + (m.placement || 0), 0) / games.length).toFixed(1)}</b><span>avg place</span></div><div><b>${(fights.length / games.length).toFixed(1)}</b><span>fights won a game</span></div>
        </div>
        ${best ? `<div class="mx-insight"><span class="mx-coach-i">${ICON.spark}</span><p>Your best drop is <b>${esc(best.name)}</b>: you average <b>#${avgPlace(best)}</b> from there over ${best.n} games${best.wins ? `, with ${best.wins} win${best.wins === 1 ? '' : 's'}` : ''}.${worst && worst[1] >= 2 ? ` You get eliminated most around <b>${esc(worst[0])}</b> (${worst[1]}×).` : ''}</p></div>` : ''}
        <div class="mx-col-h"><b>Your drops</b><small>${routesData ? 'where you landed' : 'where your first fight was'}</small></div>
        <div class="mx-dropt"><div class="mx-dr head"><span class="n">Place</span><span class="c">Games</span><span class="p">Avg</span><span class="w">Wins</span></div>${dropList.map((g, i) => `<button class="mx-dr${g === best ? ' best' : ''}" data-i="${i}"${g.place ? '' : ' disabled'}><span class="n">${esc(g.name)}</span><span class="c">${g.n}</span><span class="p">#${avgPlace(g)}</span><span class="w">${g.wins || '–'}</span><span class="bar"><i style="width:${(g.n / dropList[0].n) * 100}%"></i></span></button>`).join('')}</div>
        <p class="mx-dim mx-foot">Avg is how you placed in the matches where you ${routesData ? 'landed' : 'dropped'} there.</p>
      </aside>`;

    const stage = theater.querySelector('#mx-stage');
    const canvas = stage.querySelector('.mx-heat');
    const tipFor = (i) => { const g = dropList[+i]; return g ? `<div class="mx-tip-h"><b>${esc(g.name)}</b></div><small>${g.n} drop${g.n === 1 ? '' : 's'} · average place #${avgPlace(g)} · ${(g.sumElims / g.n).toFixed(1)} elims a game${g.wins ? ` · ${g.wins} win${g.wins === 1 ? '' : 's'}` : ''}${g.early ? ` · out early ${g.early}×` : ''}</small>` : ''; };
    const view = makeStage(stage, { onPick: (i) => pickDrop(i), tipHtml: tipFor, dotSel: '.mx-drop', key: 'i' });
    // A density map, not stacked glows: each fight is splatted onto a grid, the grid is blurred (three box blurs make a
    // gaussian), then coloured by how dense it is on a ramp from clear to the layer's colour to near-white, with contour
    // lines at even steps, like a thermal topo map. Drawn small and scaled up smoothly.
    const RAMPS = { go: [[18, 70, 150], [86, 168, 255], [226, 242, 255]], fights: [[16, 120, 112], [63, 227, 197], [214, 255, 246]], deaths: [[128, 24, 52], [255, 93, 115], [255, 222, 206]], drops: [[138, 92, 0], [255, 211, 107], [255, 246, 214]] };
    function heat(pts, ramp) {
      const N = 512, g = new Float32Array(N * N), tmp = new Float32Array(N * N);
      for (const p of pts) {
        const x = (p.x / 100) * N - 0.5, y = (p.y / 100) * N - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
        for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) { const X = x0 + dx, Y = y0 + dy; if (X >= 0 && Y >= 0 && X < N && Y < N) g[Y * N + X] += w; }
      }
      const blur = (src, dst, r, horiz) => {
        const w = 1 / (2 * r + 1);
        for (let a = 0; a < N; a++) {
          let acc = 0;
          for (let i = -r; i <= r; i++) { const j = Math.min(N - 1, Math.max(0, i)); acc += horiz ? src[a * N + j] : src[j * N + a]; }
          for (let i = 0; i < N; i++) {
            if (horiz) dst[a * N + i] = acc * w; else dst[i * N + a] = acc * w;
            const add = Math.min(N - 1, i + r + 1), sub = Math.max(0, i - r);
            acc += (horiz ? src[a * N + add] : src[add * N + a]) - (horiz ? src[a * N + sub] : src[sub * N + a]);
          }
        }
      };
      for (let i = 0; i < 3; i++) { blur(g, tmp, 5, true); blur(tmp, g, 5, false); }
      let max = 0; for (let i = 0; i < g.length; i++) if (g[i] > max) max = g[i];
      const img = new ImageData(N, N), o = img.data;
      const mix = (a, b, t) => a + (b - a) * t;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x, v = max ? g[i] / max : 0; if (v < 0.015) continue;
        const t = Math.pow(v, 0.6), [c0, c1, c2] = ramp, u = t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45, A = t < 0.55 ? c0 : c1, B = t < 0.55 ? c1 : c2;
        let a = Math.min(1, 0.1 + t * 1.1) * 0.78;
        // contour bands at even levels, soft-edged so they stay smooth when scaled up
        const L = t * 5, d = Math.abs(L - Math.round(L)), band = Math.round(L) >= 1 ? Math.max(0, 1 - d / 0.09) : 0;
        a = Math.min(1, a + band * 0.4);
        const lift = band * 40;
        o[i * 4] = Math.min(255, mix(A[0], B[0], u) + lift); o[i * 4 + 1] = Math.min(255, mix(A[1], B[1], u) + lift); o[i * 4 + 2] = Math.min(255, mix(A[2], B[2], u) + lift); o[i * 4 + 3] = a * 255;
      }
      const small = document.createElement('canvas'); small.width = small.height = N; small.getContext('2d').putImageData(img, 0, 0);
      const c = canvas.getContext('2d'); c.clearRect(0, 0, canvas.width, canvas.height); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      c.drawImage(small, 0, 0, canvas.width, canvas.height);
    }
    let fade = 0;
    function layer(h) {
      stage.dataset.h = h; canvas.classList.remove('in'); clearTimeout(fade);
      // fade out, redraw, fade in
      fade = setTimeout(() => { heat(h === 'go' ? goes : h === 'fights' ? fights : h === 'deaths' ? deaths : dropList.flatMap((g) => g.pts), RAMPS[h]); canvas.classList.add('in'); }, reduced() ? 0 : 160);
    }
    stage.querySelector('.mx-seg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; stage.querySelectorAll('.mx-seg button').forEach((x) => x.classList.toggle('on', x === b)); layer(b.dataset.h); };
    function pickDrop(i) {
      const g = dropList[i]; if (!g?.place) return;
      theater.querySelectorAll('.mx-dr').forEach((b) => b.classList.toggle('sel', +b.dataset.i === i));
      if (stage.dataset.h !== 'drops') stage.querySelector('.mx-seg [data-h="drops"]').click();
      view.select(i, onMap([g.place.x, g.place.y]), 1.7);
    }
    theater.querySelector('.mx-dropt').onclick = (e) => { const b = e.target.closest('button.mx-dr'); if (b) pickDrop(+b.dataset.i); };
    layer(goes.length ? 'go' : 'fights');
    return view.stop;
  }

  // ===================================================================================================== the map stage
  // The island as a square "world" inside a stage of any shape, with a camera that eases: the wheel and buttons zoom
  // smoothly toward the pointer, a drag keeps its momentum when you let go, a pinch zooms, and flying to a fight glides
  // there. Home is the playable island (where its named places are), not the whole texture with its fog and sea.
  function makeStage(stage, { onPick, tipHtml, dotSel = '.mx-dot', key = 'k', onUserMove = () => {} }) {
    // the map can be in two layers (the island below a live canvas, places and markers above it); both move together
    const worlds = [...stage.querySelectorAll('.mx-world')], world = worlds.at(-1), tip = stage.querySelector('.mx-tip');
    const hooks = [];
    // sharper map as you zoom in: the tiles that are on screen, at the level the zoom needs, over the 2048 px map
    const tileLayer = document.createElement('div'); tileLayer.className = 'mx-tiles';
    worlds[0].querySelector('.mx-island')?.after(tileLayer);
    let tiles = null, tileQueued = false; const shown = new Map();
    TILE_INDEX.then((x) => { tiles = x; paintTiles(); });
    function paintTiles() {
      tileQueued = false; if (!tiles) return;
      const perSrc = (S * cam.z) / 2048; // screen pixels per pixel of the game's map
      const lvl = perSrc > 2.1 ? 2 : perSrc > 1.05 ? 1 : 0, L = tiles.levels[lvl];
      const want = new Set();
      if (L) {
        const n = L.n, span = S * cam.z;
        const a = (v) => Math.max(0, Math.min(n - 1, Math.floor(v * n)));
        const x0 = a(-cam.x / span), x1 = a((W - cam.x) / span), y0 = a(-cam.y / span), y1 = a((H - cam.y) / span);
        for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) { const id = `${tx}_${ty}`; if (L.set.has(id)) want.add(`${lvl}/${id}`); }
        for (const key of want) {
          if (shown.has(key)) continue;
          const [, id] = key.split('/'), [tx, ty] = id.split('_').map(Number), img = new Image();
          img.className = `mx-tile l${lvl}`; img.alt = ''; img.draggable = false; img.decoding = 'async';
          // a hair of overlap so no seam shows between tiles
          img.style.cssText = `left:${(tx / n) * 100}%;top:${(ty / n) * 100}%;width:${100 / n + 0.02}%;height:${100 / n + 0.02}%`;
          img.onload = () => img.classList.add('in'); img.src = `../../data/map/tiles/${key}.jpg`;
          tileLayer.append(img); shown.set(key, img);
        }
      }
      // keep the other level's tiles a moment while the new ones load, then let them go
      for (const [key, img] of shown) if (!want.has(key) && (!key.startsWith(lvl + '/') || shown.size > 90)) { shown.delete(key); setTimeout(() => img.remove(), 400); }
    }
    hooks.push(() => { if (!tileQueued) { tileQueued = true; requestAnimationFrame(paintTiles); } });
    let W = 1, H = 1, S = 1, tipOn = null, picked = null;
    const cam = { z: 1, x: 0, y: 0 }, to = { z: 1, x: 0, y: 0 }; // the camera now, and where it is heading
    let vx = 0, vy = 0, raf = 0, last = 0, home = { z: 1, cx: 50, cy: 50 }, settle = 0;
    const markers = () => [...world.querySelectorAll(dotSel)];
    const xs = POIS.map((p) => onMap([p.x, p.y])).filter(inside);
    const bounds = xs.length ? { x0: Math.min(...xs.map((q) => q.x)) - 6, x1: Math.max(...xs.map((q) => q.x)) + 6, y0: Math.min(...xs.map((q) => q.y)) - 6, y1: Math.max(...xs.map((q) => q.y)) + 6 } : { x0: 0, x1: 100, y0: 0, y1: 100 };
    const measure = () => {
      W = stage.clientWidth || 1; H = stage.clientHeight || 1; S = Math.min(W, H); for (const w of worlds) w.style.width = w.style.height = `${S}px`;
      const bw = ((bounds.x1 - bounds.x0) / 100) * S, bh = ((bounds.y1 - bounds.y0) / 100) * S;
      home = { z: Math.max(1, Math.min(W / bw, H / bh) * 0.96), cx: (bounds.x0 + bounds.x1) / 2, cy: (bounds.y0 + bounds.y1) / 2 };
    };
    const minZ = () => home.z * 0.8;
    const clampTo = (c) => {
      // keep the island's playable part on screen; never let it drift right off
      const size = S * c.z, mx = W * 0.45, my = H * 0.45;
      c.x = Math.min(mx, Math.max(W - size - mx, c.x)); c.y = Math.min(my, Math.max(H - size - my, c.y));
    };
    const aim = (q, z) => { to.z = Math.max(minZ(), Math.min(12, z)); to.x = W / 2 - (q.x / 100) * S * to.z; to.y = H / 2 - (q.y / 100) * S * to.z; clampTo(to); kick(); };
    const goHome = () => aim({ x: home.cx, y: home.cy }, home.z);
    const zoomAt = (px, py, nz) => { nz = Math.max(minZ(), Math.min(12, nz)); to.x = px - ((px - to.x) * nz) / to.z; to.y = py - ((py - to.y) * nz) / to.z; to.z = nz; clampTo(to); kick(); };
    function paint() {
      for (const w of worlds) { w.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`; w.style.setProperty('--z', cam.z.toFixed(4)); }
      // moving: a cheap scaled bitmap; still: drawn again at the real zoom, sharp
      stage.classList.add('moving'); clearTimeout(settle); settle = setTimeout(() => stage.classList.remove('moving'), 140);
      const zl = cam.z >= home.z * 2.4 ? 2 : cam.z >= home.z * 1.4 ? 1 : 0;
      if (world.dataset.zl !== String(zl)) for (const w of worlds) w.dataset.zl = zl;
      if (tipOn != null) placeTip(tipOn);
      for (const f of hooks) f();
    }
    function frame(now) {
      const dt = Math.min(64, now - (last || now)); last = now;
      if (!drag && (vx || vy)) { to.x += vx * dt; to.y += vy * dt; const f = Math.exp(-dt / 220); vx *= f; vy *= f; if (Math.hypot(vx, vy) < 0.01) vx = vy = 0; clampTo(to); }
      const k = reduced() ? 1 : 1 - Math.exp(-dt / 90);
      cam.z += (to.z - cam.z) * k; cam.x += (to.x - cam.x) * k; cam.y += (to.y - cam.y) * k;
      paint();
      if (Math.abs(to.z - cam.z) < 1e-4 && Math.abs(to.x - cam.x) < 0.2 && Math.abs(to.y - cam.y) < 0.2 && !vx && !vy) { Object.assign(cam, to); paint(); raf = 0; last = 0; return; }
      raf = requestAnimationFrame(frame);
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    function placeTip(k) {
      const el = world.querySelector(`${dotSel}[data-${key}="${k}"]`); if (!el || tip.hidden) return;
      const r = el.getBoundingClientRect(), v = stage.getBoundingClientRect();
      tip.style.left = `${Math.max(140, Math.min(W - 140, r.left + r.width / 2 - v.left))}px`; tip.style.top = `${r.top - v.top}px`;
      tip.classList.toggle('below', r.top - v.top < 130);
    }
    function showTip(k) {
      if (k == null) { tip.classList.remove('on'); tipOn = null; return; }
      const html = tipHtml(k); if (!html) return;
      tipOn = String(k); tip.innerHTML = html; tip.hidden = false; placeTip(tipOn); requestAnimationFrame(() => tip.classList.add('on'));
    }
    const markerOf = (t) => t?.closest?.(dotSel);
    stage.addEventListener('pointerover', (e) => { const el = markerOf(e.target); if (el && !drag) showTip(el.dataset[key]); });
    stage.addEventListener('pointerout', (e) => { if (markerOf(e.target) && !markerOf(e.relatedTarget)) showTip(picked); });
    stage.addEventListener('focusin', (e) => { const el = markerOf(e.target); if (el) showTip(el.dataset[key]); });

    const pts = new Map(); let drag = null, moved = false, trail = [];
    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.mx-ui')) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; vx = vy = 0;
      Object.assign(to, cam); drag = { x: to.x, y: to.y, z: to.z, pts: new Map(pts) }; trail = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId) || !drag) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const v = stage.getBoundingClientRect();
      if (pts.size === 1) {
        const p0 = drag.pts.get(e.pointerId); if (!p0) return;
        const dx = e.clientX - p0.x, dy = e.clientY - p0.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) { moved = true; try { stage.setPointerCapture(e.pointerId); } catch { /* gone */ } stage.classList.add('grabbing'); showTip(null); onUserMove(); }
        to.x = drag.x + dx; to.y = drag.y + dy; clampTo(to); Object.assign(cam, to); paint();
        trail.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (trail.length > 6) trail.shift();
      } else if (pts.size === 2 && drag.pts.size === 2) {
        const [a, b] = [...pts.values()], [a0, b0] = [...drag.pts.values()];
        moved = true; Object.assign(to, { x: drag.x, y: drag.y, z: drag.z });
        zoomAt((a.x + b.x) / 2 - v.left, (a.y + b.y) / 2 - v.top, drag.z * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, Math.hypot(a0.x - b0.x, a0.y - b0.y))));
        Object.assign(cam, to); paint();
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId); stage.classList.remove('grabbing');
      if (!pts.size && moved && trail.length > 1 && !reduced()) { const a = trail[0], b = trail.at(-1), dt = Math.max(16, b.t - a.t); if (performance.now() - b.t < 80) { vx = (b.x - a.x) / dt; vy = (b.y - a.y) / dt; kick(); } }
      drag = pts.size ? { x: to.x, y: to.y, z: to.z, pts: new Map(pts) } : null;
    };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('click', (e) => {
      if (moved) { moved = false; return; }
      if (e.target.closest('.mx-ui')) return;
      const el = e.target.closest(`button${dotSel}`); if (el) onPick(+el.dataset[key]);
    });
    stage.addEventListener('wheel', (e) => { if (e.target.closest('.mx-ui')) return; e.preventDefault(); onUserMove(); const v = stage.getBoundingClientRect(); zoomAt(e.clientX - v.left, e.clientY - v.top, to.z * Math.exp(-e.deltaY * 0.0028)); }, { passive: false });
    stage.addEventListener('dblclick', (e) => { if (e.target.closest('.mx-ui')) return; const v = stage.getBoundingClientRect(); zoomAt(e.clientX - v.left, e.clientY - v.top, to.z * 2); });
    stage.addEventListener('keydown', (e) => {
      if (e.target !== stage) return;
      const step = Math.min(W, H) * 0.15;
      if (e.key === '+' || e.key === '=') zoomAt(W / 2, H / 2, to.z * 1.5);
      else if (e.key === '-') zoomAt(W / 2, H / 2, to.z / 1.5);
      else if (e.key === '0') goHome();
      else if (e.key.startsWith('Arrow')) { to.x += e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0; to.y += e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0; clampTo(to); kick(); }
      else return;
      e.preventDefault();
    });
    stage.querySelector('.mx-zoom').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.z === 'in') zoomAt(W / 2, H / 2, to.z * 1.6); else if (b.dataset.z === 'out') zoomAt(W / 2, H / 2, to.z / 1.6); else goHome();
    };
    const ro = new ResizeObserver(() => {
      const cx = (W / 2 - to.x) / (S * to.z), cy = (H / 2 - to.y) / (S * to.z), rel = to.z / home.z;
      measure(); to.z = home.z * rel; to.x = W / 2 - cx * S * to.z; to.y = H / 2 - cy * S * to.z; clampTo(to); Object.assign(cam, to); paint();
    });
    measure(); Object.assign(to, { z: home.z }); aim({ x: home.cx, y: home.cy }, home.z); Object.assign(cam, to); paint(); ro.observe(stage);
    return {
      // a gentle start: frame the given points (your fights), else the island
      frame(qs) {
        if (!qs.length) return;
        const fx = qs.map((q) => q.x), fy = qs.map((q) => q.y);
        const span = Math.max(Math.max(...fx) - Math.min(...fx), Math.max(...fy) - Math.min(...fy), 8);
        const nz = Math.max(home.z, Math.min(home.z * 2.6, (Math.min(W, H) * 0.6) / ((span / 100) * S)));
        if (nz < home.z * 1.15) return;
        aim({ x: (Math.min(...fx) + Math.max(...fx)) / 2, y: (Math.min(...fy) + Math.max(...fy)) / 2 }, nz);
      },
      center: (q, nz) => aim(q, Math.max(to.z, home.z * nz)),
      // keep a moving point in the middle (the eased camera smooths it)
      follow(q, nz) { const z = Math.max(to.z, home.z * nz); to.z = z; to.x = W / 2 - (q.x / 100) * S * z; to.y = H / 2 - (q.y / 100) * S * z; clampTo(to); kick(); },
      cam: () => ({ x: cam.x, y: cam.y, z: cam.z, S, W, H }),
      onPaint: (f) => hooks.push(f),
      select(k, q, zf = 2.6) { picked = String(k); for (const el of markers()) el.classList.toggle('sel', el.dataset[key] === String(k)); if (q) aim(q, Math.max(to.z, home.z * zf)); showTip(String(k)); },
      refreshTip() { if (tipOn == null) return; const el = world.querySelector(`${dotSel}[data-${key}="${tipOn}"]`); if (!el || el.classList.contains('later')) { showTip(null); if (el?.classList.contains('later')) picked = null; } },
      hover(k) { for (const el of markers()) el.classList.toggle('hl', k != null && el.dataset[key] === String(k)); showTip(k != null ? String(k) : picked); },
      stop: () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); },
    };
  }

  function worldImg() { return `<img class="mx-island" src="../../data/map/${esc(F.image || 'island.jpg')}" alt="" draggable="false" style="width:${((F.size + 2 * F.margin) / F.size) * 100}%;left:${(-F.margin / F.size) * 100}%;top:${(-F.margin / F.size) * 100}%">`; }
  function worldPois() { return POIS.map((p) => { const q = onMap([p.x, p.y]); return inside(q) ? `<span class="mx-poi${p.kind === 'landmark' ? ' lm' : ''}" style="left:${q.x}%;top:${q.y}%">${esc(p.name)}</span>` : ''; }).join(''); }
  function worldBase() { return worldImg() + worldPois(); }
}

// ===================================================================================================== movement
// Paths become typed arrays (time ms, x, y cm, yaw, flags: 1 knocked, 2 in storm, 8 skydiving); positions in between
// samples are interpolated, and a player is shown only while they have samples (not before landing, not after dying).
const SQUAD = ['#ffcf4a', '#6aa8ff', '#c792ff', '#ff8fb1'];
const nearPlace = (at) => near(at);
function prepMove(move) {
  const players = move.players.map((p) => {
    const n = p.track.length / 5, T = new Float64Array(n), X = new Float64Array(n), Y = new Float64Array(n), A = new Float32Array(n), FL = new Uint8Array(n);
    for (let i = 0; i < n; i++) { T[i] = p.track[i * 5]; X[i] = p.track[i * 5 + 1]; Y[i] = p.track[i * 5 + 2]; A[i] = p.track[i * 5 + 3]; FL[i] = p.track[i * 5 + 4]; }
    return { name: p.name, me: p.me, mate: p.mate, bot: p.bot, died: p.died, n, T, X, Y, A, FL, first: n ? T[0] : 0, last: n ? T[n - 1] : 0 };
  }).filter((p) => p.n > 1);
  const me = players.find((p) => p.me) || null;
  const mates = players.filter((p) => p.mate);
  mates.forEach((p, i) => { p.color = SQUAD[i % SQUAD.length]; });
  if (me) { me.color = '#3fe3c5'; me.landed = move.landed || null; } // where you landed: worked out in main/replays.cjs (speed after the bus)
  return { players, me, mates, zones: move.zones || [], playlist: move.playlist };
}
function posAt(p, t) {
  if (!p.n || t < p.first - 300 || t > p.last + 1200) return null;
  let lo = 0, hi = p.n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (p.T[m] <= t) lo = m; else hi = m - 1; }
  const i = lo, j = i + 1;
  if (p.T[i] > t) return { x: p.X[0], y: p.Y[0], yaw: p.A[0], fl: p.FL[0] };
  if (j < p.n && p.T[j] - p.T[i] < 4000) {
    const f = (t - p.T[i]) / Math.max(1, p.T[j] - p.T[i]);
    return { x: p.X[i] + (p.X[j] - p.X[i]) * f, y: p.Y[i] + (p.Y[j] - p.Y[i]) * f, yaw: f < 0.5 ? p.A[i] : p.A[j], fl: p.FL[i] };
  }
  return t - p.T[i] > 1200 ? null : { x: p.X[i], y: p.Y[i], yaw: p.A[i], fl: p.FL[i] };
}
// the storm at a moment: the safe circle (shrinking or still), the next one once it is known, and the clock to the next change
function stormAt(zones, t) {
  if (!zones.length) return null;
  const lerp = (a, b, f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, r: a.r + (b.r - a.r) * f });
  if (t < zones[0].start) return { c: zones[0].from, next: zones[0].to, shrinking: false, until: zones[0].start - t, phase: 0 };
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (t <= z.finish) return { c: lerp(z.from, z.to, (t - z.start) / Math.max(1, z.finish - z.start)), next: z.to, shrinking: true, until: z.finish - t, phase: i + 1 };
    const n = zones[i + 1];
    if (!n || t < n.start) return { c: z.to, next: n ? n.to : null, shrinking: false, until: n ? n.start - t : null, phase: i + 1 };
  }
  return null;
}
function makeLive(canvas, view, mv, getT, everyone, atEnd = () => false) {
  const ctx = canvas.getContext('2d'); let queued = false;
  const TAU = Math.PI * 2;
  function draw() {
    queued = false;
    const { x: cx, y: cy, z, S, W, H } = view.cam(), dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const k = (S * z) / F.span; // pixels per cm
    const P = (x, y) => [cx + (((x - F.cx + F.span / 2) / F.span) * S * z), cy + (((y - F.cy + F.span / 2) / F.span) * S * z)];
    const t = getT();
    // the storm: everything outside the safe circle tinted, the circle's edge, the next circle dashed
    const st = stormAt(mv.zones, t);
    if (st) {
      const [sx, sy] = P(st.c.x, st.c.y), r = st.c.r * k;
      ctx.save();
      // at the very end the storm covers nearly everything: keep its last circle, drop the tint, so your route reads
      if (!atEnd()) { ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(sx, sy, Math.max(0, r), 0, TAU, true); ctx.fillStyle = 'rgba(118, 58, 220, .32)'; ctx.fill('evenodd'); }
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(0, r), 0, TAU); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(214, 190, 255, .95)'; ctx.shadowColor = 'rgba(160, 100, 255, .9)'; ctx.shadowBlur = 10; ctx.stroke();
      if (st.next && (st.next.r !== st.c.r || st.next.x !== st.c.x)) {
        const [nx, ny] = P(st.next.x, st.next.y);
        ctx.shadowBlur = 0; ctx.setLineDash([7, 7]); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255, 255, 255, .8)';
        ctx.beginPath(); ctx.arc(nx, ny, st.next.r * k, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.restore();
    }
    // paths so far: yours and your squad's; breaks where someone jumped a long way at once (reboots, launch pads)
    const trail = (p, w, alpha) => {
      ctx.beginPath(); let started = false, px = 0, py = 0, pt = 0;
      for (let i = 0; i < p.n && p.T[i] <= t; i++) {
        const [x, y] = P(p.X[i], p.Y[i]);
        const jump = started && (p.T[i] - pt > 6000 || Math.hypot(p.X[i] - p.X[i - 1], p.Y[i] - p.Y[i - 1]) > 40000);
        if (!started || jump) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        started = true; px = x; py = y; pt = p.T[i];
      }
      const now = posAt(p, t); if (now && started) { const [x, y] = P(now.x, now.y); ctx.lineTo(x, y); }
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, .45)'; ctx.lineWidth = w + 2.5; ctx.globalAlpha = alpha; ctx.stroke();
      ctx.strokeStyle = p.color; ctx.lineWidth = w; ctx.stroke(); ctx.globalAlpha = 1;
    };
    for (const p of mv.mates) trail(p, 1.8, 0.55);
    if (mv.me) trail(mv.me, 2.8, 0.9);
    // the rest of the lobby, small
    if (everyone()) {
      for (const p of mv.players) {
        if (p.me || p.mate) continue;
        const q = posAt(p, t); if (!q) continue;
        const [x, y] = P(q.x, q.y);
        ctx.beginPath(); ctx.arc(x, y, 3.6, 0, TAU);
        ctx.fillStyle = q.fl & 1 ? 'rgba(20, 22, 34, .8)' : p.bot ? 'rgba(200, 204, 222, .9)' : '#f4f5ff'; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = q.fl & 1 ? '#f4f5ff' : 'rgba(5, 7, 14, .9)'; ctx.stroke();
      }
    }
    // your squad and you: a marker facing the way you faced, and a name (names stack instead of overlapping)
    const labels = [];
    const mark = (p, size, label) => {
      const q = posAt(p, t); if (!q) return;
      const [x, y] = P(q.x, q.y), a = (q.yaw * Math.PI) / 180;
      ctx.save(); ctx.translate(x, y);
      if (q.fl & 8) { ctx.beginPath(); ctx.arc(0, 0, size + 5, 0, TAU); ctx.strokeStyle = 'rgba(255, 255, 255, .5)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
      ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(size * 1.55, 0); ctx.lineTo(-size * 0.9, size * 0.95); ctx.lineTo(-size * 0.45, 0); ctx.lineTo(-size * 0.9, -size * 0.95); ctx.closePath();
      ctx.fillStyle = q.fl & 1 ? 'rgba(20, 22, 34, .9)' : p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
      ctx.lineWidth = 2; ctx.strokeStyle = q.fl & 1 ? p.color : '#071014'; ctx.stroke();
      ctx.restore();
      labels.push({ x, y: y - size - 9, text: label, color: p.color, me: p.me });
    };
    for (const p of mv.mates) mark(p, 6.5, p.name || 'Teammate');
    if (mv.me) mark(mv.me, 8.5, 'You');
    ctx.font = '700 11.5px fn-normal, "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    const placed = [];
    for (const l of labels.sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0))) {
      const w = ctx.measureText(l.text).width + 6; let y = l.y;
      for (let guard = 0; guard < 6 && placed.some((o) => Math.abs(o.x - l.x) < (o.w + w) / 2 && Math.abs(o.y - y) < 13); guard++) y -= 13;
      placed.push({ x: l.x, y, w });
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0, 0, 0, .85)'; ctx.strokeText(l.text, l.x, y);
      ctx.fillStyle = l.me ? '#fff' : l.color; ctx.fillText(l.text, l.x, y);
    }
  }
  return {
    draw: () => { if (!queued) { queued = true; requestAnimationFrame(draw); } },
    // who the camera follows: you, or a teammate while you're down (like spectating in Fortnite)
    focus(t) { for (const p of [mv.me, ...mv.mates]) { if (!p) continue; const q = posAt(p, t); if (q) return q; } return null; },
  };
}

// The review comes back as short sections (## headings, bullets, bold); each becomes its own block
function formatReview(t) {
  const line = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const secs = []; let cur = null, list = null;
  const flush = () => { if (list) { cur.body.push(`<${list.tag}>${list.items.join('')}</${list.tag}>`); list = null; } };
  for (const raw of String(t).split('\n')) {
    const s = raw.trim();
    const h = /^#{1,4}\s*(.+)$/.exec(s) || /^\*\*(.+?)\*\*:?$/.exec(s);
    if (h) { if (cur) flush(); cur = { title: h[1].replace(/\*\*/g, ''), body: [] }; secs.push(cur); continue; }
    if (!cur) { cur = { title: '', body: [] }; secs.push(cur); }
    if (!s) { flush(); continue; }
    const b = /^[-*•]\s+(.+)$/.exec(s), o = /^\d+[.)]\s+(.+)$/.exec(s);
    if (b || o) { const tag = o ? 'ol' : 'ul'; if (list && list.tag !== tag) flush(); if (!list) list = { tag, items: [] }; list.items.push(`<li>${line((b || o)[1])}</li>`); continue; }
    flush(); cur.body.push(`<p>${line(s)}</p>`);
  }
  if (cur) flush();
  const kind = (title) => (/verdict/i.test(title) ? 'verdict' : /worked|right|good/i.test(title) ? 'good' : /cost|wrong|mistake/i.test(title) ? 'bad' : /next/i.test(title) ? 'next' : '');
  return secs.filter((x) => x.body.length).map((x) => `<section class="mx-ai-sec ${kind(x.title)}">${x.title ? `<h4>${esc(x.title)}</h4>` : ''}${x.body.join('')}</section>`).join('');
}

function howItWorks() {
  openModal(`<div class="modal-r mx-how">
    <h2>How Match Review works</h2>
    <p>Fortnite saves a replay of each match on your PC (in <code>%LOCALAPPDATA%\\FortniteGame\\Saved\\Demos</code>). Polaris reads those files, on your PC, after the match is over. It never touches the game while you play, and nothing is uploaded.</p>
    <h4>Turn replays on</h4>
    <p>In Fortnite: <b>Settings → Game → Replays</b>, turn on <b>Record Battle Royale Replays</b>. Fortnite keeps your most recent replays and deletes old ones; save one in Fortnite's Replays tab to keep it.</p>
    <h4>What a replay tells Polaris</h4>
    <ul><li>Your placement and your stats: eliminations, assists, damage dealt and taken, accuracy, building, materials, distance.</li>
    <li>Every knock and elimination in the lobby: when, where on the island, who, and the kind of weapon (the game's own categories).</li>
    <li>Where every player went, second by second, and the storm: each circle, when it moved and where to.</li>
    <li>Who recorded it (you), your squad, and every player's name.</li></ul>
    <h4>Playing a match back</h4>
    <p>Press play (or space) to watch the match in real time from your jump; the speed button goes 2×, 4×, 8× and 16×. Drag along the bar to jump around. The camera follows you (and a teammate while you're down); turn that off with the target button, or just drag the map. "Everyone" shows the whole lobby moving. Scroll, pinch or double-click to zoom.</p>
    <h4>Your island</h4>
    <p>Every Battle Royale match at once: where you go, where you win fights, where you go down, and your drops (where you landed), with how you placed from each. The first visit reads every replay's movement once, at low priority.</p>
    <h4>Pro review</h4>
    <p>If you ask for one, Polaris sends that match's numbers (placement, stats, the times, weapons and places of your fights, and your recent averages) to Ask, which reviews it like an FNCS pro. No names, no replay file. It uses one of your Ask questions for the day.</p>
  </div>`);
}
