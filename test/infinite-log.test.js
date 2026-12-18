import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { lastAck, latest } = createRequire(import.meta.url)('../src/main/infinite-log.cjs');

const ack = (t, streak, max, seasonal) => `[${t}:123][ 45]LogBrightCalmPersistence: [3e01] Frontend: Magpie ACK; streak=[${streak}], secondaryStreak=[0], maxStreak=[${max}], seasonalMaxStreak=[${seasonal}], metadata=not read, 0 item(s)`;

test('the last ACK in the text wins; level is the run, best is the season best', () => {
  const text = ['noise', ack('2026.12.14-03.44.16', 1, 4, 4), 'LogBrightCalmPersistence: [3cd5] Client: OnRep_RunState fired; streak=[3].', ack('2026.12.18-02.46.02', 2, 6, 5)].join('\n');
  assert.deepEqual(lastAck(text), { level: 2, best: 5, bestEver: 6, at: '2026-12-18T02:46:02.000Z' });
  assert.equal(lastAck('nothing here'), null);
});

test('newest log first, older backups when the live log has no ACK yet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinf-'));
  fs.writeFileSync(path.join(dir, 'FortniteGame-backup-2026.12.13-05.10.15.log'), 'x\n' + ack('2026.12.13-05.00.00', 3, 4, 4) + '\n');
  fs.writeFileSync(path.join(dir, 'FortniteGame.log'), 'starting up, no lobby yet\n');
  const old = Date.now() / 1000 - 3600; fs.utimesSync(path.join(dir, 'FortniteGame-backup-2026.12.13-05.10.15.log'), old, old);
  assert.equal(latest(dir).level, 3);
  fs.appendFileSync(path.join(dir, 'FortniteGame.log'), 'y'.repeat(5000) + '\n' + ack('2026.12.18-01.00.00', 0, 4, 4) + '\n');
  assert.equal(latest(dir).level, 0);
  assert.equal(latest(path.join(dir, 'missing')), null);
});

test('live: a run on Dec 13 as the game logged it, read while the log grows', async () => {
  const { refresh } = createRequire(import.meta.url)('../src/main/infinite-log.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinf-live-')), log = path.join(dir, 'FortniteGame.log');
  const L = (t, rest) => `[2026.12.13-${t}:000][123]${rest}\n`;
  fs.writeFileSync(log, L('03.30.05', 'LogBrightCalmPersistence: [3e2f] Frontend: Magpie ACK; streak=[0], secondaryStreak=[0], maxStreak=[3], seasonalMaxStreak=[3], metadata=not read'));
  const seen = [];
  const step = (text) => { if (text) fs.appendFileSync(log, 'noise '.repeat(50) + '\n' + text); const s = refresh(dir); seen.push(`${s.level}/${s.best}`); };
  step('');
  step(L('03.55.31', 'LogBrightCalm: [39ee] ClientNotifyRoundWon: round-won received on client') + L('03.55.31', 'LogBrightCalmPersistence: [3cd5] Client: OnRep_RunState fired; streak=[1].'));
  step(L('04.06.50', 'LogBrightCalmPersistence: [3cd5] Client: OnRep_RunState fired; streak=[2].'));
  step(L('04.20.11', 'LogBrightCalmPersistence: [3cd5] Client: OnRep_RunState fired; streak=[3].'));
  step(L('05.36.10', 'LogBrightCalmPersistence: [3cd5] Client: OnRep_RunState fired; streak=[4].'));
  step(L('05.42.10', 'LogBrightCalmPersistence: [3cd5] Client: OnRep_RunState fired; streak=[0].') + L('05.42.17', 'LogBrightCalmPersistence: [3e2f] Frontend: Magpie ACK; streak=[0], secondaryStreak=[0], maxStreak=[4], seasonalMaxStreak=[4], metadata=not read'));
  // the best follows the run as it passes the old best (3), and the lobby confirms it
  assert.deepEqual(seen, ['0/3', '1/3', '2/3', '3/3', '4/4', '0/4']);
});
