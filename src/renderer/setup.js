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
const setup = $('step-setup'), progress = $('step-progress'), mine = $('step-mine'), done = $('step-done');
const show = (el) => { for (const s of [setup, progress, mine, done]) s.hidden = s !== el; };
let info = null, opts = { dir: '', desktop: true, startMenu: true, deleteData: false, game: '' };
const shortBuild = (b) => String(b?.build || '').replace(/^\+\+Fortnite\+Release-/, 'v').replace(/-CL-.*/, '');

let busy = false;
$('close').onclick = () => {
  if (busy && !confirm('Setup is still copying files. Stop now? Polaris may be left incomplete until you run setup again.')) return;
  if (mining && !confirm('Polaris is still reading your game files. Stop now? It will try again on its own later.')) return;
  window.setup.close();
};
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
    <div class="su-alert" id="game-open" hidden><b>Fortnite is open.</b> Close it before installing so Polaris can read your map, sprites and Infinite data straight away. You can install now anyway: Polaris reads them by itself the next time the game is closed.</div>
    <div class="su-opts">
      <label class="su-check"><input type="checkbox" id="desktop" ${opts.desktop ? 'checked' : ''}><i></i><span>Desktop shortcut</span></label>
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
  $('go').onclick = runInstall;
  watchGame();
}
// is Fortnite open? Checked every few seconds while the install screen is up, so the warning comes and goes with the game
let gameTimer = null;
function watchGame() {
  clearInterval(gameTimer);
  const paint = async () => {
    const box = $('game-open'); if (!box) return clearInterval(gameTimer);
    const open = opts.game ? await window.setup.gameRunning().catch(() => false) : false;
    box.hidden = !open;
    $('go').textContent = open ? (info.existing ? 'Update anyway' : 'Install anyway') : $('go').dataset.label;
  };
  $('go').dataset.label = $('go').textContent;
  paint(); gameTimer = setInterval(paint, 3000);
}
// Fortnite is open after installing: one clear screen that waits, and reads the game files as soon as it closes
function waitForClose(dir, m, paused) {
  clearInterval(gameTimer);
  done.innerHTML = `
    <div class="su-h"><div class="su-wait-ic">⏸</div><h1>${paused ? 'Paused: Fortnite opened' : 'Close Fortnite to finish'}</h1>
      <div class="su-sub">Polaris builds its map, sprites, Infinite and patch data from your game files, and it never reads them while Fortnite is open. ${paused ? 'Close the game and it picks up again by itself.' : 'Close the game and this carries on by itself. About 5 minutes.'}</div></div>
    <div class="su-waiting"><span class="su-pulse"></span><span id="wait-text">Waiting for Fortnite to close…</span></div>
    <div class="su-foot"><div class="su-fine">Rather play now? Launch Polaris anyway: everything else works, and it reads the files the next time the game is closed.</div><div class="su-acts"><button class="button-grey" id="w-launch">Launch Polaris now</button></div></div>`;
  show(done);
  $('w-launch').onclick = () => { clearInterval(gameTimer); window.setup.launch(dir); };
  gameTimer = setInterval(async () => {
    if (await window.setup.gameRunning().catch(() => true)) return;
    clearInterval(gameTimer);
    $('wait-text').textContent = 'Fortnite closed. Starting…';
    setTimeout(() => startMine(dir, m), 1500);
  }, 2000);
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
  clearInterval(gameTimer);
  busy = true;
  show(progress); $('prog-title').textContent = info.existing ? `Updating Polaris to ${info.version}` : 'Installing Polaris'; startTips();
  try {
    const r = await window.setup.install(opts);
    clearInterval(tipTimer);
    busy = false;
    const m = r.mine || {};
    if (m.game && !m.current && m.exporter && m.running && !(m.free != null && m.free < 2 * 1024 * 1024 * 1024)) { busy = false; waitForClose(r.dir, m); return; }
    const why = !m.game ? '' : m.current ? 'The map, sprites, Infinite and update data on this PC already match your Fortnite, so nothing needs re-reading.' : !m.exporter ? 'This copy of Polaris cannot read game files.' : (m.free != null && m.free < 2 * 1024 * 1024 * 1024) ? 'This drive has less than 2 GB free, so Polaris will read the game files later, once there is room.' : null;
    if (why === null) { startMine(r.dir, m); return; }
    showDone(r.dir, why ? why + ' ' : '');
  } catch (e) { clearInterval(tipTimer); fail(e, runInstall); }
  busy = false;
}
function showDone(dir, note, head) {
  done.innerHTML = `
    <div class="su-h"><div class="su-ok">✓</div><h1>${esc(head || 'Polaris is ready')}</h1><div class="su-sub">${note ? esc(note) : ''}Installed in <span class="su-mono">${esc(dir)}</span>.${opts.desktop ? ' There is a shortcut on your desktop.' : ''} You can remove it any time from Windows apps.</div></div>
    <div class="su-foot"><div class="su-fine">Tip: ${esc(TIPS[0])}</div><div class="su-acts"><button class="button-grey" id="later">Close</button><button class="button su-primary" id="launch">Launch Polaris</button></div></div>`;
  show(done);
  $('launch').onclick = () => window.setup.launch(dir);
  $('later').onclick = () => window.setup.close();
  $('launch').focus();
  if (info?.autoUpdate) {
    let n = 3, stop = false; $('later').onclick = () => { stop = true; window.setup.close(); };
    const tick = () => { if (stop) return; if (n <= 0) { window.setup.launch(dir); return; } $('launch').textContent = `Launching in ${n}…`; n--; setTimeout(tick, 1000); };
    tick();
  }
}

// ---- the first read of the game files, shown as it happens
const STEPS = [['prepare', 'Keys'], ['find', 'Index'], ['map', 'Island'], ['tables', 'Tables'], ['sprites', 'Sprites'], ['infinite', 'Infinite'], ['updates', 'Updates']];
let mining = false, mineT0 = 0, mineTimer = 0, stepT0 = {}, stepSec = {};
const stats = {};
const fmtSec = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function paintRail(current, finalSteps) {
  const idx = STEPS.findIndex(([k]) => k === current);
  $('mine-rail').innerHTML = STEPS.map(([k, name], i) => {
    let cls = '';
    if (finalSteps) cls = finalSteps[k] ? (finalSteps[k].ok ? 'ok' : 'bad') : (['prepare', 'find', 'tables'].includes(k) ? 'ok' : '');
    else if (current === 'done') cls = 'ok'; else if (i < idx) cls = 'ok'; else if (i === idx) cls = 'on';
    const t = stepSec[k] != null ? `<small>${fmtSec(stepSec[k])}</small>` : (cls === 'on' ? '<small>…</small>' : '<small>&nbsp;</small>');
    return `<li class="${cls}">${name}${t}</li>`;
  }).join('');
}
function paintStats() {
  const parts = [];
  if (stats.markers) parts.push(`<span><b>${stats.markers.toLocaleString()}</b> markers</span>`);
  if (stats.sprites) parts.push(`<span><b>${stats.sprites}</b> sprites · <b>${stats.variants}</b> variants</span>`);
  if (stats.weapons) parts.push(`<span><b>${stats.weapons}</b> Infinite weapons</span>`);
  if (stats.entries) parts.push(`<span><b>${stats.entries}</b> patches and hotfixes</span>`);
  $('mine-stats').innerHTML = parts.join('');
}
function logLine(l) {
  const box = $('mine-log');
  let m;
  if ((m = /(\d+) markers in (\d+) categories/.exec(l))) stats.markers = +m[1];
  if ((m = /(\d+) sprites, (\d+) variants/.exec(l))) { stats.sprites = +m[1]; stats.variants = +m[2]; }
  if ((m = /(\d+) levels, (\d+) weapons/.exec(l))) stats.weapons = +m[2];
  if ((m = /\((\d+) entries\)/.exec(l))) stats.entries = +m[1];
  paintStats();
  const text = l.length > 160 ? l.slice(0, 157) + '…' : l;
  const cls = /FAILED/.test(text) ? ' class="bad"' : /finished in|^\s*(build|infinite\.json|->)/.test(text) ? ' class="ok"' : '';
  const html = esc(text).replace(/^(\[[^\]]+\])/, '<i>$1</i>');
  box.insertAdjacentHTML('beforeend', `<span${cls}>${html}</span>\n`);
  while (box.childNodes.length > 400) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}
function onMine(p) {
  if (!mining) return;
  if (p.running) {
    if (p.step && !stepT0[p.step]) { const prev = Object.keys(stepT0).pop(); if (prev && stepSec[prev] == null) stepSec[prev] = (Date.now() - stepT0[prev]) / 1000; stepT0[p.step] = Date.now(); }
    paintRail(p.step);
    $('mine-pct').innerHTML = `${Math.round(p.pct || 0)}<span>%</span>`; $('mine-bar').style.width = `${p.pct || 0}%`;
    $('mine-text').textContent = p.text + (p.sub != null ? ` · ${p.sub}` : '');
    return;
  }
  // finished
  const last = p.last || {};
  mining = false; clearInterval(mineTimer); $('mine-log').classList.add('still');
  const secs = last.seconds || Math.round((Date.now() - mineT0) / 1000);
  for (const k of Object.keys(stepT0)) if (stepSec[k] == null) stepSec[k] = (Date.now() - stepT0[k]) / 1000;
  paintRail('done', last.steps || null);
  if (last.ok) {
    $('mine-title').textContent = 'Your Fortnite is in';
    $('mine-sub').textContent = `Map, sprites, Infinite and updates now come from the game files on this PC (${shortBuild({ build: last.build })}). Polaris keeps them current on its own after every patch.`;
    $('mine-pct').innerHTML = '100<span>%</span>'; $('mine-bar').style.width = '100%'; $('mine-text').textContent = `Done in ${fmtSec(secs)}`;
    $('mine-fine').textContent = 'From now on this happens in the background, never while you play.';
  } else if ((last.cancelled || /CANCELLED/.test(last.error || '')) && mineInfo) {
    waitForClose(mineDir, mineInfo, true); return;
  } else {
    const cancelled = last.cancelled || /CANCELLED/.test(last.error || '');
    $('mine-title').textContent = cancelled ? 'Stopped for now' : 'Could not finish this time';
    $('mine-sub').textContent = cancelled ? 'Fortnite started, so Polaris stepped aside. It will read the game files on its own once the game is closed.' : 'Polaris keeps the data it shipped with and will try again on its own. Nothing else is affected.';
    $('mine-text').textContent = cancelled ? 'Stopped' : (last.error || 'Failed').replace(/^[A-Z_]+: /, '').slice(0, 120);
    $('mine-fine').textContent = 'You can also run it any time from Settings → Update now.';
  }
  $('mine-acts').innerHTML = '<button class="button-grey" id="m-later">Close</button><button class="button su-primary" id="m-launch">Launch Polaris</button>';
  $('m-launch').onclick = () => window.setup.launch(mineDir); $('m-later').onclick = () => window.setup.close(); $('m-launch').focus();
  if (info?.autoUpdate && last.ok) { let n = 4, stop = false; $('m-later').onclick = () => { stop = true; window.setup.close(); }; const tick = () => { if (stop) return; if (n <= 0) { window.setup.launch(mineDir); return; } $('m-launch').textContent = `Launching in ${n}…`; n--; setTimeout(tick, 1000); }; tick(); }
}
let mineDir = '', mineInfo = null;
window.setup.onMineProgress(onMine);
window.setup.onMineLog(logLine);
async function startMine(dir, m) {
  mineDir = dir; mineInfo = m; mining = true; mineT0 = Date.now(); stepT0 = {}; stepSec = {};
  $('mine-sub').textContent = `Fortnite ${shortBuild(m.build)} on this PC. Polaris is building its map, sprites, Infinite and update data from the game files. About 5 minutes, at low priority.`;
  paintRail('prepare'); $('mine-log').textContent = ''; $('mine-log').classList.remove('still'); $('mine-stats').innerHTML = '';
  $('mine-acts').innerHTML = '<button class="button-grey" id="m-skip">Launch now</button>';
  $('m-skip').onclick = () => window.setup.launch(dir);
  mineTimer = setInterval(() => { if (mining) $('mine-fine').textContent = `${fmtSec((Date.now() - mineT0) / 1000)} elapsed. Launching now stops this; Polaris redoes it by itself after the next Fortnite update.`; }, 1000);
  show(mine);
  logLine(`[setup] ${m.game}`);
  try { await window.setup.mineStart(); }
  catch (e) { const msg = e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''); mining = false; clearInterval(mineTimer); if (/GAME_RUNNING/.test(msg)) { waitForClose(dir, m); return; } showDone(dir, /LOW_DISK/.test(msg) ? 'This drive has less than 2 GB free, so Polaris will read the game files later. ' : ''); }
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
  if (mode === 'uninstall') { $('feats').hidden = true; renderUninstall(); show(setup); }
  else if (info.autoUpdate) { opts.game = info.game || opts.game; runInstall(); }
  else { renderInstall(); show(setup); }
})();
