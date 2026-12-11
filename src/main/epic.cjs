// Epic account link, read-only. The user signs in on Epic's own page with a one-time code (device authorization);
// Polaris keeps a device auth for that account, encrypted with the OS keychain, and reads the account's Fortnite
// profiles to fill in mastered sprites and the cosmetics in the locker. Nothing is ever written to the account and nothing leaves this PC.
// The OAuth clients are the ones the game ships; this is the same community-documented path every tracker uses.
const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const ACCOUNT = 'https://account-public-service-prod.ol.epicgames.com';
const FORTNITE = 'https://fortnite-public-service-prod11.ol.epicgames.com';
const LOGIN_CLIENT = { id: '98f7e42c2e3a4f86a74eb43fbb41ed39', secret: '0a2449a2-001a-451e-afec-3e812901c4d7' }; // device-code sign-in
const DATA_CLIENT = { id: '3f69e56c7649492c8cc29f1af08a8a12', secret: 'b51ee9cb12234f50a69efa67ef53812e' }; // profile reads
const PROFILES = ['athena', 'collections', 'common_core'];
const HOUR = 60 * 60 * 1000;
const basic = (c) => 'basic ' + Buffer.from(`${c.id}:${c.secret}`).toString('base64');
const form = (o) => Object.entries(o).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

class EpicError extends Error { constructor(code, message, extra) { super(message || code); this.code = code; Object.assign(this, extra || {}); } }

function request(method, url, { headers = {}, body = null, timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body == null ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, headers: { 'User-Agent': 'Polaris/' + (headers.ua || '0'), ...(data != null ? { 'Content-Length': Buffer.byteLength(data) } : {}), ...headers }, timeout }, (r) => {
      let text = ''; r.setEncoding('utf8'); r.on('data', (d) => { text += d; });
      r.on('end', () => {
        let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
        if (r.statusCode >= 200 && r.statusCode < 300) return resolve(json ?? text);
        const code = json?.errorCode || `HTTP_${r.statusCode}`;
        reject(new EpicError(code, json?.errorMessage || `${method} ${u.pathname}: HTTP ${r.statusCode}`, { status: r.statusCode, body: json }));
      });
    });
    req.on('timeout', () => req.destroy(new EpicError('TIMEOUT', 'Epic did not answer in time')));
    req.on('error', (e) => reject(new EpicError('NETWORK', e.message)));
    if (data != null) req.write(data);
    req.end();
  });
}

const { mapSprites } = require('./epic-sprites.cjs');

module.exports = function createEpic({ app, get, set, send, notify, safeStorage, openExternal, loadSprites }) {
  const dir = () => path.join(app.getPath('userData'), 'epic');
  const authFile = () => path.join(dir(), 'auth.bin');
  const lockerFile = () => path.join(dir(), 'locker.json');
  const ua = app.getVersion();
  let session = null; // { token, accountId, displayName, expiresAt }
  let login = null;   // { code, url, expiresAt, cancel }
  let syncing = null;

  // ---- the stored device auth, encrypted with the OS keychain when available
  const canEncrypt = () => { try { return !!safeStorage && safeStorage.isEncryptionAvailable(); } catch { return false; } };
  function readAuth() {
    try {
      const raw = fs.readFileSync(authFile());
      const text = raw[0] === 0x7b ? raw.toString('utf8') : safeStorage.decryptString(raw);
      return JSON.parse(text);
    } catch { return null; }
  }
  async function writeAuth(a) {
    await fsp.mkdir(dir(), { recursive: true });
    const text = JSON.stringify(a);
    await fsp.writeFile(authFile(), canEncrypt() ? safeStorage.encryptString(text) : text);
  }
  const connected = () => !!readAuth();

  // ---- tokens
  async function token(client, grant) {
    return request('POST', `${ACCOUNT}/account/api/oauth/token`, { headers: { Authorization: basic(client), 'Content-Type': 'application/x-www-form-urlencoded', ua }, body: form(grant) });
  }
  async function ensureSession() {
    if (session && Date.now() < session.expiresAt - 60 * 1000) return session;
    const a = readAuth(); if (!a) throw new EpicError('EPIC_NOT_CONNECTED', 'No Epic account is connected');
    let t;
    try { t = await token(DATA_CLIENT, { grant_type: 'device_auth', account_id: a.accountId, device_id: a.deviceId, secret: a.secret }); }
    catch (e) {
      if (/invalid_device_auth|account_not_active|device_auth/i.test(e.code || '') || e.status === 401) { await forget(false); throw new EpicError('EPIC_SIGNED_OUT', 'Epic signed this device out. Connect again.'); }
      throw e;
    }
    session = { token: t.access_token, accountId: t.account_id, displayName: t.displayName || a.displayName || '', expiresAt: Date.now() + (t.expires_in || 3600) * 1000 };
    return session;
  }

  // ---- sign in: a code the user types on Epic's page, then a device auth for this PC
  async function startLogin() {
    if (login && Date.now() < login.expiresAt) { openExternal(login.url); return publicLogin(); }
    const cc = await token(LOGIN_CLIENT, { grant_type: 'client_credentials' });
    const d = await request('POST', `${ACCOUNT}/account/api/oauth/deviceAuthorization`, { headers: { Authorization: 'bearer ' + cc.access_token, 'Content-Type': 'application/x-www-form-urlencoded', ua }, body: form({ prompt: 'login' }) });
    const url = d.verification_uri_complete || d.verification_uri;
    const l = login = { code: d.user_code, url, expiresAt: Date.now() + (d.expires_in || 600) * 1000, interval: Math.max(3, d.interval || 5), deviceCode: d.device_code, cancelled: false, state: 'waiting', error: null };
    openExternal(url);
    (async () => {
      try {
        let t = null;
        while (!l.cancelled && Date.now() < l.expiresAt) {
          await new Promise(r => setTimeout(r, l.interval * 1000));
          if (l.cancelled) return;
          try { t = await token(LOGIN_CLIENT, { grant_type: 'device_code', device_code: l.deviceCode }); break; }
          catch (e) {
            if (/authorization_pending/i.test(e.code)) continue;
            if (/slow_down/i.test(e.code)) { l.interval += 5; continue; }
            throw e;
          }
        }
        if (!t) throw new EpicError(l.cancelled ? 'EPIC_LOGIN_CANCELLED' : 'EPIC_LOGIN_TIMEOUT', 'The sign-in code expired. Start again.');
        l.state = 'linking'; push();
        // hand the sign-in over to the client that may read profiles, then mint a device auth so it never has to be repeated
        const ex = await request('GET', `${ACCOUNT}/account/api/oauth/exchange`, { headers: { Authorization: 'bearer ' + t.access_token, ua } });
        const t2 = await token(DATA_CLIENT, { grant_type: 'exchange_code', exchange_code: ex.code, token_type: 'eg1' });
        const da = await request('POST', `${ACCOUNT}/account/api/public/account/${t2.account_id}/deviceAuth`, { headers: { Authorization: 'bearer ' + t2.access_token, 'Content-Type': 'application/json', ua }, body: {} });
        await writeAuth({ accountId: t2.account_id, deviceId: da.deviceId, secret: da.secret, displayName: t2.displayName || '', since: new Date().toISOString() });
        session = { token: t2.access_token, accountId: t2.account_id, displayName: t2.displayName || '', expiresAt: Date.now() + (t2.expires_in || 3600) * 1000 };
        set('epic', { ...(get('epic', {}) || {}), accountId: t2.account_id, displayName: t2.displayName || '', since: new Date().toISOString() });
        l.state = 'done'; login = null; push();
        sync('login').catch((e) => { log('first sync failed', e.code || e.message); });
      } catch (e) {
        l.state = 'failed'; l.error = e.code === 'errors.com.epicgames.account.client_disabled' ? 'EPIC_CLIENT_DISABLED' : (e.code || e.message); login = null; push({ loginError: l.error });
      }
    })();
    return publicLogin();
  }
  const publicLogin = () => login ? { code: login.code, url: login.url, expiresAt: login.expiresAt, state: login.state } : null;
  function cancelLogin() { if (login) { login.cancelled = true; login = null; } push(); return state(); }

  // ---- read the profiles
  async function queryProfile(profileId) {
    const s = await ensureSession();
    const r = await request('POST', `${FORTNITE}/fortnite/api/game/v2/profile/${s.accountId}/client/QueryProfile?profileId=${profileId}&rvn=-1`, { headers: { Authorization: 'bearer ' + s.token, 'Content-Type': 'application/json', ua }, body: {}, timeout: 30000 });
    const p = (r.profileChanges || []).find(c => c.profile)?.profile;
    if (!p) throw new EpicError('EPIC_NO_PROFILE', `Epic returned no ${profileId} profile`);
    return p;
  }
  const log = (...a) => console.log('[epic]', ...a);

  async function sync(reason = 'manual') {
    if (syncing) return syncing;
    syncing = (async () => {
      const s = await ensureSession();
      await fsp.mkdir(dir(), { recursive: true });
      const profiles = {};
      for (const id of PROFILES) {
        try { profiles[id] = await queryProfile(id); await fsp.writeFile(path.join(dir(), `profile-${id}.json`), JSON.stringify(profiles[id])); }
        catch (e) { log(`profile ${id}:`, e.code || e.message); if (id === 'athena') throw e; }
      }
      let dataset = null; try { dataset = loadSprites ? await loadSprites() : null; } catch { /* no sprite data */ }
      const summary = derive(profiles, s, dataset);
      await fsp.writeFile(lockerFile(), JSON.stringify({ at: Date.now(), ids: summary.locker, meta: summary.lockerMeta }));
      await fsp.writeFile(path.join(dir(), 'quests.json'), JSON.stringify({ at: Date.now(), ...summary.questInfo }));
      await fsp.writeFile(path.join(dir(), 'career.json'), JSON.stringify({ at: Date.now(), seasons: summary.career }));
      const pub = { accountId: s.accountId, displayName: s.displayName, since: (get('epic', {}) || {}).since || null, lastSync: new Date().toISOString(), reason, level: summary.level, seasonLevel: summary.seasonLevel, vbucks: summary.vbucks, lockerCount: summary.locker.length, lifetimeWins: summary.lifetimeWins, bookLevel: summary.bookLevel, season: summary.season, crewUntil: summary.crew, questsActive: summary.questInfo.quests.filter(q => q.state === 'Active').length, sprites: summary.sprites, spriteCandidates: summary.spriteCandidates };
      set('epic', pub);
      push();
      send('data:changed', ['epic']);
      return pub;
    })().finally(() => { syncing = null; });
    return syncing;
  }

  // What the profiles say, in Polaris terms. Sprite ownership lives in profile items whose template ids name the
  // sprite; the exact family is recorded in spriteCandidates on each sync so the mapping can be checked against the dataset.
  function derive(profiles, s, dataset) {
    const athena = profiles.athena || { items: {}, stats: { attributes: {} } };
    const items = Object.values(athena.items || {});
    const attrs = athena.stats?.attributes || {};
    const locker = [], lockerMeta = {};
    const spriteCandidates = {};
    for (const it of items) {
      const tid = String(it.templateId || ''); const [kind, rawId] = tid.split(':');
      if (!rawId) continue;
      if (/^(Athena(Character|Backpack|Pickaxe|Glider|Dance|ItemWrap|LoadingScreen|MusicPack|Skydive|Pet|PetCarrier|Toy|Spray|Emoji|Sidekick|Shoe|Shoes|VehicleCosmetic)|CosmeticShoes)$/i.test(kind) && !/coldtrophy|sprite/i.test(rawId)) {
        const id = rawId.toLowerCase(); const a = it.attributes || {};
        locker.push(id); lockerMeta[id] = [Date.parse(a.creation_time || '') || 0, a.favorite ? 1 : 0, a.giftFromAccountId ? 1 : 0, a.item_seen === false ? 0 : 1, a.archived ? 1 : 0];
      }
      if (/sprite|extract|coldtrophy|relic|esd_|boon/i.test(tid) || /sprite|extract|relic/i.test(JSON.stringify(Object.keys(it.attributes || {})))) {
        (spriteCandidates[kind] ||= []).push({ id: rawId, q: it.quantity, a: compact(it.attributes) });
      }
    }
    for (const [k, v] of Object.entries(attrs)) if (/sprite|extract|relic|dex|creature/i.test(k)) spriteCandidates['stats.' + k] = typeof v === 'object' ? JSON.stringify(v).slice(0, 4000) : v;
    for (const [pid, p] of Object.entries(profiles)) if (pid !== 'athena') for (const it of Object.values(p.items || {})) { const tid = String(it.templateId || ''); if (/sprite|extract|coldtrophy|relic|esd_|creature/i.test(tid)) (spriteCandidates[pid + ':' + tid.split(':')[0]] ||= []).push({ id: tid.split(':')[1], q: it.quantity, a: compact(it.attributes) }); }
    const vb = Object.values((profiles.common_core || {}).items || {}).filter(i => /^Currency:Mtx/i.test(i.templateId || '')).reduce((n, i) => n + (i.quantity || 0), 0);
    const tokens = items.filter(i => /^Token:athena_s\d+_spritemastery_token_/i.test(i.templateId || ''));
    const sprites = dataset ? mapSprites(tokens, dataset) : { owned: {}, unknown: [], counts: { owned: 0, sprites: 0, unknown: 0 }, unmapped: true };
    sprites.tokens = tokens.length;
    const guidOf = new Map(Object.entries(athena.items || {}).map(([g, it]) => [it, g]));
    const quests = [];
    for (const it of items) {
      const tid = String(it.templateId || ''); if (!/^Quest:/i.test(tid)) continue;
      const a = it.attributes || {}; const id = tid.split(':')[1];
      const progress = {}; for (const [k, v] of Object.entries(a)) if (k.startsWith('completion_')) progress[k.slice(11)] = v;
      quests.push({ g: guidOf.get(it), id, state: a.quest_state || '', bucket: a.bucket || '', bundle: a.challenge_bundle_id || '', created: a.creation_time || null, changed: a.last_state_change_time || null, expires: a.expiry_time && a.expiry_time !== 'max' ? a.expiry_time : null, progress });
    }
    const bundles = [];
    for (const [g, it] of Object.entries(athena.items || {})) { const tid = String(it.templateId || ''); if (/^ChallengeBundle:/i.test(tid)) bundles.push({ g, id: tid.split(':')[1], quests: it.attributes?.grantedquestinstanceids || [] }); }
    const cc = (profiles.common_core || {}).stats?.attributes || {};
    const crew = (cc.subscriptions || []).map(x => x.subscriptionEndDate || x.endDate).filter(Boolean).sort().pop() || null;
    const career = (attrs.past_seasons || []).map(x => ({ season: x.seasonNumber, level: x.seasonLevel, book: x.bookLevel, xp: x.seasonXp })).filter(x => x.season).sort((a, b) => a.season - b.season);
    const questInfo = { pinned: attrs.pinned_quest || null, rerolls: attrs.quest_manager?.dailyQuestRerolls ?? null, quests, bundles };
    return { locker: [...new Set(locker)], lockerMeta, questInfo, career, crew, lifetimeWins: attrs.lifetime_wins ?? null, bookLevel: attrs.book_level ?? null, season: attrs.season_num ?? null, level: attrs.accountLevel ?? attrs.level ?? null, seasonLevel: attrs.level ?? null, vbucks: vb, sprites, spriteCandidates: trim(spriteCandidates) };
  }
  const compact = (a) => { if (!a) return undefined; const o = {}; for (const [k, v] of Object.entries(a)) { if (['item_seen', 'favorite', 'archived'].includes(k)) continue; o[k] = typeof v === 'object' ? JSON.stringify(v).slice(0, 600) : v; } return o; };
  const trim = (c) => { const o = {}; for (const [k, v] of Object.entries(c)) o[k] = Array.isArray(v) ? { count: v.length, sample: v.slice(0, 12) } : v; return o; };
  async function forget(revoke = true) {
    const a = readAuth();
    if (revoke && a) { try { const s = await ensureSession().catch(() => null); if (s) await request('DELETE', `${ACCOUNT}/account/api/public/account/${a.accountId}/deviceAuth/${a.deviceId}`, { headers: { Authorization: 'bearer ' + s.token, ua } }); } catch (e) { log('revoke', e.code || e.message); } }
    session = null;
    await fsp.rm(dir(), { recursive: true, force: true }).catch(() => {});
    set('epic', null);
    push();
    return state();
  }

  function state() { return { connected: connected(), account: get('epic', null), login: publicLogin(), syncing: !!syncing, encrypted: canEncrypt() }; }
  function push(extra) { send('epic:state', { ...state(), ...(extra || {}) }); }
  function schedule() {
    if (!connected()) return;
    setTimeout(() => sync('launch').catch((e) => log('sync', e.code || e.message)), 30 * 1000);
    setInterval(() => { if (connected()) sync('timer').catch((e) => log('sync', e.code || e.message)); }, 6 * HOUR);
  }
  async function locker() { try { return JSON.parse(await fsp.readFile(lockerFile(), 'utf8')); } catch { return null; } }
  async function readJson(name) { try { return JSON.parse(await fsp.readFile(path.join(dir(), name), 'utf8')); } catch { return null; } }

  return { state, startLogin, cancelLogin, sync, forget, schedule, locker, quests: () => readJson('quests.json'), career: () => readJson('career.json'), connected, queryProfile };
};
module.exports.EpicError = EpicError;
