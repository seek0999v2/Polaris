// Where Fortnite is installed, and whether it is running.
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function paksOf(dir) { return dir ? path.join(dir, 'FortniteGame', 'Content', 'Paks') : null; }
function hasGame(dir) { try { return fs.existsSync(path.join(paksOf(dir), 'pakchunk0-WindowsClient.utoc')); } catch { return false; } }

// Fortnite's uninstall entry carries the install folder; the Epic launcher's manifests are the fallback.
function registryGame() {
  return new Promise((resolve) => {
    const keys = ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'];
    let left = keys.length; const found = [];
    for (const k of keys) {
      execFile('reg', ['query', k, '/s'], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (_e, out) => {
        for (const block of String(out || '').split(/\r?\n\r?\n/)) {
          if (!/DisplayName\s+REG_SZ\s+Fortnite\s*$/m.test(block)) continue;
          const m = /InstallLocation\s+REG_SZ\s+(.+)$/m.exec(block);
          if (m) found.push(m[1].trim());
        }
        if (--left === 0) resolve(found);
      });
    }
  });
}
function launcherGame() {
  const out = [];
  try {
    const dir = path.join(process.env.ProgramData || 'C:/ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.item')) continue;
      try { const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (d.AppName === 'Fortnite' && d.InstallLocation) out.push(d.InstallLocation); } catch { /* skip */ }
    }
  } catch { /* no launcher */ }
  return out;
}
// The saved choice first, then the registry, the launcher, and the usual drive roots.
async function findGame(saved) {
  const cands = [process.env.POLARIS_GAME, saved].filter(Boolean);
  if (cands.some(hasGame)) return cands.find(hasGame);
  const reg = await registryGame();
  for (const c of [...reg, ...launcherGame()]) if (hasGame(c)) return c;
  for (const d of 'CDEFGH') for (const c of [`${d}:/Epic Games/Fortnite`, `${d}:/Program Files/Epic Games/Fortnite`, `${d}:/Games/Fortnite`]) if (hasGame(c)) return c;
  return null;
}
// A folder the user picked: accept the game root, FortniteGame, or the Paks folder itself.
function normalizeGameDir(dir) {
  if (!dir) return null;
  for (const c of [dir, path.join(dir, '..'), path.join(dir, '..', '..'), path.join(dir, '..', '..', '..'), path.join(dir, 'Fortnite')]) { const r = path.resolve(c); if (hasGame(r)) return r; }
  return null;
}
// The build the installed game is on, read from the on-demand TOC header: {build, version, cl, date}
function installedBuild(gameDir) {
  const paks = paksOf(gameDir); if (!paks) return null;
  const toc = path.join(paks, 'pakchunk0ondemand-WindowsClient.uondemandtoc');
  const utoc = path.join(paks, 'pakchunk0-WindowsClient.utoc');
  let build = '';
  try { const fd = fs.openSync(toc, 'r'); const b = Buffer.alloc(8192); fs.readSync(fd, b, 0, 8192, 0); fs.closeSync(fd); build = (b.toString('latin1').match(/\+\+Fortnite\+Release-[\d.]+-CL-\d+/) || [''])[0]; } catch { /* no toc */ }
  let date = null; try { date = fs.statSync(utoc).mtime.toISOString(); } catch { /* missing */ }
  const m = build.match(/Release-([\d.]+)-CL-(\d+)/);
  return { build, version: m ? m[1] : '', cl: m ? m[2] : '', date };
}
// Is the game running right now? (mining while someone plays would cost them frames)
// tasklist's table view cuts image names at 25 characters ("FortniteClient-Win64-Ship"), so the match must accept the
// truncated name; CSV output keeps the full name and is asked for too. If tasklist itself fails, assume the game is running:
// doing nothing is the safe side.
const GAME_EXE = /FortniteClient-Win64-Ship/i;
function tasklistSaysRunning(out) { return GAME_EXE.test(String(out || '')); }
function gameRunning() {
  return new Promise((resolve) => execFile('tasklist', ['/FI', 'IMAGENAME eq FortniteClient-Win64-Shipping.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 }, (e, out) => resolve(e ? true : tasklistSaysRunning(out))));
}

module.exports = { paksOf, hasGame, findGame, normalizeGameDir, installedBuild, gameRunning, tasklistSaysRunning, registryGame, launcherGame };
