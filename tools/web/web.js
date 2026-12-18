// What the website does differently from the desktop window: Epic sign-in through Polaris's server (web-fc.js), its
// own Settings page, and pages that need the PC (player stats) say so and link the download.
import { openModal, closeModal, toast, navigate, esc } from './app.js';
import { timeAgo } from './lib/ui.js';
import { markdown } from './lib/markdown.js';
import { feedbackHtml, bindFeedback } from './lib/feedback-form.js';

const DL = 'https://polaris.fm/download';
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

// ---- Download: the Windows app, what it is, how big it is, what's new, and why it's safe to run
export async function webDownload(root) {
  const r = await window.fc.release.latest();
  const size = r.size ? `${Math.round(r.size / 1048576)} MB` : '';
  const when = r.published ? new Date(r.published).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  root.innerHTML = `<div class="dl">
    <section class="dl-hero">
      <img class="dl-icon" src="icon.png" alt="">
      <div class="dl-copy">
        <h1>Polaris for Windows</h1>
        <p>The item shop with alerts when your wishlist comes back, your locker, quests and passes, and the map read from your own game files every patch. Free, no account needed.</p>
        <div class="dl-acts"><a class="button dl-go" href="${DL}" data-dl><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0l-4.5-4.5M12 14l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>Download Polaris${size ? ' · ' + size : ''}</a></div>
        <div class="dl-meta"><span>Version ${esc(r.version)}</span><span>${esc(when)}</span><span>Windows 10 and 11, 64-bit</span></div>
      </div>
    </section>
    <section class="dl-grid" id="download-safety">
      <div class="dl-card"><b>Checked every time</b><p>Every installer is built automatically from Polaris's code, never on someone's PC, and published with a SHA-256 checksum. Polaris won't run an update that doesn't match it.</p><code class="dl-hash" title="SHA-256 of Polaris-Setup.exe ${esc(r.version)}">${esc(r.sha256 || '')}</code></div>
      <div class="dl-card"><b>Leaves your game alone</b><p>No injection and no memory reading: it only reads Fortnite's files from disk, and never changes them. With your Epic account it only reads: it never changes your locker, purchases or settings.</p></div>
      <div class="dl-card"><b>Private by design</b><p>No ads, no tracking, no Polaris account. What you track stays on your PC. <a href="#privacy">What leaves it, and why</a>.</p></div>
      <div class="dl-card"><b>Updates itself, if you want</b><p>A green arrow shows when there's a new version, with its size and patch notes before anything installs. One click and it's done in under a minute.</p></div>
    </section>
    <section class="dl-first"><b>The first time you run it</b><p>Windows may say <em>“Windows protected your PC”</em>, because Polaris is new and doesn't pay for a code-signing certificate. Click <em>More info</em>, then <em>Run anyway</em>. You can compare the file with the checksum above first.</p></section>
    <section class="dl-notes"><div class="dl-notes-h"><h2>New in ${esc(r.version)}</h2><a href="#patchnotes">All patch notes</a></div><div class="pn-body">${markdown(r.notes, { h: 3 })}</div></section>
  </div>`;
}

// ---- Privacy policy and license, from the repository's own files
const DOCS = { privacy: ['Privacy', 'privacy.md'], license: ['License', 'license.md'] };
export function webDoc(name) {
  return async (root) => {
    const [title, file] = DOCS[name];
    const r = await fetch(`data/docs/${file}?v=${encodeURIComponent(window.__webVersion || '')}`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    let md = await r.text();
    if (name === 'license') md = md.replace(/^([A-Z][A-Za-z .0-9]+)$/m, '## $1');
    root.innerHTML = `<article class="doc"><h1>${esc(title)}</h1><div class="pn-body">${markdown(md.replace(/^# .*\n/, ''), { h: 2 })}</div></article>`;
  };
}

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
        ${feedbackHtml()}
      </div>
      <footer class="thanks"><svg viewBox="0 0 512 512" aria-hidden="true"><path d="M256 20 L292 220 L492 256 L292 292 L256 492 L220 292 L20 256 L220 220 Z"/></svg><span>Thanks to <b>wxntedjade</b> for contributing to Polaris.</span></footer>`;
    bindFeedback(root);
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

// ---- phones: the More sheet under the bottom bar, and More lights up while one of its pages is open
const moreBtn = document.getElementById('m-more'), sheet = document.getElementById('m-sheet');
if (moreBtn && sheet) {
  const setOpen = (on) => { sheet.classList.toggle('hidden', !on); moreBtn.classList.toggle('open', on); moreBtn.setAttribute('aria-expanded', String(on)); };
  moreBtn.onclick = () => setOpen(sheet.classList.contains('hidden'));
  sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('.m-sheet-card > *')) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  const paintMore = () => moreBtn.classList.toggle('active', !!sheet.querySelector('.nav.active'));
  new MutationObserver(paintMore).observe(sheet, { subtree: true, attributes: true, attributeFilter: ['class'] });
  paintMore();
}

// narrow windows: the open tab scrolls into view when the tab row doesn't fit
const menu = document.querySelector('.header-menu');
if (menu) new MutationObserver(() => { const a = menu.querySelector('.nav-item.active'); if (a && menu.scrollWidth > menu.clientWidth) menu.scrollTo({ left: Math.max(0, a.offsetLeft - (menu.clientWidth - a.offsetWidth) / 2), behavior: 'smooth' }); })
  .observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });

// wide enough for the tab row but not for all of it: arrows on the side that has hidden tabs, which scroll the row
const wrap = document.querySelector('.menu-wrap');
if (menu && wrap) {
  const edges = () => {
    const max = menu.scrollWidth - menu.clientWidth;
    wrap.classList.toggle('more-left', max > 2 && menu.scrollLeft > 2);
    wrap.classList.toggle('more-right', max > 2 && menu.scrollLeft < max - 2);
  };
  const by = (dir) => menu.scrollBy({ left: dir * Math.max(120, menu.clientWidth * 0.6), behavior: 'smooth' });
  wrap.querySelector('.nav-arrow.left').onclick = () => by(-1);
  wrap.querySelector('.nav-arrow.right').onclick = () => by(1);
  menu.addEventListener('scroll', edges, { passive: true });
  new ResizeObserver(edges).observe(menu);
  new MutationObserver(edges).observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });
  document.fonts?.ready.then(edges); edges();
}
