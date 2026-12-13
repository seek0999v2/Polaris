import test from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const W = createRequire(import.meta.url)('../src/main/wrapped-lib.cjs');

const now = Date.parse('2026-12-12T20:00:00Z');
const jan1 = (y) => Date.UTC(y, 0, 1) / 1000;

test('seasons run back to back, in order, by Epic season number', () => {
  W.SEASONS.forEach((s, i) => {
    assert.strictEqual(s.n, i + 1);
    assert.ok(s.end > s.start, `season ${s.n} ends after it starts`);
    if (i) assert.strictEqual(s.start, W.SEASONS[i - 1].end);
  });
  assert.strictEqual(W.seasonOf(43).name, 'Treasure Hunters');
  assert.strictEqual(W.seasonOf(44).start, Date.parse('2026-12-05T08:00:00Z'));
});

test('reads cover every year whole, plus the boundary reads, within the website budget', () => {
  const r = W.reads(now), keys = r.map((x) => x.key);
  assert.ok(r.length <= 38);
  for (const y of W.years(now)) {
    const inside = r.find((x) => x.key === 'in:' + y);
    assert.deepStrictEqual([inside.from, inside.to], [jan1(y), jan1(y + 1)], 'a year reads Jan 1 to Jan 1, even the year in progress');
    assert.ok(keys.includes('from:' + y) && keys.includes('from:' + (y + 1)) && keys.includes('upto:' + y) && keys.includes('upto:' + (y + 1)));
  }
  assert.ok(r.filter((x) => x.key.startsWith('from:')).every((x) => x.to === W.FAR));
  assert.ok(r.filter((x) => x.key.startsWith('upto:')).every((x) => x.from === 0));
});

const body = (o) => ({ stats: Object.fromEntries(Object.entries(o).map(([k, v]) => [`br_${k}`, v])) });

test('a year is its whole-year read; blocks across New Year are counted, not guessed', () => {
  const stats = {
    'in:2026': body({ minutesplayed_keyboardmouse_m0_playlist_nobuildbr_squad: 600, matchesplayed_keyboardmouse_m0_playlist_nobuildbr_squad: 50, placetop1_keyboardmouse_m0_playlist_nobuildbr_squad: 9, kills_keyboardmouse_m0_playlist_nobuildbr_squad: 120, matchesplayed_gamepad_m0_playlist_defaultsolo: 10, minutesplayed_gamepad_m0_playlist_defaultsolo: 100, lastmodified_keyboardmouse_m0_playlist_nobuildbr_squad: 1765000000 }),
    'from:2026': body({ matchesplayed_keyboardmouse_m0_playlist_nobuildbr_squad: 50, matchesplayed_gamepad_m0_playlist_defaultsolo: 10 }),
    'from:2027': { stats: {} },
    'upto:2026': body({ matchesplayed_keyboardmouse_m0_playlist_nobuildbr_squad: 500 }),
    'upto:2027': body({ matchesplayed_keyboardmouse_m0_playlist_nobuildbr_squad: 557, matchesplayed_gamepad_m0_playlist_defaultsolo: 10, minutesplayed_keyboardmouse_m0_playlist_nobuildbr_squad: 600, minutesplayed_gamepad_m0_playlist_defaultsolo: 100 }),
  };
  const athena = { stats: { attributes: { season_num: 44, level: 249, season: { numWins: 21 }, past_seasons: [{ seasonNumber: 42, seasonLevel: 384, numWins: 39, purchasedVIP: true }, { seasonNumber: 43, seasonLevel: 250, numWins: 91 }], past_season_passes: [{ seasonTemplateId: 'AthenaSeason:athenaseason43', purchased: true }] } },
    items: { a: { templateId: 'AthenaCharacter:CID_A', attributes: { creation_time: '2026-03-02T10:00:00Z' } }, b: { templateId: 'AthenaCharacter:CID_B', attributes: { creation_time: '2025-03-02T10:00:00Z' } }, c: { templateId: 'AthenaSeason:athenaseason44', attributes: { purchased: true } } } };
  const r = W.wrap(2026, stats, { athena }, { now });
  assert.deepStrictEqual(r.total, { minutes: 700, matches: 60, wins: 9, kills: 120, outlived: 0, score: 0 });
  assert.ok(r.hasStats && r.live);
  assert.strictEqual(r.across.out, null, 'nothing started in 2026 and ended later');
  assert.deepStrictEqual(r.across.in, { matches: 7, minutes: 0 }, 'seven matches sit in a block from 2025 into 2026');
  assert.deepStrictEqual(r.seasons.map((s) => [s.n, s.level, s.wins, s.bought]), [[42, 384, 39, true], [43, 250, 91, true], [44, 249, 21, true]]);
  assert.strictEqual(r.levels, 384 + 250 + 249);
  assert.strictEqual(r.passes, 3);
  assert.strictEqual(r.locker.added, 1);
  assert.deepStrictEqual(W.groupModes(r.playlists, { defaultsolo: 'EFortGameType::BR' }).map((m) => m.mode), ['Zero Build', 'Battle Royale']);
});

test('modes come from Epic game types, ranked first, retired playlists by codename', () => {
  assert.strictEqual(W.modeOf('nobuildbr_habanero_duo', 'EFortGameType::ZeroBuild'), 'Ranked');
  assert.strictEqual(W.modeOf('respawn_alt_minimobile', 'EFortGameType::BRLTM'), 'Limited-time modes');
  assert.strictEqual(W.modeOf('blendheadednobuildsquad', 'EFortGameType::BlastBerry'), 'Reload');
  assert.strictEqual(W.modeOf('forbiddenfruitoldnobuildbrsquad'), 'Blitz Royale');
  assert.strictEqual(W.modeOf('deimos_solo'), 'Other modes');
});

test('a year with levels but no matches says it has no stats instead of zero', () => {
  const r = W.wrap(2018, { 'in:2018': { stats: {} } }, { athena: { stats: { attributes: { past_seasons: [{ seasonNumber: 4, seasonLevel: 65 }] } }, items: {} } }, { now });
  assert.strictEqual(r.hasStats, false);
  assert.strictEqual(r.levels, 65);
});
