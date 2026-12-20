import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whenText, upcomingRail, stillComing } from '../src/renderer/lib/upcoming.js';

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

test('a section already selling never shows as coming, nor one whose start passed on an old list', () => {
  const now = Date.parse('2026-12-20T03:40:00Z');
  const sections = [
    { id: 'tfuenew', name: 'TFUE', starts: '2026-12-20T00:00:00.000Z', firstSeen: '2026-12-19T20:50:08Z' },
    { id: 'dune3', name: 'Dune: Part Three', starts: null, firstSeen: '2026-12-19T20:50:08Z' },
    { id: 'later', name: 'Later', starts: '2026-12-21T00:00:00.000Z', firstSeen: '2026-12-19T20:50:08Z' },
    { id: 'collab', name: 'Collab', starts: null, firstSeen: '2026-12-19T20:50:08Z' },
  ];
  // the shop's own sections, as groupShop gives them (ids carry Epic's ".99" suffix, names their own case)
  const live = [{ id: 'dune3.99', name: 'DUNE: PART THREE' }, { id: 'other', name: 'Winterfest' }];
  assert.deepEqual(stillComing(sections, live, now).map((s) => s.id), ['later', 'collab']);
  assert.ok(!upcomingRail({ sections }, now, live).includes('TFUE'));
});
