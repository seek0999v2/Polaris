// Offline: player counts. Discovery's pages, the surfaces they link to, and the public view, with fetch stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pc from '../src/players.ts';
import * as of from '../src/official.ts';

class FakeKV { m = new Map<string, string>(); writes = 0; async get(k: string) { return this.m.get(k) ?? null; } async put(k: string, v: string) { this.writes++; this.m.set(k, v); } async delete(k: string) { this.m.delete(k); } }
const BOT = JSON.stringify({ client: { id: 'c', secret: 's' }, accountId: 'acc', deviceId: 'dev', secret: 'x' });
const page = (rows: [string, number][][]) => ({ panels: rows.map((r, i) => ({ panelName: 'p' + i, firstPage: { results: r.map(([linkCode, globalCCU]) => ({ linkCode, globalCCU })) } })) });

test('category links name their surfaces', () => {
  assert.equal(pc.surfaceFor('reference_surface_category_br'), 'CreativeDiscoverySurface_Nested_Category_BR');
  assert.equal(pc.surfaceFor('reference_surface_collab_fallguys'), 'CreativeDiscoverySurface_Nested_Collab_FallGuys');
  assert.equal(pc.surfaceFor('reference_surface_category_combat'), 'CreativeDiscoverySurface_Nested_Category_Combat');
  assert.equal(pc.surfaceFor('reference_panel_1v1'), null);
});

test('a collection reads Browse and its surfaces, counts each island once, and the view adds it up', async () => {
  const real = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (u: any) => {
    const url = String(u); asked.push(url.split('?')[0].split('/').pop()!);
    if (url.includes('/oauth/token')) return new Response(JSON.stringify({ access_token: 't', account_id: 'acc', expires_in: 7200 }));
    if (url.includes('/fortnite/api/version')) return new Response(JSON.stringify({ branch: 'Release-44.00' }));
    if (url.includes('links-public-service')) return new Response(JSON.stringify(url.includes('7786-0958-2481')
      ? { creatorName: 'Team Hive', descriptionTags: ['pvp'], published: '2026-12-01T00:00:00Z', metadata: { title: 'PILLARS', image_urls: { url_s: 'https://cdn.test/p.jpg' } } }
      : { creatorName: 'Epic', descriptionTags: [], metadata: { title: 'Battle Royale', image_urls: { url_s: 'https://cdn.test/br.png' } } }));
    assert.match(url, /stream=%2B%2BFortnite%2BRelease-44\.00/);
    if (url.includes('_Browse')) return new Response(JSON.stringify(page([[['reference_surface_category_br', -1], ['7786-0958-2481', 100]]])));
    if (url.includes('Nested_Category_Combat')) return new Response(JSON.stringify({ panels: [{ panelName: 'ND_Combat_NewAndUpdated', firstPage: { results: [{ linkCode: '7786-0958-2481', globalCCU: 110 }] } }] }));
    if (url.includes('Nested_Category_BR')) return new Response(JSON.stringify(page([[['experience_br', 5000], ['7786-0958-2481', 120]]])));
    return new Response(JSON.stringify(page([])));
  }) as any;
  const _set = globalThis.setTimeout; (globalThis as any).setTimeout = (f: () => void) => _set(f, 0); // no waiting in tests
  try {
    const env = { EPIC_BOT: BOT, LIMITS: new FakeKV() };
    const s = await pc.collect(env);
    assert.equal(s.epic.experience_br, 5000);
    assert.equal(s.creative, 120, 'an island on two pages is counted once, at its higher count');
    assert.equal(s.total, 5120);
    assert.ok(asked.includes('CreativeDiscoverySurface_Nested_Category_BR'));
    await pc.store(env, s);
    const v = await pc.view(env, '24h');
    assert.equal(v.now.total, 5120);
    assert.equal(v.now.modes[0].name, 'Battle Royale');
    assert.deepEqual(v.top[0], { code: '7786-0958-2481', players: 120, peak: 120, minutes: null, plays: null, title: 'PILLARS', creator: 'Team Hive', tags: ['pvp'], img: 'https://cdn.test/p.jpg', published: '2026-12-01T00:00:00Z' });
    assert.equal(v.now.modes[0].img, 'https://cdn.test/br.png');
    assert.deepEqual(v.creators[0], { name: 'Team Hive', players: 120, islands: 1, img: 'https://cdn.test/p.jpg', minutes: 0 });
    assert.deepEqual(v.genres[0], { tag: 'pvp', players: 120 });
    assert.equal(v.fresh[0].code, '7786-0958-2481', 'islands on a New & Updated row are listed as new');
    assert.equal(v.mosaic.length, 2);
    assert.equal(v.count, null, 'the total is Epic\'s official count, not the sum of the islands read');
    // the login is kept for its lifetime, not fetched again
    const logins = asked.filter((a) => a === 'token').length;
    await pc.collect(env);
    assert.equal(asked.filter((a) => a === 'token').length, logins);
  } finally { globalThis.fetch = real; (globalThis as any).setTimeout = _set; }
});

test('no login saved: the official count is still read, Discovery is not', async () => {
  const real = globalThis.fetch, _set = globalThis.setTimeout; const asked: string[] = [];
  globalThis.fetch = (async (u: string) => { asked.push(String(u)); return new Response('down', { status: 503 }); }) as any;
  (globalThis as any).setTimeout = (f: () => void) => _set(f, 0);
  try {
    assert.match(await pc.tick({ LIMITS: new FakeKV() }), /^count failed/);
    assert.ok(asked.length && asked.every((u) => u.startsWith('https://api.fortnite.com/ecosystem/v1/metrics/')));
  } finally { globalThis.fetch = real; (globalThis as any).setTimeout = _set; }
});


// the bug behind the drops to 0: a Battle Royale page that fails must not be stored as nobody playing Battle Royale
function epicStub(brFails: () => boolean) {
  return (async (u: any) => {
    const url = String(u);
    if (url.includes('/oauth/token')) return new Response(JSON.stringify({ access_token: 't', account_id: 'acc', expires_in: 7200 }));
    if (url.includes('/fortnite/api/version')) return new Response(JSON.stringify({ branch: 'Release-44.00' }));
    if (url.includes('links-public-service')) return new Response(JSON.stringify({ metadata: { title: 'x' } }));
    if (url.includes('_Browse')) return new Response(JSON.stringify(page([[['reference_surface_category_br', -1], ['1111-1111-1111', 50]]])));
    if (url.includes('Nested_Category_BR')) return brFails() ? new Response('upstream timeout', { status: 503 }) : new Response(JSON.stringify(page([[['experience_br', 5000], ['experience_reload', 700]]])));
    return new Response(JSON.stringify(page([])));
  }) as any;
}
test('a Battle Royale page that keeps failing counts with its last good read, or the read is dropped', async () => {
  const real = globalThis.fetch, _set = globalThis.setTimeout; (globalThis as any).setTimeout = (f: () => void) => _set(f, 0);
  try {
    const env = { EPIC_BOT: BOT, LIMITS: new FakeKV() };
    let fail = false; globalThis.fetch = epicStub(() => fail);
    const a = await pc.collect(env); await pc.store(env, a);
    assert.equal(a.epic.experience_br, 5000);
    // fails every try: the last good read (minutes old) stands in, and the failure is written down
    fail = true;
    const b = await pc.collect(env);
    assert.equal(b.epic.experience_br, 5000);
    assert.deepEqual(b.stale, ['CreativeDiscoverySurface_Nested_Category_BR']);
    assert.match(JSON.parse((await env.LIMITS.get('pc:errs'))!)[0], /Nested_Category_BR: discovery: 503/);
    // with no good read to stand in, the whole read is refused instead of storing Battle Royale as 0
    const fresh = { EPIC_BOT: BOT, LIMITS: new FakeKV() };
    await assert.rejects(pc.collect(fresh), /incomplete/);
    assert.equal(await fresh.LIMITS.get('pc:now'), null);
    // a single failed try is just retried
    let n = 0; globalThis.fetch = epicStub(() => n++ === 0);
    const c = await pc.collect({ EPIC_BOT: BOT, LIMITS: new FakeKV() });
    assert.equal(c.epic.experience_br, 5000); assert.deepEqual(c.stale, []);
  } finally { globalThis.fetch = real; (globalThis as any).setTimeout = _set; }
});

test('day, week and month tables: peak, average and their change from the row before', () => {
  const D = (d: string, peak: number, avg: number) => ({ d, peak, avg, n: 2, peakOnline: peak * 2, avgOnline: avg * 2 });
  const t = of.tables([D('2026-11-30', 100, 50), D('2026-12-01', 150, 60), D('2026-12-02', 120, 80)]);
  assert.equal(t.day[0].from, '2026-12-02'); assert.equal(t.day[0].gain, -30); assert.equal(t.day[0].pct, -20);
  assert.deepEqual(t.month.map((r: any) => [r.from, r.peak, r.avg, r.gain]), [['2026-12-01', 150, 70, 50], ['2026-11-01', 100, 50, undefined]]);
  assert.equal(t.week[0].from, '2026-11-30'); // both in the week starting Monday 30 Nov
});

// Epic's ecosystem totals, as the Fortnite Data API answers them
const eco = (start: string, match: (number | null)[], online: (number | null)[]) => {
  const t0 = Date.parse(start), at = (i: number) => new Date(t0 + i * 600_000).toISOString().replace(/\.\d+Z$/, '.000Z');
  return { inMatchPeakCCU: match.map((value, i) => ({ value, timestamp: at(i) })), inClientPeakCCU: online.map((value, i) => ({ value, timestamp: at(i) })) };
};
test('official count: windows Epic has not filled in yet, or with no players, are never stored', () => {
  const p = of.points(eco('2026-12-16T02:00:00Z', [1311798, 0, null], [2092873, 2000000, null]));
  assert.deepEqual(p.map((x) => [x[1], x[2]]), [[1311798, 2092873]]);
  // Epic's own daily peak wins over the windows it has
  const d = of.summarize('2026-12-15', [[1, 100, 200], [2, 300, 400]], [1643797, 2475342]);
  assert.equal(d.peak, 1643797); assert.equal(d.peakOnline, 2475342); assert.equal(d.avg, 200); assert.equal(d.n, 2);
});
test('official count: backfills what Epic still has, writes only when a new window lands, never loses a read', async () => {
  const real = globalThis.fetch; const kv = new FakeKV(); const env = { LIMITS: kv };
  let minute = eco('2026-12-16T01:00:00Z', [1200000, 1300000, null], [2000000, 2100000, null]);
  let asked: string[] = [], down = false;
  globalThis.fetch = (async (u: string) => {
    asked.push(String(u));
    if (down) return new Response('down', { status: 503 });
    if (String(u).includes('/metrics/day')) return new Response(JSON.stringify(eco('2026-12-16T00:00:00Z', [1400000], [2200000])));
    return new Response(JSON.stringify(minute));
  }) as any;
  const _set = globalThis.setTimeout; (globalThis as any).setTimeout = (f: () => void) => _set(f, 0);
  try {
    const now = Date.parse('2026-12-16T01:25:00Z');
    const a = await of.sync(env, now);
    assert.equal(a.added, 2); assert.equal(a.state!.match, 1300000); assert.equal(a.state!.online, 2100000);
    assert.match(asked[0], /from=2026-12-09T00:00:00\.000Z/); // the first read reaches back as far as Epic answers
    const days = JSON.parse((await kv.get('po:days'))!); assert.equal(days[0].peak, 1400000); // Epic's daily peak
    // the same windows again: nothing written
    const writes = kv.writes; asked = [];
    assert.equal((await of.sync(env, now + 120_000)).added, 0); assert.equal(kv.writes, writes);
    assert.match(asked[0], /from=2026-12-16T00:40:00\.000Z/); // asks from half an hour before the last window it has, for revisions
    // Epic down: the stored numbers stay, the failure is counted
    down = true; await assert.rejects(of.sync(env, now + 240_000));
    const st = JSON.parse((await kv.get('po:state'))!); assert.equal(st.match, 1300000); assert.equal(st.fails, 1);
    // back up, with the windows it missed meanwhile: they are filled in
    down = false; minute = eco('2026-12-16T01:00:00Z', [1200000, 1300000, 1250000, 1280000], [2000000, 2100000, 2050000, 2060000]);
    const c = await of.sync(env, now + 1_800_000); assert.equal(c.added, 2); assert.equal(c.state!.fails, 0);
    const v = await of.rebuild(env, c.state!, now + 1_800_000);
    assert.equal(v.ranges['24h'].length, 4); assert.equal(v.peak24.match, 1300000); assert.equal(v.state.record.match[0], 1400000);
  } finally { globalThis.fetch = real; (globalThis as any).setTimeout = _set; }
});

test('imported history fills in only the days before Epic\'s own figures, and counts toward the records', () => {
  const D = (d: string, peak: number, avg = 0) => ({ d, peak, avg, n: avg ? 144 : 0, peakOnline: 0, avgOnline: 0 });
  const own = [D('2026-12-09', 1752443, 1245504), D('2026-12-10', 1780706, 1167366)];
  const hist = [D('2026-11-30', 19436387, 9000000), D('2026-12-09', 1, 1), D('2023-07-01', 0)];
  const all = of.withHistory(own, hist);
  assert.deepEqual(all.map((x) => x.d), ['2026-11-30', '2026-12-09', '2026-12-10']);
  assert.equal(all[1].peak, 1752443, 'Epic\'s figure wins for a day it has');
  assert.deepEqual(of.recordOf(all).match, [19436387, '2026-11-30']);
});

test('a month with no averages of its own takes the imported monthly average', () => {
  const D = (d: string, peak: number, avg = 0) => ({ d, peak, avg, n: avg ? 144 : 0, peakOnline: 0, avgOnline: 0 });
  const t = of.tables([D('2026-10-05', 3000000), D('2026-11-12', 7000000), D('2026-12-10', 1700000, 1200000)], { '2026-10-01': 1049750, '2026-11-01': 1830613 });
  assert.deepEqual(t.month.map((r: any) => [r.from, r.avg]), [['2026-12-01', 1200000], ['2026-11-01', 1830613], ['2026-10-01', 1049750]]);
  assert.equal(t.month[1].avgGain, 1830613 - 1049750);
  assert.equal(t.day.find((r: any) => r.from === '2026-11-12')!.avg, 0, 'a day keeps no made-up average');
});
