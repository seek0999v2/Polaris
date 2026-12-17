import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spriteFlags } from '../src/live.ts';

test('sprite flags come from the calendar timeline: names cleaned, scheduled ones kept, no-end becomes null', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const tl = { channels: { 'client-events': { states: [
    { validFrom: '2026-12-17T09:00:00Z', activeEvents: [
      { eventType: 'EventFlag.Ch8S1_Sprites_Seasonal00', activeSince: '2026-12-17T09:00:00Z', activeUntil: '2027-01-08T14:00:00Z' },
      { eventType: 'EventFlag.Ch8S1_Sprites_SeasonStartEnd', activeSince: '2026-11-29T08:00:00Z', activeUntil: '9999-12-31T23:59:59Z' },
      { eventType: 'EventFlag.LobbyWinterDecor', activeSince: '2026-12-17T09:00:00Z', activeUntil: '2027-01-06T14:00:00Z' },
      { eventType: 'EventFlag.<script>Sprite', activeSince: '2026-12-17T09:00:00Z', activeUntil: '2027-01-06T14:00:00Z' },
    ] },
    { validFrom: '2026-12-24T14:00:00Z', activeEvents: [
      { eventType: 'EventFlag.Ch8S1_Sprites_Seasonal01', activeSince: '2026-12-24T14:00:00Z', activeUntil: '2027-01-08T14:00:00Z' },
    ] },
  ] } } };
  const f = spriteFlags(tl, now);
  assert.deepEqual(Object.keys(f).sort(), ['Ch8S1_Sprites_SeasonStartEnd', 'Ch8S1_Sprites_Seasonal00', 'Ch8S1_Sprites_Seasonal01']);
  assert.equal(f.Ch8S1_Sprites_Seasonal00.since, '2026-12-17T09:00:00.000Z');
  assert.equal(f.Ch8S1_Sprites_SeasonStartEnd.until, null);
  assert.equal(f.Ch8S1_Sprites_Seasonal01.since, '2026-12-24T14:00:00.000Z', 'a scheduled flag is known ahead of time');
  assert.deepEqual(spriteFlags({}, now), {});
});
