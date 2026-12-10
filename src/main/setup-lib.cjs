// Pure helpers for the installer (no Electron here, so they can be unit tested).
const path = require('node:path');

// `reg query` output → { name: value }
function parseReg(out) {
  const o = {};
  for (const line of String(out || '').split(/\r?\n/)) {
    const m = line.match(/^\s+(\S+)\s+REG_(?:SZ|DWORD|EXPAND_SZ)\s+(.*)$/);
    if (m) o[m[1]] = m[2].trim();
  }
  return o;
}

// Values for the Add/Remove Programs entry (HKCU, so no admin rights are needed).
function uninstallEntry({ dir, exe, version, sizeBytes, test }) {
  const exePath = path.join(dir, exe);
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return {
    strings: {
      DisplayName: test ? 'Polaris (test install)' : 'Polaris (unofficial Fortnite companion)',
      DisplayVersion: version,
      Publisher: 'seek0',
      DisplayIcon: `${exePath},0`,
      InstallLocation: dir,
      InstallDate: stamp,
      UninstallString: `"${exePath}" --uninstall`,
      Comments: 'Fan-made and free. Not affiliated with or endorsed by Epic Games.',
      HelpLink: 'https://fortnite-api.com',
    },
    dwords: { EstimatedSize: Math.max(1, Math.round(sizeBytes / 1024)), NoModify: 1, NoRepair: 1 },
  };
}

// A tiny batch file that waits for the exe to be released, deletes the install folder and then itself.
function removeScript(dir) {
  const q = dir.replace(/"/g, '');
  return [
    '@echo off',
    ':loop',
    'ping -n 2 127.0.0.1 >nul',
    `rmdir /s /q "${q}" 2>nul`,
    `if exist "${q}\\*.exe" goto loop`,
    'del "%~f0"',
    '',
  ].join('\r\n');
}

// Where the setup should install when the user picks a folder: inside it, in a "Polaris" subfolder, unless it already is one.
function chosenDir(picked) {
  if (!picked) return null;
  return /[\\/]polaris[\\/]?$/i.test(picked) ? picked : path.join(picked, 'Polaris');
}

const fmtMB = (bytes) => `${Math.round(bytes / 1048576)} MB`;

module.exports = { parseReg, uninstallEntry, removeScript, chosenDir, fmtMB };
