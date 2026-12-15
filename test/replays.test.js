// Match Review's replay reader, on a small replay built here in Fortnite's format (header, an encrypted event chunk per
// knock or elimination, the match stats), so the layout it relies on is pinned down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import R from '../src/main/replays.cjs';

const KEY = crypto.randomBytes(32);
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
const fstr = (s) => Buffer.concat([i32(s.length + 1), Buffer.from(s + '\0', 'latin1')]);
const enc = (x) => { const pad = Buffer.concat([x, Buffer.alloc((16 - (x.length % 16)) % 16)]); const c = crypto.createCipheriv('aes-256-ecb', KEY, null); c.setAutoPadding(false); return Buffer.concat([c.update(pad), c.final()]); };
const chunk = (type, data) => Buffer.concat([u32(type), i32(data.length), data]);
const event = (group, meta, t, payload) => { const p = enc(payload); return chunk(3, Buffer.concat([fstr('e' + t), fstr(group), fstr(meta), u32(t), u32(t), i32(p.length), p])); };
const ME = 'e1e4f20677d94ab3aba59136aae81993', THEM = '0123456789abcdef0123456789abcdef';
// a knock or elimination: 5 bytes, then victim rotation/location/scale and eliminator rotation/location/scale as doubles,
// then the victim and the eliminator (17 = an account), the cause and whether it was a knock
function elim({ at, victim, killer, cause, knocked, scale = 1 }) {
  const b = Buffer.alloc(224);
  const d = [0, 0, 0, 1, ...at, scale, scale, scale, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1];
  d.forEach((v, i) => b.writeDoubleLE(v, 5 + 8 * i));
  let p = 165;
  for (const id of [victim, killer]) { b[p++] = 17; b[p++] = 16; Buffer.from(id, 'hex').copy(b, p); p += 16; }
  b[p++] = cause; b.writeUInt32LE(knocked ? 1 : 0, p);
  return b;
}
function replay() {
  const head = Buffer.concat([u32(0x1ca2e27f), u32(7), i32(0), i32(600000), u32(1), u32(61384392), fstr('x'), u32(0), Buffer.alloc(8), u32(1), u32(1), i32(32), KEY]);
  const stats = Buffer.alloc(48); stats.writeFloatLE(0.25, 4); [2, 3, 900, 50, 1, 400, 700, 120, 0, 450000].forEach((v, i) => stats.writeUInt32LE(v, 8 + 4 * i));
  const team = Buffer.alloc(12); team.writeUInt32LE(2, 4); team.writeUInt32LE(100, 8);
  return Buffer.concat([head,
    chunk(0, Buffer.from('....++Fortnite+Release-44.00..../Vega_Map/Maps/Vega_Terrain..')),
    event('playerElim', 'versionedEvent', 61000, elim({ at: [28894, -27384, 2009], victim: THEM, killer: ME, cause: 3, knocked: true })),
    // a bigger character: its scale is 1.1, not 1
    event('playerElim', 'versionedEvent', 66000, elim({ at: [28950, -27300, 2010], victim: THEM, killer: ME, cause: 4, knocked: false, scale: 1.1 })),
    event('playerElim', 'versionedEvent', 300000, elim({ at: [-5000, 8000, 1500], victim: ME, killer: THEM, cause: 5, knocked: false })),
    event('AthenaReplayBrowserEvents', 'AthenaMatchStats', 590000, stats),
    event('AthenaReplayBrowserEvents', 'AthenaMatchTeamStats', 590000, team),
  ]);
}

test('reads the stats, the placement, the island and every knock and elimination with its place and cause', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'polaris-replay-'));
  try {
    const f = path.join(dir, 'UnsavedReplay-test.replay'); writeFileSync(f, replay());
    const r = await R.readReplay(f);
    assert.equal(r.lengthMs, 600000);
    assert.match(r.level, /Vega_Map/);
    assert.deepEqual(r.team, { placement: 2, players: 100 });
    assert.equal(r.stats.eliminations, 3); assert.equal(r.stats.weaponDamage, 900); assert.ok(Math.abs(r.stats.accuracy - 0.25) < 1e-6);
    assert.equal(r.elims.length, 3, 'the 1.1-scale character is read too');
    assert.deepEqual(r.elims[0], { t: 61000, victim: { id: THEM }, killer: { id: ME }, cause: 3, knocked: true, at: [28894, -27384, 2009] });
    assert.equal(R.causeName(r.elims[1].cause), 'Rifle');
    const s = R({ app: { getPath: () => dir }, myId: () => ME, names: async () => ({}) }).summarize(r, ME, 'x.replay', { size: 1, mtimeMs: 0 });
    assert.equal(s.mode, 'br'); assert.equal(s.island, true);
    assert.equal(s.kills, 1); assert.equal(s.knocks, 1);
    assert.equal(s.diedAt, 300000); assert.equal(s.killedBy.cause, 'SMG');
    assert.deepEqual(s.pts.map((p) => p.slice(0, 2)), [[61, 0], [66, 1], [300, 3]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a replay still being written is read up to where it ends', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'polaris-replay-'));
  try {
    const full = replay(), f = path.join(dir, 'UnsavedReplay-cut.replay');
    writeFileSync(f, full.subarray(0, full.length - 40));
    const r = await R.readReplay(f);
    assert.equal(r.elims.length, 3); assert.equal(r.team, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
