// Settings → Alerts: every Windows notification Polaris can send, each with its own switch, plus when they may arrive.
// The engine is src/main/alerts.cjs; this only edits its settings and shows what is coming and what was sent.
import { esc, toast } from '../app.js';
import { timeAgo } from './ui.js';

const ICON = {
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg>',
  shop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>',
  sprite: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c4 0 7 3.2 7 7.4V20l-2.3-1.6L14.4 20 12 18.4 9.6 20l-2.3-1.6L5 20v-9.6C5 6.2 8 3 12 3z"/><circle cx="9.5" cy="10.5" r="1"/><circle cx="14.5" cy="10.5" r="1"/></svg>',
  game: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10l-1 6h-3.2l.9 10-6-11h3.4z"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.7 6.3 6.3 1.7-6.3 1.7L12 18.5l-1.7-6.3L4 10.5l6.3-1.7z"/></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/></svg>',
};

// kind -> [label, hint, extra control]
const GROUPS = [
  { key: 'shop', title: 'Item Shop', icon: 'shop', rows: [
    ['shop.wishlist', 'Wishlisted items', 'The moment something on your wishlist is in the shop.'],
    ['shop.returns', 'Long-lost returns', 'An item comes back after a long time away.', 'returnDays'],
    ['shop.daily', 'Every shop reset', 'A one-line summary each day at 00:00 UTC.'],
    ['shop.upcoming', 'Coming to the shop', 'A new section shows up on Epic\'s shop page before it goes on sale.'],
  ] },
  { key: 'sprites', title: 'Sprites', icon: 'sprite', rows: [
    ['sprites.drops', 'Sprite drops', 'When a drop goes live at 14:00 UTC.', 'lead'],
    ['sprites.wanted', 'Wishlisted sprites', 'A sprite on your sprite wishlist comes back.'],
    ['sprites.leaving', 'Last chance', 'The day before sprites leave, only if you are missing variants of them.'],
  ] },
  { key: 'game', title: 'Fortnite', icon: 'game', rows: [
    ['game.build', 'New Fortnite version', 'A new build is live and ready to download.'],
    ['game.recap', 'Patch recap', 'What a new version changed, once Polaris has read the files.'],
    ['game.cosmetics', 'New cosmetics in the files', 'Items added to the game, before any shop.'],
    ['game.data', 'Game data refreshed', 'Map, sprites and Infinite re-read from your install.'],
  ] },
  { key: 'app', title: 'Polaris', icon: 'star', rows: [
    ['app.updates', 'Polaris updates', 'A new version of Polaris. Small fixes install quietly.'],
    ['app.winterfest', 'Winterfest', 'Your presents are waiting.'],
  ] },
];
const EXTRA = {
  returnDays: { path: ['shop', 'returnDays'], opts: [[90, 'Gone 3+ months'], [180, 'Gone 6+ months'], [365, 'Gone a year+'], [730, 'Gone 2+ years']] },
  lead: { path: ['sprites', 'lead'], opts: [[0, 'When it goes live'], [15, 'Also 15 min before'], [60, 'Also 1 hour before'], [1440, 'Also a day before']] },
};
const HOLD = [['never', 'Show them', 'Alerts arrive right away, even mid-match.'], ['match', 'Hold during matches', 'They wait until the match ends. Needs replays turned on in Fortnite.'], ['game', 'Hold until I close Fortnite', 'Nothing pops up while the game is open; you get them after.']];

const when = (t) => {
  const d = new Date(t), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return days === 0 ? `Today, ${time}` : days === 1 ? `Tomorrow, ${time}` : `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
};

export function alertsPanel(el) {
  if (!el) return null;
  if (!window.fc.alerts) { el.remove(); return null; } // the website can't send Windows notifications
  let s = null, saveT = 0, live = true;
  const get = (path) => path.reduce((o, k) => o?.[k], s);
  const on = (kind) => { const [g, k] = kind.split('.'); return s[g]?.[k] !== false; };

  function save(msg) {
    clearTimeout(saveT);
    saveT = setTimeout(async () => { s = await window.fc.alerts.set(s); if (msg) toast(msg); paintHead(); }, 200);
  }
  const row = ([kind, label, hint, extra]) => {
    const x = EXTRA[extra];
    return `<div class="al-row ${on(kind) ? '' : 'off'}" data-kind="${kind}">
      <div class="al-t"><b>${esc(label)}</b><span>${esc(hint)}</span>
        ${x ? `<select class="al-sel" data-extra="${extra}" ${on(kind) ? '' : 'disabled'}>${x.opts.map(([v, l]) => `<option value="${v}" ${Number(get(x.path)) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}</div>
      <button class="al-try" data-try="${kind}" title="Send a preview of this alert" aria-label="Preview ${esc(label)}">${ICON.bell}</button>
      <label class="toggle"><input type="checkbox" data-on="${kind}" ${on(kind) ? 'checked' : ''} aria-label="${esc(label)}"><i></i></label>
    </div>`;
  };

  function paint() {
    const count = GROUPS.reduce((n, g) => n + g.rows.filter((r) => on(r[0])).length, 0), total = GROUPS.reduce((n, g) => n + g.rows.length, 0);
    el.innerHTML = `
      <header class="al-head">
        <span class="al-bell">${ICON.bell}</span>
        <div class="al-h"><h2>Alerts</h2><p>Windows notifications for what you care about, worked out on this PC. <b id="al-count">${count} of ${total}</b> on.</p></div>
        <div class="al-state" id="al-state"></div>
      </header>
      <div class="al-grid">${GROUPS.map((g) => `<div class="al-card"><h3><span class="al-ic">${ICON[g.icon]}</span>${esc(g.title)}</h3>${g.rows.map(row).join('')}</div>`).join('')}</div>
      <div class="al-card al-when">
        <h3><span class="al-ic">${ICON.moon}</span>When they arrive</h3>
        <div class="al-row ${s.quiet.on ? '' : 'off'}" data-kind="quiet">
          <div class="al-t"><b>Quiet hours</b><span>Alerts wait until quiet hours end, then arrive together.</span>
            <span class="al-times"><input type="time" class="al-time" data-q="from" value="${esc(s.quiet.from)}" ${s.quiet.on ? '' : 'disabled'} aria-label="Quiet from"><i>to</i><input type="time" class="al-time" data-q="to" value="${esc(s.quiet.to)}" ${s.quiet.on ? '' : 'disabled'} aria-label="Quiet until"></span></div>
          <label class="toggle"><input type="checkbox" id="al-quiet" ${s.quiet.on ? 'checked' : ''} aria-label="Quiet hours"><i></i></label>
        </div>
        <div class="al-row"><div class="al-t"><b>While you play</b><span id="al-hold-hint">${esc(HOLD.find((h) => h[0] === s.hold)?.[2] || '')}</span>
          <div class="al-seg" role="radiogroup" aria-label="While you play">${HOLD.map(([v, l]) => `<button role="radio" data-hold="${v}" aria-checked="${s.hold === v}" class="${s.hold === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div></div></div>
        <div class="al-row"><div class="al-t"><b>No sound</b><span>Alerts show without the Windows notification sound.</span></div><label class="toggle"><input type="checkbox" id="al-silent" ${s.silent ? 'checked' : ''} aria-label="No sound"><i></i></label></div>
      </div>
      <div class="al-feeds">
        <div class="al-feed"><h3>Coming up</h3><div id="al-up" class="al-list"><p class="al-empty">Working it out…</p></div></div>
        <div class="al-feed"><h3>Recent</h3><div id="al-log" class="al-list"></div></div>
      </div>`;
    wire(); paintHead(); paintFeeds();
  }
  function paintHead() {
    const st = el.querySelector('#al-state'); if (!st) return;
    const snoozed = s.snooze && Date.now() < s.snooze;
    st.innerHTML = snoozed
      ? `<span class="al-pill snooze">Snoozed until ${esc(new Date(s.snooze).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}${new Date(s.snooze).toDateString() !== new Date().toDateString() ? ' tomorrow' : ''}</span><button class="button-grey btn-sm" data-snooze="0">Resume</button>`
      : `<button class="button-grey btn-sm" data-snooze="60">Snooze 1 hour</button><button class="button-grey btn-sm" data-snooze="morning">Until tomorrow</button>`;
    st.querySelectorAll('[data-snooze]').forEach((b) => b.onclick = () => {
      const v = b.dataset.snooze;
      if (v === '0') s.snooze = 0;
      else if (v === 'morning') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); s.snooze = d.getTime(); }
      else s.snooze = Date.now() + Number(v) * 60000;
      paintHead(); save(s.snooze ? 'Alerts snoozed. They will wait and arrive together.' : 'Alerts resumed');
    });
    const c = el.querySelector('#al-count'); if (c) c.textContent = `${GROUPS.reduce((n, g) => n + g.rows.filter((r) => on(r[0])).length, 0)} of ${GROUPS.reduce((n, g) => n + g.rows.length, 0)}`;
  }
  async function paintFeeds() {
    const [up, st] = await Promise.all([window.fc.alerts.upcoming().catch(() => []), window.fc.alerts.get().catch(() => ({ history: [] }))]);
    if (!live) return;
    const u = el.querySelector('#al-up'), l = el.querySelector('#al-log'); if (!u) return;
    u.innerHTML = up.length ? up.map((e) => `<div class="al-item"><span class="al-dot ${e.kind.split('.')[0]}"></span><div><b>${esc(e.title)}</b><span>${esc(when(e.at))}</span></div></div>`).join('') : '<p class="al-empty">Nothing scheduled. Shop and Fortnite alerts arrive as things happen.</p>';
    const hist = (st.history || []).slice(0, 8);
    l.innerHTML = hist.length ? hist.map((a) => `<div class="al-item"><span class="al-dot ${String(a.kind).split('.')[0]}"></span><div><b>${esc(a.title)}</b><span>${esc(timeAgo(a.at))}${a.held ? ` · waiting (${a.held === 'quiet' ? 'quiet hours' : a.held === 'snooze' ? 'snoozed' : a.held === 'match' ? 'in a match' : 'Fortnite open'})` : a.late ? ' · held, then sent' : ''}</span></div></div>`).join('') : '<p class="al-empty">No alerts yet. Press a bell to see what one looks like.</p>';
  }
  function wire() {
    el.querySelectorAll('[data-on]').forEach((i) => i.onchange = () => {
      const [g, k] = i.dataset.on.split('.'); s[g][k] = i.checked;
      const r = i.closest('.al-row'); r.classList.toggle('off', !i.checked); r.querySelector('.al-sel')?.toggleAttribute('disabled', !i.checked);
      save(); paintHead();
    });
    el.querySelectorAll('[data-extra]').forEach((x) => x.onchange = () => { const p = EXTRA[x.dataset.extra].path; s[p[0]][p[1]] = Number(x.value); save('Saved'); setTimeout(paintFeeds, 400); });
    el.querySelectorAll('[data-try]').forEach((b) => b.onclick = async () => { b.classList.remove('rung'); void b.offsetWidth; b.classList.add('rung'); await window.fc.alerts.test(b.dataset.try); setTimeout(paintFeeds, 300); });
    el.querySelector('#al-quiet').onchange = (e) => { s.quiet.on = e.target.checked; const r = e.target.closest('.al-row'); r.classList.toggle('off', !s.quiet.on); r.querySelectorAll('.al-time').forEach((t) => t.disabled = !s.quiet.on); save(); };
    el.querySelectorAll('.al-time').forEach((t) => t.onchange = () => { if (t.value) { s.quiet[t.dataset.q] = t.value; save('Quiet hours saved'); } });
    el.querySelectorAll('[data-hold]').forEach((b) => b.onclick = () => {
      s.hold = b.dataset.hold;
      el.querySelectorAll('[data-hold]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
      el.querySelector('#al-hold-hint').textContent = HOLD.find((h) => h[0] === s.hold)[2];
      save();
    });
    el.querySelector('#al-silent').onchange = (e) => { s.silent = e.target.checked; save(); };
  }
  window.fc.alerts.get().then((st) => { if (!live) return; s = st.settings; paint(); });
  const t = setInterval(paintFeeds, 30000);
  return () => { live = false; clearInterval(t); };
}
