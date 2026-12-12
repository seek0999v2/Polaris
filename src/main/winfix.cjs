// Keeps the installed app's Windows entries right, every time it starts: Windows takes an app's name and icon (taskbar,
// notifications, Start, Settings) from the Start menu shortcut that carries its app ID, and lists its version from the
// Add/Remove Programs entry. An update that could not write those (or a shortcut left by someone running the source)
// would otherwise show "Electron" with no icon, or an old version, until the next full reinstall.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { parseReg } = require('./setup-lib.cjs');

const APP_ID = 'app.polaris.fortnite';
const UNINSTALL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

const reg = (args) => new Promise((res) => execFile('reg', args, { windowsHide: true }, (err, out) => {
  if (err && !/unable to find/i.test(String(err.message))) console.error('[winfix] reg', args[0], args[1], err.message.split('\n')[0]);
  res(err ? null : out);
}));

// `reg query <root> /s` output → [{ key, values }]
function parseKeys(out) {
  const keys = []; let cur = null;
  for (const line of String(out || '').split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { cur = { key: line.trim(), text: '' }; keys.push(cur); }
    else if (cur) cur.text += line + '\n';
  }
  return keys.map(k => ({ key: k.key, values: parseReg(k.text) }));
}

async function repair({ shell, exe, version, startMenuDir, uninstallRoot = UNINSTALL, appKey = 'Polaris' }) {
  const dir = path.dirname(exe), done = [];
  if (!fs.existsSync(path.join(dir, 'install.json'))) return done; // only an installed copy owns these entries

  // 1. shortcuts in the Start menu that claim this app but start something else (a source checkout's electron.exe)
  for (const name of fs.readdirSync(startMenuDir).filter(n => /\.lnk$/i.test(n))) {
    const file = path.join(startMenuDir, name);
    let s; try { s = shell.readShortcutLink(file); } catch { continue; }
    if (s.appUserModelId === APP_ID && /(^|[\\/])electron\.exe$/i.test(s.target || '')) { try { fs.unlinkSync(file); done.push('removed ' + name); } catch { /* in use */ } }
  }

  // 2. the app's own Start menu shortcut, with its app ID and icon: without it Windows has no name or icon for Polaris
  const own = path.join(startMenuDir, 'Polaris.lnk');
  let ok = false; try { const s = shell.readShortcutLink(own); ok = s.target?.toLowerCase() === exe.toLowerCase() && s.appUserModelId === APP_ID; } catch { /* missing */ }
  if (!ok) {
    fs.mkdirSync(startMenuDir, { recursive: true });
    if (shell.writeShortcutLink(own, 'create', { target: exe, cwd: dir, icon: exe, iconIndex: 0, description: 'Polaris, an unofficial Fortnite companion', appUserModelId: APP_ID })) done.push('start menu shortcut');
  }

  // 3. the Add/Remove Programs entry shows this version and points at this copy
  const key = uninstallRoot + '\\' + appKey;
  const v = parseReg(await reg(['query', key]));
  const want = { DisplayVersion: version, DisplayIcon: `${exe},0`, InstallLocation: dir, UninstallString: `"${exe}" --uninstall` };
  if (v.DisplayName) for (const [k, val] of Object.entries(want)) if (v[k] !== val && await reg(['add', key, '/v', k, '/t', 'REG_SZ', '/d', val, '/f'])) done.push(k);

  // 4. entries left by the very first installer for this same folder, whose uninstaller no longer exists
  // (the search returns only the matching value, so each hit is read in full)
  for (const { key: k } of parseKeys(await reg(['query', uninstallRoot, '/s', '/f', 'Uninstall Polaris.exe', '/d']))) {
    const values = parseReg(await reg(['query', k]));
    if (/\\Polaris$/i.test(k) || !/^Polaris/i.test(values.DisplayName || '')) continue;
    if (path.resolve(values.InstallLocation || '').toLowerCase() !== dir.toLowerCase()) continue;
    const un = /"([^"]+)"/.exec(values.UninstallString || '')?.[1];
    if (un && !fs.existsSync(un) && await reg(['delete', k, '/f'])) done.push('removed old entry');
  }
  return done;
}

module.exports = { repair, parseKeys, APP_ID };
