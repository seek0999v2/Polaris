// Ask may read the game files only with Fortnite fully closed: every way it can show up counts as running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import G from '../src/main/game.cjs';
const { judgeProcesses } = G;

const DIR = 'C:\\Users\\me\\Epic Games\\Fortnite';
const base = [{ Name: 'explorer.exe', ExecutablePath: 'C:\\Windows\\explorer.exe' }, { Name: 'Polaris.exe', ExecutablePath: 'C:\\Program Files\\Polaris\\Polaris.exe' }];

test('closed when nothing of Fortnite runs', () => {
  assert.deepEqual(judgeProcesses(base, [], DIR), { running: false });
  assert.deepEqual(judgeProcesses([...base, { Name: 'EpicGamesLauncher.exe', ExecutablePath: 'C:\\Epic\\EpicGamesLauncher.exe' }], [], DIR), { running: false }, 'the Epic launcher alone is fine');
});
test('every Fortnite process counts, even with its path hidden by the anti-cheat', () => {
  for (const n of ['FortniteClient-Win64-Shipping.exe', 'FortniteClient-Win64-Shipping_EAC_EOS.exe', 'FortniteLauncher.exe', 'FortniteBootstrapper.exe', 'EasyAntiCheat_EOS.exe'])
    assert.equal(judgeProcesses([...base, { Name: n, ExecutablePath: null }], [], DIR).running, true, n);
});
test('a renamed program in the install folder counts', () => {
  const r = judgeProcesses([...base, { Name: 'notfortnite.exe', ExecutablePath: DIR + '\\FortniteGame\\Binaries\\Win64\\notfortnite.exe' }], [], DIR);
  assert.deepEqual([r.running, r.why], [true, 'folder']);
  assert.equal(judgeProcesses([...base, { Name: 'x.exe', ExecutablePath: DIR + '2\\x.exe' }], [], DIR).running, false, 'a sibling folder is not the install');
});
test('the anti-cheat service running counts, even with no Fortnite process visible', () => {
  assert.deepEqual(judgeProcesses(base, ['EasyAntiCheat_EOS'], DIR), { running: true, why: 'anticheat', what: 'EasyAntiCheat_EOS' });
});
test('names that only look similar do not', () => {
  assert.equal(judgeProcesses([...base, { Name: 'Fortnight-notes.exe' }], [], DIR).running, false);
});
