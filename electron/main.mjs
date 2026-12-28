// The desktop app: starts the dashboard's own server inside the app and shows it in a window.
import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const BUNDLED = app.getAppPath();
// The installed app cannot write to its own folder, so data and settings go in the user's folder.
const HOME = process.env.TV_DASHBOARD_HOME ||= app.isPackaged ? app.getPath('userData') : BUNDLED;
const PORT = 41733; // Kept the same between starts, because saved cost assumptions belong to the address.
let win, url;

// First start: copy the settings and data the app was built with. Existing files are never replaced.
function seed() {
  for (const dir of ['config', 'data']) {
    const from = path.join(BUNDLED, dir), to = path.join(HOME, dir);
    if (from === to || !fs.existsSync(from)) continue;
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from)) if (f.endsWith('.json') && !fs.existsSync(path.join(to, f))) fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f)));
  }
}

async function serve() {
  const { createServer } = await import('../server.mjs');
  const listen = (port) => new Promise((ok, no) => {
    const s = createServer();
    s.once('error', no);
    s.listen(port, '127.0.0.1', () => ok(s.address().port));
  });
  const port = await listen(PORT).catch((e) => { if (e.code !== 'EADDRINUSE') throw e; return listen(0); });
  return `http://127.0.0.1:${port}/`;
}

function open() {
  win = new BrowserWindow({ width: 1280, height: 900, minWidth: 420, minHeight: 500, title: app.name, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  // Links go to the normal browser. The window itself only ever shows the dashboard.
  const outside = (u) => { if (/^https?:\/\//.test(u)) shell.openExternal(u); };
  win.webContents.setWindowOpenHandler(({ url: u }) => { outside(u); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(url)) { e.preventDefault(); outside(u); } });
  win.webContents.session.setPermissionRequestHandler((_, __, done) => done(false));
  win.on('closed', () => { win = null; });
  win.loadURL(url);
}

function menu() {
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [{ label: 'Show Settings and Data Folder', click: () => shell.openPath(HOME) }, { type: 'separator' }, { role: mac ? 'close' : 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(async () => {
    seed();
    url = await serve();
    menu();
    open();
    app.on('activate', () => { if (!win) open(); });
  }).catch((e) => { dialog.showErrorBox('The dashboard could not start', e.message); app.quit(); });
}
