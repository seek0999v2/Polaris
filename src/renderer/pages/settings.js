import { esc, toast, openModal, closeModal, navigate } from '../app.js';
import { timeAgo } from '../lib/ui.js';
import { alertsPanel } from '../lib/alerts-panel.js';
import { feedbackHtml, bindFeedback } from '../lib/feedback-form.js';

export async function renderSettings(root) {
  const shopFx = await window.fc.store.get('shopFx', true);
  const festive = await window.fc.store.get('festive', true);
  const [apiKey, closeToTray, notifyBuilds, notifyNew, version, status, startWithWindows] = await Promise.all([
    window.fc.store.get('apiKey', ''), window.fc.store.get('closeToTray', true), window.fc.store.get('notifyBuilds', true), window.fc.store.get('notifyNew', true), window.fc.version(), window.fc.refreshStatus(), window.fc.store.get('startWithWindows', true),
  ]);
  const toggle = (id, on) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  const statusText = (s) => `Shop ${timeAgo(s.checked?.shop)} · cosmetics ${timeAgo(s.checked?.new)} · builds ${timeAgo(s.checked?.build)}`;
  root.innerHTML = `<div class="page-head"><h1>Settings</h1></div>
    <section class="al" id="alerts"></section>
    <div class="settings">
      <div class="setting"><div class="setting-l"><label>Your Fortnite install</label><div class="hint" id="dm-game">Looking…</div></div><div class="setting-r"><button class="button-grey" id="dm-browse">Change folder</button></div></div>
      <div class="setting dm"><div class="setting-l"><label>Game data from your install</label><div class="hint" id="dm-status">Checking…</div>
        <div class="dm-prog" id="dm-prog" hidden><div class="dm-bar"><i id="dm-bar"></i></div><div class="dm-text" id="dm-text"></div></div>
        <details class="dm-logwrap"><summary>Details</summary><pre class="dm-log" id="dm-log"></pre></details></div>
        <div class="setting-r"><button class="button" id="dm-run">Update now</button><label class="toggle" title="Re-read the game files on its own when Fortnite updates or a hotfix lands"><input type="checkbox" id="dm-auto"><i></i></label></div></div>
      <div class="setting ep"><div class="setting-l"><label>Epic account</label><div class="hint" id="ep-status">Checking…</div></div><div class="setting-r" id="ep-acts"></div></div>
      <div class="setting"><div class="setting-l"><label>Player stats</label><div class="hint">Wins, K/D and per-mode stats for any public account.</div></div><div class="setting-r"><button class="button" id="stats">Look up a player</button></div></div>
      <div class="setting"><div class="setting-l"><label for="key">Fortnite-API key</label><div class="hint">Free, only for player stats: <a href="https://dashboard.fortnite-api.com">dashboard.fortnite-api.com</a>.</div></div>
        <div class="setting-r"><input type="password" class="input plain" id="key" value="${esc(apiKey)}" placeholder="Paste your key"><button class="button" id="save">Save</button><button class="button-grey" id="show">Show</button></div></div>
      <div class="setting"><div class="setting-l"><label for="startup">Start with Windows</label><div class="hint">Opens quietly in the tray when you sign in, so shop and build alerts arrive without opening it.</div></div><div class="setting-r">${toggle('startup', startWithWindows)}</div></div>
      <div class="setting"><div class="setting-l"><label for="shopfx">Shop backgrounds</label><div class="hint">Light, smoke, stars and more moving behind each item, richer the rarer it is. Moved by the graphics card, so the app stays fast; nothing moves while Fortnite is running.</div></div><div class="setting-r">${toggle('shopfx', shopFx)}</div></div>
      <div class="setting"><div class="setting-l"><label for="festive">Festive look</label><div class="hint">Falling snow and a hat on the star, from December 1 to January 6. Nothing moves while Fortnite is running.</div></div><div class="setting-r">${toggle('festive', festive)}</div></div>
      <div class="setting"><div class="setting-l"><label for="tray">Keep running in the tray</label><div class="hint">Closing the window hides it, so alerts keep working.</div></div><div class="setting-r">${toggle('tray', closeToTray)}</div></div>
      <div class="setting"><div class="setting-l"><label>Background refresh</label><div class="hint" id="rs">${statusText(status)}</div></div><div class="setting-r"><button class="button-grey" id="refresh">Check now</button></div></div>
      <div class="setting"><div class="setting-l"><label>Cached data</label><div class="hint">Clear it if something looks stale.</div></div><div class="setting-r"><button class="button-grey" id="cache">Clear cache</button></div></div>
      <div class="setting"><div class="setting-l"><label>Your data</label><div class="hint">Everything stays on this PC. Only questions you type into Ask leave it.</div></div><div class="setting-r"><button class="button-grey" id="opendata">Open data folder</button><button class="button-red" id="wipe">Delete my data…</button></div></div>
      <div class="setting"><div class="setting-l"><label>Version</label><div class="hint" id="rel">Polaris v${esc(version)}</div></div><div class="setting-r"><button class="button hidden" id="reldl">Download</button><button class="button-grey" id="relnotes">Patch notes</button><button class="button-grey" id="relcheck">Check for updates</button></div></div>
      <div class="setting"><div class="setting-l"><label for="openupd">Update when Polaris opens</label><div class="hint">When a new version is out, Polaris updates itself as you open it and reopens in a few seconds. Off: the green arrow in the header waits for you.</div></div><div class="setting-r">${toggle('openupd', true)}</div></div>
      <div class="setting"><div class="setting-l"><label for="autodl">Download updates automatically</label><div class="hint">New versions download in the background; the green arrow in the header updates Polaris in one click when you are ready.</div></div><div class="setting-r">${toggle('autodl', true)}</div></div>
      ${feedbackHtml()}
      <div class="setting"><div class="setting-l"><label>About</label><div class="hint">Polaris is an unofficial Fortnite companion. Free, no ads, nothing for sale. Live data from <a href="https://fortnite-api.com">fortnite-api.com</a>; map and sprite data read from your installed game files.<br><br>Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic. Polaris follows Epic's <a href="https://www.epicgames.com/site/en-US/fan-art-policy">Fan Content Policy</a>.</div></div><div class="setting-r"><button class="button-red" id="quit">Quit Polaris</button></div></div>
    </div>
    <footer class="thanks"><svg viewBox="0 0 512 512" aria-hidden="true"><path d="M256 20 L292 220 L492 256 L292 292 L256 492 L220 292 L20 256 L220 220 Z"/></svg><span>Thanks to <b>wxntedjade</b> for contributing to Polaris.</span></footer>`;
  const offAlerts = alertsPanel(root.querySelector('#alerts'));
  bindFeedback(root);
  if (window.__navArg === 'alerts') { window.__navArg = null; requestAnimationFrame(() => root.querySelector('#alerts')?.scrollIntoView({ block: 'start' })); }
  // ---- datamine panel
  const short = (b) => String(b || '').replace(/^\+\+Fortnite\+Release-/, 'v').replace(/-CL-(\d+)/, ' (CL $1)');
  const STEP = { prepare: 'Getting ready', find: 'Indexing the game files', map: 'Map', tables: 'Game tables', sprites: 'Sprites', infinite: 'Infinite', updates: 'Updates', done: 'Done' };
  let dm = null;
  function paintDm(st) {
    dm = st;
    const g = root.querySelector('#dm-game'); if (!g) return;
    g.innerHTML = st.game ? `<span class="su-mono">${esc(st.game)}</span>${st.installed?.build ? ` · Fortnite ${esc(short(st.installed.build))}` : ''}` : 'Fortnite was not found on this PC. Pick its folder (the one that contains FortniteGame) and Polaris can read the game files.';
    const minedKinds = Object.entries(st.kinds || {}).filter(([, v]) => v).map(([k]) => k);
    const last = st.last;
    let text = minedKinds.length ? `Map, sprites, Infinite and updates come from your game files (${esc(short(st.mined?.build))}, ${timeAgo(st.mined?.finished)}).` : `Using the data that shipped with Polaris (${esc(short(st.bundledBuild))}).`;
    if (st.installed?.build && st.mined?.build !== st.installed.build && st.bundledBuild !== st.installed.build) text += ` Your game is on ${esc(short(st.installed.build))}.`;
    if (!st.exporter) text += ' This copy of Polaris cannot read game files; reinstall it to fix that.';
    if (last && !last.ok && !st.running) text += ` <span class="bad">Last run ${last.cancelled ? 'was cancelled' : 'failed: ' + esc(last.error || '')}</span> (${timeAgo(last.when)}).`;
    root.querySelector('#dm-status').innerHTML = text;
    root.querySelector('#dm-auto').checked = !!st.auto;
    root.querySelector('#dm-run').textContent = st.running ? 'Cancel' : 'Update now';
    root.querySelector('#dm-run').disabled = !st.game || !st.exporter;
    root.querySelector('#dm-run').title = !st.game ? 'Pick your Fortnite folder first' : !st.exporter ? 'Reinstall Polaris to enable this' : 'Read the game files again now';
    root.querySelector('#dm-prog').hidden = !st.running;
    if (st.running) paintProg(st.running);
    root.querySelector('#dm-log').textContent = (st.log || []).slice(-40).join('\n');
  }
  function paintProg(p) {
    const pct = Math.max(1, Math.min(99, (p.pct || 0) + (p.sub ? p.sub * 28 : 0)));
    root.querySelector('#dm-bar').style.width = pct + '%';
    root.querySelector('#dm-text').textContent = `${STEP[p.step] || p.step}: ${p.text || ''}${p.sub ? ` · ${Math.round(p.sub * 100)}%` : ''}`;
  }
  window.fc.datamine.status().then(paintDm);
  const offProg = window.fc.datamine.onProgress((p) => { if (!root.isConnected) return; if (p.running) { if (!dm?.running) window.fc.datamine.status().then(paintDm); else { root.querySelector('#dm-prog').hidden = false; paintProg(p); } } else window.fc.datamine.status().then((st) => { paintDm(st); toast(st.last?.ok ? 'Game data refreshed from your Fortnite install' : st.last?.cancelled ? 'Update cancelled' : 'Update failed: ' + (st.last?.error || 'unknown')); }); });
  const offLog = window.fc.datamine.onLog((l) => { const el = root.querySelector('#dm-log'); if (!el) return; el.textContent = (el.textContent + '\n' + l).split('\n').slice(-40).join('\n'); el.scrollTop = el.scrollHeight; });
  root.querySelector('#dm-run').onclick = async () => { if (dm?.running) paintDm(await window.fc.datamine.cancel()); else { try { const st = await window.fc.datamine.start({ reason: 'manual' }); paintDm(st); toast(st.running?.gentle ? 'Reading your game files at the lowest priority while Fortnite is open. Best from the lobby, not mid-match.' : 'Reading your game files. Takes about 5 minutes and runs at low priority.'); } catch (e) { const m = e.message; toast(/GAME_NOT_FOUND/.test(m) ? 'Pick your Fortnite folder first' : /EXPORTER_MISSING/.test(m) ? 'This copy of Polaris cannot read game files. Reinstall it.' : /LOW_DISK/.test(m) ? 'Not enough free space on this drive. Polaris needs about 2 GB to read the game files.' : 'Could not start: ' + m.replace(/^.*Error: /, '')); } } };
  root.querySelector('#dm-auto').onchange = async (e) => { paintDm(await window.fc.datamine.setAuto(e.target.checked)); toast(e.target.checked ? 'Polaris will re-read the game files when Fortnite updates' : 'Automatic updates off'); };
  root.querySelector('#dm-browse').onclick = async () => { const r = await window.fc.datamine.browseGame(); if (!r) return; if (r.error) { toast('That folder does not contain Fortnite. Pick the one with FortniteGame inside.'); return; } paintDm(r); toast('Fortnite folder saved'); };

  const paintRel = (st) => {
    const el = root.querySelector('#rel'), dl = root.querySelector('#reldl'); if (!el) return;
    const r = st?.latest, d = st?.download;
    root.querySelector('#autodl').checked = st?.autoDownload !== false;
    root.querySelector('#openupd').checked = st?.updateOnOpen !== false;
    if (!r) { el.textContent = `Polaris v${version}`; dl.classList.add('hidden'); return; }
    if (!r.newer) { el.textContent = `Polaris v${version} is the latest version. Checked ${timeAgo(r.checked)}.`; dl.classList.add('hidden'); return; }
    const ready = d && d.done, busy = d && d.active && !d.done;
    const have = st?.current || version; el.textContent = ready ? `Polaris ${r.version} is downloaded and ready. You have ${have}.` : busy ? `Downloading Polaris ${r.version}: ${d.pct}%.` : `Polaris ${r.version} is out. You have ${have}.`;
    dl.classList.remove('hidden'); dl.disabled = false; dl.textContent = ready || !r.size ? 'Update now' : `Update now · ${Math.round(r.size / 1048576)} MB`;
    dl.onclick = () => window.fc.release.update().catch(() => toast('Could not start the update. Try again.'));
  };
  window.fc.release.state().then(paintRel).catch(() => paintRel(null));
  const offRel = window.fc.release.onState((st) => { if (root.querySelector('#rel')) paintRel(st); });
  root.querySelector('#openupd').onchange = async (e) => { paintRel(await window.fc.release.setUpdateOnOpen(e.target.checked)); toast(e.target.checked ? 'Polaris updates itself when you open it' : 'Updates wait for you to click the green arrow'); };
  root.querySelector('#autodl').onchange = async (e) => { paintRel(await window.fc.release.setAutoDownload(e.target.checked)); toast(e.target.checked ? 'Updates download on their own' : 'Updates wait for you to click Download'); };
  root.querySelector('#relnotes').onclick = () => navigate('patchnotes');
  root.querySelector('#relcheck').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    try { await window.fc.release.check(); paintRel(await window.fc.release.state()); } catch (err) { toast(/NO_REPOSITORY/.test(err.message) ? 'This build has no update source.' : 'Could not reach polaris.fm. Try again later.'); }
    e.target.disabled = false; e.target.textContent = 'Check for updates';
  };
  // ---- Epic account
  const fmtWhen = (iso) => iso ? timeAgo(iso) : 'never';
  function paintEpic(st) {
    const el = root.querySelector('#ep-status'), acts = root.querySelector('#ep-acts'); if (!el) return;
    const a = st.account;
    if (st.connected && a) {
      const sp = a.sprites && !a.sprites.unmapped ? ` · ${a.sprites.counts.owned} sprite variants mastered${a.sprites.unknown?.length ? ` (${a.sprites.unknown.length} older one${a.sprites.unknown.length === 1 ? '' : 's'} unmatched)` : ''}` : '';
      el.innerHTML = `<b>${esc(a.displayName || 'Connected')}</b>${a.level != null ? ` · level ${a.level.toLocaleString()}` : ''} · ${a.lockerCount != null ? a.lockerCount.toLocaleString() + ' cosmetics' : 'not synced yet'}${sp}${a.vbucks != null ? ` · ${a.vbucks.toLocaleString()} V-Bucks` : ''}<br>Read-only. Synced ${fmtWhen(a.lastSync)}${st.encrypted ? '. Sign-in stored in the Windows keychain.' : '.'}${st.syncError && Date.parse(st.syncError.at) > Date.parse(a.lastSync || 0) ? `<br><span class="ep-err">The last sync didn't work (${esc(fmtWhen(st.syncError.at))}): ${esc(st.syncError.message)}. Polaris tries again by itself; Sync now tries at once.</span>` : ''}`;
      acts.innerHTML = `<button class="button-grey" id="ep-sync" ${st.syncing ? 'disabled' : ''}>${st.syncing ? 'Syncing…' : 'Sync now'}</button><button class="button-grey" id="ep-out">Disconnect</button>`;
      acts.querySelector('#ep-sync').onclick = async () => { try { await window.fc.epic.sync(); toast('Synced with your Epic account'); } catch (e) { toast(epicError(e)); } };
      acts.querySelector('#ep-out').onclick = async () => { await window.fc.epic.forget(); toast('Epic account disconnected'); };
    } else {
      el.textContent = 'Connect your Epic account and Polaris marks the cosmetics in your locker, fills in the sprites you have mastered, and shows your quests and seasons. Read-only: it never changes anything on your account, and the sign-in stays on this PC.';
      acts.innerHTML = '<button class="button" id="ep-in">Connect Epic account</button>';
      acts.querySelector('#ep-in').onclick = connectEpic;
    }
  }
  const epicError = (e) => { const m = e.message || ''; return /EPIC_CLIENT_DISABLED/.test(m) ? 'Epic has switched off this sign-in path. Polaris needs an update.' : /EPIC_SIGNED_OUT/.test(m) ? 'Epic signed this PC out. Connect again.' : /TIMEOUT|NETWORK/.test(m) ? 'Could not reach Epic. Try again in a moment.' : 'Epic sign-in failed: ' + m.replace(/^.*Error: /, '').slice(0, 120); };
  async function connectEpic() {
    let l;
    try { l = await window.fc.epic.login(); } catch (e) { toast(epicError(e)); return; }
    const card = openModal(`<div class="ep-modal">
      <h2>Sign in with Epic</h2>
      <p class="ep-p">Epic's own sign-in page just opened in your browser. Sign in there and enter this code when it asks:</p>
      <div class="ep-code" id="ep-code">${esc(l.code)}</div>
      <p class="ep-p ep-dim">Did the page not open? <a href="${esc(l.url)}">Open it again</a> or go to epicgames.com/activate and type the code.</p>
      <div class="ep-wait" id="ep-wait"><i></i><span>Waiting for you to approve on Epic's page…</span></div>
      <div class="su-acts ep-acts"><button class="button-grey" id="ep-cancel">Cancel</button></div>
    </div>`);
    card.querySelector('#ep-cancel').onclick = async () => { await window.fc.epic.cancelLogin(); closeModal(); };
  }
  window.fc.epic.state().then(paintEpic).catch(() => {});
  const offEpic = window.fc.epic.onState((st) => {
    if (!root.querySelector('#ep-status')) return;
    if (!root.isConnected) return;
    paintEpic(st);
    const w = document.querySelector('#ep-wait span');
    if (st.loginError) { closeModal(); toast(epicError({ message: st.loginError })); return; }
    if (st.login?.state === 'linking' && w) w.textContent = 'Approved. Linking this PC…';
    if (!st.login && st.connected && document.querySelector('#ep-code')) { closeModal(); toast(`Connected as ${st.account?.displayName || 'your Epic account'}. Syncing…`); }
  });

  root.querySelector('#stats').onclick = () => navigate('stats');
  root.querySelector('#save').onclick = async () => { await window.fc.store.set('apiKey', root.querySelector('#key').value.trim()); toast('API key saved'); };
  root.querySelector('#show').onclick = (e) => { const i = root.querySelector('#key'); i.type = i.type === 'password' ? 'text' : 'password'; e.target.textContent = i.type === 'password' ? 'Show' : 'Hide'; };
  root.querySelector('#startup').onchange = async (e) => { await window.fc.store.set('startWithWindows', e.target.checked); toast(e.target.checked ? 'Polaris will start in the tray with Windows' : 'Polaris will not start with Windows'); };
  root.querySelector('#festive').onchange = async (e) => { await window.fc.store.set('festive', e.target.checked); (await import('../lib/festive.js')).apply(e.target.checked); toast(e.target.checked ? 'Festive look on' : 'Festive look off'); };
  root.querySelector('#shopfx').onchange = async (e) => { await window.fc.store.set('shopFx', e.target.checked); toast(e.target.checked ? 'Shop backgrounds on' : 'Shop backgrounds off'); };
  root.querySelector('#tray').onchange = async (e) => { await window.fc.store.set('closeToTray', e.target.checked); toast(e.target.checked ? 'Polaris will keep running in the tray' : 'Polaris will quit when you close the window'); };
  root.querySelector('#refresh').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    const r = await window.fc.refreshNow();
    root.querySelector('#rs').textContent = statusText(r);
    e.target.disabled = false; e.target.textContent = 'Check now';
    toast(r.changed?.length ? `Updated: ${r.changed.join(', ')}` : 'Everything is already current');
  };
  root.querySelector('#cache').onclick = async () => { await window.fc.api.clearCache(); toast('Cache cleared'); };
  root.querySelector('#quit').onclick = () => window.fc.quit();
  root.querySelector('#opendata').onclick = () => window.fc.openUserData();
  root.querySelector('#wipe').onclick = () => {
    const card = openModal(`<div class="modal-r confirm"><div class="fn-detail-name">Delete everything Polaris stored?</div><p class="fn-detail-desc">Your settings, API key, wishlist, map pins, map settings, sprite collection and the download cache are removed from this PC and Polaris closes. The app itself stays installed; uninstall it from Windows Settings if you want it gone too.</p><div class="acts"><button class="button-red" id="wipe-yes">Delete and quit</button><button class="button-grey" id="wipe-no">Keep my data</button></div></div>`);
    card.querySelector('#wipe-yes').onclick = () => { card.querySelector('#wipe-yes').disabled = true; window.fc.deleteUserData(); };
    card.querySelector('#wipe-no').onclick = closeModal;
  };
  return () => { offAlerts?.(); offProg?.(); offLog?.(); if (typeof offRel === 'function') offRel(); if (typeof offEpic === 'function') offEpic(); };
}
