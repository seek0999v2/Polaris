// Epic sign-in for the website. A browser can't talk to Epic's account service itself (Epic doesn't allow other sites
// to call it), so the server does the two steps the Windows app does on the PC, and keeps nothing:
//   1. start: asks Epic for a sign-in code (device authorization). The browser shows it; the player approves it on
//      Epic's own page. The device code goes back to the browser, which hands it in on each poll.
//   2. poll:  once approved, gets a session for the account, reads two profiles (athena: the locker, quests, seasons,
//      passes, sprites; common_core: V-Bucks and Fortnite Crew), ends every session it opened at Epic, and hands the
//      profiles straight to the browser, which works out the locker with the app's own code. No token, profile or
//      account detail is stored; the same reads also decide the Ask pass (trust.ts), as /v1/auth does for the app.
//   3. Wrapped: with the same session, Epic's stats for the time windows the browser asked for (one per season slice of
//      each year, see src/main/wrapped-lib.cjs plan()). Passed through as Epic sent them, like the profiles.
// No device auth is ever created, so the website never stays signed in at Epic: refreshing means signing in again.
import { readAthena, type Facts } from './epic.ts';

const ACCOUNT = 'https://account-public-service-prod.ol.epicgames.com';
const FORTNITE = 'https://fortnite-public-service-prod11.ol.epicgames.com';
// the game's own clients, the same two the app uses: one may sign in with a code, the other may read profiles
const LOGIN_CLIENT = { id: '98f7e42c2e3a4f86a74eb43fbb41ed39', secret: '0a2449a2-001a-451e-afec-3e812901c4d7' };
const DATA_CLIENT = { id: '3f69e56c7649492c8cc29f1af08a8a12', secret: 'b51ee9cb12234f50a69efa67ef53812e' };

export class WebLoginError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }

type Client = { id: string; secret: string };
async function call(method: string, url: string, o: { token?: string; client?: Client; form?: Record<string, string>; json?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': 'polaris-api' };
  if (o.token) headers.Authorization = `bearer ${o.token}`;
  if (o.client) headers.Authorization = `basic ${btoa(`${o.client.id}:${o.client.secret}`)}`;
  let body: string | undefined;
  if (o.form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(o.form).toString(); }
  if (o.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.json); }
  return fetch(url, { method, headers, body, signal: AbortSignal.timeout(20000) });
}
const kill = (token: string) => call('DELETE', `${ACCOUNT}/account/api/oauth/sessions/kill/${token}`, { token }).catch(() => {});

export type Started = { code: string; url: string; device: string; interval: number; expiresAt: string };

export async function startLogin(): Promise<Started> {
  const cc = await call('POST', `${ACCOUNT}/account/api/oauth/token`, { client: LOGIN_CLIENT, form: { grant_type: 'client_credentials' } });
  if (!cc.ok) throw new WebLoginError(cc.status === 400 || cc.status === 401 ? 'epic_client_disabled' : 'epic_down');
  const { access_token: ccToken } = (await cc.json()) as { access_token: string };
  const d = await call('POST', `${ACCOUNT}/account/api/oauth/deviceAuthorization`, { token: ccToken, form: { prompt: 'login' } });
  if (!d.ok) throw new WebLoginError('epic_down');
  const j = (await d.json()) as { user_code: string; device_code: string; verification_uri: string; verification_uri_complete?: string; expires_in?: number; interval?: number };
  return {
    code: j.user_code, url: j.verification_uri_complete || j.verification_uri, device: j.device_code,
    interval: Math.max(5, j.interval || 5), expiresAt: new Date(Date.now() + (j.expires_in || 600) * 1000).toISOString(),
  };
}

export type Signed = { accountId: string; displayName: string; facts: Facts; athena: string; commonCore: string | null; stats: (string | null)[] };
export type StatsWindow = [number, number];
const STATS = 'https://statsproxy-public-service-live.ol.epicgames.com/statsproxy/api/statsv2/account';

// null while the player hasn't approved yet
export async function pollLogin(device: string, windows: StatsWindow[] = []): Promise<Signed | null> {
  const t = await call('POST', `${ACCOUNT}/account/api/oauth/token`, { client: LOGIN_CLIENT, form: { grant_type: 'device_code', device_code: device } });
  if (!t.ok) {
    const e = (await t.json().catch(() => ({}))) as { errorCode?: string };
    if (/authorization_pending|slow_down/i.test(e.errorCode || '')) return null;
    if (/not_found|expired|invalid_grant|device_code/i.test(e.errorCode || '')) throw new WebLoginError('expired');
    throw new WebLoginError(t.status >= 500 ? 'epic_down' : 'expired');
  }
  const login = (await t.json()) as { access_token: string };
  let data: { access_token: string; account_id: string; displayName?: string } | null = null;
  try {
    // hand the sign-in to the client that may read profiles, then end the first session
    const ex = await call('GET', `${ACCOUNT}/account/api/oauth/exchange`, { token: login.access_token });
    if (!ex.ok) throw new WebLoginError('epic_down');
    const { code } = (await ex.json()) as { code: string };
    const t2 = await call('POST', `${ACCOUNT}/account/api/oauth/token`, { client: DATA_CLIENT, form: { grant_type: 'exchange_code', exchange_code: code, token_type: 'eg1' } });
    if (!t2.ok) throw new WebLoginError('epic_down');
    data = (await t2.json()) as { access_token: string; account_id: string; displayName?: string };
    if (!/^[a-f0-9]{32}$/.test(data.account_id || '')) throw new WebLoginError('epic_down');
    const q = (profileId: string) => call('POST', `${FORTNITE}/fortnite/api/game/v2/profile/${data!.account_id}/client/QueryProfile?profileId=${profileId}&rvn=-1`, { token: data!.access_token, json: {} });
    const stat = async ([from, to]: StatsWindow) => {
      const r = await call('GET', `${STATS}/${data!.account_id}?startTime=${from}&endTime=${to}`, { token: data!.access_token }).catch(() => null);
      return r && r.ok ? r.text() : null;
    };
    const [acc, athena, cc, stats] = await Promise.all([
      call('GET', `${ACCOUNT}/account/api/public/account/${data.account_id}`, { token: data.access_token }),
      q('athena'), q('common_core'), Promise.all(windows.map(stat)),
    ]);
    if (!acc.ok || !athena.ok) throw new WebLoginError('epic_down');
    const a = (await acc.json()) as { displayName?: string; emailVerified?: boolean; tfaEnabled?: boolean };
    const athenaText = await athena.text();
    const facts: Facts = { accountId: data.account_id, emailVerified: !!a.emailVerified, twoFactor: !!a.tfaEnabled, ...readAthena(athenaText) };
    return { accountId: data.account_id, displayName: a.displayName || data.displayName || '', facts, athena: athenaText, commonCore: cc.ok ? await cc.text() : null, stats };
  } finally {
    await kill(login.access_token);
    if (data) await kill(data.access_token);
  }
}
