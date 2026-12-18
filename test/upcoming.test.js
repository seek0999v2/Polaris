import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whenText, upcomingRail } from '../src/renderer/lib/upcoming.js';

const now = Date.parse('2026-12-18T20:48:00Z');
test('when: a countdown to the start, or how long ago it was spotted', () => {
  assert.equal(whenText({ starts: '2026-12-19T00:00:00Z', firstSeen: '2026-12-18T20:00:00Z' }, now).text, 'In the shop in 3 h 12 min');
  assert.equal(whenText({ starts: null, firstSeen: '2026-12-18T20:28:00Z' }, now).text, 'Spotted 20 min ago, not on sale yet');
});
test('the rail: soonest start first, then the newest spotted; only Epic CDN art; nothing when nothing is coming', () => {
  const html = upcomingRail({ sections: [
    { id: 'b', name: 'Spotted Old', starts: null, firstSeen: '2026-12-18T10:00:00Z', art: {} },
    { id: 'a', name: 'Later', starts: '2026-12-19T06:00:00Z', firstSeen: '2026-12-18T20:00:00Z', art: { foreground: 'https://evil.example/x.png' } },
    { id: 'c', name: 'Soon', starts: '2026-12-19T00:00:00Z', firstSeen: '2026-12-18T20:00:00Z', art: { foreground: 'https://cdn2.unrealengine.com/a.png' } },
    { id: 'd', name: 'Spotted New', starts: null, firstSeen: '2026-12-18T20:40:00Z', art: {} },
  ] }, now);
  const order = [...html.matchAll(/data-id="(\w)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['c', 'a', 'd', 'b']);
  assert.ok(html.includes('https://cdn2.unrealengine.com/a.png'));
  assert.ok(!html.includes('evil.example'));
  assert.equal(upcomingRail({ sections: [] }), '');
});
