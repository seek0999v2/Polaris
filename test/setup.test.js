import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseReg, uninstallEntry, removeScript, chosenDir } = require('../src/main/setup-lib.cjs');

test('parseReg reads reg query output', () => {
  const out = `\r\nHKEY_CURRENT_USER\\Software\\...\\Polaris\r\n    DisplayName    REG_SZ    Polaris (unofficial Fortnite companion)\r\n    InstallLocation    REG_SZ    C:\\Users\\me\\AppData\\Local\\Programs\\Polaris\r\n    EstimatedSize    REG_DWORD    0x3e8\r\n`;
  const v = parseReg(out);
  assert.equal(v.DisplayName, 'Polaris (unofficial Fortnite companion)');
  assert.equal(v.InstallLocation, 'C:\\Users\\me\\AppData\\Local\\Programs\\Polaris');
  assert.equal(v.EstimatedSize, '0x3e8');
  assert.deepEqual(parseReg(null), {});
});

test('uninstallEntry points Windows at the installed exe with --uninstall and never claims to be Epic', () => {
  const e = uninstallEntry({ dir: 'C:\\P\\Polaris', exe: 'Polaris.exe', version: '0.1.0', sizeBytes: 250 * 1048576 });
  assert.equal(e.strings.UninstallString, '"C:\\P\\Polaris\\Polaris.exe" --uninstall');
  assert.equal(e.strings.InstallLocation, 'C:\\P\\Polaris');
  assert.equal(e.strings.DisplayVersion, '0.1.0');
  assert.match(e.strings.DisplayName, /unofficial/i);
  assert.match(e.strings.Comments, /Not affiliated/);
  assert.equal(e.dwords.EstimatedSize, 256000);
  assert.equal(e.dwords.NoModify, 1);
  assert.match(uninstallEntry({ dir: 'x', exe: 'e', version: '1', sizeBytes: 1, test: true }).strings.DisplayName, /test/);
});

test('removeScript waits for the exe, removes the folder and deletes itself', () => {
  const s = removeScript('C:\\Users\\me\\AppData\\Local\\Programs\\Polaris');
  assert.match(s, /rmdir \/s \/q "C:\\Users\\me\\AppData\\Local\\Programs\\Polaris"/);
  assert.match(s, /if exist "C:\\Users\\me\\AppData\\Local\\Programs\\Polaris\\\*\.exe" goto loop/);
  assert.match(s, /del "%~f0"/);
});

test('chosenDir installs into a Polaris subfolder unless one was picked', () => {
  assert.equal(chosenDir('D:\\Apps'), 'D:\\Apps\\Polaris');
  assert.equal(chosenDir('D:\\Apps\\Polaris'), 'D:\\Apps\\Polaris');
  assert.equal(chosenDir('D:\\Apps\\polaris\\'), 'D:\\Apps\\polaris\\');
  assert.equal(chosenDir(null), null);
});

test('winfix reads the keys a registry search finds', async () => {
  const { parseKeys } = require('../src/main/winfix.cjs');
  const out = '\r\nHKEY_CURRENT_USER\\Software\\X\\g1\r\n    UninstallString    REG_SZ    "C:\\Nope\\Uninstall Polaris.exe" /currentuser\r\n\r\nEnd of search: 1 match(es) found.\r\n';
  const keys = parseKeys(out);
  assert.equal(keys.length, 1);
  assert.equal(keys[0].key, 'HKEY_CURRENT_USER\\Software\\X\\g1');
  assert.equal(keys[0].values.UninstallString, '"C:\\Nope\\Uninstall Polaris.exe" /currentuser');
});
