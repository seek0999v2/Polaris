// The small "Updating Polaris" window: the mark, one line of what is happening and a bar, like Discord's updater.
// The running app shows it while the update downloads and the installer gets ready; the installer then opens its own
// copy in the same spot while it replaces the files, and Polaris reopens on its own.
const path = require('node:path');
const { BrowserWindow, ipcMain } = require('electron');

let ui = null, handlers = false;

function open(onAction) {
  close();
  if (!handlers) {
    handlers = true;
    ipcMain.handle('updater:ready', (e) => (ui && e.sender === ui.win.webContents ? ui.last : null));
    ipcMain.handle('updater:act', (e, a) => { if (ui && e.sender === ui.win.webContents && typeof a === 'string') ui.onAction?.(a); });
  }
  const win = new BrowserWindow({
    width: 320, height: 360, resizable: false, maximizable: false, fullscreenable: false, frame: false, show: false, center: true,
    backgroundColor: '#131827', title: 'Updating Polaris', icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  const u = { win, last: null, onAction, locked: false };
  u.shown = new Promise((res) => {
    win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.show(); win.focus(); } res(); });
    win.once('closed', res);
  });
  u.set = (s) => { u.last = s; if (!win.isDestroyed()) win.webContents.send('updater:state', s); };
  // while files are being replaced the window stays; otherwise closing it is the same as "Open Polaris" / "Close"
  win.on('close', (e) => { if (u.locked) e.preventDefault(); else if (ui === u) { ui = null; u.onAction?.('closed'); } });
  win.on('closed', () => { if (ui === u) ui = null; });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'updater.html'));
  ui = u;
  return u;
}

function close() {
  const u = ui; ui = null;
  if (u && !u.win.isDestroyed()) { u.locked = false; u.win.destroy(); }
}

module.exports = { open, close };
