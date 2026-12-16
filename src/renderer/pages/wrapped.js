// Fortnite Wrapped: a player's year from Epic's own records (see src/main/wrapped-lib.cjs for where every number comes
// from). Play opens the year as a story; the card is the image you save or copy; the rest of the page is the detail.
import { ghost } from '../lib/ghost.js';
import { esc, navigate, toast } from '../app.js';
import { loadCosmetics } from '../lib/api.js';
import { drawCard, cardBlob, flake } from '../lib/wrapped-card.js';
import { playStory } from '../lib/wrapped-story.js';

const FIRST_YEAR = 2017;
const view = { year: null };
const fmt = (n) => Math.round(n || 0).toLocaleString();
const hours = (m) => { const h = (m || 0) / 60; return h >= 10 ? fmt(h) : h.toFixed(1); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dates = (s) => { const o = { month: 'short', day: 'numeric' }; return `${new Date(s.start).toLocaleDateString(undefined, o)} – ${new Date(s.end).toLocaleDateString(undefined, { ...o, year: 'numeric' })}`; };
const ERRORS = { EPIC_WEB_RESIGN: 'Your Wrapped is read when you sign in. Sign in with Epic again to load it.', EPIC_SIGNED_OUT: 'Epic signed Polaris out. Connect your account again from Settings.', EPIC_NOT_CONNECTED: 'Connect your Epic account first.', NETWORK: 'Can’t reach Epic right now. Check your connection and try again.', TIMEOUT: 'Epic took too long to answer. Try again.' };

// the year Wrapped is about: this year, except in January, when it's the year that just ended
export function wrappedYear(now = new Date()) { return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear(); }

export async function renderWrapped(root) {
  const st = await window.fc.epic.state().catch(() => null);
  const a = st?.account;
  if (!st?.connected || !a) {
    const y = wrappedYear();
    root.innerHTML = `<div class="wr-empty"><canvas class="wr-empty-flake" width="160" height="160"></canvas>
      <h1>Your ${y} in Fortnite</h1>
      <p>Hours played, matches, wins and kills, the seasons you played most and everything you added to your locker, straight from Epic’s records for your account. Connect your Epic account to see it. Read-only: Polaris never changes anything on your account.</p>
      <div class="acc-empty-acts"><button class="button" id="wr-connect">Connect Epic account</button></div></div>`;
    const c = root.querySelector('.wr-empty-flake'); flake(c.getContext('2d'), 80, 80, 62, '#bfe8ff', 9);
    root.querySelector('#wr-connect').onclick = () => (window.__webSignIn ? window.__webSignIn().then(() => navigate('wrapped'), () => {}) : navigate('settings'));
    return;
  }
  const now = new Date();
  const years = []; for (let y = now.getFullYear(); y >= FIRST_YEAR; y--) years.push(y);
  if (!view.year) view.year = wrappedYear(now);
  window.fc.store.set('wrappedSeen', String(wrappedYear(now)));
  document.dispatchEvent(new CustomEvent('wrapped:seen'));

  root.innerHTML = `<div class="wr">
    <div class="wr-top">
      <h1>Fortnite Wrapped</h1>
      <nav class="wr-years" role="tablist">${years.map((y) => `<button data-year="${y}" role="tab">${y}</button>`).join('')}</nav>
    </div>
    <div id="wr-body"></div>
  </div>`;
  const body = root.querySelector('#wr-body');
  const tabs = root.querySelectorAll('[data-year]');
  const [cosmetics] = await Promise.all([loadCosmetics().catch(() => [])]);
  const byId = new Map(cosmetics.map((c) => [c.id.toLowerCase(), c]));
  const [lockerData] = await Promise.all([window.fc.epic.locker().catch(() => null)]);
  const pic = (c) => c?.images?.featured || c?.images?.icon || c?.images?.smallIcon || null;
  // each season shows its official key art: the loading screen Epic made for it, by name (the catalogue doesn't flag
  // which loading screen is a season's key art); a season without one shows its first Battle Pass loading screen
  const KEYART = { 3: 'lsid_008_keyart', 4: 'lsid_009_s4cumulative1', 5: 'lsid_027_s5cumulative1', 6: 'lsid_062_s6cumulative01', 7: 'lsid_096_planekey', 8: 'lsid_119_volcanokey', 9: 'lsid_147_utopiakey', 10: 'lsid_165_s10cumulative01', 11: 'lsid_180_s11cumulative01', 12: 'lsid_232_s12key', 13: 'lsid_243_floatilla', 14: 'lsid_254_s14seasonala', 15: 'lsid_267_s15seasonala', 16: 'lsid_280_sentinel', 17: 'lsid_315_key', 18: 'lsid_345_s18keyart', 19: 'lsid_378_s19_keyart', 20: 'lsid_408_scrn_s2rebelskeyart', 21: 'lsid_443_c3s3_keyart', 22: 'loadingscreen_s4ch3keyart', 23: 'loadingscreen_s23keyart', 24: 'loadingscreen_s24_keyart', 25: 'loadingscreen_s25keyart', 26: 'loadingscreen_s26_keyart', 27: 'loadingscreen_rufus_keyart', 28: 'loadingscreen_28keyart', 29: 'loadingscreen_29keyart', 30: 'loadingscreen_s30keyart', 31: 'loadingscreen_31keyart', 32: 'loadingscreen_32keyart', 33: 'loadingscreen_33keyart', 34: 'loadingscreen_34keyart', 35: 'loadingscreen_swkeyart', 36: 'loadingscreen_s36keyart', 37: 'loadingscreen_ch6keyart', 38: 'loadingscreen_38keyart', 39: 'loadingscreen_s39keyart', 40: 'loadingscreen_s40keyart', 41: 'loadingscreen_s41keyart', 42: 'loadingscreen_override', 43: 'loadingscreen_s43keyart', 44: 'loadingscreen_s44keyart' };
  const flat = (c) => c?.images?.other?.background || c?.images?.featured || null; // the flat picture, not the tilted card
  const screens = new Map();
  for (const c of cosmetics) if (c.type?.value === 'loadingscreen' && /^lsid_\d+/i.test(c.id)) { const n = Number(c.introduction?.backendValue); if (n && (!screens.has(n) || c.id.toLowerCase() < screens.get(n).id.toLowerCase())) screens.set(n, c); }
  const seasonImg = (n) => flat(byId.get(KEYART[n] || '')) || flat(screens.get(n)) || null;
  // the outfit on the card: your favourite (the newest one you starred in the locker), else the newest outfit you got that year
  function heroFor(w) {
    const meta = lockerData?.meta || {};
    const favs = Object.entries(meta).filter(([id, m]) => m?.[1] && byId.get(id)?.type?.value === 'outfit').sort((x, y) => (y[1][0] || 0) - (x[1][0] || 0));
    const c = (favs[0] && byId.get(favs[0][0])) || [...w.locker.outfits].reverse().map((id) => byId.get(id)).find(pic);
    return c && pic(c) ? { img: pic(c), name: c.name } : null;
  }

  let token = 0;
  async function show(year, fresh = false) {
    view.year = year;
    tabs.forEach((t) => t.classList.toggle('active', +t.dataset.year === year));
    const my = ++token;
    body.innerHTML = `<div class="wr-loading">${ghost('wrappedBody')}<p>Reading your ${year} from Epic…</p></div>`;
    let w;
    try { w = await window.fc.epic.wrapped(year, fresh); }
    catch (e) {
      if (my !== token || !body.isConnected) return;
      const code = String(e.message || '').match(/EPIC_[A-Z_]+|NETWORK|TIMEOUT/)?.[0];
      body.innerHTML = `<div class="error"><b>Your ${year} could not load</b><br>${esc(ERRORS[code] || 'Epic didn’t answer as expected. Try again in a minute.')}<br><br><button class="button" id="wr-retry">Try again</button></div>`;
      const retry = body.querySelector('#wr-retry');
      if (code === 'EPIC_WEB_RESIGN' && window.__webSignIn) { retry.textContent = 'Sign in with Epic'; retry.onclick = () => window.__webSignIn().then(() => show(year), () => {}); }
      else retry.onclick = () => show(year, true);
      return;
    }
    if (my !== token || !body.isConnected) return;
    draw(w);
  }

  async function draw(w) {
    const has = w.hasStats && !w.partial;
    const maxMode = Math.max(1, ...w.modes.map((m) => m.minutes || m.matches));
    const maxMonth = Math.max(1, ...w.locker.months);
    const outfits = w.locker.outfits.map((id) => byId.get(id)).filter(Boolean);
    const kd = w.total.matches ? (w.total.kills / Math.max(1, w.total.matches - w.total.wins)).toFixed(2) : '—';
    body.innerHTML = `<div class="wr-grid">
      <div class="wr-card-col">
        <button class="wr-play" id="wr-play"><span class="wr-play-i"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></span><span><b>Play your ${w.year}</b><em>${w.live ? 'The year so far, slide by slide' : 'The whole year, slide by slide'}</em></span></button>
        <canvas class="wr-card" width="1080" height="1920" aria-label="Your ${w.year} Fortnite Wrapped card"></canvas>
        <div class="wr-acts"><button class="button" id="wr-save">Save image</button><button class="button-grey" id="wr-copy">Copy image</button></div>
        <p class="wr-asof">${w.across?.in || w.across?.out ? `${((n) => `${fmt(n)} more ${n === 1 ? 'match sits' : 'matches sit'} in a block Epic stores across New Year, so ${n === 1 ? 'it counts' : 'they count'} in neither year. `)((w.across.in?.matches || 0) + (w.across.out?.matches || 0))}` : ''}${w.live ? `${w.year} so far, as of ${new Date(w.built).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. <a href="#" id="wr-refresh">Refresh</a>` : `All of ${w.year}.`}${w.failed ? ` Epic didn’t answer for ${w.failed} part${w.failed === 1 ? '' : 's'} of the year, so some numbers may be low. <a href="#" id="wr-refresh2">Try again</a>` : ''}</p>
      </div>
      <div class="wr-detail">
        ${w.partial ? `<div class="wr-sec wr-nostats"><h2>Most of ${w.year} can’t be dated</h2><p>Epic keeps most of your ${w.year} matches in blocks of records that run across New Year, so they can’t be put in one year or the other. Only ${fmt(w.total.matches)} match${w.total.matches === 1 ? '' : 'es'} (${hours(w.total.minutes)} h, ${fmt(w.total.kills)} kills) are dated in ${w.year}. Your season levels and wins below come from your profile and are complete.</p></div>` : !has ? `<div class="wr-sec wr-nostats"><h2>No match records for ${w.year}</h2><p>Epic’s stats service has no matches for your account in ${w.year}. It only tracks Battle Royale and its modes, and keeps dated records from partway through Chapter 1. Your season levels and locker below come from your profile and are complete.</p></div>` : `
        <div class="wr-sec"><h2>The numbers</h2>
          <div class="wr-nums">
            ${num(hours(w.total.minutes), 'hours played')}${num(fmt(w.total.matches), 'matches')}${num(fmt(w.total.wins), 'wins')}${num(fmt(w.total.kills), 'kills')}
            ${num(w.total.matches ? (w.total.wins / w.total.matches * 100).toFixed(1) + '%' : '—', 'win rate')}${num(kd, 'K/D')}${num(w.total.matches ? (w.total.kills / w.total.matches).toFixed(2) : '—', 'kills per match')}${num(fmt(w.total.outlived), 'players outlived')}
          </div>
        </div>`}
        <div class="wr-sec"><h2>Season by season</h2>
          <div class="wr-seasons">${w.seasons.length ? w.seasons.map(seasonRow).join('') : '<p class="grey">No seasons on record for this year.</p>'}</div>
          <p class="wr-small">Level, wins and pass come from each season’s own record on your profile, so a season that crosses New Year shows in both years. Season wins count every mode the game counts for the season, so they can differ from the match stats above.</p>
        </div>
        ${has && w.modes.length ? `<div class="wr-sec"><h2>How you played</h2>
          <div class="wr-bars">${w.modes.map((m) => bar(m.mode, (m.minutes || m.matches) / maxMode, `${hours(m.minutes)} h · ${fmt(m.matches)} matches · ${fmt(m.wins)} wins`)).join('')}</div>
          ${w.inputs.length > 1 || w.inputs[0] ? `<div class="wr-inputs">${w.inputs.map((i) => `<span><b>${Math.round(i.minutes / Math.max(1, w.total.minutes) * 100)}%</b> ${esc(i.label)}</span>`).join('')}</div>` : ''}
        </div>` : ''}
        <div class="wr-sec"><h2>Your locker in ${w.year}</h2>
          <div class="wr-nums small">${num(fmt(w.locker.added), 'items added')}${num(fmt(outfits.length), 'outfits')}${num(fmt(w.locker.gifts), 'gifts received')}${num(fmt(w.vbucks.spent), 'V-Bucks spent')}</div>
          ${w.locker.added ? `<div class="wr-months">${w.locker.months.map((v, i) => `<div class="wr-month" title="${v} item${v === 1 ? '' : 's'} in ${MONTHS[i]}"><i style="--h:${(v / maxMonth * 100).toFixed(1)}%"></i><span>${MONTHS[i][0]}</span></div>`).join('')}</div>` : ''}
          ${outfits.length ? `<div class="wr-outfits">${outfits.slice(-14).reverse().map((c) => `<img loading="lazy" src="${esc(c.images?.smallIcon || c.images?.icon || '')}" alt="" title="${esc(c.name)}">`).join('')}</div>` : ''}
        </div>
        <p class="wr-small">From your account at Epic: match stats from Epic’s stats service, which tracks Battle Royale and its modes (Zero Build, Reload, Ranked, Blitz, limited-time modes, and Creative’s playground in earlier years); LEGO, Festival, Rocket Racing and most Creative islands aren’t in it, season levels and passes from your Fortnite profile, items and V-Bucks from your purchase and locker records. Years run from January 1st to January 1st on Epic’s clock (UTC).</p>
      </div>
    </div>`;
    const canvas = body.querySelector('.wr-card');
    const name = w.displayName || a.displayName, hero = heroFor(w);
    const paint = (c) => drawCard(c, w, { name, hero, seasonImg });
    paint(canvas).catch((e) => console.error('wrapped card', e));
    const file = `fortnite-wrapped-${w.year}.png`;
    const save = async (c) => {
      const blob = await cardBlob(c); if (!blob) return toast('Could not make the image');
      const url = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = url; l.download = file; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    const copy = async (c) => {
      try { const blob = await cardBlob(c); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Image copied'); }
      catch { toast('Copying isn’t allowed here. Use Save image.'); }
    };
    body.querySelector('#wr-save').onclick = () => save(canvas);
    body.querySelector('#wr-copy').onclick = () => copy(canvas);
    const outfitsAdded = w.locker.outfits.map((id) => byId.get(id)).filter(pic);
    const play = () => playStory({ w, name, hero, seasonImg, outfits: outfitsAdded, drawCard: paint, onSave: save, onCopy: copy });
    body.querySelector('#wr-play').onclick = play;
    if (window.__wrPlay) { window.__wrPlay = false; play(); }
    for (const id of ['#wr-refresh', '#wr-refresh2']) { const r = body.querySelector(id); if (r) r.onclick = (e) => { e.preventDefault(); show(w.year, true); }; }
  }

  function seasonRow(s) {
    const img = seasonImg(s.n);
    return `<div class="wr-season">
      <div class="wr-season-art">${img ? `<img src="${esc(img)}" alt="">` : `<span>${esc(s.label.replace(/^Chapter (\d+) Season (\w+)$/, 'C$1 S$2'))}</span>`}</div>
      <div class="wr-season-name"><b>${esc(s.name || s.label)}</b><span>${esc(s.name ? s.label : '')}${s.name ? ' · ' : ''}${esc(dates(s))}</span></div>
      <div class="wr-season-stat"><b>${s.wins != null ? fmt(s.wins) : '—'}</b><span>wins</span></div>
      <div class="wr-season-stat"><b>${s.bought ? 'Bought' : s.pass != null ? '—' : '—'}</b><span>${s.pass != null ? 'pass tier ' + fmt(s.pass) : 'Battle Pass'}</span></div>
      <div class="wr-season-stat lvl"><b>${s.level != null ? fmt(s.level) : '—'}</b><span>level</span></div>
    </div>`;
  }
  const num = (v, k) => `<div class="wr-num"><b>${esc(v)}</b><span>${esc(k)}</span></div>`;
  const bar = (label, f, sub) => `<div class="wr-bar"><div class="wr-bar-h"><b>${esc(label)}</b><span>${esc(sub)}</span></div><div class="wr-bar-t"><i style="width:${(Math.max(f, 0.01) * 100).toFixed(1)}%"></i></div></div>`;

  tabs.forEach((t) => t.onclick = () => show(+t.dataset.year));
  show(view.year);
}
