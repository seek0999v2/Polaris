// Where Fortnite is installed, and whether it is running.
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function paksOf(dir) { return dir ? path.join(dir, 'FortniteGame', 'Content', 'Paks') : null; }
function hasGame(dir) { try { return fs.existsSync(path.join(paksOf(dir), 'pakchunk0-WindowsClient.utoc')); } catch { return false; } }
const clean = (p) => String(p || '').trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '');

// Fortnite's uninstall entry carries the install folder (any drive); the Epic launcher's manifests are the fallback.
function registryGame() {
  return new Promise((resolve) => {
    const keys = ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'];
    let left = keys.length; const found = [];
    for (const k of keys) {
      execFile('reg', ['query', k, '/s'], { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 20000 }, (_e, out) => {
        for (const block of String(out || '').split(/\r?\n\r?\n/)) {
          if (!/DisplayName\s+REG_SZ\s+Fortnite\s*$/m.test(block)) continue;
          const m = /InstallLocation\s+REG_SZ\s+(.+)$/m.exec(block);
          if (m) found.push(clean(m[1]));
        }
        if (--left === 0) resolve(found);
      });
    }
  });
}
// Every launcher install record that names Fortnite: the per-app manifests and the launcher's own install list.
function launcherGame() {
  const out = [];
  const programData = process.env.ProgramData || 'C:/ProgramData';
  try {
    const dir = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.item')) continue;
      try { const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (d.AppName === 'Fortnite' && d.InstallLocation) out.push(clean(d.InstallLocation)); } catch { /* skip */ }
    }
  } catch { /* no launcher */ }
  try {
    const d = JSON.parse(fs.readFileSync(path.join(programData, 'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat'), 'utf8'));
    for (const e of d.InstallationList || []) if (e.AppName === 'Fortnite' && e.InstallLocation) out.push(clean(e.InstallLocation));
  } catch { /* no launcher list */ }
  return out;
}
// The drives that exist right now, so an install on D:, E: or a USB drive is found without guessing letters.
function drives() {
  const out = [];
  for (let i = 0; i < 26; i++) { const d = String.fromCharCode(65 + i) + ':/'; try { if (fs.existsSync(d)) out.push(d); } catch { /* skip */ } }
  return out;
}
const ROOTS = ['Epic Games/Fortnite', 'Program Files/Epic Games/Fortnite', 'Program Files (x86)/Epic Games/Fortnite', 'Games/Fortnite', 'Games/Epic Games/Fortnite', 'Epic/Fortnite', 'EpicGames/Fortnite', 'Fortnite', 'Games/Heroic/Fortnite', 'Heroic/Fortnite', 'Legendary/Fortnite'];
// The saved choice first, then the registry, the launcher, then the usual folders on every drive.
async function findGame(saved) {
  const cands = [process.env.POLARIS_GAME, saved].filter(Boolean);
  if (cands.some(hasGame)) return cands.find(hasGame);
  const reg = await registryGame();
  for (const c of [...reg, ...launcherGame()]) if (hasGame(c)) return c;
  for (const d of drives()) for (const r of ROOTS) { const c = d + r; if (hasGame(c)) return c; }
  return null;
}
// A folder the user picked: accept the game root, FortniteGame, Content, the Paks folder, or the folder above the game.
function normalizeGameDir(dir) {
  if (!dir) return null;
  for (const c of [dir, path.join(dir, '..'), path.join(dir, '..', '..'), path.join(dir, '..', '..', '..'), path.join(dir, 'Fortnite'), path.join(dir, 'Epic Games', 'Fortnite')]) { const r = path.resolve(c); if (hasGame(r)) return r; }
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
// Free space on the drive that holds a folder (bytes), or null when it cannot be read.
function freeSpace(dir) {
  try { let d = dir; while (!fs.existsSync(d)) { const up = path.dirname(d); if (up === d) break; d = up; } const s = fs.statfsSync(d); return s.bavail * s.bsize; } catch { return null; }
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

// The strict check, before Ask reads the game files: Fortnite counts as running if any of these is true, and if the
// check can't run at all. One signal alone could be dodged (a renamed exe, an install Polaris doesn't know about, the
// anti-cheat hiding the client's path), all three together can't.
//  - a process named Fortnite* (client, launcher, bootstrapper, the anti-cheat wrappers) or EasyAntiCheat_EOS
//  - a process started from inside the install folder (a renamed copy still lives there)
//  - Epic's anti-cheat service running (it runs while a protected game does)
const FORTNITE_NAMES = /^(fortnite[\w.-]*|easyanticheat_eos(\.exe)?)$/i;
function judgeProcesses(procs, services, gameDir) {
  const dir = gameDir ? path.resolve(gameDir).toLowerCase() + path.sep : null;
  const byName = procs.find((p) => FORTNITE_NAMES.test(String(p.Name || '').replace(/\.exe$/i, '')) || FORTNITE_NAMES.test(String(p.Name || '')));
  if (byName) return { running: true, why: 'process', what: byName.Name };
  const inDir = dir && procs.find((p) => p.ExecutablePath && path.resolve(p.ExecutablePath).toLowerCase().startsWith(dir));
  if (inDir) return { running: true, why: 'folder', what: inDir.Name };
  if (services.length) return { running: true, why: 'anticheat', what: services[0] };
  return { running: false };
}
function gameRunningStrict(gameDir) {
  const ps = "$ErrorActionPreference='Stop'; $p = @(Get-CimInstance Win32_Process | Select-Object Name, ExecutablePath); $s = @(Get-Service -Name 'EasyAntiCheat_EOS','EasyAntiCheat' -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Running' } | ForEach-Object { $_.Name }); ConvertTo-Json -Compress -Depth 3 @{ p = $p; s = $s }";
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 }, (e, out) => {
    if (e) return resolve({ running: true, why: 'check_failed' });
    try { const j = JSON.parse(out); const procs = [].concat(j.p || []); if (procs.length < 5) return resolve({ running: true, why: 'check_failed' }); resolve(judgeProcesses(procs, [].concat(j.s || []).filter(Boolean), gameDir)); }
    catch { resolve({ running: true, why: 'check_failed' }); }
  }));
}
// The quick one, every 2 seconds while Ask's reader is open: every process name, no PowerShell
function gameRunningFast() {
  return new Promise((resolve) => execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 }, (e, out) => {
    if (e) return resolve(true);
    const names = String(out).split(/\r?\n/).map((l) => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean);
    resolve(names.length < 5 || names.some((n) => FORTNITE_NAMES.test(n.replace(/\.exe$/i, ''))));
  }));
}

module.exports = { paksOf, hasGame, findGame, normalizeGameDir, installedBuild, gameRunning, gameRunningStrict, gameRunningFast, judgeProcesses, tasklistSaysRunning, registryGame, launcherGame, drives, freeSpace, ROOTS };
