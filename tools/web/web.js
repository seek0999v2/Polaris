// Pages that need the PC (your Epic account, settings, player stats) say so on the website, and link the download.
const DL = 'https://github.com/seek0999v2/Polaris/releases/latest/download/Polaris-Setup.exe';
const WHAT = {
  account: ['Your account', 'Connect your Epic account in the Windows app and this page shows your quests, set progress, career, locker value, and the showcase images of your locker.', 'Connecting is optional. Everything else works without signing in.'],
  settings: ['Settings', 'Alerts, startup, your Epic account and your data live in the Windows app.', 'The website keeps your wishlist and sprite ticks in this browser only.'],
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
