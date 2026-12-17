// What Epic has switched on in Fortnite right now, for the sprite pool: the calendar timeline the game itself reads lists
// every event flag (Ch8S1_Sprites_Rotating01, Ch8S1_Sprites_Seasonal00...) with the exact moment it turns on and off,
// including the ones scheduled ahead. Polaris read sprite drops from dates typed into the app; with this, a drop shows
// as obtainable the moment Epic switches it on, and its end date is Epic's, with no app update.
//
// Read every 10 minutes with Polaris's own Epic login (the same one as player counts, players.ts); only sprite flags are
// kept and served, public and the same for everyone:
//   GET /v1/live/sprites -> { at, flags: { <flag>: { since, until } } }
import { token, type PcEnv } from './players.ts';

const TIMELINE = 'https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/calendar/v1/timeline';
const EVERY = 10 * 60_000;
export type Flags = { at: string; flags: Record<string, { since: string; until: string | null }> };

// the timeline's client-events channel -> sprite flags. Each state lists the events active from its validFrom; later
// states are what Epic has scheduled. A flag's window is the earliest since and the latest until seen for it.
export function spriteFlags(timeline: any, now = Date.now()): Flags['flags'] {
  const states: any[] = timeline?.channels?.['client-events']?.states || [];
  const out: Flags['flags'] = {};
  for (const st of states) for (const ev of st?.activeEvents || []) {
    const name = String(ev?.eventType || '').replace(/^EventFlag\./, '');
    if (!/Sprite/i.test(name) || !/^[A-Za-z0-9_.-]{3,80}$/.test(name)) continue;
    const since = Date.parse(ev.activeSince), until = Date.parse(ev.activeUntil);
    if (!Number.isFinite(since)) continue;
    // "until" far in the future (9999) means no end set
    const u = Number.isFinite(until) && until < now + 5 * 365 * 86400e3 ? new Date(until).toISOString() : null;
    const prev = out[name];
    if (!prev) out[name] = { since: new Date(since).toISOString(), until: u };
    else { if (since < Date.parse(prev.since)) prev.since = new Date(since).toISOString(); if (u && (!prev.until || u > prev.until)) prev.until = u; }
  }
  return out;
}

export async function refresh(env: PcEnv, now = Date.now()): Promise<'fresh' | 'updated'> {
  const have = await env.LIMITS.get('live:sprites');
  if (have) { try { if (now - Date.parse(JSON.parse(have).at) < EVERY) return 'fresh'; } catch { /* refetch */ } }
  const { token: t } = await token(env);
  const r = await fetch(TIMELINE, { headers: { Authorization: `bearer ${t}`, 'User-Agent': 'polaris-api' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('timeline ' + r.status);
  const flags = spriteFlags(await r.json(), now);
  if (!Object.keys(flags).length) throw new Error('timeline had no sprite flags');
  await env.LIMITS.put('live:sprites', JSON.stringify({ at: new Date(now).toISOString(), flags }), { expirationTtl: 7 * 86400 });
  return 'updated';
}
export async function read(env: PcEnv): Promise<Flags | null> { const v = await env.LIMITS.get('live:sprites'); return v ? JSON.parse(v) : null; }
