import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The updates dataset ships inside the app: every entry must be renderable and say something.
const data = JSON.parse(fs.readFileSync(new URL('../data/updates/updates.json', import.meta.url), 'utf8'));

test('updates dataset has a build and at least one entry, newest first', () => {
  assert.match(data.build, /^\+\+Fortnite\+Release-[\d.]+-CL-\d+$/);
  assert.ok(data.entries.length >= 1);
  for (let i = 1; i < data.entries.length; i++) assert.ok(Date.parse(data.entries[i - 1].date) >= Date.parse(data.entries[i].date), 'entries sorted newest first');
});

test('every entry is a hotfix or an update with a version, date and content', () => {
  for (const e of data.entries) {
    assert.ok(['hotfix', 'update'].includes(e.kind), e.id);
    assert.match(e.version, /^\d+\.\d+$/);
    assert.ok(Number.isFinite(Date.parse(e.date)));
    if (e.kind === 'hotfix') {
      assert.ok(e.counts.stats > 0, `${e.id} has changes`);
      for (const w of e.weapons) { assert.ok(w.name && w.stats.length, w.family); for (const s of w.stats) assert.ok(Object.keys(s.byRarity).length, `${w.name} ${s.key}`); }
      for (const r of [...e.storm, ...e.loot, ...e.sprites, ...e.game]) assert.ok(r.after !== undefined, `${e.id} ${r.row}`);
    } else {
      assert.ok(e.cl);
      if (e.map) assert.ok(e.map.total > 10000);
    }
  }
});

test('weapon stat changes carry real numbers and a readable label', () => {
  const hot = data.entries.find(e => e.kind === 'hotfix');
  if (!hot) return;
  const numeric = hot.weapons.flatMap(w => w.stats.flatMap(s => Object.values(s.byRarity).filter(v => typeof v.after === 'number')));
  assert.ok(numeric.length > 0, 'at least one numeric weapon change');
  for (const w of hot.weapons) assert.doesNotMatch(w.name, /_Ore_T03|^WID_/, 'names are display names, not codenames');
});
