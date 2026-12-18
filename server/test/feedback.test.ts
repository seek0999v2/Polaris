// Anonymous feedback (feedback.ts): what's kept, what's refused, and the limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submit, parse, cleanText, memoryStore, LIMITS } from '../src/feedback.ts';

const key = async (t: string) => 'k:' + t;
const DAY = '2026-12-18';

test('keeps only the text, kind, page, version, source and day', async () => {
  const s = memoryStore();
  const r = await submit(s, { kind: 'idea', text: '  A sprite map please  ', page: 'sprites', version: '0.10.1', src: 'web', email: 'me@x.com', name: 'someone' }, 'net1', DAY, key);
  assert.equal(r.status, 200);
  assert.deepEqual(s.rows.map(({ id, key: _k, ...rest }) => rest), [{ kind: 'idea', text: 'A sprite map please', page: 'sprites', version: '0.10.1', src: 'web', day: DAY }]);
});

test('refuses what it should', async () => {
  assert.deepEqual(parse({ text: 'hi' }), { ok: false, error: 'too_short' });
  assert.deepEqual(parse({ text: 'x'.repeat(LIMITS.max + 1) }), { ok: false, error: 'too_long' });
  assert.deepEqual(parse({ kind: 'admin', text: 'hello there' }), { ok: false, error: 'bad_kind' });
  assert.deepEqual(parse({ text: 'https://a.com https://b.com https://c.com https://d.com' }), { ok: false, error: 'too_many_links' });
  // made-up pages and versions are dropped, not kept
  const p = parse({ text: 'hello there', page: '<script>', version: '1.0.0-evil' });
  assert.ok(p.ok && p.row.page === null && p.row.version === null && p.row.kind === 'other' && p.row.src === 'app');
});

test('strips control characters and text-direction overrides', () => {
  assert.equal(cleanText('ab\u202Ecd\u0000e\r\n\r\n\r\n\r\nf'), 'abcde\n\nf');
});

test('a bot filling the hidden field is told it worked and nothing is kept', async () => {
  const s = memoryStore();
  assert.equal((await submit(s, { text: 'buy my stuff now', website: 'http://spam' }, 'n', DAY, key)).status, 200);
  assert.equal(s.rows.length, 0);
});

test('the same text twice in a day is kept once', async () => {
  const s = memoryStore();
  await submit(s, { text: 'Dark mode for the map' }, 'n1', DAY, key);
  await submit(s, { text: 'dark   mode for the MAP' }, 'n2', DAY, key);
  assert.equal(s.rows.length, 1);
});

test('a network gets a few a day, and the whole day has a ceiling', async () => {
  const s = memoryStore();
  for (let i = 0; i < LIMITS.perNetDay; i++) assert.equal((await submit(s, { text: 'idea number ' + i }, 'busy', DAY, key)).status, 200);
  assert.deepEqual(await submit(s, { text: 'one more idea' }, 'busy', DAY, key), { status: 429, body: { error: 'daily_limit' } });
  // the next day it's a different network hash, and a fresh count
  assert.equal((await submit(s, { text: 'one more idea' }, 'busy-tomorrow', '2026-12-19', key)).status, 200);
  const all = memoryStore();
  for (let i = 0; i < LIMITS.perDay; i++) await all.add({ day: DAY, kind: 'other', text: 't' + i, page: null, version: null, src: 'app' }, 'k' + i, 'n' + i);
  assert.deepEqual(await submit(all, { text: 'too late today' }, 'fresh', DAY, key), { status: 503, body: { error: 'busy' } });
});
