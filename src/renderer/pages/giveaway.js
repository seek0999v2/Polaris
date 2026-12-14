// Giveaways. Entering happens in the app with the connected Epic account: one entry per account, and the only thing
// Polaris keeps is the contact you type here, encrypted, until the giveaway is over (PRIVACY.md, Giveaways). The
// contact is typed twice and confirmed, so a typo can't cost anyone a prize. On the website the page shows the
// giveaway and its rules, and sends you to the app to enter.
import { esc, toast, navigate, openModal, closeModal } from '../app.js';

const DAY = 864e5;
const TYPES = {
  x: { label: 'X', field: 'Your X handle', at: true, ph: 'yourname', icon: '<svg viewBox="0 0 24 24"><path d="M4 4l16 16M20 4L4 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>' },
  instagram: { label: 'Instagram', field: 'Your Instagram handle', at: true, ph: 'yourname', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1" fill="currentColor"/></svg>' },
  email: { label: 'Email', field: 'Your email address', at: false, ph: 'you@example.com', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M4 7l8 6 8-6"/></svg>' },
};
// the same checks the server makes (server/src/giveaway.ts)
const HANDLE = { x: /^[A-Za-z0-9_]{1,15}$/, instagram: /^(?!.*\.\.)(?!\.)[A-Za-z0-9._]{1,30}(?<!\.)$/ };
const EMAIL = /^[^\s@<>()",;:\\]{1,64}@(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const tidy = (type, v) => { v = String(v || '').trim(); return type === 'email' ? v.toLowerCase() : v.replace(/^@/, ''); };
const valid = (type, v) => (type === 'email' ? EMAIL.test(v) : HANDLE[type].test(v));
const shown = (type, v) => (type === 'email' ? v : '@' + v);

const NOT_ELIGIBLE = {
  unverified_email: 'Giveaways need an Epic account with a verified email. Verify it on epicgames.com, then try again.',
  new_account: 'Giveaways are for established Fortnite accounts, and this one is too new for now.',
  too_little_play: 'Giveaways are for established Fortnite accounts, and this one doesn’t have enough play on it yet.',
  too_many_accounts_pc: 'This PC has been used with too many Epic accounts lately. One entry per player.',
  too_many_pcs: 'This account has been used on too many PCs lately.',
  network_busy: 'Too many new accounts have entered from your network today. Try again tomorrow.',
  cooldown: 'This PC can try again tomorrow.',
};
const ERRORS = {
  epic_sign_in: 'Connect your Epic account first. It’s how we keep it to one entry per player.',
  already_entered: 'This Epic account is already entered. One entry per player.',
  giveaway_closed: 'Entries for this giveaway are closed.',
  giveaway_changed: 'This giveaway was just replaced by a new one. Have a look at it.',
  no_giveaway: 'There’s no giveaway running right now.',
  bad_contact: 'That contact doesn’t look right. Check it and try again.',
  age_required: 'Tick the age box to enter.',
  slow_down: 'Too many tries from your network. Wait a minute and try again.',
  epic_down: 'Epic didn’t answer. Try again in a minute.',
  bad_code: 'Epic’s sign-in on this PC needs refreshing. Reconnect your Epic account in Settings and try again.',
  offline: 'Couldn’t reach Polaris’s server. Check your connection and try again.',
  not_entered: 'This account isn’t entered.',
  app_only: 'Entering happens in the Polaris app for Windows.',
  not_started: 'Entries aren’t open yet.',
};
const PRIZE = { vbucks_code: 'V-Bucks code', epic_giftcard: 'Epic Games gift card', item_gift: 'Gifted in Fortnite', other: 'Prize' };
const errorText = (r) => (r.error === 'not_eligible' ? NOT_ELIGIBLE[r.why] || 'This account can’t enter right now.' : ERRORS[r.error] || 'Something went wrong. Try again in a minute.');

function left(ms) {
  if (ms <= 0) return 'Closed';
  const d = Math.floor(ms / DAY), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
}
const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function rulesHtml(g) {
  const rule = g.rule === 'cancel' ? 'the giveaway ends with no winner and every entry is deleted' : 'their entry is deleted and a new winner is drawn from the other entries, who also gets 14 days';
  return `<ol class="gw-rules-list">
    <li><b>Who runs it.</b> Polaris, an unofficial, fan-made Fortnite app. This giveaway is not sponsored, endorsed or run by Epic Games, X or Instagram.</li>
    <li><b>The prize.</b> ${esc(g.prize)}. Approximate value: ${esc(g.value)}. No cash instead. ${esc(g.delivery || 'We’ll tell the winner how it’s delivered.')}</li>
    <li><b>Dates.</b> Opens ${esc(when(g.startsAt))}, closes ${esc(when(g.endsAt))} (your time).</li>
    <li><b>Who can enter.</b> Anyone 13 or older with an established Fortnite account, in ${esc(g.regions && g.regions !== 'Worldwide' ? g.regions : 'any country')} where giveaways are allowed. If you’re under 18, you need a parent’s or guardian’s permission.${g.prizeType === 'vbucks_code' || g.prizeType === 'epic_giftcard' ? ' Codes only work in the countries they’re sold for, so check yours is covered.' : ''}</li>
    <li><b>How to enter.</b> Free, in the Polaris app for Windows, with your Epic account connected. One entry per Epic account. Entries from extra accounts or automated entries don’t count. No purchase, creator code or follow needed.</li>
    <li><b>The winner.</b> Picked at random from all entries after it closes, and contacted only through the contact they gave. They have 14 days to reply; if they don’t, ${rule}.</li>
    <li><b>Your data.</b> We keep only the contact you give, encrypted, and a one-way code that stops repeat entries; nothing else from your Epic account. Everything is deleted once the prize is delivered, except the number of entries. Details on the Privacy page.</li>
    <li><b>Stay safe.</b> We will never ask for your password, a payment or a download to claim a prize.</li>
  </ol>`;
}

export async function renderGiveaway(root) {
  const web = !!window.__web;
  let state = await window.fc.giveaway.get();
  let timer = null;
  const paint = () => {
    const g = state.giveaway, mine = state.mine;
    if (!g) {
      root.innerHTML = `<div class="page-head"><h1>Giveaways<div>${state.error ? 'Couldn’t reach Polaris’s server. Try again in a minute.' : 'No giveaway right now. The next one shows up here and in the top bar.'}</div></h1></div>`;
      return;
    }
    const ends = Date.parse(g.endsAt), opens = Date.parse(g.startsAt), soon = g.status === 'open' && opens > Date.now(), open = g.status === 'open' && ends > Date.now() && !soon;
    root.innerHTML = `<div class="gw">
      <section class="gw-hero">
        <div class="gw-prize">${g.image ? `<img src="${esc(g.image)}" alt="">` : '<div class="gw-gift">🎁</div>'}</div>
        <div class="gw-copy">
          <span class="gw-chip">Giveaway</span><span class="gw-type">${esc(PRIZE[g.prizeType] || 'Prize')}</span>
          <h1>${esc(g.title)}</h1>
          <p class="gw-what">${esc(g.prize)}</p>
          <div class="gw-facts">
            <div><b id="gw-left">${soon ? left(opens - Date.now()) : open ? left(ends - Date.now()) : g.status === 'delivered' || g.status === 'ended' ? 'Over' : 'Closed'}</b><span>${soon ? 'until it opens' : open ? 'left to enter' : g.status === 'drawn' ? 'winner drawn' : 'entries closed'}</span></div>
            <div><b>${Number(g.entries || 0).toLocaleString()}</b><span>${g.entries === 1 ? 'player' : 'players'} entered</span></div>
            <div><b>${esc(g.regions || 'Worldwide')}</b><span>free, one entry each</span></div>
          </div>
        </div>
      </section>
      <section class="gw-card" id="gw-act"></section>
      <details class="gw-rules"><summary>Rules</summary>${rulesHtml(g)}</details>
    </div>`;
    const act = root.querySelector('#gw-act');
    if (mine) act.innerHTML = entered(g, mine);
    else if (soon) act.innerHTML = `<div class="gw-done"><h2>Opens ${esc(when(g.startsAt))}</h2><p>Come back then to enter. It’s free, one entry per player${web ? ', in the Polaris app for Windows' : ''}.</p>${web ? '<a class="button" href="#download">Get Polaris for Windows</a>' : ''}</div>`;
    else if (!open) act.innerHTML = closed(g);
    else if (web) act.innerHTML = `<div class="gw-done"><h2>Enter in the free Windows app</h2><p>Entering needs your Epic account, so it happens in the Polaris app. It’s free, and it takes a minute.</p><a class="button" href="#download">Get Polaris for Windows</a></div>`;
    else form(act, g);
    act.querySelector('#gw-leave')?.addEventListener('click', () => leave(g));
    clearInterval(timer);
    if (open || soon) timer = setInterval(() => { const el = root.querySelector('#gw-left'); if (!el || !el.isConnected) return clearInterval(timer); const at = soon ? opens : ends; el.textContent = left(at - Date.now()); if (at <= Date.now()) refresh(); }, 30_000);
  };
  const refresh = async () => { state = await window.fc.giveaway.get(); paint(); document.dispatchEvent(new CustomEvent('giveaway:changed')); };

  const entered = (g, mine) => `<div class="gw-done ok">
      <div class="gw-tick"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
      <h2>You’re in</h2>
      <p>${mine.contact ? `If you win, we’ll contact <b>${esc(mine.contact)}</b> on ${esc(TYPES[mine.type]?.label || 'the contact you gave')}.` : 'This Epic account is entered.'} The winner is drawn after ${esc(when(g.endsAt))} and has 14 days to reply.</p>
      ${g.status === 'open' || g.status === 'closed' ? '<button class="button-grey gw-leave" id="gw-leave">Remove my entry</button>' : ''}
    </div>`;
  const closed = (g) => g.status === 'drawn'
    ? `<div class="gw-done"><h2>The winner has been drawn</h2><p>We’re contacting them now. If they don’t reply within 14 days, ${g.rule === 'cancel' ? 'the giveaway ends with no winner' : 'a new winner is drawn'}.</p></div>`
    : g.status === 'delivered' ? `<div class="gw-done"><h2>This giveaway is over</h2><p>The prize went to the winner. ${Number(g.entries || 0).toLocaleString()} players entered. Every entry has been deleted.</p></div>`
    : g.status === 'ended' ? `<div class="gw-done"><h2>This giveaway is over</h2><p>${Number(g.entries || 0).toLocaleString()} players entered. Every entry has been deleted.</p></div>`
    : `<div class="gw-done"><h2>Entries are closed</h2><p>The winner is drawn soon and contacted through the contact they gave.</p></div>`;

  function form(act, g) {
    let type = 'x';
    act.innerHTML = `<h2>Where should we contact you if you win?</h2>
      <div class="gw-types" role="radiogroup">${Object.entries(TYPES).map(([k, t]) => `<button type="button" role="radio" data-t="${k}" class="${k === type ? 'on' : ''}">${t.icon}<span>${t.label}</span></button>`).join('')}</div>
      <label class="gw-field"><span id="gw-l1"></span><div class="gw-in"><i id="gw-at1">@</i><input id="gw-c1" autocomplete="off" spellcheck="false" maxlength="254"></div></label>
      <label class="gw-field"><span>Type it again</span><div class="gw-in"><i id="gw-at2">@</i><input id="gw-c2" autocomplete="off" spellcheck="false" maxlength="254"></div></label>
      <p class="gw-hint" id="gw-hint"></p>
      <label class="gw-age"><input type="checkbox" id="gw-age"><span>I’m 13 or older. If I’m under 18, a parent or guardian said it’s OK.</span></label>
      <button class="button gw-go" id="gw-go" disabled>Enter giveaway</button>
      <p class="gw-small">Free, one entry per Epic account. We keep only this contact, encrypted, and delete it when the giveaway is over. See the rules below.</p>`;
    const c1 = act.querySelector('#gw-c1'), c2 = act.querySelector('#gw-c2'), age = act.querySelector('#gw-age'), go = act.querySelector('#gw-go'), hint = act.querySelector('#gw-hint');
    // the second box is typed, not pasted: that's the point of it
    c2.addEventListener('paste', (e) => { e.preventDefault(); hint.textContent = 'Type it out again here, so a typo in the first box shows up.'; hint.className = 'gw-hint warn'; });
    const setType = (t) => {
      type = t;
      act.querySelectorAll('[data-t]').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-checked', b.dataset.t === t); });
      act.querySelector('#gw-l1').textContent = TYPES[t].field;
      act.querySelector('#gw-at1').hidden = act.querySelector('#gw-at2').hidden = !TYPES[t].at;
      c1.placeholder = c2.placeholder = TYPES[t].ph; c1.type = c2.type = t === 'email' ? 'email' : 'text';
      check(); c1.focus();
    };
    const check = () => {
      const a = tidy(type, c1.value), b = tidy(type, c2.value);
      let msg = '', cls = 'gw-hint';
      if (a && !valid(type, a)) { msg = type === 'email' ? 'That doesn’t look like an email address.' : type === 'x' ? 'X handles are up to 15 letters, numbers or underscores.' : 'Instagram handles are up to 30 letters, numbers, dots or underscores.'; cls += ' warn'; }
      else if (a && b && a !== b) { msg = 'The two don’t match yet.'; cls += ' warn'; }
      else if (a && b) { msg = '✓ They match.'; cls += ' good'; }
      hint.textContent = msg; hint.className = cls;
      go.disabled = !(a && valid(type, a) && a === b && age.checked);
    };
    act.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => setType(b.dataset.t)));
    c1.oninput = c2.oninput = age.onchange = check;
    act.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); });
    go.onclick = () => confirmStep(g, type, tidy(type, c1.value));
    setType(type);
  }

  function confirmStep(g, type, value) {
    const card = openModal(`<div class="modal-r confirm gw-confirm">
      <div class="fn-detail-name">Is this right?</div>
      <div class="gw-big">${TYPES[type].icon}<span>${esc(shown(type, value))}</span></div>
      <p class="fn-detail-desc">If you win, this is the only way we’ll contact you, and it can’t be changed after you enter. Make sure it’s yours and you’ll see messages there.</p>
      <div class="acts"><button class="button" id="gw-yes">Confirm and enter</button><button class="button-grey" id="gw-no">Go back</button></div>
    </div>`);
    card.querySelector('#gw-no').onclick = closeModal;
    const yes = card.querySelector('#gw-yes');
    yes.onclick = async () => {
      yes.disabled = true; yes.textContent = 'Checking your Epic account…';
      const r = await window.fc.giveaway.enter({ giveaway: g.id, type, value, age: true });
      closeModal();
      if (r.ok) { toast('You’re in. Good luck!'); await refresh(); return; }
      if (r.error === 'epic_sign_in') { toast(errorText(r), { label: 'Connect', onClick: () => navigate('account') }); return; }
      if (r.error === 'already_entered' || r.error === 'giveaway_changed' || r.error === 'giveaway_closed') await refresh();
      toast(errorText(r));
    };
  }

  function leave(g) {
    const card = openModal(`<div class="modal-r confirm"><div class="fn-detail-name">Remove your entry?</div><p class="fn-detail-desc">Your contact is deleted right away. You can enter again while the giveaway is open.</p><div class="acts"><button class="button-red" id="gw-rm">Remove my entry</button><button class="button-grey" id="gw-keep">Keep it</button></div></div>`);
    card.querySelector('#gw-keep').onclick = closeModal;
    card.querySelector('#gw-rm').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Removing…';
      const r = await window.fc.giveaway.leave({ giveaway: g.id });
      closeModal();
      if (r.ok || r.error === 'not_entered') { toast('Entry removed'); await refresh(); } else toast(errorText(r));
    };
  }

  paint();
  return () => clearInterval(timer);
}
