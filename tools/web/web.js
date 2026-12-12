// What the website does differently from the desktop window: Epic sign-in through Polaris's server (web-fc.js), its
// own Settings page, and pages that need the PC (player stats) say so and link the download.
import { openModal, closeModal, toast, navigate, esc } from './app.js';
import { timeAgo } from './lib/ui.js';

const DL = 'https://github.com/seek0999v2/Polaris/releases/latest/download/Polaris-Setup.exe';
const WHAT = {
  stats: ['Player stats', 'Look up anyone’s stats in the Windows app, with a free Fortnite-API key.', ''],
};
export function webOnly(name) {
  return async (root) => {
    const [title, body, foot] = WHAT[name] || ['In the app', 'This page is in the Windows app.', ''];
    root.innerHTML = `<div class="page-head"><h1>${title}<div>This part is in the Windows app.</div></h1></div>
      <div class="web-only"><p>${body}</p>${foot ? `<p class="muted">${foot}</p>` : ''}
      <a class="button" href="${DL}" data-dl>Download Polaris for Windows</a></div>`;
  };
}
// downloads are a plain link on the website, not an "open in browser" call
document.addEventListener('click', (e) => { const a = e.target.closest('a[data-dl]'); if (a) { e.stopImmediatePropagation(); } }, true);

// ---- Epic sign-in: a code the player approves on Epic's own page
const ERRORS = {
  EPIC_LOGIN_TIMEOUT: 'The sign-in code expired. Start again.',
  EPIC_CLIENT_DISABLED: 'Epic has switched off this sign-in path for now. Try again later.',
  SLOW_DOWN: 'Too many sign-ins from your network just now. Try again in a minute.',
  STORAGE_FULL: 'This browser has no room left to keep your locker. Clear some site data and try again.',
  NETWORK: 'Could not reach Polaris. Check your connection and try again.',
};
const errorText = (code) => ERRORS[code] || 'Epic or Polaris did not answer. Try again in a minute.';
let pending = null;

export function signIn() {
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    let off = () => {}, done = false;
    const finish = (ok, err) => { if (done) return; done = true; off(); pending = null; if (ok) resolve(ok); else reject(err || new Error('cancelled')); };
    const card = openModal(`<div class="ep-modal">
      <h2>Sign in with Epic</h2>
      <p class="ep-p">Polaris shows your locker, passes, quests and seasons once you approve it on Epic’s own sign-in page.</p>
      <div class="ep-code" id="ep-code">…</div>
      <div class="web-ep-open"><a class="button" id="ep-open" target="_blank" rel="noopener" aria-disabled="true">Open Epic sign-in</a></div>
      <div class="ep-wait" id="ep-wait"><i></i><span>Getting a code from Epic…</span></div>
      <p class="ep-p ep-dim">Epic’s page asks you to confirm this code. Polaris’s server then reads your Fortnite profile once, hands it to this browser and ends the session at Epic. It keeps nothing; your locker is saved in this browser only. Read-only: nothing on your account changes.</p>
      <div class="su-acts ep-acts"><button class="button-grey" id="ep-cancel">Cancel</button></div>
    </div>`);
    const close = card.querySelector('.modal-close');
    const cancel = async () => { await window.fc.epic.cancelLogin(); closeModal(); finish(null, new Error('cancelled')); };
    card.querySelector('#ep-cancel').onclick = cancel;
    if (close) close.onclick = cancel;
    off = window.fc.epic.onState((st) => {
      const w = document.querySelector('#ep-wait span');
      if (st.loginError) { closeModal(); toast(errorText(st.loginError)); finish(null, new Error(st.loginError)); return; }
      if (st.login?.state === 'linking' && w) w.textContent = 'Approved. Reading your locker…';
      if (!st.login && st.connected) { closeModal(); toast(`Signed in as ${st.account?.displayName || 'your Epic account'}`); finish(st); }
    });
    window.fc.epic.login().then((l) => {
      const code = card.querySelector('#ep-code'), open = card.querySelector('#ep-open'), w = card.querySelector('#ep-wait span');
      if (!code) return;
      code.textContent = l.code; open.href = l.url; open.removeAttribute('aria-disabled');
      w.textContent = 'Waiting for you to approve on Epic’s page…';
    }).catch((e) => { closeModal(); toast(errorText(e.message)); finish(null, e); });
  });
  return pending;
}
window.__webSignIn = signIn;

// ---- Settings, website edition: the Epic sign-in, Ask, and what this browser keeps
export async function webSettings(root) {
  const paint = async () => {
    const st = await window.fc.epic.state();
    const a = st.account;
    let pass = null; try { pass = JSON.parse(localStorage.getItem('polaris:aiPass') || 'null'); } catch { /* none */ }
    const WHY = { unverified_email: 'your Epic account’s email isn’t verified yet', new_account: 'the account is too new for now', too_little_play: 'the account doesn’t have enough play on it yet', too_many_accounts_pc: 'this browser has used Ask with too many Epic accounts lately', too_many_pcs: 'this account has used Ask in too many places lately', network_busy: 'too many new accounts started using Ask from your network today', cooldown: 'this browser can try again tomorrow' };
    const ask = !a ? 'Sign in with Epic to use Ask here.'
      : pass?.pass && Date.parse(pass.expires) > Date.now() ? `On for ${esc(a.displayName || 'your account')} until ${new Date(pass.expires).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}. Signing in again renews it.`
      : pass?.why ? `Not available for this account: ${WHY[pass.why] || 'it didn’t pass the check'}.` : 'Sign in again to turn it on.';
    root.innerHTML = `<div class="page-head"><h1>Settings</h1></div>
      <div class="settings">
        <div class="setting"><div class="setting-l"><label>Epic account</label><div class="hint">${a
          ? `<b>${esc(a.displayName || 'Signed in')}</b>${a.level != null ? ` · level ${Number(a.level).toLocaleString()}` : ''} · ${Number(a.lockerCount || 0).toLocaleString()} cosmetics · read ${timeAgo(a.lastSync)}. The website doesn’t stay signed in at Epic: your locker is saved in this browser, and refreshing it means signing in again.`
          : 'Sign in to see the cosmetics you own, your passes, quests, seasons and mastered sprites. Read-only, and nothing is kept on Polaris’s server.'}</div></div>
          <div class="setting-r">${a ? '<button class="button-grey" id="w-sync">Refresh</button><button class="button-grey" id="w-out">Sign out</button>' : '<button class="button" id="w-in">Sign in with Epic</button>'}</div></div>
        <div class="setting"><div class="setting-l"><label>Ask</label><div class="hint">${ask}</div></div><div class="setting-r"></div></div>
        <div class="setting"><div class="setting-l"><label>This browser</label><div class="hint">Your wishlist, sprite ticks and, once you sign in, your locker live in this browser’s storage and nowhere else.</div></div>
          <div class="setting-r"><button class="button-grey" id="w-clear">Clear everything</button></div></div>
        <div class="setting"><div class="setting-l"><label>The Windows app</label><div class="hint">Alerts when the shop changes or a wishlisted item is back, the map and sprites re-read from your own game files every patch, locker value, player stats and showcase images.</div></div>
          <div class="setting-r"><a class="button" href="${DL}" data-dl>Download</a></div></div>
      </div>`;
    const on = (id, fn) => { const b = root.querySelector(id); if (b) b.onclick = fn; };
    on('#w-in', () => signIn().then(paint).catch(() => {}));
    on('#w-sync', () => signIn().then(paint).catch(() => {}));
    on('#w-out', async () => { await window.fc.epic.forget(); toast('Signed out. Your locker was removed from this browser.'); paint(); });
    on('#w-clear', async () => {
      if (!confirm('Remove your wishlist, sprite ticks and locker from this browser?')) return;
      await window.fc.epic.forget();
      for (const k of Object.keys(localStorage)) if (k.startsWith('polaris:')) localStorage.removeItem(k);
      toast('Cleared'); navigate('shop');
    });
  };
  await paint();
}
