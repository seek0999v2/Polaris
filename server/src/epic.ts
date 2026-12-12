// Confirms a Polaris user is a real, established Fortnite player, straight from Epic, so nothing the app reports can
// be faked. The app sends a one-time Epic exchange code (it expires in minutes and is not the app's own sign-in).
// This redeems it for a short-lived token of its own, makes three reads, and ends that token at Epic straight away.
// Nothing from the account is stored: only the facts below, and only as numbers and yes/no (trust.ts).

const ACCOUNT = 'https://account-public-service-prod.ol.epicgames.com';
const FORTNITE = 'https://fortnite-public-service-prod11.ol.epicgames.com';
// Fortnite's own game client, as shipped in the game (the same one the Polaris app reads profiles with)
const CLIENT = { id: '3f69e56c7649492c8cc29f1af08a8a12', secret: 'b51ee9cb12234f50a69efa67ef53812e' };

export type Facts = {
  accountId: string;
  emailVerified: boolean;
  twoFactor: boolean;
  profileCreated: string | null; // when the Fortnite profile was made
  accountLevel: number;          // lifetime account level
  seasonsPlayed: number;         // seasons with any level
  lifetimeWins: number;
  outfits: number;               // outfits owned
  items: number;                 // cosmetics owned
};

export class EpicCheckError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }

async function call(method: string, url: string, init: { token?: string; basic?: boolean; form?: Record<string, string>; json?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': 'polaris-api' };
  if (init.token) headers.Authorization = `bearer ${init.token}`;
  if (init.basic) headers.Authorization = `basic ${btoa(`${CLIENT.id}:${CLIENT.secret}`)}`;
  let body: string | undefined;
  if (init.form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(init.form).toString(); }
  if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json); }
  return fetch(url, { method, headers, body, signal: AbortSignal.timeout(15000) });
}

// Picks the fields it needs out of the (large) athena profile without parsing all of it: the Workers free plan
// allows 10 ms of CPU per request, and the profile can be several megabytes.
export function readAthena(text: string): Pick<Facts, 'profileCreated' | 'accountLevel' | 'seasonsPlayed' | 'lifetimeWins' | 'outfits' | 'items'> {
  const created = /"created"\s*:\s*"([^"]+)"/.exec(text.slice(0, 4000))?.[1] || null;
  let attrs: any = {};
  const st = text.lastIndexOf('"stats"');
  const at = st > 0 ? text.indexOf('"attributes"', st) : -1;
  if (at > 0) {
    const start = text.indexOf('{', at);
    let depth = 0, end = -1, inStr = false;
    for (let i = start; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (inStr) { if (ch === 92) i++; else if (ch === 34) inStr = false; continue; }
      if (ch === 34) inStr = true; else if (ch === 123) depth++; else if (ch === 125 && --depth === 0) { end = i; break; }
    }
    if (end > start) try { attrs = JSON.parse(text.slice(start, end + 1)); } catch { attrs = {}; }
  }
  const count = (needle: string) => { let n = 0, i = 0; while ((i = text.indexOf(needle, i)) !== -1) { n++; i += needle.length; } return n; };
  const items = ['AthenaCharacter:', 'AthenaBackpack:', 'AthenaPickaxe:', 'AthenaGlider:', 'AthenaDance:', 'AthenaItemWrap:'].reduce((n, k) => n + count(`"templateId":"${k}`), 0);
  return {
    profileCreated: created,
    accountLevel: Number(attrs.accountLevel ?? attrs.level ?? 0) || 0,
    seasonsPlayed: (attrs.past_seasons || []).filter((s: any) => (s.seasonLevel || 0) > 1).length + ((attrs.level || 0) > 1 ? 1 : 0),
    lifetimeWins: Number(attrs.lifetime_wins ?? 0) || 0,
    outfits: count('"templateId":"AthenaCharacter:'),
    items,
  };
}

export async function checkAccount(exchangeCode: string): Promise<Facts> {
  const t = await call('POST', `${ACCOUNT}/account/api/oauth/token`, { basic: true, form: { grant_type: 'exchange_code', exchange_code: exchangeCode, token_type: 'eg1' } });
  if (!t.ok) throw new EpicCheckError(t.status === 400 || t.status === 401 ? 'bad_code' : 'epic_down');
  const tok = (await t.json()) as { access_token: string; account_id: string };
  if (!tok?.access_token || !/^[a-f0-9]{32}$/.test(tok.account_id || '')) throw new EpicCheckError('bad_code');
  try {
    const [acc, prof] = await Promise.all([
      call('GET', `${ACCOUNT}/account/api/public/account/${tok.account_id}`, { token: tok.access_token }),
      call('POST', `${FORTNITE}/fortnite/api/game/v2/profile/${tok.account_id}/client/QueryProfile?profileId=athena&rvn=-1`, { token: tok.access_token, json: {} }),
    ]);
    if (!acc.ok || !prof.ok) throw new EpicCheckError('epic_down');
    const a = (await acc.json()) as { emailVerified?: boolean; tfaEnabled?: boolean };
    return { accountId: tok.account_id, emailVerified: !!a.emailVerified, twoFactor: !!a.tfaEnabled, ...readAthena(await prof.text()) };
  } finally {
    // the token was only for these reads: end it now
    await call('DELETE', `${ACCOUNT}/account/api/oauth/sessions/kill/${tok.access_token}`, { token: tok.access_token }).catch(() => {});
  }
}
