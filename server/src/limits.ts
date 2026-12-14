// Limits and money, kept in Workers KV. Only hashes are stored: never an install ID or IP address as such.
//   - each install: DAILY_LIMIT messages per UTC day
//   - each network (IP): 4 × that, so a new install ID every message doesn't get around the limit
//   - everyone together: MONTHLY_BUDGET_USD of model spend per calendar month, then the assistant rests until the 1st
import type { Usage } from './guard.ts';

// $ per million tokens: [input, output]. Cache writes cost 1.25 × input, cache reads 0.1 × input (0.05 × on Opus 5.5).
// Web searches (Epic's sites only) are $10 per 1,000.
const PRICE: Record<string, { in: number; out: number; read: number }> = {
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1 },
};
export function cost(model: string, u?: Usage): number {
  if (!u) return 0;
  const p = PRICE[model]; if (!p) return 0;
  return (u.input_tokens * p.in + (u.cache_creation_input_tokens || 0) * p.in * 1.25 + (u.cache_read_input_tokens || 0) * p.read + u.output_tokens * p.out) / 1e6
    + (u.server_tool_use?.web_search_requests || 0) * 0.01;
}

export async function hash(salt: string, value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${value}`));
  return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const dayKey = (now: Date) => now.toISOString().slice(0, 10);
const monthKey = (now: Date) => now.toISOString().slice(0, 7);
export const nextUtcMidnight = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

export type LimitState = { ok: true; remaining: number } | { ok: false; why: 'daily' | 'network' | 'budget'; resetsAt: string };

export async function check(kv: KVNamespace, o: { install: string; ip: string; daily: number; budget: number; now: Date }): Promise<LimitState & { keys: string[] }> {
  const d = dayKey(o.now), m = monthKey(o.now);
  const ki = `d:${d}:i:${o.install}`, kn = `d:${d}:n:${o.ip}`, km = `m:${m}:usd`;
  const [ni, nn, spent] = await Promise.all([kv.get(ki), kv.get(kn), kv.get(km)]).then((v) => v.map((x) => Number(x || 0)));
  const keys = [ki, kn];
  if (spent >= o.budget) return { ok: false, why: 'budget', resetsAt: new Date(Date.UTC(o.now.getUTCFullYear(), o.now.getUTCMonth() + 1, 1)).toISOString(), keys };
  if (ni >= o.daily) return { ok: false, why: 'daily', resetsAt: nextUtcMidnight(o.now), keys };
  if (nn >= o.daily * 4) return { ok: false, why: 'network', resetsAt: nextUtcMidnight(o.now), keys };
  return { ok: true, remaining: o.daily - ni, keys };
}

// every message counts, blocked or not: a blocked message still cost a check
export async function count(kv: KVNamespace, keys: string[]): Promise<void> {
  await Promise.all(keys.map(async (k) => kv.put(k, String(Number((await kv.get(k)) || 0) + 1), { expirationTtl: 2 * 86400 })));
}
export async function spend(kv: KVNamespace, now: Date, usd: number): Promise<void> {
  if (!usd) return;
  const km = `m:${monthKey(now)}:usd`;
  await kv.put(km, String(Number((await kv.get(km)) || 0) + usd), { expirationTtl: 40 * 86400 });
}

// Assistant replies carry a signature, so a conversation sent back can't contain words the assistant never said.
export async function sign(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(mac))).replace(/=+$/, '');
}
