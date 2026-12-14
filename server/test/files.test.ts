// Offline: the game-files round trip. The model is a script (fetch is stubbed), the data is the repo's data folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hash } from '../src/limits.ts';
import { makePass } from '../src/trust.ts';
import worker from '../src/index.ts';

const SECRET = 'test-secret';
class FakeKV { m = new Map<string, string>(); async get(k: string) { return this.m.get(k) ?? null; } async put(k: string, v: string) { this.m.set(k, v); } }
const env = (kv = new FakeKV()) => ({ LIMITS: kv as any, ANTHROPIC_API_KEY: 'sk-test', SIGNING_SECRET: SECRET, DAILY_LIMIT: '5', MONTHLY_BUDGET_USD: '5', DATA_BASE: 'https://data.test', ALLOWED_ORIGINS: 'https://polaris.fm' });
const CTX = { waitUntil() {}, passThroughOnException() {} } as any;
const INSTALL = '0123456789abcdef0123';
const pass = async () => (await makePass(SECRET, await hash(SECRET, 'account:abc'), await hash(SECRET, 'install:' + INSTALL))).pass;
const ask = async (e: any, body: any) => worker.fetch(new Request('https://api.polaris.fm/v1/ask', { method: 'POST', body: JSON.stringify({ install: INSTALL, pass: await pass(), ...body }), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' } }), e, CTX);

const msg = (content: any[], stop = 'end_turn') => new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop, usage: { input_tokens: 10, output_tokens: 10 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const seen: any[] = [];
function stub() {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => {
    const url = String(u instanceof Request ? u.url : u);
    if (url.startsWith('https://data.test/')) return new Response(readFileSync(new URL(`../../data/${url.slice(18)}`, import.meta.url)), { status: 200 });
    if (!url.includes('api.anthropic.com')) throw new Error('no network: ' + url);
    const body = JSON.parse(u instanceof Request ? await u.text() : init.body);
    seen.push(body);
    if (body.output_config?.format) { // the gates
      const isGate = JSON.stringify(body.messages).includes('Classify the newest');
      return msg([{ type: 'text', text: JSON.stringify(isGate ? { verdict: 'allow', reason: 'fortnite' } : { ok: true, problem: 'none' }) }]);
    }
    const flat = JSON.stringify(body.messages);
    if (!flat.includes('tool_result')) return msg([
      { type: 'text', text: 'Let me check.' },
      { type: 'tool_use', id: 'toolu_files', name: 'game_files', input: { action: 'text', query: 'Infinite Nox' } },
      { type: 'tool_use', id: 'toolu_sprites', name: 'sprites', input: { name: 'nox' } },
    ], 'tool_use');
    assert.match(flat, /Infinite Nox \(Infinite variant/); // the sprites result came back with the variants
    assert.match(flat, /Game file results/); // and the PC's answer
    return msg([{ type: 'text', text: 'Infinite Nox is a variant of Nox; the game files name it too.' }]);
  }) as any;
  return () => { globalThis.fetch = real; };
}

test('an answer pauses for the game files, then carries on with them; the state can not be edited or reused', async () => {
  const restore = stub();
  try {
    const e = env();
    const q = { messages: [{ role: 'user', content: 'how do i get infinite nox' }], files: true };
    const r1 = await (await ask(e, q)).json() as any;
    assert.equal(r1.need?.[0]?.name, 'game_files');
    assert.deepEqual(r1.need[0].input, { action: 'text', query: 'Infinite Nox' });
    assert.ok(r1.resume?.state && r1.resume?.sig);
    assert.equal(r1.remaining, 4);

    // edited state, a different question, or no results: refused
    const bad = await ask(e, { ...q, resume: { ...r1.resume, state: r1.resume.state.slice(0, -4) + 'AAAA', results: [{ id: 'toolu_files', content: 'x' }] } });
    assert.equal(bad.status, 400);
    const other = await ask(e, { messages: [{ role: 'user', content: 'something else' }], files: true, resume: { ...r1.resume, results: [{ id: 'toolu_files', content: 'x' }] } });
    assert.equal(other.status, 400);

    const r2 = await (await ask(e, { ...q, resume: { ...r1.resume, results: [{ id: 'toolu_files', content: 'ST_Sprites/Nox_Variant_I_Name: "Infinite Nox"' }] } })).json() as any;
    assert.match(r2.reply, /Infinite Nox is a variant/);
    assert.ok(r2.sig);
    assert.equal(r2.remaining, 4, 'carrying on does not cost another question');
    // the tool list only offers game_files when the app said it can read them
    assert.ok(seen.some((b) => b.tools?.some((t: any) => t.name === 'game_files')));
  } finally { restore(); }
});

test('without the switch on, game_files is not offered', async () => {
  const restore = stub(); seen.length = 0;
  try {
    const r = await (await ask(env(), { messages: [{ role: 'user', content: 'how do i get infinite nox' }] })).json() as any;
    assert.ok(!seen.filter((b) => b.tools).some((b) => b.tools.some((t: any) => t.name === 'game_files')));
    assert.ok(r.reply || r.need === undefined);
  } finally { restore(); }
});
