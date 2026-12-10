// Setup screen: install, update or remove Polaris. Runs in the same window chrome and tokens as the app.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMB = (b) => `${Math.round(b / 1048576)} MB`;
const $ = (id) => document.getElementById(id);
const mode = new URLSearchParams(location.search).get('mode') || 'install';
const TIPS = [
  'On the map, press F to fit the island, M to measure, P to drop a pin.',
  'The Sprites tab shows which variants are obtainable right now and when the next unvault lands.',
  'Star a cosmetic and Polaris sends a Windows notification the day it returns to the shop.',
  'Possible chest spawns are dashed; guaranteed ones are solid. Hover any marker for its odds.',
  'Polaris keeps running in the tray so alerts work with the window closed. Turn that off in Settings.',
  'Everything you track is stored on this PC only. Settings has an Open data folder button.',
];
const setup = $('step-setup'), progress = $('step-progress'), done = $('step-done');
const show = (el) => { for (const s of [setup, progress, done]) s.hidden = s !== el; };
let info = null, opts = { dir: '', desktop: true, startMenu: true, deleteData: false, game: '' };
const shortBuild = (b) => String(b?.build || '').replace(/^\+\+Fortnite\+Release-/, 'v').replace(/-CL-.*/, '');

let busy = false;
$('close').onclick = () => { if (busy && !confirm('Setup is still copying files. Stop now? Polaris may be left incomplete until you run setup again.')) return; window.setup.close(); };
$('min').onclick = () => window.setup.minimize();
$('license').onclick = async () => {
  const text = await window.setup.license();
  openModal(`<div class="su-license"><h2>License and disclaimer</h2><pre>${esc(text)}</pre><div class="su-acts"><button class="button" id="lic-ok">Close</button></div></div>`);
  $('lic-ok').onclick = closeModal;
};
const modal = $('modal'), card = $('modal-card');
function openModal(html) { card.innerHTML = `<button class="modal-close" title="Close">✕</button>${html}`; modal.classList.remove('hidden'); card.querySelector('.modal-close').onclick = closeModal; }
function closeModal() { modal.classList.add('hidden'); card.innerHTML = ''; }
modal.onclick = (e) => { if (e.target === modal) closeModal(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function renderInstall() {
  const ex = info.existing;
  const action = ex ? (ex.version === info.version ? 'Reinstall' : `Update to ${info.version}`) : 'Install';
  setup.innerHTML = `
    <div class="su-h">
      <h1>${ex ? (ex.version === info.version ? 'Reinstall Polaris' : 'Update Polaris') : 'Install Polaris'}</h1>
      <div class="su-sub">${ex ? `Version ${esc(ex.version)} is installed. ` : ''}Version ${esc(info.version)} · ${fmtMB(info.sizeBytes)} · installs for you only, no admin rights needed.</div>
    </div>
    <div class="su-field">
      <label>Install in</label>
      <div class="su-path"><span id="dir" title="${esc(opts.dir)}">${esc(opts.dir)}</span><button class="button-grey btn-sm" id="browse">Change</button></div>
      ${ex ? '<div class="su-note">Your settings, wishlist, pins and sprite collection are kept.</div>' : ''}
    </div>
    <div class="su-field">
      <label>Your Fortnite</label>
      <div class="su-path"><span id="game" class="${opts.game ? '' : 'su-missing'}" title="${esc(opts.game)}">${opts.game ? esc(opts.game) : 'Not found on this PC'}</span><button class="button-grey btn-sm" id="browse-game">${opts.game ? 'Change' : 'Pick folder'}</button></div>
      <div class="su-note" id="game-note">${opts.game ? `Fortnite ${esc(shortBuild(info.gameBuild))} found. Polaris reads the map, sprites and Infinite data straight from these files and keeps them current when the game updates.` : 'Optional. Pick the folder that contains FortniteGame and Polaris keeps its map, sprites and Infinite data in step with your game. You can set it later in Settings.'}</div>
    </div>
    <div class="su-opts">
      <label class="su-check"><input type="checkbox" id="desktop" ${opts.desktop ? 'checked' : ''}><i></i><span>Desktop shortcut</span></label>
      <label class="su-check"><input type="checkbox" id="startmenu" ${opts.startMenu ? 'checked' : ''}><i></i><span>Start Menu shortcut</span></label>
    </div>
    <div class="su-foot">
      <div class="su-fine">Free, no ads. Needs Windows 10 or 11, 64-bit. Live data comes from fortnite-api.com.</div>
      <button class="button su-primary" id="go">${esc(action)}</button>
    </div>`;
  $('browse').onclick = async () => { const d = await window.setup.browse(opts.dir); if (d) { opts.dir = d; $('dir').textContent = d; $('dir').title = d; } };
  $('browse-game').onclick = async () => {
    const r = await window.setup.browseGame(); if (!r) return;
    if (r.error) { $('game-note').textContent = 'That folder does not contain Fortnite. Pick the one with FortniteGame inside (usually C:\\Program Files\\Epic Games\\Fortnite).'; return; }
    opts.game = r.game; info.gameBuild = r.gameBuild;
    $('game').textContent = r.game; $('game').title = r.game; $('game').classList.remove('su-missing'); $('browse-game').textContent = 'Change';
    $('game-note').textContent = `Fortnite ${shortBuild(r.gameBuild)} found. Polaris reads the map, sprites and Infinite data straight from these files and keeps them current when the game updates.`;
  };
  $('desktop').onchange = (e) => { opts.desktop = e.target.checked; };
  $('startmenu').onchange = (e) => { opts.startMenu = e.target.checked; };
  $('go').onclick = runInstall;
}

function renderUninstall() {
  const ex = info.existing;
  setup.innerHTML = `
    <div class="su-h">
      <h1>Remove Polaris</h1>
      <div class="su-sub">This removes the app${ex ? ` (version ${esc(ex.version)}) from <span class="su-mono">${esc(ex.dir)}</span>` : ''}, its shortcuts and its entry in Windows apps.</div>
    </div>
    <div class="su-opts">
      <label class="su-check"><input type="checkbox" id="deldata"><i></i><span>Also delete my data<small>Settings, API key, wishlist, map pins and sprite collection in <span class="su-mono">${esc(info.dataDir)}</span>. Leave this off to keep them for a future install.</small></span></label>
    </div>
    <div class="su-foot">
      <div class="su-fine">You can reinstall any time from the same setup file.</div>
      <div class="su-acts"><button class="button-grey" id="keep">Keep it</button><button class="button-red su-primary" id="go">Remove Polaris</button></div>
    </div>`;
  $('deldata').onchange = (e) => { opts.deleteData = e.target.checked; };
  $('keep').onclick = () => window.setup.close();
  $('go').onclick = runUninstall;
}

let tipTimer = 0;
function startTips() { let i = Math.floor(Math.random() * TIPS.length); const next = () => { $('tip').textContent = TIPS[i++ % TIPS.length]; }; next(); tipTimer = setInterval(next, 4200); }
function onProgress(p) {
  $('pct').innerHTML = `${Math.round(p.pct)}<span>%</span>`;
  $('bar').style.width = `${p.pct}%`;
  $('file').textContent = p.phase === 'copy' ? `${p.text}` : p.text;
  if (p.phase === 'copy') $('prog-sub').textContent = `Copying ${p.done.toLocaleString()} of ${p.files.toLocaleString()} files`;
}
window.setup.onProgress(onProgress);

async function runInstall() {
  busy = true;
  show(progress); $('prog-title').textContent = info.existing ? 'Updating Polaris' : 'Installing Polaris'; startTips();
  try {
    const r = await window.setup.install(opts);
    clearInterval(tipTimer);
    done.innerHTML = `
      <div class="su-h"><div class="su-ok">✓</div><h1>Polaris is ready</h1><div class="su-sub">Installed in <span class="su-mono">${esc(r.dir)}</span>.${opts.desktop ? ' There is a shortcut on your desktop.' : ''} You can remove it any time from Windows apps.</div></div>
      <div class="su-foot"><div class="su-fine">Tip: ${esc(TIPS[0])}</div><div class="su-acts"><button class="button-grey" id="later">Close</button><button class="button su-primary" id="launch">Launch Polaris</button></div></div>`;
    show(done);
    $('launch').onclick = () => window.setup.launch(r.dir);
    $('later').onclick = () => window.setup.close();
    $('launch').focus();
  } catch (e) { clearInterval(tipTimer); fail(e, runInstall); }
  busy = false;
}
async function runUninstall() {
  show(progress); $('prog-title').textContent = 'Removing Polaris'; $('prog-sub').textContent = 'Just a moment.'; $('tip').textContent = '';
  try {
    const r = await window.setup.uninstall(opts);
    done.innerHTML = `
      <div class="su-h"><div class="su-ok">✓</div><h1>Polaris was removed</h1><div class="su-sub">${r.dataDeleted ? 'The app and your data are gone from this PC.' : 'Your data was kept, so a future install picks up where you left off.'} The program folder disappears a moment after this window closes.</div></div>
      <div class="su-foot"><div class="su-fine">Thanks for trying it.</div><button class="button su-primary" id="bye">Close</button></div>`;
    show(done); $('bye').onclick = () => window.setup.close(); $('bye').focus();
  } catch (e) { fail(e, runUninstall); }
}
function fail(e, retry) {
  done.innerHTML = `
    <div class="su-h"><div class="su-ok bad">!</div><h1>That didn't work</h1><div class="su-sub">${esc(e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''))}</div></div>
    <div class="su-foot"><div class="su-fine">If Polaris is open, close it (also from the tray) and try again.</div><div class="su-acts"><button class="button-grey" id="quit">Close</button><button class="button su-primary" id="retry">Try again</button></div></div>`;
  show(done); $('retry').onclick = retry; $('quit').onclick = () => window.setup.close();
}

(async () => {
  info = await window.setup.info();
  opts.dir = info.dir; opts.desktop = info.desktop; opts.startMenu = info.startMenu;
  opts.game = info.game || '';
  if (mode === 'uninstall') { $('feats').hidden = true; renderUninstall(); } else renderInstall();
  show(setup);
})();
