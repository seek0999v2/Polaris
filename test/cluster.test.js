import test from 'node:test';
import assert from 'node:assert/strict';
import { RADII, tierFor, clusterRadius, makeTiers } from '../src/renderer/lib/cluster.js';

test('tierFor picks the finest tier whose radius covers the screen target', () => {
  assert.equal(tierFor(1, 4), 0);
  assert.equal(tierFor(1, 5), 1);
  assert.equal(tierFor(0.33, 46), RADII.findIndex(r => r * 0.33 >= 46));
  assert.equal(tierFor(0.0001, 46), RADII.length - 1);
});

test('clusterRadius keeps every point exactly once and never leaves two centres overlapping', () => {
  const pts = [];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) pts.push({ x: rnd() * 2048, y: rnd() * 2048 });
  for (const R of [8, 30, 120]) {
    const out = clusterRadius(pts, R);
    const seen = new Set(out.flatMap(c => c.pts));
    assert.equal(seen.size, pts.length);
    assert.equal(out.reduce((n, c) => n + c.n, 0), pts.length);
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) assert.ok(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y) >= R * 0.7 - 1e-9, `centres too close at R=${R}`);
  }
});

test('a tight group becomes one marker and far-apart points stay apart', () => {
  const pts = [{ x: 10, y: 10 }, { x: 12, y: 11 }, { x: 11, y: 13 }, { x: 500, y: 500 }];
  const out = clusterRadius(pts, 20);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(c => c.n).sort(), [1, 3]);
  assert.equal(clusterRadius(pts, 0.5).length, 4);
});

test('makeTiers computes lazily and originOf points at the coarser group', () => {
  const pts = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 200, y: 0 }];
  const T = makeTiers(pts);
  const last = RADII.length - 1, fine = T.tier(0), coarse = T.tier(last);
  assert.equal(fine.length, 2); assert.equal(coarse.length, 1);
  const o = T.originOf(last, fine[1]);
  assert.deepEqual(o, { x: coarse[0].x, y: coarse[0].y });
});
