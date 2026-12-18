// The browser stand-in for the desktop app's bridge (window.fc), so the app's own pages run on the website.
// Live data comes straight from fortnite-api.com; the map, sprites, Infinite and patch data are the copy bundled with the release.
// Epic sign-in goes through Polaris's server (api.polaris.fm), which reads the profile once and keeps nothing; the locker,
// quests and seasons are worked out here with the app's own code and kept in this browser's storage only.
// Anything that needs the PC (your game, files, notifications) answers "not here" and the page says so.
(function () {
  // the site only works over https (sign-in, Ask): send plain http there
  if (location.protocol === 'http:' && location.hostname === 'fortnite.polaris.fm') { location.replace('https://' + location.host + location.pathname + location.search + location.hash); return; }
  window.__web = true;
  const API = 'https://fortnite-api.com';
  const nope = () => Promise.reject(new Error('Only in the Windows app'));
  const noop = () => () => {};
  const mem = new Map();
  const json = (url, fresh = false) => fetch(url, fresh ? { cache: 'no-store' } : undefined).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const key = (k) => 'polaris:' + k;
  const AI = window.__polarisApi || 'https://api.polaris.fm';
  const ls = {
    get: (k, d = null) => { try { const v = localStorage.getItem(key(k)); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); return true; } catch { return false; } },
    del: (k) => { try { localStorage.removeItem(key(k)); } catch { /* private mode */ } },
  };
  const installId = () => {
    let id = ls.get('installId'); // stored as JSON by older builds too
    if (typeof id !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(id)) { id = crypto.randomUUID(); ls.set('installId', id); }
    return id;
  };
  const post = (p, body) => fetch(AI + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ install: installId(), ...body }) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---- Epic sign-in (see server/src/weblogin.ts)
  const EPIC_KEYS = ['epic', 'epic-locker', 'epic-quests', 'epic-career', 'epic-wrapped', 'aiPass'];
  const listeners = new Set(), stepListeners = new Set();
  let login = null;
  const publicLogin = () => (login ? { code: login.code, url: login.url, expiresAt: login.expires, state: login.state } : null);
  const epicState = () => { const a = ls.get('epic'); return { connected: !!a, account: a, login: publicLogin(), syncing: login?.state === 'linking', web: true }; };
  const push = (extra) => { const s = { ...epicState(), ...(extra || {}) }; for (const cb of listeners) { try { cb(s); } catch { /* a page went away */ } } };
  let deriveLib = null;
  const loadDerive = () => deriveLib || (deriveLib = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'app/epic-derive.js?v=' + encodeURIComponent(window.__webVersion || '');
    s.onload = () => res(window.__polarisDerive); s.onerror = () => { deriveLib = null; rej(new Error('NETWORK')); };
    document.head.append(s);
  }));
  const profileOf = (q) => (q && Array.isArray(q.profileChanges) ? (q.profileChanges.find((c) => c.profile) || {}).profile : null) || null;

  function save(j, s) {
    const now = Date.now();
    const pub = { accountId: j.account.accountId, displayName: j.account.displayName, since: (ls.get('epic') || {}).since || new Date().toISOString(), lastSync: new Date().toISOString(), reason: 'web',
      level: s.level, seasonLevel: s.seasonLevel, vbucks: s.vbucks, lockerCount: s.locker.length, lifetimeWins: s.lifetimeWins, bookLevel: s.bookLevel, season: s.season, crewUntil: s.crew,
      questsActive: s.questInfo.quests.filter((q) => q.state === 'Active').length, sprites: s.sprites };
    const ok = ls.set('epic-locker', { at: now, ids: s.locker, meta: s.lockerMeta, styles: s.styles })
      && ls.set('epic-quests', { at: now, ...s.questInfo }) && ls.set('epic-career', { at: now, seasons: s.career, passes: s.passes, presents: s.presents });
    if (!ok) { for (const k of EPIC_KEYS) ls.del(k); throw new Error('STORAGE_FULL'); }
    if (j.ask && j.ask.ok) ls.set('aiPass', { pass: j.ask.pass, expires: j.ask.expires, install: installId() });
    else ls.set('aiPass', { why: (j.ask && j.ask.why) || 'unknown' });
    ls.set('epic', pub);
  }

  async function pollLoop(l) {
    try {
      while (!l.cancelled && Date.now() < l.expires) {
        await sleep(l.interval * 1000);
        if (l.cancelled) return;
        let r;
        try { r = await post('/v1/web/poll', { device: l.device, windows: l.reads.map((w) => [w.from, w.to]) }); } catch { continue; } // a network blip: try again
        if (r.status === 202) continue;
        if (r.status === 429) { l.interval += 5; continue; }
        if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error === 'expired' ? 'EPIC_LOGIN_TIMEOUT' : e.error === 'epic_client_disabled' ? 'EPIC_CLIENT_DISABLED' : 'EPIC_DOWN'); }
        l.state = 'linking'; push();
        const j = await r.json();
        const [lib, dataset] = await Promise.all([loadDerive(), json('data/sprites/sprites.json').catch(() => null)]);
        const summary = lib.derive({ athena: profileOf(j.athena) || { items: {}, stats: { attributes: {} } }, common_core: profileOf(j.common_core) || undefined }, dataset);
        save(j, summary);
        // Wrapped: every year from the stats windows asked for above, counted by the app's own code (wrapped-lib)
        try {
          const W = window.__polarisWrapped, list = Array.isArray(j.stats) ? j.stats : [], profiles = { athena: profileOf(j.athena), common_core: profileOf(j.common_core) };
          const stats = {}; l.reads.forEach((r, i) => { stats[r.key] = list[i] || null; });
          const failed = l.reads.filter((r) => !stats[r.key]).length, years = {};
          const types = await json(API + '/v1/playlists').then((r) => { const t = {}; for (const x of r.data || []) t[String(x.id || '').toLowerCase().replace(/^playlist_/, '')] = x.gameType || ''; return t; }).catch(() => null);
          for (const y of W.years()) { const w = W.wrap(y, stats, profiles); w.modes = W.groupModes(w.playlists, types); w.playlists = w.playlists.slice(0, 20); years[y] = { ...w, displayName: j.account.displayName, failed }; }
          if (!ls.set('epic-wrapped', { at: Date.now(), years })) ls.del('epic-wrapped');
        } catch (e) { console.warn('wrapped', e); }
        login = null; push();
        return;
      }
      if (!l.cancelled) throw new Error('EPIC_LOGIN_TIMEOUT');
    } catch (e) { if (login === l) login = null; push({ loginError: e.message || 'EPIC_DOWN' }); }
  }
  async function startLogin() {
    if (login && Date.now() < login.expires) return publicLogin();
    let r;
    try { r = await post('/v1/web/login', {}); } catch { throw new Error('NETWORK'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 429 ? 'SLOW_DOWN' : j.error === 'epic_client_disabled' ? 'EPIC_CLIENT_DISABLED' : 'EPIC_DOWN');
    const lib = await loadDerive().catch(() => null);
    const reads = lib && window.__polarisWrapped ? window.__polarisWrapped.reads() : [];
    login = { reads, code: j.code, url: j.url, device: j.device, interval: j.interval || 5, expires: Date.parse(j.expiresAt) || Date.now() + 6e5, state: 'waiting', cancelled: false };
    pollLoop(login); push();
    return publicLogin();
  }

  window.fc = {
    version: () => Promise.resolve(window.__webVersion || ''),
    api: {
      get: async (p, opts) => {
        if (opts && opts.auth) return { ok: false, error: 'Player stats are in the Windows app', status: 0 };
        // the site skips gameplay tags (only the locker showcase uses them), which halves the cosmetics download
        const path = String(p).replace('responseFlags=6', 'responseFlags=4');
        try {
          // kept in memory for its ttl (the shop: minutes, so an open tab sees the new day's shop); fresh asks again now
          const have = mem.get(path), old = have && opts?.ttl && Date.now() - have.at > opts.ttl;
          if (!have || old || opts?.fresh) mem.set(path, { at: Date.now(), p: json(API + path, !!opts?.fresh).catch(e => { mem.delete(path); throw e; }) });
          return { ok: true, data: await mem.get(path).p };
        } catch (e) { return { ok: false, error: e.message, status: 0 }; }
      },
      clearCache: () => { mem.clear(); return Promise.resolve(); },
    },
    store: {
      get: (k, d) => { if (k === 'welcomed') return Promise.resolve(true); try { const v = localStorage.getItem(key(k)); return Promise.resolve(v == null ? d : JSON.parse(v)); } catch { return Promise.resolve(d); } },
      set: (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch { /* private mode */ } return Promise.resolve(true); },
    },
    winterfest: { list: () => json('data/winterfest/list.json') },
    mapMarkers: () => json('data/map/markers.json'),
    mapLayers: () => Promise.resolve([]),
    openMapLayers: nope,
    spritesData: () => json('data/sprites/sprites.json').then(j => (j.mined = false, j)),
    infiniteData: () => json('data/infinite/infinite.json').then(j => (j.mined = false, j)),
    updatesData: () => json('data/updates/updates.json').then(j => (j.mined = false, j)),
    datamine: { status: () => Promise.resolve({ game: null, exporter: false, installed: null, bundledBuild: '', mined: null, kinds: {}, auto: false, last: null, running: null, log: [] }), start: nope, cancel: nope, setAuto: nope, browseGame: nope, onProgress: noop, onLog: noop },
    epic: {
      state: () => Promise.resolve(epicState()),
      onState: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
      login: startLogin,
      cancelLogin: () => { if (login) { login.cancelled = true; login = null; } push(); return Promise.resolve(epicState()); },
      // the website keeps no sign-in, so refreshing is signing in again (web.js shows the sign-in window)
      sync: () => (window.__webSignIn ? window.__webSignIn() : nope()),
      forget: () => { for (const k of EPIC_KEYS) ls.del(k); push(); return Promise.resolve(epicState()); },
      locker: () => Promise.resolve(ls.get('epic-locker')),
      quests: () => Promise.resolve(ls.get('epic-quests')),
      career: () => Promise.resolve(ls.get('epic-career')),
      // read at sign-in; the website keeps no Epic session, so a newer read means signing in again
      wrapped: (year) => { const w = ls.get('epic-wrapped'); const r = w && w.years && w.years[year]; return r ? Promise.resolve(r) : Promise.reject(new Error('EPIC_WEB_RESIGN')); },
      questNames: () => json('data/quests/names.json').then((j) => j.quests).catch(() => null),
      value: () => Promise.resolve(null), // locker value needs Epic's store prices, which only the app reads
    },
    players: async (range, opts) => {
      const k = 'polaris-players-' + (range || '24h');
      if (opts?.cached) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
      try { const j = await (await fetch(AI + '/v1/players?v=2&range=' + encodeURIComponent(range || '24h'))).json(); if (j?.count || j?.now) try { localStorage.setItem(k, JSON.stringify(j)); } catch { /* full */ } return j; } catch { return { error: 'offline' }; }
    },
    playersIsland: async (code) => { try { const r = await fetch(AI + '/v1/players/island?code=' + encodeURIComponent(String(code || ''))); return await r.json(); } catch { return { error: 'offline' }; } },
    // giveaways: the website shows the current one; entering needs the app (and its Epic sign-in)
    giveaway: {
      get: async () => { try { const r = await fetch(AI + '/v1/giveaway'); const j = await r.json(); return { giveaway: j.giveaway || null, mine: null }; } catch { return { error: 'offline', giveaway: null, mine: null }; } },
      enter: async () => ({ error: 'app_only' }), leave: async () => ({ error: 'app_only' }),
    },
    // anonymous feedback (server feedback.ts), sent from the website's own address
    feedback: {
      send: async (req) => {
        try {
          const r = await fetch(AI + '/v1/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: String(req?.kind || 'other'), text: String(req?.text || '').slice(0, 2100), version: window.__webVersion || '', src: 'web', website: String(req?.website || '') }) });
          const j = await r.json().catch(() => ({}));
          return r.ok ? { ok: true } : { error: j.error || 'HTTP ' + r.status };
        } catch { return { error: 'offline' }; }
      },
    },
    release: { history: () => json('data/release/all.json').then((r) => r.releases), latest: () => json('data/release/latest.json'), state: () => Promise.resolve(null), onState: noop, check: nope, download: nope, install: nope, update: nope, setAutoDownload: nope },
    game: { running: () => Promise.resolve(false), play: nope },
    // the assistant: same server as the app; the install ID is a random one kept in this browser
    // the assistant: the pass comes with the Epic sign-in above
    ai: {
      status: () => fetch(AI + '/v1/status').then((r) => r.json()).catch(() => ({ ok: false })),
      onStep: (cb) => { stepListeners.add(cb); return () => stepListeners.delete(cb); },
      ask: async (req) => {
        if (!ls.get('epic')) return { status: 0, error: 'epic_sign_in' };
        const p = ls.get('aiPass') || {};
        if (!p.pass) return p.why ? { status: 403, error: 'not_eligible', why: p.why } : { status: 0, error: 'epic_sign_in' };
        if (Date.parse(p.expires) < Date.now() || p.install !== installId()) { ls.del('aiPass'); return { status: 401, error: 'epic_sign_in', again: true }; }
        try {
          const r = await post('/v1/ask', { pass: p.pass, page: req.page, messages: req.messages, stream: true });
          if (r.status === 401) { ls.del('aiPass'); return { status: 401, error: 'epic_sign_in', again: true }; }
          if (!/ndjson/.test(r.headers.get('content-type') || '')) return { status: r.status, ...(await r.json().catch(() => ({}))) };
          // progress lines while it works, then the answer
          const reader = r.body.getReader(), dec = new TextDecoder();
          let buf = '', final = null;
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
              const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
              if (!l) continue;
              let o; try { o = JSON.parse(l); } catch { continue; }
              if (o.done) final = o; else for (const cb of stepListeners) { try { cb(o); } catch { /* panel closed */ } }
            }
          }
          if (!final) return { status: 0, error: 'offline' };
          const { done, status, ...rest } = final;
          return { status, ...rest };
        } catch { return { status: 0, error: 'offline' }; }
      },
    },
    share: {
      render: nope, ready: noop, onPayload: noop, save: nope, saveAll: nope, copy: nope, reveal: nope,
      // share links: the pass from the Epic sign-in; the delete key is kept in this browser
      link: async (req) => {
        const p = ls.get('aiPass') || {};
        if (!ls.get('epic') || !p.pass || Date.parse(p.expires) < Date.now() || p.install !== installId()) return { error: p.why ? 'not_eligible' : 'epic_sign_in', why: p.why };
        try {
          const kind = req?.kind === 'sprites' ? 'sprites' : 'locker';
          const r = await post('/v1/share', { pass: p.pass, kind, data: req?.data, image: req?.image });
          const j = await r.json().catch(() => ({}));
          if (r.status === 401) { ls.del('aiPass'); return { error: 'epic_sign_in' }; }
          if (!j.id) return { error: j.error || 'offline' };
          ls.set('shareLinks', [{ id: j.id, url: j.url, del: j.del, kind, at: new Date().toISOString(), total: (kind === 'sprites' ? req?.data?.owned?.length : req?.data?.summary?.total) || 0 }, ...(ls.get('shareLinks') || [])].slice(0, 50));
          return { id: j.id, url: j.url };
        } catch { return { error: 'offline' }; }
      },
      links: async () => (ls.get('shareLinks') || []).map(({ del, ...l }) => l),
      unlink: async (id) => {
        const all = ls.get('shareLinks') || [], l = all.find((x) => x.id === id); if (!l) return { ok: true };
        try { const r = await post('/v1/share/delete', { id: l.id, del: l.del }); if (!r.ok && r.status !== 403) return { error: 'offline' }; } catch { return { error: 'offline' }; }
        ls.set('shareLinks', all.filter((x) => x.id !== id)); return { ok: true };
      },
      get: (id) => fetch(AI + '/v1/share/' + encodeURIComponent(id)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    },
    open: (url) => { try { const u = new URL(url); if (u.protocol === 'https:') window.open(u.href, '_blank', 'noopener'); } catch { /* ignore */ } return Promise.resolve(true); },
    onNav: noop, onRotation: noop, onDataChanged: noop,
    checkWishlist: () => Promise.resolve(), notify: () => Promise.resolve(), refreshStatus: () => Promise.resolve({}), refreshNow: nope,
    openUserData: nope, deleteUserData: nope, quit: nope,
  };
})();
