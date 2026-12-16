import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonStarts, dayInSeason } from '../src/renderer/lib/seasons.js';

const items = (n, chapter, season, start, count = 50, early = 3) => [
  ...Array.from({ length: early }, () => ({ introduction: { backendValue: n, chapter, season }, added: '2021-01-01T00:00:00Z' })), // items added long before
  ...Array.from({ length: count }, (_, i) => ({ introduction: { backendValue: n, chapter, season }, added: new Date(Date.parse(start) + (i % 20) * 864e5).toISOString() })),
];
const cos = [...items(27, '4', 'OG', '2023-11-03'), ...items(28, '5', '1', '2023-12-03'), ...items(32, '2', 'Remix', '2024-11-02'), ...items(33, '6', '1', '2024-12-01'), ...items(99, '9', '9', '2030-01-01', 5)];

test('season starts: the date a tenth of its items had appeared, not the earliest stray one; tiny seasons left out', () => {
  const s = seasonStarts(cos);
  assert.deepEqual(s.map((x) => [x.short, x.start]), [['C4 OG', '2023-11-03'], ['C5 S1', '2023-12-03'], ['C2 Remix', '2024-11-02'], ['C6 S1', '2024-12-01']]);
});

test('a day in its season: launch days, the last days before the next season, and the rest', () => {
  const s = seasonStarts(cos);
  assert.equal(dayInSeason(s, '2023-11-04').what, 'C4 OG launch');
  assert.equal(dayInSeason(s, '2023-12-02').what, 'End of C4 OG');
  assert.equal(dayInSeason(s, '2024-11-30').what, 'End of C2 Remix');
  assert.equal(dayInSeason(s, '2024-02-10').what, 'C5 S1');
});
