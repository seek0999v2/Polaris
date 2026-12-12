// Who may use Ask: established Fortnite players, one person per account, not a farm of fresh alts.
//   1. The account itself (facts read from Epic, epic.ts): verified email, a Fortnite profile at least 30 days old,
//      real play history, then enough signs of a lived-in account (2FA, age, seasons, outfits, wins, level).
//   2. How it's used: a PC may check in with at most 2 Epic accounts in 30 days, an account may be used on at most
//      3 PCs in 30 days, and one network may bring in at most 3 new accounts a day. A failed check waits a day.
// The exact thresholds are never sent back, so they can't be aimed at. Only hashes and numbers are stored.
import type { Facts } from './epic.ts';

const DAY = 86400_000;
export const PASS_DAYS = 7;

export type Verdict = { ok: true } | { ok: false; why: 'new_account' | 'too_little_play' | 'unverified_email' | 'too_many_accounts_pc' | 'too_many_pcs' | 'network_busy' | 'cooldown' };

// the account on its own
export function judgeAccount(f: Facts, now = Date.now()): Verdict {
  if (!f.emailVerified) return { ok: false, why: 'unverified_email' };
  const age = f.profileCreated ? now - Date.parse(f.profileCreated) : 0;
  if (!(age >= 30 * DAY)) return { ok: false, why: 'new_account' };
  if (f.accountLevel < 30 && f.seasonsPlayed < 2) return { ok: false, why: 'too_little_play' };
  const signs = [f.twoFactor, age >= 180 * DAY, f.seasonsPlayed >= 3, f.outfits >= 15, f.lifetimeWins >= 1, f.accountLevel >= 100].filter(Boolean).length;
  if (signs < 3) return { ok: false, why: 'too_little_play' };
  return { ok: true };
}

type Links = { list: [string, number][] }; // [hash, last seen ms]
const recent = (l: Links | null, now: number) => (l?.list || []).filter(([, t]) => now - t < 30 * DAY);
async function getJson<T>(kv: KVNamespace, k: string): Promise<T | null> { try { return JSON.parse((await kv.get(k)) || 'null'); } catch { return null; } }

// the account in the context of this PC and network; records the link when it passes
export async function judgeLinks(kv: KVNamespace, o: { account: string; install: string; net: string; now?: number }): Promise<Verdict> {
  const now = o.now ?? Date.now(), day = new Date(now).toISOString().slice(0, 10);
  if (await kv.get(`cool:${o.install}`)) return { ok: false, why: 'cooldown' };
  const [pc, acc, net] = await Promise.all([getJson<Links>(kv, `pc:${o.install}`), getJson<Links>(kv, `acct:${o.account}`), getJson<Links>(kv, `net:${day}:${o.net}`)]);
  const pcAccounts = recent(pc, now), accPcs = recent(acc, now), netAccounts = net?.list || [];
  const knownHere = pcAccounts.some(([h]) => h === o.account);
  if (!knownHere && pcAccounts.length >= 2) return { ok: false, why: 'too_many_accounts_pc' };
  if (!accPcs.some(([h]) => h === o.install) && accPcs.length >= 3) return { ok: false, why: 'too_many_pcs' };
  if (!netAccounts.some(([h]) => h === o.account) && netAccounts.length >= 3) return { ok: false, why: 'network_busy' };
  const put = (k: string, l: [string, number][], h: string, ttlDays: number) => kv.put(k, JSON.stringify({ list: [...l.filter(([x]) => x !== h), [h, now]] }), { expirationTtl: ttlDays * 86400 });
  await Promise.all([put(`pc:${o.install}`, pcAccounts, o.account, 31), put(`acct:${o.account}`, accPcs, o.install, 31), put(`net:${day}:${o.net}`, netAccounts, o.account, 2)]);
  return { ok: true };
}

export const cooldown = (kv: KVNamespace, install: string) => kv.put(`cool:${install}`, '1', { expirationTtl: 86400 });

// The pass: a signed note of which account and PC passed, and until when. Ask checks it on every message.
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('pass:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}
export async function makePass(secret: string, account: string, install: string, now = Date.now()): Promise<{ pass: string; expires: string }> {
  const exp = now + PASS_DAYS * DAY;
  const body = b64url(new TextEncoder().encode(JSON.stringify({ a: account, i: install, e: exp })));
  return { pass: `${body}.${await hmac(secret, body)}`, expires: new Date(exp).toISOString() };
}
export async function readPass(secret: string, pass: unknown, install: string, now = Date.now()): Promise<{ account: string } | null> {
  if (typeof pass !== 'string' || pass.length > 400) return null;
  const [body, sig] = pass.split('.');
  if (!body || !sig || sig !== await hmac(secret, body)) return null;
  try {
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
    if (o.i !== install || !(o.e > now) || typeof o.a !== 'string') return null;
    return { account: o.a };
  } catch { return null; }
}
