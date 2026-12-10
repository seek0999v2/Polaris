const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fc', {
  store: {
    get: (k, d) => ipcRenderer.invoke('store:get', k, d),
    set: (k, v) => ipcRenderer.invoke('store:set', k, v),
  },
  api: {
    get: (p, opts) => ipcRenderer.invoke('api:get', p, opts),
    clearCache: () => ipcRenderer.invoke('api:clearCache'),
  },
  open: (url) => ipcRenderer.invoke('open', url),
  notify: (title, body) => ipcRenderer.invoke('notify', title, body),
  checkWishlist: () => ipcRenderer.invoke('wishlist:check'),
  refreshNow: () => ipcRenderer.invoke('refresh:now'),
  refreshStatus: () => ipcRenderer.invoke('refresh:status'),
  onDataChanged: (cb) => ipcRenderer.on('data:changed', (_e, kinds) => cb(kinds)),
  version: () => ipcRenderer.invoke('app:version'),
  mapLayers: () => ipcRenderer.invoke('map:layers'),
  mapMarkers: () => ipcRenderer.invoke('map:markers'),
  spritesData: () => ipcRenderer.invoke('sprites:data'),
  infiniteData: () => ipcRenderer.invoke('infinite:data'),
  updatesData: () => ipcRenderer.invoke('updates:data'),
  openUserData: () => ipcRenderer.invoke('app:openUserData'),
  deleteUserData: () => ipcRenderer.invoke('app:deleteUserData'),
  openMapLayers: () => ipcRenderer.invoke('map:openLayers'),
  quit: () => ipcRenderer.invoke('app:quit'),
  release: {
    check: () => ipcRenderer.invoke('release:check'),
    latest: () => ipcRenderer.invoke('release:latest'),
    onLatest: (cb) => ipcRenderer.on('release:latest', (_e, r) => cb(r)),
  },
  datamine: {
    status: () => ipcRenderer.invoke('datamine:status'),
    start: (opts) => ipcRenderer.invoke('datamine:start', opts),
    cancel: () => ipcRenderer.invoke('datamine:cancel'),
    setAuto: (on) => ipcRenderer.invoke('datamine:setAuto', on),
    setGame: (dir) => ipcRenderer.invoke('datamine:setGame', dir),
    browseGame: () => ipcRenderer.invoke('datamine:browseGame'),
    openFolder: () => ipcRenderer.invoke('datamine:openFolder'),
    onProgress: (cb) => ipcRenderer.on('datamine:progress', (_e, p) => cb(p)),
    onLog: (cb) => ipcRenderer.on('datamine:log', (_e, l) => cb(l)),
  },
  onNav: (cb) => ipcRenderer.on('nav', (_e, page) => cb(page)),
  onRotation: (cb) => ipcRenderer.on('rotation', () => cb()),
});

// setup window only (install / update / remove)
contextBridge.exposeInMainWorld('setup', {
  info: () => ipcRenderer.invoke('setup:info'),
  browse: (current) => ipcRenderer.invoke('setup:browse', current),
  install: (opts) => ipcRenderer.invoke('setup:install', opts),
  uninstall: (opts) => ipcRenderer.invoke('setup:uninstall', opts),
  launch: (dir) => ipcRenderer.invoke('setup:launch', dir),
  close: () => ipcRenderer.invoke('setup:close'),
  minimize: () => ipcRenderer.invoke('setup:minimize'),
  license: () => ipcRenderer.invoke('setup:license'),
  browseGame: () => ipcRenderer.invoke('setup:browseGame'),
  openDir: (dir) => ipcRenderer.invoke('setup:openDir', dir),
  onProgress: (cb) => ipcRenderer.on('setup:progress', (_e, p) => cb(p)),
});
