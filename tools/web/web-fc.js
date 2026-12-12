// The browser stand-in for the desktop app's bridge (window.fc), so the app's own pages run on the website.
// Live data comes straight from fortnite-api.com; the map, sprites, Infinite and patch data are the copy bundled with the release.
// Anything that needs the PC (your game, your Epic account, files, notifications) answers "not here" and the page says so.
(function () {
  window.__web = true;
  const API = 'https://fortnite-api.com';
  const nope = () => Promise.reject(new Error('Only in the Windows app'));
  const noop = () => () => {};
  const mem = new Map();
  const json = (url) => fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const key = (k) => 'polaris:' + k;

  window.fc = {
    version: () => Promise.resolve(window.__webVersion || ''),
    api: {
      get: async (p, opts) => {
        if (opts && opts.auth) return { ok: false, error: 'Player stats are in the Windows app', status: 0 };
        // the site skips gameplay tags (only the locker showcase uses them), which halves the cosmetics download
        const path = String(p).replace('responseFlags=6', 'responseFlags=4');
        try {
          if (!mem.has(path)) mem.set(path, json(API + path).catch(e => { mem.delete(path); throw e; }));
          return { ok: true, data: await mem.get(path) };
        } catch (e) { return { ok: false, error: e.message, status: 0 }; }
      },
      clearCache: () => { mem.clear(); return Promise.resolve(); },
    },
    store: {
      get: (k, d) => { if (k === 'welcomed') return Promise.resolve(true); try { const v = localStorage.getItem(key(k)); return Promise.resolve(v == null ? d : JSON.parse(v)); } catch { return Promise.resolve(d); } },
      set: (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch { /* private mode */ } return Promise.resolve(true); },
    },
    mapMarkers: () => json('data/map/markers.json'),
    mapLayers: () => Promise.resolve([]),
    openMapLayers: nope,
    spritesData: () => json('data/sprites/sprites.json').then(j => (j.mined = false, j)),
    infiniteData: () => json('data/infinite/infinite.json').then(j => (j.mined = false, j)),
    updatesData: () => json('data/updates/updates.json').then(j => (j.mined = false, j)),
    datamine: { status: () => Promise.resolve({ game: null, exporter: false, installed: null, bundledBuild: '', mined: null, kinds: {}, auto: false, last: null, running: null, log: [] }), start: nope, cancel: nope, setAuto: nope, browseGame: nope, onProgress: noop, onLog: noop },
    epic: { state: () => Promise.resolve({ connected: false }), locker: () => Promise.resolve(null), onState: noop, sync: nope, login: nope, cancelLogin: nope, forget: nope, quests: nope, questNames: nope, career: nope, value: nope },
    release: { state: () => Promise.resolve(null), onState: noop, check: nope, download: nope, install: nope, update: nope, setAutoDownload: nope },
    game: { running: () => Promise.resolve(false), play: nope },
    // the assistant: same server as the app; the install ID is a random one kept in this browser
    ai: {
      status: () => Promise.resolve({ ok: false }), // Ask needs an Epic sign-in, which only the Windows app has
      ask: async (req) => {
        let install = localStorage.getItem(key('installId'));
        if (!install) { install = crypto.randomUUID(); try { localStorage.setItem(key('installId'), install); } catch { /* private mode */ } }
        try {
          const r = await fetch('https://api.polaris.fm/v1/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ install, page: req.page, messages: req.messages }) });
          return { status: r.status, ...(await r.json().catch(() => ({}))) };
        } catch { return { status: 0, error: 'offline' }; }
      },
    },
    share: { render: nope, ready: noop, onPayload: noop, save: nope, saveAll: nope, copy: nope, reveal: nope },
    open: (url) => { try { const u = new URL(url); if (u.protocol === 'https:') window.open(u.href, '_blank', 'noopener'); } catch { /* ignore */ } return Promise.resolve(true); },
    onNav: noop, onRotation: noop, onDataChanged: noop,
    checkWishlist: () => Promise.resolve(), notify: () => Promise.resolve(), refreshStatus: () => Promise.resolve({}), refreshNow: nope,
    openUserData: nope, deleteUserData: nope, quit: nope,
  };
})();
