// Your Fortnite: the connected Epic account, read-only. Quest progress, set completion and season history from the
// last profile sync; the locker lives in Cosmetics. Nothing here changes the account.
import { esc, navigate, toast, setShare } from '../app.js';
import { loadCosmetics } from '../lib/api.js';
import { rarityColor, vb } from '../lib/ui.js';
import { showCosmetic } from '../lib/detail.js';
import { openShare } from '../lib/share.js';
import { showcase, showcaseChoices } from '../lib/showcase.js';

const REDEEM = 'https://www.epicgames.com/redeem';
const view = { tab: 'quests', showDone: false, setSort: 'close' };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const money = (n, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n); } catch { return '$' + Math.round(n).toLocaleString(); } };
const day = 864e5;
const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const ago = (t) => { const d = Math.floor((Date.now() - t) / day); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : d < 365 ? `${Math.floor(d / 30)} months ago` : `${Math.floor(d / 365)} years ago`; };
const left = (iso) => { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return ''; const h = Math.floor(ms / 36e5); return h >= 48 ? `${Math.floor(h / 24)} days left` : h >= 1 ? `${h} h left` : `${Math.max(1, Math.floor(ms / 6e4))} min left`; };

const ICON = {
  level: '<svg viewBox="0 0 24 24"><path d="M12 2.8l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.4l-5.4 2.9 1.2-6-4.5-4.2 6.1-.7z"/></svg>',
  pass: '<svg viewBox="0 0 24 24"><path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v3a2.5 2.5 0 0 0 0 5v3a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-3a2.5 2.5 0 0 0 0-5z"/><path d="M14 5v14" stroke-dasharray="2 2.2"/></svg>',
  wins: '<svg viewBox="0 0 24 24"><path d="M4 8l4 3 4-6 4 6 4-3-1.5 10h-13z"/><path d="M5.5 20.5h13"/></svg>',
  locker: '<svg viewBox="0 0 24 24"><path d="M12 6a2 2 0 1 1 2 2c-1 0-2 .7-2 2v.5"/><path d="M12 10.5L3.5 16a1.5 1.5 0 0 0 .8 2.8h15.4a1.5 1.5 0 0 0 .8-2.8z"/></svg>',
  vbucks: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 8l3.5 8 3.5-8"/></svg>',
};

// Quests. Names and goals come from the game files once Polaris has read them; until then the id is tidied up.
function prettyQuest(id) {
  return id.replace(/^(quest|q)_/i, '').replace(/^s\d+_/i, '').replace(/^sparks(quest_)?/i, 'festival_').split('_').filter(Boolean)
    .map(w => ({ bp: 'Battle Pass', br: 'BR', juno: 'LEGO', nxs: 'Nexus', xp: 'XP', poi: 'POI', ltm: 'LTM', festival: 'Festival' }[w.toLowerCase()] || (w[0].toUpperCase() + w.slice(1)))).join(' ');
}
// a quest chain: the same id without its step number, so a 5-step chain is one row
const chainOf = (id) => id.toLowerCase().replace(/_(bonus|q|p|step|stage)?\d+[a-z]?$/i, '').replace(/_(bonus|q|p)\d+[a-z]?$/i, '');
const stepOf = (id) => { const m = /(\d+)[a-z]?$/.exec(id); return m ? +m[1] : 0; };
// quests of one chain fold into one row with steps; quests that run side by side (more than one active) keep a row each
function foldQuests(quests) {
  const chains = new Map();
  for (const q of quests) { const k = chainOf(q.id); if (!chains.has(k)) chains.set(k, []); chains.get(k).push(q); }
  const groups = [];
  for (const [k, list] of chains) {
    if (list.filter(q => q.state === 'Active').length > 1) for (const q of list) groups.push([q.id.toLowerCase(), [q]]);
    else groups.push([k, list]);
  }
  return groups.map(([k, list]) => {
    list.sort((x, y) => stepOf(x.id) - stepOf(y.id));
    const cur = list.find(q => q.state === 'Active') || list[list.length - 1];
    const finished = list.every(q => q.state === 'Claimed');
    return { k, list, cur, finished, rep: cur };
  });
}
// trackers and gates the game never shows in its quest tab
const INTERNAL = /hidden|_gate|gate\d*$|granter|tracker|_toast|purchasegate|milestone_bonusgoal/i;
// Epic's QuestCategory tag -> the mode a quest belongs to, and the group it sits in
const MODE = [['Festival', /^Sparks/i], ['LEGO', /^Juno/i], ['Ranked', /^Habanero|Ranked/i], ['Sidekicks', /^Mimosa/i], ['Creative', /^FNE/i], ['Save the World', /^STW/i], ['Battle Royale', /^BR\./i], ['Other modes', /^(BB|ForbiddenFruit|SquareClub|Figment)/i]];
const modeOf = (cat) => (MODE.find(([, re]) => re.test(cat || '')) || [''])[0];
const CAT_GROUPS = [
  ['Daily', (c) => /(^|\.)(Daily|Dailies)(\.|$)|UniversalDailies|DailyCreative/i.test(c)],
  ['Weekly', (c) => /Weekly|Weeklies/i.test(c)],
  ['Battle Pass', (c) => /^BR\.S\d+\.(BattlePass|BonusGoals)/i.test(c)],
  ['Story', (c) => /Narrative/i.test(c)],
  ['Ranked', (c) => /^Habanero|Ranked/i.test(c)],
  ['Festival', (c) => /^Sparks/i.test(c)],
  ['LEGO', (c) => /^Juno/i.test(c)],
  ['Sidekicks', (c) => /^Mimosa/i.test(c)],
  ['Map mastery', (c) => /MapMastery/i.test(c)],
  ['Other modes', (c) => /^(BB|ForbiddenFruit|SquareClub|Figment|FNE)/i.test(c)],
  ['Save the World', (c) => /^STW/i.test(c)],
];
const QUEST_GROUPS = [
  ['Daily', (q) => /daily/i.test(q.bucket + q.id)],
  ['Weekly', (q) => /weekly/i.test(q.bucket + q.id)],
  ['Battle Pass', (q) => /_bp_|battlepass|progressiontrack/i.test(q.id)],
  ['Story', (q) => /story/i.test(q.id)],
  ['Ranked', (q) => /ranked/i.test(q.id)],
  ['Festival', (q) => /sparks/i.test(q.id)],
  ['LEGO', (q) => /juno/i.test(q.id)],
  ['Events and collabs', () => true],
];

export async function renderAccount(root) {
  const st = await window.fc.epic.state().catch(() => null);
  const a = st?.account;
  if (!st?.connected || !a) {
    root.innerHTML = `<div class="acc-empty">
      <div class="acc-empty-star"></div>
      <h1>Your Fortnite, in Polaris</h1>
      <p>Connect your Epic account and Polaris shows your quest progress, how close you are to finishing every set and every season you have played. Read-only: it never changes anything on your account.</p>
      <div class="acc-empty-acts"><button class="button" id="acc-connect">Connect Epic account</button><button class="button-grey" id="acc-play">Play Fortnite</button></div>
    </div>`;
    root.querySelector('#acc-connect').onclick = () => (window.__webSignIn ? window.__webSignIn().then(() => navigate('account'), () => {}) : navigate('settings'));
    root.querySelector('#acc-play').onclick = play;
    return;
  }

  const [all, locker, questData, careerData, names, valueData] = await Promise.all([loadCosmetics(), window.fc.epic.locker(), window.fc.epic.quests(), window.fc.epic.career(), window.fc.epic.questNames?.().catch(() => null), window.fc.epic.value?.().catch(() => null)]);
  const meta = locker?.meta || {};
  const byId = new Map(all.map(c => [c.id.toLowerCase(), c]));
  const ownedSet = new Set(locker?.ids || []);
  const owned = (locker?.ids || []).map(id => byId.get(id)).filter(Boolean);
  const got = (c) => meta[c.id.toLowerCase()]?.[0] || 0;
  const outfits = owned.filter(c => c.type?.value === 'outfit' && (c.images?.icon || c.images?.smallIcon));
  const favs = outfits.filter(c => meta[c.id.toLowerCase()]?.[1]).sort((x, y) => got(y) - got(x));
  const lineup = (favs.length >= 5 ? favs : [...favs, ...outfits.filter(c => !favs.includes(c)).sort((x, y) => got(y) - got(x))]).slice(0, 5);
  const seasons = (careerData?.seasons || []).filter(s => s.level != null);
  const N = names || {};
  const hasNames = Object.keys(N).length > 0;
  const visible = (q) => !INTERNAL.test(q.id) && (!hasNames || !(q.id.toLowerCase() in N) || !!N[q.id.toLowerCase()].name);
  const quests = (questData?.quests || []).filter(visible);
  const passTarget = a.bookLevel != null && a.bookLevel >= 100 ? 200 : 100;

  const tile = (icon, value, label, extra = '', cls = '') => value == null ? '' : `<div class="acc-tile ${cls}"><div class="acc-tile-i">${icon}</div><b>${value}</b><span>${label}</span>${extra}</div>`;
  // centre the favourite, then alternate outwards: 4 2 0 1 3
  const order = [3, 1, 0, 2, 4].map(i => lineup[i]).filter(Boolean);
  root.innerHTML = `
    <section class="acc-hero">
      <div class="acc-hero-body">
        <div class="acc-kicker"><i></i>Synced ${a.lastSync ? ago(Date.parse(a.lastSync)) : 'never'}</div>
        <h1 class="acc-name">${esc(a.displayName || 'Your account')}</h1>
        ${a.crewUntil ? `<div class="acc-crew"><svg viewBox="0 0 24 24"><path d="M4 8l4 3 4-6 4 6 4-3-1.5 10h-13z"/></svg>Fortnite Crew until ${esc(fmtDate(a.crewUntil))}</div>` : ''}
        <div class="acc-hero-acts">
          <button class="acc-play" id="acc-play"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg><span>Play</span></button>
          <button class="acc-ghost" id="acc-locker">Open locker</button>
          <button class="acc-ghost" id="acc-showcase">Showcase</button>
          <button class="acc-ghost" id="acc-wrapped">Wrapped</button>
          <button class="acc-ghost" id="acc-redeem">Redeem a code</button>
          <button class="acc-ghost icon" id="acc-sync" title="Sync with Epic now"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4"/></svg></button>
        </div>
      </div>
      <div class="acc-lineup" aria-hidden="true">${order.map((c, i) => `<div class="acc-fig p${[3, 1, 0, 2, 4][i]}" style="--rc:${rarityColor(c)}"><img src="${esc(c.images.icon || c.images.smallIcon)}" alt=""></div>`).join('')}</div>
    </section>
    <section class="acc-tiles">
      ${tile(ICON.level, a.level != null ? a.level.toLocaleString() : null, 'Account level')}
      ${tile(ICON.pass, a.bookLevel, 'Battle Pass level', `<div class="acc-tile-bar"><i style="width:${Math.min(100, Math.round((a.bookLevel || 0) / passTarget * 100))}%"></i></div><small>${a.bookLevel >= passTarget ? 'Maxed' : `${passTarget - a.bookLevel} to level ${passTarget}`}</small>`, 'pass')}
      ${tile(ICON.wins, a.lifetimeWins != null ? a.lifetimeWins.toLocaleString() : null, 'Lifetime wins', '', 'wins')}
      ${tile(ICON.locker, owned.length.toLocaleString(), 'Cosmetics', `<small>${outfits.length.toLocaleString()} outfits</small>`)}
      ${tile(ICON.vbucks, a.vbucks != null ? a.vbucks.toLocaleString() : null, 'V-Bucks', '', 'vb')}
    </section>
    <nav class="acc-tabs" role="tablist">
      <button data-tab="quests">Quests<span>${foldQuests(quests).filter(r => !r.finished).length}</span></button>
      <button data-tab="sets">Sets</button>
      <button data-tab="career">Career<span>${seasons.length}</span></button>
      <button data-tab="value">Locker value</button>
    </nav>
    <div id="acc-body"></div>
    <p class="acc-foot">Read-only, from your last sync. Equip, pin, reroll and claim inside Fortnite.</p>`;

  root.querySelector('#acc-play').onclick = play;
  let questRows = [], questCount = null;
  setShare(() => {
    const recent = owned.filter(c => got(c)).sort((x, y) => got(y) - got(x));
    const ci = (c) => ({ img: c.images?.icon || c.images?.smallIcon || '', name: c.name, rc: rarityColor(c) });
    const sets = new Map(); for (const c of all) { const k = c.set?.value; if (!k) continue; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(c); }
    const full = [...sets.entries()].filter(([, items]) => items.length > 1 && items.every(c => ownedSet.has(c.id.toLowerCase()))).sort((x, y) => y[1].length - x[1].length);
    const started = [...sets.values()].filter(items => items.length > 1 && items.some(c => ownedSet.has(c.id.toLowerCase()))).length;
    const prof = [{ v: a.level != null ? a.level.toLocaleString() : null, k: 'account level' }, { v: a.bookLevel, k: 'pass level' }, { v: a.lifetimeWins != null ? a.lifetimeWins.toLocaleString() : null, k: 'wins' }, { v: owned.length.toLocaleString(), k: 'cosmetics' }];
    const careerChoice = { key: 'c', group: 'Your Fortnite', label: 'Career', hint: 'The level you reached every season', build: () => ({ kind: 'list', file: 'career', kicker: 'Fortnite career', title: (a.displayName ? a.displayName + "'s" : 'My') + ' seasons', subtitle: seasons.length + ' seasons on record' + (a.lifetimeWins != null ? ', ' + a.lifetimeWins.toLocaleString() + ' wins.' : '.'), stats: [{ v: seasons.length, k: 'seasons played' }, { v: Math.max(0, ...seasons.map(x => x.level)), k: 'best season level' }, { v: a.level != null ? a.level.toLocaleString() : null, k: 'account level' }], sections: [{ type: 'bars', title: 'Level reached each season', bars: seasons.map(x => ({ label: x.season, value: x.level, best: x.level === Math.max(...seasons.map(y => y.level)) })), caption: "By Epic's season number." }] }) };
    const questChoice = { key: 'q', group: 'Your Fortnite', label: 'Quests', hint: 'Your quests and how far along they are', build: () => ({ kind: 'list', file: 'quests', kicker: 'Quests', title: (a.displayName ? a.displayName + "'s" : 'My') + ' quests', subtitle: 'Progress as of ' + (a.lastSync ? new Date(a.lastSync).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'the last sync') + '.', stats: [{ v: questCount ? questCount.active : questRows.filter(r => !r.done).length, k: 'active' }, { v: questRows.filter(r => !r.done && r.bar > 0).length, k: 'started' }, { v: questCount ? questCount.finished : questRows.filter(r => r.done).length, k: 'finished' }], sections: [{ type: 'rows', cols: 2, rows: [...questRows].sort((x, y) => (y.done - x.done) || ((y.bar || 0) - (x.bar || 0))).slice(0, 22), more: Math.max(0, questRows.length - 22) }], empty: 'Open the Quests tab first.' }) };
    const profileChoices = [
      { key: 'p', group: 'Your Fortnite', label: 'Profile', hint: 'Level, wins, a lineup of your outfits', build: () => ({ kind: 'profile', file: 'profile', kicker: 'Fortnite profile', title: a.displayName || 'My Fortnite', subtitle: outfits.length.toLocaleString() + ' outfits, ' + full.length + ' complete sets, ' + seasons.length + ' seasons played.', lineup: lineup.map(c => ({ img: c.images.icon || c.images.smallIcon, rc: rarityColor(c) })), stats: prof, sections: [{ title: 'Latest in my locker', items: recent.slice(0, 16).map(ci) }] }) },
      { key: 's', group: 'Your Fortnite', label: 'Sets', hint: 'Every set you own in full, as tiles', build: () => ({ kind: 'list', file: 'sets', kicker: 'Set collector', title: (a.displayName ? a.displayName + "'s" : 'My') + ' complete sets', subtitle: 'Every piece owned, biggest sets first.', stats: [{ v: full.length, k: 'sets complete' }, { v: started, k: 'sets started' }], sections: [{ title: '', items: full.map(([name, items]) => ({ ...ci(items.find(c => c.type?.value === 'outfit') || items[0]), name, tag: items.length + '/' + items.length })) }], empty: 'No complete sets yet.' }) },
    ];
    const valueChoice = { key: 'v', group: 'Your Fortnite', label: 'Locker value', hint: 'What you paid, from Epic’s purchase record', build: () => {
      const v = valueData; if (!v) return { kind: 'list', file: 'locker-value', title: 'Locker value', sections: [], empty: 'Sync with Epic first.' };
      const cur = v.money.currency, since = v.since ? new Date(v.since).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : null;
      const bought = [...v.money.bundles, ...v.money.unpriced].map(b => { const c = lead(b.ids); return c ? { ...ci(c), name: b.title || c.name, price: b.price != null ? money(b.price, cur) : undefined, money: true, tag: b.count > 1 ? '×' + b.count : undefined } : null; }).filter(Boolean);
      const big = v.biggest.map(b => { const c = lead(b.ids); return c ? { ...ci(c), price: b.paid.toLocaleString() } : null; }).filter(Boolean);
      return { kind: 'list', file: 'locker-value', kicker: 'Locker value', title: (a.displayName ? a.displayName + "'s" : 'My') + ' locker', subtitle: owned.length.toLocaleString() + ' cosmetics. What I paid' + (since ? ' since ' + since : '') + ", from Epic's purchase record.",
        stats: [{ v: v.vbucks.spent.toLocaleString(), k: 'V-Bucks spent' }, v.money.total ? { v: money(v.money.total, cur), k: 'in real money' } : null, { v: v.vbucks.free.toLocaleString(), k: 'free from the shop' }, { v: owned.length.toLocaleString(), k: 'cosmetics' }].filter(Boolean),
        sections: [bought.length ? { title: 'Bought with real money', items: bought } : null, big.length ? { title: 'Biggest V-Bucks buys', items: big.slice(0, bought.length ? 16 : 24) } : null].filter(Boolean),
        empty: 'Nothing bought on this account yet.' };
    } };
    const byTab = { quests: [questChoice, ...profileChoices, careerChoice, valueChoice], sets: [profileChoices[1], profileChoices[0], questChoice, careerChoice, valueChoice], career: [careerChoice, ...profileChoices, questChoice, valueChoice], value: [valueChoice, ...profileChoices, questChoice, careerChoice] }[view.tab] || [...profileChoices, questChoice, careerChoice, valueChoice];
    openShare({ title: 'Share your Fortnite', who: a.displayName || '', choices: [...byTab, ...showcaseChoices({ all, locker, who: a.displayName || '' })] });
  });
  root.querySelector('#acc-showcase').onclick = () => showcase({ all, locker, who: a.displayName || '' });
  root.querySelector('#acc-redeem').onclick = () => window.fc.open(REDEEM);
  root.querySelector('#acc-locker').onclick = async () => { await window.fc.store.set('cosmeticsSource', 'owned'); navigate('cosmetics'); };
  root.querySelector('#acc-sync').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; b.classList.add('spin'); try { await window.fc.epic.sync(); navigate('account'); } catch { toast('Could not reach Epic right now.'); b.disabled = false; b.classList.remove('spin'); } };
  const body = root.querySelector('#acc-body');
  root.querySelector('#acc-wrapped').onclick = () => navigate('wrapped');
  const tabs = root.querySelectorAll('[data-tab]');
  const show = () => { tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === view.tab)); ({ quests: drawQuests, sets: drawSets, career: drawCareer, value: drawValue })[view.tab](); };
  tabs.forEach(t => t.onclick = () => { view.tab = t.dataset.tab; show(); });

  // ---- quests: chains folded into one row, progress as of the last sync
  function drawQuests() {
    questRows = []; let curGroup = ''; let sharing = true;
    const info = (q) => N[q.id.toLowerCase()] || null;
    const total = (q) => { const n = info(q); return n?.objectives?.length ? n.objectives.reduce((t, o) => t + (o.count || 1), 0) : null; };
    const done = (q) => { const n = info(q); if (!n?.objectives?.length) return Object.values(q.progress).reduce((t, v) => t + v, 0); return n.objectives.reduce((t, o) => t + Math.min(o.count || 1, q.progress[o.key] ?? 0), 0); };
    const pinned = questData?.pinned;
    // chains
    const rows = foldQuests(quests);
    const shown = rows.filter(r => view.showDone || !r.finished);
    let mixed = false;
    const row = (r) => {
      const q = r.cur, n = info(q), tot = total(q), cur = done(q), claimed = r.finished;
      const pct = claimed ? 100 : tot ? Math.min(100, Math.round(cur / tot * 100)) : 0;
      const steps = r.list.length > 1 ? r.list : null;
      const title = n?.name || prettyQuest(r.list.length > 1 ? r.k : q.id);
      if (sharing) questRows.push({ label: title, tag: curGroup, value: claimed ? 'Done' : tot ? Math.min(cur, tot).toLocaleString() + ' / ' + tot.toLocaleString() : '', bar: claimed ? 1 : tot ? Math.min(1, cur / tot) : null, done: claimed });
      return `<div class="acc-q ${claimed ? 'done' : ''} ${q.g && q.g === pinned ? 'pinned' : ''}">
        <div class="acc-q-top"><b title="${esc(title)}${n?.desc ? ' · ' + esc(n.desc) : ''}">${mixed && modeOf(n?.category) ? `<i class="acc-q-mode m-${modeOf(n.category).toLowerCase().replace(/\s+/g, '-')}">${esc(modeOf(n.category))}</i>` : ''}${esc(title)}</b><span>${claimed ? 'Done' : tot ? `${Math.min(cur, tot).toLocaleString()} / ${tot.toLocaleString()}` : cur ? `${cur.toLocaleString()} so far` : ''}</span></div>
        ${steps ? `<div class="acc-q-steps" title="Step ${r.list.indexOf(q) + 1} of ${steps.length}">${steps.map(s => `<i class="${s.state === 'Claimed' ? 'done' : s === q ? 'now' : ''}">${s === q && !claimed ? `<em style="width:${pct}%"></em>` : ''}</i>`).join('')}</div>` : `<div class="acc-q-bar"><i style="width:${pct}%"></i></div>`}
        <div class="acc-q-meta">${steps ? `Step ${Math.min(r.list.indexOf(q) + 1, steps.length)} of ${steps.length}` : ''}${n?.xp ? `${steps ? ' · ' : ''}${n.xp.toLocaleString()} XP` : ''}${q.expires && !claimed ? `${steps || n?.xp ? ' · ' : ''}${left(q.expires)}` : ''}</div>
      </div>`;
    };
    const ORDER = [...CAT_GROUPS.map(([l]) => l), ...QUEST_GROUPS.map(([l]) => l)].filter((l, i, a) => a.indexOf(l) === i);
    const byGroup = new Map(ORDER.map(l => [l, []]));
    const groupOf = (q) => { const c = info(q)?.category; if (c) { const g = CAT_GROUPS.find(([, t]) => t(c)); if (g) return g[0]; } return QUEST_GROUPS.find(([, t]) => t(q))[0]; };
    for (const r of shown) byGroup.get(groupOf(r.rep)).push(r);
    const groups = [...byGroup.entries()].map(([l, items]) => ({ l, items }));
    const pinnedRow = rows.find(r => r.list.some(q => q.g && q.g === pinned));
    const finishedCount = rows.filter(r => r.finished).length;
    questCount = { active: rows.length - finishedCount, finished: finishedCount };
    body.innerHTML = `
      <p class="acc-line"><b>${rows.length - finishedCount}</b> active · <b>${finishedCount}</b> finished${questData?.rerolls != null ? ` · <b>${questData.rerolls}</b> daily reroll${questData.rerolls === 1 ? '' : 's'} left` : ''}</p>
      ${!hasNames ? '<div class="acc-note">Quest names and goals come from your game files. Polaris reads them the next time it can with Fortnite closed; until then you see Epic\'s internal ids.</div>' : ''}
      ${pinnedRow && !pinnedRow.finished ? `<div class="acc-q-pinned"><div class="acc-kicker">Pinned</div>${(sharing = false, row(pinnedRow))}${(sharing = true, '')}</div>` : ''}
      <div class="acc-qgroups">${groups.filter(g => g.items.length).map(g => { mixed = g.l === 'Daily' || g.l === 'Weekly'; curGroup = g.l; return `<section class="acc-qg"><h3>${esc(g.l)}<span>${g.items.length}</span></h3><div class="acc-qs">${g.items.sort((x, y) => x.finished - y.finished || (Date.parse(y.cur.changed || 0) - Date.parse(x.cur.changed || 0))).map(row).join('')}</div></section>`; }).join('') || '<p class="empty">No quests right now.</p>'}</div>
      ${finishedCount ? `<button class="acc-more" id="acc-done">${view.showDone ? 'Hide finished quests' : `Show ${finishedCount} finished`}</button>` : ''}`;
    const b = body.querySelector('#acc-done'); if (b) b.onclick = () => { view.showDone = !view.showDone; drawQuests(); };
  }

  // ---- sets: how much of every set you own, closest to complete first
  function drawSets() {
    const sets = new Map();
    for (const c of all) { const k = c.set?.value; if (!k) continue; if (!sets.has(k)) sets.set(k, { name: k, items: [] }); sets.get(k).items.push(c); }
    const rows = [...sets.values()].map(s => ({ ...s, have: s.items.filter(c => ownedSet.has(c.id.toLowerCase())).length })).filter(s => s.have > 0 && s.items.length > 1);
    const sorters = { close: (x, y) => (y.have / y.items.length) - (x.have / x.items.length) || y.items.length - x.items.length, size: (x, y) => y.items.length - x.items.length, name: (x, y) => x.name.localeCompare(y.name) };
    const open = rows.filter(s => s.have < s.items.length).sort(sorters[view.setSort]);
    const complete = rows.filter(s => s.have === s.items.length).sort((x, y) => y.items.length - x.items.length);
    const card = (s) => {
      const full = s.have === s.items.length, missing = s.items.filter(c => !ownedSet.has(c.id.toLowerCase()));
      const shown = (full ? s.items : missing), extra = shown.length - 7;
      return `<div class="acc-set ${full ? 'done' : ''}" style="--p:${Math.round(s.have / s.items.length * 100)}%">
        <div class="acc-set-h"><b>${esc(s.name)}</b><span>${s.have} of ${s.items.length}</span></div>
        <div class="acc-set-bar"><i></i></div>
        <div class="acc-set-label">${full ? 'Complete' : `${missing.length} to go`}</div>
        <div class="acc-set-items">${shown.slice(0, extra > 0 ? 6 : 7).map(c => `<button data-c="${esc(c.id)}" title="${esc(c.name)}" style="--rc:${rarityColor(c)}"><img loading="lazy" src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt=""></button>`).join('')}${extra > 0 ? `<span>+${extra + 1}</span>` : ''}</div>
      </div>`;
    };
    body.innerHTML = `
      <div class="acc-sets-head"><p><b>${complete.length}</b> complete, <b>${open.length}</b> started. Each card shows what you are still missing.</p>
        <select class="filter-select quiet" id="acc-setsort"><option value="close">Closest to complete</option><option value="size">Biggest sets</option><option value="name">A to Z</option></select></div>
      <div class="acc-sets">${open.slice(0, 48).map(card).join('')}</div>
      ${complete.length ? `<h3 class="acc-sub">Complete<span>${complete.length}</span></h3><div class="acc-sets">${complete.slice(0, 48).map(card).join('')}</div>` : ''}`;
    body.querySelector('#acc-setsort').value = view.setSort;
    body.querySelector('#acc-setsort').onchange = (e) => { view.setSort = e.target.value; drawSets(); };
    body.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const c = byId.get(b.dataset.c.toLowerCase()); if (c) showCosmetic(c); });
  }

  // ---- locker value: what the account paid, from Epic's purchase record
  function lead(ids) { const cs = (ids || []).map(id => byId.get(id)).filter(Boolean); return cs.find(c => c.type?.value === 'outfit') || cs[0] || null; }
  function drawValue() {
    const v = valueData;
    if (!v) {
      if (window.__web) { body.innerHTML = '<div class="lv-empty"><p>Locker value is in the Windows app: it prices what you bought with real money from Epic’s store, which the website can’t reach.</p></div>'; return; }
      body.innerHTML = '<div class="lv-empty"><p>Polaris works this out from your purchase record on the next sync.</p><button class="button-grey" id="lv-sync">Sync now</button></div>';
      body.querySelector('#lv-sync').onclick = () => root.querySelector('#acc-sync').click();
      return;
    }
    const cur = v.money.currency;
    const since = v.since ? new Date(v.since).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : null;
    let region = v.country; try { region = new Intl.DisplayNames(undefined, { type: 'region' }).of(v.country); } catch { /* keep the code */ }
    const packs = v.money.packs.reduce((n, p) => n + p.count, 0), bundles = [...v.money.bundles, ...v.money.unpriced];
    const bundleN = bundles.reduce((n, b) => n + b.count, 0);
    const parts = [packs ? plural(packs, 'V-Bucks pack') : '', bundleN ? plural(bundleN, 'bundle') : ''].filter(Boolean).join(' and ');
    const o = v.origin;
    const seg = [['vb', 'Bought with V-Bucks', o.vbucks], ['rm', 'Real-money bundles', o.money], ['free', 'Free from the shop', o.free], ['gift', 'Gifts', o.gifts], ['other', 'Passes, quests and events', o.other]].filter(x => x[2] > 0);
    const when = (d) => d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    const row = (b) => {
      const c = lead(b.ids);
      const art = b.ids.length ? (c ? `<span class="lv-art" style="--rc:${rarityColor(c)}"><img loading="lazy" src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt=""></span>` : '<span class="lv-art"></span>') : `<span class="lv-art vb">${vb()}</span>`;
      const title = b.ids.length ? (b.title || c?.name || 'Bundle') : `${b.vb.toLocaleString()} V-Bucks`;
      const sub = b.ids.length ? [plural(b.ids.length, 'item'), b.price == null ? 'no longer sold, so no price on record' : 'last bought ' + when(b.last)].join(' · ') : 'last bought ' + when(b.last);
      return `<div class="lv-row" ${c ? `data-c="${esc(c.id)}"` : ''}>${art}<div class="lv-row-t"><b>${esc(title)}</b><span>${esc(sub)}</span></div>${b.count > 1 ? `<span class="lv-x">×${b.count}</span>` : '<span class="lv-x"></span>'}<span class="lv-p">${b.price != null ? money(b.price * b.count, b.currency || cur) : '—'}</span></div>`;
    };
    const big = v.biggest.map(b => ({ b, c: lead(b.ids) })).filter(x => x.c).slice(0, 12);
    body.innerHTML = `
      <div class="lv-figs">
        <div class="lv-fig"><span>V-Bucks spent</span><b>${vb()}${v.vbucks.spent.toLocaleString()}</b><small>${plural(v.vbucks.purchases, 'purchase')}${since ? ' since ' + esc(since) : ''}</small></div>
        ${v.money.purchases ? `<div class="lv-fig"><span>Real money</span><b>${v.money.total ? money(v.money.total, cur) : '—'}</b><small>${esc(parts)}</small></div>` : ''}
        <div class="lv-fig quiet"><span>Free from the shop</span><b>${v.vbucks.free.toLocaleString()}</b><small>items claimed at no cost</small></div>
        ${v.gifts.received ? `<div class="lv-fig quiet"><span>Gifts received</span><b>${v.gifts.received.toLocaleString()}</b><small>${v.gifts.sent ? v.gifts.sent.toLocaleString() + ' sent' : 'from friends'}</small></div>` : ''}
      </div>
      <div class="lv-origin">
        <div class="lv-origin-h"><b>Where your ${o.total.toLocaleString()} cosmetics came from</b></div>
        <div class="lv-bar">${seg.map(([k, l, n]) => `<i class="${k}" style="flex-grow:${n}" title="${esc(l)}: ${n.toLocaleString()}"></i>`).join('')}</div>
        <div class="lv-legend">${seg.map(([k, l, n]) => `<span><i class="${k}"></i>${esc(l)} <b>${n.toLocaleString()}</b></span>`).join('')}</div>
      </div>
      ${packs + bundleN ? `<h3 class="acc-sub">Bought with real money<span>${v.money.total ? money(v.money.total, cur) : ''}</span></h3>
      <div class="lv-rows">${[...v.money.packs, ...v.money.bundles, ...v.money.unpriced].map(row).join('')}</div>` : ''}
      ${big.length ? `<h3 class="acc-sub">Biggest V-Bucks buys</h3>
      <div class="lv-big">${big.map(({ b, c }) => `<button class="lv-tile" data-c="${esc(c.id)}" style="--rc:${rarityColor(c)}"><span class="lv-tile-img"><img loading="lazy" src="${esc(c.images?.icon || c.images?.smallIcon || '')}" alt=""></span><b>${esc(c.name)}${b.ids.length > 1 ? ` <em>+${b.ids.length - 1}</em>` : ''}</b><span>${vb()}${b.paid.toLocaleString()}</span></button>`).join('')}</div>` : ''}
      <p class="lv-note">V-Bucks come from Epic's purchase record${since ? ', which starts ' + esc(since) : ''}, with refunds left out. Epic keeps no money amounts, so real-money buys are priced at today's Epic Games Store price${region ? ' for ' + esc(region) : ''}; older ones may have cost a little different.</p>`;
    body.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const c = byId.get(b.dataset.c.toLowerCase()); if (c) showCosmetic(c); });
  }

  // ---- career: the level reached in every season on record
  function drawCareer() {
    if (!seasons.length) { body.innerHTML = '<p class="empty">Epic has no past seasons on record for this account.</p>'; return; }
    const max = Math.max(...seasons.map(s => s.level), 1);
    const best = seasons.reduce((b, s) => s.level > b.level ? s : b, seasons[0]);
    const avg = Math.round(seasons.reduce((t, s) => t + s.level, 0) / seasons.length);
    const top = Math.ceil(max / 50) * 50, ticks = [0, top / 2, top];
    const every = Math.ceil(seasons.length / 14);
    body.innerHTML = `
      <div class="acc-career-stats">
        <div class="acc-stat"><b>${seasons.length}</b><span>Seasons played</span></div>
        <div class="acc-stat"><b>${best.level}</b><span>Best level · season ${best.season}</span></div>
        <div class="acc-stat"><b>${avg}</b><span>Average level</span></div>
        ${a.lifetimeWins != null ? `<div class="acc-stat"><b>${a.lifetimeWins.toLocaleString()}</b><span>Lifetime wins</span></div>` : ''}
      </div>
      <figure class="acc-chart">
        <div class="acc-chart-plot">
          <div class="acc-bars">${ticks.map(t => `<i class="acc-grid-line" style="bottom:${t / top * 100}%"><span>${t}</span></i>`).join('')}${seasons.map(s => `<div class="acc-bar ${s === best ? 'best' : ''}" tabindex="0" style="--h:${(s.level / top * 100).toFixed(2)}%"><i></i><div class="acc-tip"><b>Season ${s.season}</b>Level ${s.level}${s.book != null ? ` · pass ${s.book}` : ''}</div></div>`).join('')}</div>
          <div class="acc-chart-x">${seasons.map((s, i) => `<span>${i % every === 0 || i === seasons.length - 1 ? s.season : ''}</span>`).join('')}</div>
        </div>
      </figure>
      <figcaption class="acc-chart-cap">Level reached in each season, by Epic's season number. Hover a bar for details.</figcaption>`;
  }

  show();
}

let playBusy = false;
export async function play() {
  if (playBusy) return; playBusy = true;
  try {
    if (await window.fc.game.running()) { toast('Fortnite is already running.'); return; }
    await window.fc.game.play(); toast('Starting Fortnite through the Epic Games Launcher…');
  } catch { toast('Could not open the Epic Games Launcher. Is it installed?'); }
  finally { setTimeout(() => { playBusy = false; }, 4000); }
}
