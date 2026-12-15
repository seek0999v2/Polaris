// Offline: player counts. Discovery's pages, the surfaces they link to, and the public view, with fetch stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pc from '../src/players.ts';

class FakeKV { m = new Map<string, string>(); async get(k: string) { return this.m.get(k) ?? null; } async put(k: string, v: string) { this.m.set(k, v); } }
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
    assert.deepEqual(v.top[0], { code: '7786-0958-2481', players: 120, peak: 120, title: 'PILLARS', creator: 'Team Hive', tags: ['pvp'], img: 'https://cdn.test/p.jpg', published: '2026-12-01T00:00:00Z' });
    assert.equal(v.now.modes[0].img, 'https://cdn.test/br.png');
    assert.deepEqual(v.creators[0], { name: 'Team Hive', players: 120, islands: 1, img: 'https://cdn.test/p.jpg' });
    assert.deepEqual(v.genres[0], { tag: 'pvp', players: 120 });
    assert.equal(v.fresh[0].code, '7786-0958-2481', 'islands on a New & Updated row are listed as new');
    assert.equal(v.mosaic.length, 2);
    assert.equal(v.peak.v, 5120);
    assert.equal(v.series.length, 1);
    // the login is kept for its lifetime, not fetched again
    const logins = asked.filter((a) => a === 'token').length;
    await pc.collect(env);
    assert.equal(asked.filter((a) => a === 'token').length, logins);
  } finally { globalThis.fetch = real; (globalThis as any).setTimeout = _set; }
});

test('no login saved: the collector does nothing', async () => {
  assert.equal(await pc.tick({ LIMITS: new FakeKV() }), 'no_bot');
});
