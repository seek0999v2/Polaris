// Epic account link, read-only. The user signs in on Epic's own page with a one-time code (device authorization);
// Polaris keeps a device auth for that account, encrypted with the OS keychain, and reads the account's Fortnite
// profiles to fill in mastered sprites and the cosmetics in the locker. Nothing is ever written to the account. One thing leaves
// this PC, and only when you use Ask: a one-time exchange code, so Polaris's server can confirm with Epic that this is an
// established Fortnite account (it reads the account, then ends its own short session at Epic; see server/src/epic.ts).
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
const STORE_OFFERS = 'https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/fn/bulk/offers';
const COSMETIC = /^(Athena(Character|Backpack|Pickaxe|Glider|Dance|ItemWrap|LoadingScreen|MusicPack|Skydive|SkyDiveContrail|Pet|PetCarrier|Toy|Spray|Emoji|Sidekick|Shoe|Shoes|VehicleCosmetic)|CosmeticShoes)$/i;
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

const { derive } = require('./epic-derive.cjs');
const wrapped = require('./wrapped-lib.cjs');
const STATS = 'https://statsproxy-public-service-live.ol.epicgames.com/statsproxy/api/statsv2/account';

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
    // only ever stored encrypted by Windows for this user; without that, Polaris keeps no sign-in at all
    if (!canEncrypt()) throw new Error('ENCRYPTION_UNAVAILABLE');
    await fsp.writeFile(authFile(), safeStorage.encryptString(text));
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
  const LOCKER_V = 2; // 2: sidekicks, Festival items, cars and LEGO count as owned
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
      const summary = derive(profiles, dataset);
      await fsp.writeFile(lockerFile(), JSON.stringify({ v: LOCKER_V, at: Date.now(), ids: summary.locker, meta: summary.lockerMeta, styles: summary.styles }));
      await fsp.writeFile(path.join(dir(), 'quests.json'), JSON.stringify({ at: Date.now(), ...summary.questInfo }));
      await fsp.writeFile(path.join(dir(), 'career.json'), JSON.stringify({ at: Date.now(), seasons: summary.career, passes: summary.passes, presents: summary.presents }));
      try { await fsp.writeFile(path.join(dir(), 'value.json'), JSON.stringify(await lockerValue(profiles, s, summary))); } catch (err) { log('value', err.code || err.message); }
      const pub = { accountId: s.accountId, displayName: s.displayName, since: (get('epic', {}) || {}).since || null, lastSync: new Date().toISOString(), reason, level: summary.level, seasonLevel: summary.seasonLevel, vbucks: summary.vbucks, lockerCount: summary.locker.length, lifetimeWins: summary.lifetimeWins, bookLevel: summary.bookLevel, season: summary.season, crewUntil: summary.crew, questsActive: summary.questInfo.quests.filter(q => q.state === 'Active').length, sprites: summary.sprites, spriteCandidates: summary.spriteCandidates };
      set('epic', pub);
      // Winterfest: the first sync that finds this year's presents on the account says so, once a year
      const wfYear = String(new Date().getUTCFullYear() - (new Date().getUTCMonth() < 6 ? 1 : 0));
      if (summary.presents && get('winterfestNotified', '') !== wfYear) { set('winterfestNotified', wfYear); notify('Winterfest is here', 'Your presents are waiting in Fortnite. See what you’ve opened in Polaris.', 'winterfest'); }
      set('epicSyncError', null);
      push();
      send('data:changed', ['epic']);
      return pub;
    })().catch((e) => {
      // kept (and shown in Settings) so a sync that keeps failing is seen, not just written to a console nobody reads
      set('epicSyncError', { at: new Date().toISOString(), reason, code: e.code || '', message: String(e.message || e).slice(0, 200) });
      push(); throw e;
    }).finally(() => { syncing = null; });
    return syncing;
  }

  // ---- locker value: what the account paid, from Epic's own purchase records. V-Bucks are exact; real money is
  // priced from the Epic Games Store for the account's country, at today's prices, since Epic keeps no amounts.
  async function lockerValue(profiles, s, summary) {
    const cc = profiles.common_core?.stats?.attributes || {};
    const lockerSet = new Set(summary.locker);
    const cos = (loot) => (loot || []).filter(r => COSMETIC.test(String(r.itemType || '').split(':')[0])).map(r => String(r.itemType).split(':')[1].toLowerCase());
    const all = cc.mtx_purchase_history?.purchases || [];
    const kept = all.filter(p => !p.refundDate);
    const paid = kept.filter(p => p.totalMtxPaid > 0);
    const free = kept.filter(p => !p.totalMtxPaid && cos(p.lootResult).length);
    const dates = kept.map(p => p.purchaseDate).filter(Boolean).sort();
    const vbIds = new Set(paid.flatMap(p => cos(p.lootResult)).filter(id => lockerSet.has(id)));
    const freeIds = new Set(free.flatMap(p => cos(p.lootResult)).filter(id => lockerSet.has(id) && !vbIds.has(id)));
    const biggest = paid.map(p => ({ ids: cos(p.lootResult), paid: p.totalMtxPaid, date: p.purchaseDate })).filter(p => p.ids.length).sort((x, y) => y.paid - x.paid).slice(0, 24);

    // real money: group the purchases by what was bought
    const rmt = cc.rmt_purchase_history?.purchases || [];
    const groups = new Map();
    for (const p of rmt) {
      const ids = cos(p.lootResult);
      const vb = (p.lootResult || []).filter(r => /^Currency:MtxPurchased$/i.test(r.itemType)).reduce((n, r) => n + (r.quantity || 0), 0);
      const key = p.fulfillmentId || ids.join(',') || 'vb' + vb;
      const g = groups.get(key) || { fid: p.fulfillmentId || null, ids, vb, count: 0, last: null };
      g.count++; if (!g.last || p.purchaseDate > g.last) g.last = p.purchaseDate;
      groups.set(key, g);
    }
    const rmIds = new Set([...groups.values()].flatMap(g => g.ids).filter(id => lockerSet.has(id) && !vbIds.has(id)));
    let country = null, priced = {};
    if (groups.size) {
      try {
        const acc = await request('GET', `${ACCOUNT}/account/api/public/account/${s.accountId}`, { headers: { Authorization: 'bearer ' + s.token, ua } });
        country = acc.country || null;
      } catch (err) { log('country', err.code || err.message); }
      try { priced = await storePrices(s, [...groups.values()], country || 'US'); } catch (err) { log('prices', err.code || err.message); }
    }
    const bundles = [], packs = [], unpriced = [];
    let total = 0, currency = null;
    for (const g of groups.values()) {
      const p = priced[g.fid] || (!g.ids.length && g.vb ? priced['vb' + g.vb] : null);
      if (p) { currency = currency || p.currency; total += p.price * g.count; }
      const row = { title: p?.title || null, price: p ? p.price : null, currency: p?.currency || null, count: g.count, ids: g.ids, vb: g.vb, last: g.last, img: p?.img || null };
      if (!g.ids.length && g.vb) packs.push(row); else if (p) bundles.push(row); else unpriced.push(row);
    }
    packs.sort((x, y) => y.vb * y.count - x.vb * x.count);
    bundles.sort((x, y) => y.price * y.count - x.price * x.count);
    const gifted = summary.locker.filter(id => summary.lockerMeta[id]?.[2] && !vbIds.has(id) && !rmIds.has(id) && !freeIds.has(id)).length;
    const gh = cc.gift_history || {};
    return {
      at: Date.now(), since: dates[0] || null, country,
      vbucks: { spent: paid.reduce((n, p) => n + p.totalMtxPaid, 0), purchases: paid.length, free: free.length, refunds: all.length - kept.length },
      money: { total, currency, packs, bundles, unpriced, purchases: rmt.length },
      origin: { total: lockerSet.size, vbucks: vbIds.size, money: rmIds.size, free: freeIds.size, gifts: gifted, other: lockerSet.size - vbIds.size - rmIds.size - freeIds.size - gifted },
      gifts: { received: gh.num_received ?? null, sent: gh.num_sent ?? null },
      biggest,
    };
  }
  // The shop catalog links each real-money offer to the purchase record (DenyOnFulfillment) and to its store offer;
  // V-Bucks packs are matched on their size. The store gives the price for the country. Cached for a day.
  async function storePrices(s, groups, country) {
    const cacheFile = path.join(dir(), 'store-offers.json');
    let map = null;
    try { const c = JSON.parse(await fsp.readFile(cacheFile, 'utf8')); if (Date.now() - c.at < 24 * HOUR) map = c; } catch { /* none yet */ }
    if (!map) {
      const cat = await request('GET', `${FORTNITE}/fortnite/api/storefront/v2/catalog`, { headers: { Authorization: 'bearer ' + s.token, ua }, timeout: 40000 });
      const byF = {}, packs = {};
      for (const sf of cat.storefronts || []) for (const en of sf.catalogEntries || []) {
        const store = (en.appStoreId || [])[1]; if (!store) continue;
        if (!(en.prices || []).some(p => p.currencyType === 'RealMoney')) continue;
        for (const r of en.requirements || []) if (r.requirementType === 'DenyOnFulfillment' && r.requiredId) byF[r.requiredId.toUpperCase()] = store;
        if (sf.name === 'CurrencyStorefront') { const q = (en.metaInfo || []).find(m => /^MtxQuantity$/i.test(m.key || m.Key)); const n = Number(q?.value ?? q?.Value); if (n && !packs[n]) packs[n] = store; }
      }
      map = { at: Date.now(), byF, packs };
      await fsp.writeFile(cacheFile, JSON.stringify(map)).catch(() => {});
    }
    const want = new Map();
    for (const g of groups) {
      const store = g.fid && map.byF[g.fid.toUpperCase()] || (!g.ids.length && g.vb ? map.packs[g.vb] : null);
      if (store) want.set(g.fid && map.byF[g.fid.toUpperCase()] ? g.fid : 'vb' + g.vb, store);
    }
    const ids = [...new Set(want.values())], offers = {};
    for (let i = 0; i < ids.length; i += 40) {
      const q = ids.slice(i, i + 40).map(id => 'id=' + id).join('&');
      Object.assign(offers, await request('GET', `${STORE_OFFERS}?${q}&country=${encodeURIComponent(country)}&locale=en-US&returnItemDetails=false`, { headers: { Authorization: 'bearer ' + s.token, ua } }));
    }
    const out = {};
    for (const [key, store] of want) {
      const o = offers[store]; if (!o || typeof o.currentPrice !== 'number') continue;
      const img = (o.keyImages || []).find(k => k.type === 'Thumbnail' || k.type === 'OfferImageTall')?.url || null;
      out[key] = { title: o.title || null, price: o.currentPrice / 100, currency: o.currencyCode || 'USD', img };
    }
    return out;
  }
  async function forget(revoke = true) {
    const a = readAuth();
    if (revoke && a) { try { const s = await ensureSession().catch(() => null); if (s) await request('DELETE', `${ACCOUNT}/account/api/public/account/${a.accountId}/deviceAuth/${a.deviceId}`, { headers: { Authorization: 'bearer ' + s.token, ua } }); } catch (e) { log('revoke', e.code || e.message); } }
    session = null;
    await fsp.rm(dir(), { recursive: true, force: true }).catch(() => {});
    set('epic', null);
    push();
    return state();
  }

  function state() { return { connected: connected(), account: get('epic', null), login: publicLogin(), syncing: !!syncing, encrypted: canEncrypt(), syncError: get('epicSyncError', null) }; }
  function push(extra) { send('epic:state', { ...state(), ...(extra || {}) }); }
  // The sign-in is checked when each sync is due, not once at launch: a sign-in that could not be read in the first
  // moments (or one made later) still gets synced. Due: 30 s after launch, then whenever the last good sync is 6 hours
  // old (checked every 20 minutes, so a PC that slept through the timer catches up), plus after waking.
  function schedule() {
    const due = (reason) => { if (!connected() || syncing) return; const last = Date.parse(get('epic', null)?.lastSync || 0) || 0; if (reason === 'launch' || reason === 'resume' || Date.now() - last > 6 * HOUR) sync(reason).catch((e) => log('sync', e.code || e.message)); };
    setTimeout(() => due('launch'), 30 * 1000);
    setInterval(() => due('timer'), 20 * 60 * 1000);
    try { require('electron').powerMonitor.on('resume', () => setTimeout(() => due('resume'), 20 * 1000)); } catch { /* tests */ }
  }
  // A locker saved by an older Polaris (before sidekicks, Festival items, cars and LEGO counted) is rebuilt once from the
  // profile saved at the last sync, so the shop's "Owned" is right without waiting for the next sync.
  async function locker() {
    let l; try { l = JSON.parse(await fsp.readFile(lockerFile(), 'utf8')); } catch { return null; }
    if ((l.v || 1) < LOCKER_V) {
      try {
        const athena = JSON.parse(await fsp.readFile(path.join(dir(), 'profile-athena.json'), 'utf8'));
        const summary = derive({ athena }, null);
        l = { v: LOCKER_V, at: l.at, ids: summary.locker, meta: summary.lockerMeta, styles: summary.styles };
        await fsp.writeFile(lockerFile(), JSON.stringify(l));
      } catch (e) { log('locker upgrade', e.code || e.message); }
    }
    return l;
  }
  async function readJson(name) { try { return JSON.parse(await fsp.readFile(path.join(dir(), name), 'utf8')); } catch { return null; } }

  // ---- Wrapped: Epic's stats for every year at once (wrapped-lib.reads: 32 reads), kept for an hour, so switching years
  // is instant and the year in progress stays current.
  let statsReading = null;
  async function wrappedStats(fresh) {
    const cached = await readJson('wrapped-stats.json');
    if (cached && !fresh && Date.now() - cached.at < HOUR) return cached;
    if (statsReading) return statsReading;
    statsReading = (async () => {
      const s = await ensureSession();
      const list = wrapped.reads(), stats = {};
      let failed = 0;
      for (let i = 0; i < list.length; i += 4) {
        await Promise.all(list.slice(i, i + 4).map(async (r) => {
          try { stats[r.key] = await request('GET', `${STATS}/${s.accountId}?startTime=${r.from}&endTime=${r.to}`, { headers: { Authorization: 'bearer ' + s.token, ua } }); }
          catch (e) { log('stats', r.key, e.code || e.message); if (e.status === 403 || e.status === 401) throw e; stats[r.key] = null; failed++; }
        }));
      }
      const out = { at: Date.now(), displayName: s.displayName, stats, failed };
      await fsp.writeFile(path.join(dir(), 'wrapped-stats.json'), JSON.stringify(out)).catch(() => {});
      return out;
    })().finally(() => { statsReading = null; });
    return statsReading;
  }
  // what each playlist codename is (fortnite-api.com's playlist list), so modes get their real names; kept for a day
  async function gameTypes() {
    const c = await readJson('playlists.json');
    if (c && Date.now() - c.at < 24 * HOUR) return c.types;
    try {
      const r = await request('GET', 'https://fortnite-api.com/v1/playlists', { headers: { ua }, timeout: 20000 });
      const types = {}; for (const x of r?.data || []) types[String(x.id || '').toLowerCase().replace(/^playlist_/, '')] = x.gameType || '';
      await fsp.writeFile(path.join(dir(), 'playlists.json'), JSON.stringify({ at: Date.now(), types })).catch(() => {});
      return types;
    } catch (e) { log('playlists', e.code || e.message); return c?.types || null; }
  }
  async function wrappedYear(year, { fresh = false } = {}) {
    year = Number(year); if (!Number.isInteger(year) || year < wrapped.FIRST_YEAR || year > new Date().getUTCFullYear()) throw new EpicError('BAD_YEAR', 'No Wrapped for that year');
    const st = await wrappedStats(fresh);
    const profiles = {};
    if (fresh) await sync('wrapped').catch((e) => log('wrapped sync', e.code || e.message));
    for (const id of ['athena', 'common_core']) { try { profiles[id] = JSON.parse(await fsp.readFile(path.join(dir(), `profile-${id}.json`), 'utf8')); } catch { /* not synced yet */ } }
    if (!profiles.athena) { await sync('wrapped'); return wrappedYear(year); }
    const w = wrapped.wrap(year, st.stats, profiles);
    w.modes = wrapped.groupModes(w.playlists, await gameTypes());
    return { ...w, built: st.at, live: wrapped.yearStart(year + 1) > st.at, displayName: st.displayName, failed: st.failed };
  }

  // a one-time code (valid for minutes) that lets Polaris's server confirm this account with Epic, for Ask
  async function exchangeCode() {
    const s = await ensureSession();
    const ex = await request('GET', `${ACCOUNT}/account/api/oauth/exchange`, { headers: { Authorization: 'bearer ' + s.token, ua: app.getVersion() } });
    if (!ex?.code) throw new EpicError('NO_EXCHANGE_CODE', 'Epic did not give a code');
    return ex.code;
  }

  // Display names for Epic account IDs (Match Review: who you fought), 100 at a time, kept for the session
  const nameCache = new Map();
  async function displayNames(ids) {
    const want = [...new Set(ids)].filter((id) => /^[0-9a-f]{32}$/.test(id) && !nameCache.has(id));
    if (want.length && connected()) {
      const s = await ensureSession();
      for (let i = 0; i < want.length; i += 100) {
        const q = want.slice(i, i + 100).map((id) => 'accountId=' + id).join('&');
        try {
          const r = await request('GET', `${ACCOUNT}/account/api/public/account?${q}`, { headers: { Authorization: 'bearer ' + s.token, ua: app.getVersion() } });
          for (const a of r || []) nameCache.set(a.id, a.displayName || Object.values(a.externalAuths || {})[0]?.externalDisplayName || null);
        } catch { /* names are a nicety: carry on without */ }
      }
    }
    return Object.fromEntries(ids.filter((id) => nameCache.get(id)).map((id) => [id, nameCache.get(id)]));
  }
  return { state, startLogin, cancelLogin, sync, forget, schedule, locker, exchangeCode, displayNames, quests: () => readJson('quests.json'), career: () => readJson('career.json'), value: () => readJson('value.json'), connected, queryProfile, wrapped: wrappedYear };
};
module.exports.EpicError = EpicError;
