import { api } from '../lib/api.js';
import { esc, navigate, setShare } from '../app.js';
import { openShare } from '../lib/share.js';

const MODES = [['overall', 'Overall'], ['solo', 'Solo'], ['duo', 'Duos'], ['trio', 'Trios'], ['squad', 'Squads'], ['ltm', 'LTMs']];
const INPUTS = [['all', 'All inputs'], ['keyboardMouse', 'Keyboard & Mouse'], ['gamepad', 'Controller'], ['touch', 'Touch']];
const state = { name: '', accountType: 'epic', timeWindow: 'lifetime', input: 'all' };

export async function renderStats(root) {
  const [recent, epic] = await Promise.all([window.fc.store.get('recentPlayers', []), window.fc.epic.state().catch(() => null)]);
  if (!state.name && epic?.account?.displayName) state.name = epic.account.displayName;
  if (!state.name && recent[0]) state.name = recent[0].name;
  root.innerHTML = `<div class="page-head"><h1>Player stats<div>Look up any Epic, PlayStation or Xbox name · <a href="#" id="back-settings">back to Settings</a></div></h1></div>
    <div class="inputs">
      <div class="search-wrap"><input class="input plain" id="name" placeholder="Epic display name" value="${esc(state.name)}" style="padding-left:39px"></div>
      <select class="filter-select" id="accountType"><option value="epic">Epic</option><option value="psn">PlayStation</option><option value="xbl">Xbox</option></select>
      <select class="filter-select" id="timeWindow"><option value="lifetime">Lifetime</option><option value="season">Current season</option></select>
      <button class="button" id="go">Look up</button>
    </div>
    ${recent.length ? `<div class="filters">${recent.slice(0, 8).map(r => `<button class="filter" data-recent="${esc(r.name)}" data-t="${esc(r.accountType)}">${esc(r.name)}</button>`).join('')}</div>` : ''}
    <div id="out"><p class="empty">Wins, win rate, K/D and a full per-mode breakdown for any player with public stats. Needs a free Fortnite-API key from Settings.</p></div>`;
  root.querySelector('#back-settings').onclick = (e) => { e.preventDefault(); navigate('settings'); };
  root.querySelector('#accountType').value = state.accountType; root.querySelector('#timeWindow').value = state.timeWindow;
  const out = root.querySelector('#out');

  async function lookup() {
    state.name = root.querySelector('#name').value.trim();
    state.accountType = root.querySelector('#accountType').value; state.timeWindow = root.querySelector('#timeWindow').value;
    if (!state.name) return;
    out.innerHTML = '<div class="loading">Fetching stats…</div>';
    try {
      const r = await api.stats(state.name, state.accountType, state.timeWindow);
      const list = [{ name: r.data.account.name, accountType: state.accountType }, ...recent.filter(x => x.name.toLowerCase() !== r.data.account.name.toLowerCase())].slice(0, 10);
      await window.fc.store.set('recentPlayers', list);
      draw(r.data);
    } catch (e) {
      if (e.message === 'NO_API_KEY' || e.status === 401) {
        out.innerHTML = `<div class="error">Stats need a free Fortnite-API key. <a href="#" id="to-settings">Add one in Settings</a> (takes a minute: sign in with Discord at dashboard.fortnite-api.com and copy the key).</div>`;
        out.querySelector('#to-settings').onclick = (ev) => { ev.preventDefault(); navigate('settings'); };
      } else if (e.status === 404) out.innerHTML = `<div class="error">No player named “${esc(state.name)}” found on ${state.accountType.toUpperCase()}.</div>`;
      else if (e.status === 403) out.innerHTML = `<div class="error">${esc(state.name)} has public stats turned off in their Fortnite settings.</div>`;
      else out.innerHTML = `<div class="error">${esc(e.message)}</div>`;
    }
  }

  function draw(d) {
    const stats = d.stats || {};
    const pick = () => stats[state.input] || stats.all || {};
    const fmt = (n, dec = 0) => n === undefined || n === null ? '—' : Number(n).toLocaleString(undefined, { maximumFractionDigits: dec, minimumFractionDigits: dec });
    const hours = (m) => m === undefined ? '—' : `${Math.round(m / 60).toLocaleString()} h`;
    const ov = (stats.all || {}).overall || {};
    out.innerHTML = `
      <div style="display:flex;align-items:center;gap:16px;margin:8px 0 4px">
        <div style="width:100%"><div class="fn-detail-name">${esc(d.account.name)}</div><div class="grey" style="margin:2px 0 0;font-size:14px">${state.timeWindow === 'season' ? 'Current season' : 'Lifetime'}${d.battlePass ? ` · Battle Pass level ${d.battlePass.level}` : ''}</div></div>
      </div>
      <div class="stats-row">
        ${big(ov.wins, 0, '', 'wins')}${big(ov.winRate, 2, '%', 'win rate')}${big(ov.kd, 2, '', 'K/D')}${big(ov.kills, 0, '', 'eliminations')}${big(ov.matches, 0, '', 'matches')}${big(ov.minutesPlayed === undefined ? undefined : Math.round(ov.minutesPlayed / 60), 0, ' h', 'played')}${big(ov.playersOutlived, 0, '', 'players outlived')}
      </div>
      <div class="filters">${INPUTS.filter(([k]) => stats[k]).map(([k, l]) => `<button class="filter ${state.input === k ? 'active' : ''}" data-input="${k}">${l}</button>`).join('')}</div>
      ${modeTable()}`;
    out.querySelectorAll('[data-input]').forEach(c => c.onclick = () => { state.input = c.dataset.input; draw(d); });
    setShare(() => {
      const p = pick(), o = p.overall || {};
      const inputLabel = (INPUTS.find(([k]) => k === state.input) || ['', 'All inputs'])[1];
      const modes = MODES.filter(([k]) => k !== 'overall' && p[k]);
      openShare({ title: 'Share these stats', choices: [{ key: 's', label: d.account.name, build: () => ({ kind: 'list', file: 'stats-' + d.account.name, kicker: (state.timeWindow === 'season' ? 'Current season' : 'Lifetime') + ' · ' + inputLabel, title: d.account.name, subtitle: (d.battlePass?.level ? 'Battle Pass level ' + d.battlePass.level + '. ' : '') + fmt(o.matches) + ' matches, ' + hours(o.minutesPlayed) + ' played.', stats: [{ v: fmt(o.wins), k: 'wins' }, { v: fmt(o.winRate, 2) + '%', k: 'win rate' }, { v: fmt(o.kd, 2), k: 'K/D' }, { v: fmt(o.kills), k: 'eliminations' }],
        sections: [{ type: 'rows', title: 'By mode', cols: 2, rows: modes.map(([k, l]) => ({ label: l, value: fmt(p[k].wins) + ' wins', sub: fmt(p[k].matches) + ' matches · ' + fmt(p[k].winRate, 2) + '% win rate · K/D ' + fmt(p[k].kd, 2) })) }] }) }] });
    });
    countUp(out);

    function big(n, dec, suffix, label) {
      const has = n !== undefined && n !== null;
      return `<div class="stat"><div class="v" ${has ? `data-n="${Number(n)}" data-d="${dec}" data-s="${suffix}"` : ''}>${has ? fmt(n, dec) + suffix : '—'}</div><div class="k">${label}</div></div>`;
    }
    function modeTable() {
      const modes = MODES.filter(([k]) => pick()[k]);
      if (!modes.length) return '';
      const rows = [
        ['Matches', m => fmt(m.matches)], ['Wins', m => fmt(m.wins)], ['Win rate', m => fmt(m.winRate, 2) + '%'], ['K/D', m => fmt(m.kd, 2)], ['Eliminations', m => fmt(m.kills)],
        ['Eliminations per match', m => fmt(m.killsPerMatch, 2)], ['Eliminations per minute', m => fmt(m.killsPerMin, 2)],
        ['Top 3', m => fmt(m.top3)], ['Top 5', m => fmt(m.top5)], ['Top 10', m => fmt(m.top10)], ['Top 25', m => fmt(m.top25)],
        ['Score per match', m => fmt(m.scorePerMatch)], ['Time played', m => hours(m.minutesPlayed)], ['Last played', m => m.lastModified ? new Date(m.lastModified).toLocaleDateString() : '—'],
      ].filter(([label]) => !/^Top/.test(label) || modes.some(([k]) => pick()[k][label.toLowerCase().replace(' ', '')] !== undefined));
      return `<table class="mode-table"><thead><tr><th></th>${modes.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(([label, f]) => `<tr><td>${label}</td>${modes.map(([k]) => `<td>${f(pick()[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
  }

  function countUp(scope) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t0 = performance.now(), dur = 700;
    const els = [...scope.querySelectorAll('.v[data-n]')].map(el => ({ el, n: Number(el.dataset.n), d: Number(el.dataset.d), s: el.dataset.s }));
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      for (const { el, n, d, s } of els) el.textContent = (n * e).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }) + s;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  root.querySelector('#go').onclick = lookup;
  root.querySelector('#name').addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(); });
  root.querySelectorAll('[data-recent]').forEach(c => c.onclick = () => { root.querySelector('#name').value = c.dataset.recent; root.querySelector('#accountType').value = c.dataset.t; lookup(); });
  if (state.name) lookup();
}
