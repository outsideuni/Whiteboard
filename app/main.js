// Main process: window, files, clipboard. Everything stays on this computer.
const { app, BrowserWindow, ipcMain, protocol, dialog, shell, clipboard, nativeImage, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

if (process.env.WB_USERDATA) app.setPath('userData', process.env.WB_USERDATA);

const GERMAN = (process.env.WB_LANG || require('./package.json').language) === 'de';
const tr = (en, de) => GERMAN ? de : en;

// Boards are kept next to the program folder, so replacing the app never touches them.
const ROOT = app.isPackaged ? path.resolve(path.dirname(process.execPath), '..') : path.resolve(__dirname, '..');
const BOARDS = process.env.WB_BOARDS || path.join(ROOT, 'Boards');
const EXPORTS = path.join(ROOT, tr('Exports', 'Exporte'));

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon'
};
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico'];
const MAX_REMOTE = 60 * 1024 * 1024;

// Do not freeze covered windows: the board could stay stuck after switching back.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let win = null;

protocol.registerSchemesAsPrivileged([
  { scheme: 'wb', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

const boardDir = id => {
  if (!/^[a-z0-9-]{1,64}$/i.test(String(id))) throw new Error('Invalid board ID');
  return path.join(BOARDS, id);
};

function readBoard(id) {
  const dir = boardDir(id);
  for (const f of ['board.json', 'board.bak.json']) {
    try {
      const b = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (b && Array.isArray(b.els)) return { ...b, id };
    } catch { /* try the next file */ }
  }
  return null;
}

// Write a complete second file first, then swap: a crash never destroys a board.
function writeBoard(board) {
  const dir = boardDir(board.id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'board.json');
  const tmp = path.join(dir, 'board.tmp.json');
  fs.writeFileSync(tmp, JSON.stringify({ ...board, changed: Date.now() }));
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dir, 'board.bak.json'));
  try { fs.renameSync(tmp, file); } catch { fs.copyFileSync(tmp, file); }
}

function listBoards() {
  fs.mkdirSync(BOARDS, { recursive: true });
  return fs.readdirSync(BOARDS, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^[a-z0-9-]{1,64}$/i.test(d.name))
    .map(d => readBoard(d.name)).filter(Boolean)
    .map(b => ({ id: b.id, name: b.name, changed: b.changed || 0, count: b.els.length }))
    .sort((a, b) => b.changed - a.changed);
}

ipcMain.handle('boards:list', () => listBoards());
ipcMain.handle('boards:read', (_e, id) => readBoard(id));
ipcMain.handle('boards:write', (_e, b) => { writeBoard(b); });
ipcMain.on('boards:write-sync', (e, b) => {
  try { writeBoard(b); e.returnValue = true; } catch { e.returnValue = false; }
});
ipcMain.handle('boards:trash', async (_e, id, name) => {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: [tr('Move to Recycle Bin', 'In den Papierkorb'), tr('Cancel', 'Abbrechen')], defaultId: 1, cancelId: 1, noLink: true,
    title: tr('Delete board', 'Board löschen'), message: tr(`Delete “${name}”?`, `„${name}“ löschen?`),
    detail: tr('The board and its pictures go to the Windows Recycle Bin.', 'Das Board und seine Bilder kommen in den Windows-Papierkorb.')
  });
  if (response !== 0) return false;
  await shell.trashItem(boardDir(id));
  return true;
});

ipcMain.handle('image:save', async (_e, id, ext, bytes) => {
  ext = String(ext).toLowerCase();
  if (!IMAGE_EXT.includes(ext)) throw new Error('Picture format not supported');
  const dir = boardDir(id);
  await fs.promises.mkdir(dir, { recursive: true });
  const name = crypto.randomUUID() + '.' + ext;
  await fs.promises.writeFile(path.join(dir, name), Buffer.from(bytes));
  return name;
});

// Picture dragged from the browser that arrives only as an address.
ipcMain.handle('image:fetch', async (_e, url) => {
  if (!/^https?:\/\//i.test(url)) return null;
  const r = await net.fetch(url, { signal: AbortSignal.timeout(20000), credentials: 'omit' });
  const type = (r.headers.get('content-type') || '').split(';')[0].trim();
  if (!r.ok || !type.startsWith('image/')) return null;
  if (Number(r.headers.get('content-length') || 0) > MAX_REMOTE) return null;
  const buf = await r.arrayBuffer();
  return buf.byteLength > MAX_REMOTE ? null : { type, bytes: new Uint8Array(buf) };
});

ipcMain.handle('export:save', async (_e, name, bytes) => {
  fs.mkdirSync(EXPORTS, { recursive: true });
  const safe = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Whiteboard';
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: tr('Save board as picture', 'Board als Bild speichern'), defaultPath: path.join(EXPORTS, safe + '.png'),
    filters: [{ name: tr('PNG picture', 'PNG-Bild'), extensions: ['png'] }]
  });
  if (canceled || !filePath) return null;
  await fs.promises.writeFile(filePath, Buffer.from(bytes));
  return filePath;
});
ipcMain.handle('export:copy-image', (_e, bytes) => {
  const img = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (img.isEmpty()) return false;
  clipboard.writeImage(img);
  return true;
});
ipcMain.handle('export:copy-text', (_e, t) => { clipboard.writeText(String(t)); });

const takeKeys = () => { if (win && !win.webContents.isFocused()) win.webContents.focus(); };
ipcMain.on('focus', () => { if (win) { win.focus(); takeKeys(); } });

ipcMain.on('theme', (_e, dark) => {
  if (!win) return;
  win.setBackgroundColor(dark ? '#1b1f24' : '#eceff1');
  win.setTitleBarOverlay(overlay(dark));
});
const overlay = dark => ({ color: dark ? '#23282e' : '#ffffff', symbolColor: dark ? '#dfe4e8' : '#1d2429', height: 43 });

function serve(request) {
  const u = new URL(request.url);
  const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean);
  let file;
  if (parts[0] === 'boards' && parts.length === 3 && /^[a-z0-9-]+\.[a-z]+$/i.test(parts[2])) {
    const ext = parts[2].split('.').pop().toLowerCase();
    if (IMAGE_EXT.includes(ext)) file = path.join(boardDir(parts[1]), parts[2]);
  } else if (parts.length === 1 && /^[a-z]+\.(html|js|css)$/.test(parts[0])) {
    file = path.join(__dirname, 'ui', parts[0]);
  }
  if (!file) return new Response('Not found', { status: 404 });
  return fs.promises.readFile(file).then(
    data => new Response(data, { headers: { 'content-type': TYPES[file.split('.').pop().toLowerCase()] } }),
    () => new Response('Not found', { status: 404 })
  );
}

const stateFile = () => path.join(app.getPath('userData'), 'fenster.json');
function createWindow() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { /* first start */ }
  win = new BrowserWindow({
    width: s.width || 1360, height: s.height || 860, minWidth: 760, minHeight: 520,
    title: 'Whiteboard', icon: path.join(__dirname, 'icon.ico'), show: false,
    backgroundColor: '#eceff1', titleBarStyle: 'hidden', titleBarOverlay: overlay(false),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false, additionalArguments: ['--wb-lang=' + tr('en', 'de')] }
  });
  if (s.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('close', () => {
    try { fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch { /* not important */ }
  });
  win.on('closed', () => { win = null; });
  // After switching back, the keyboard has to reach the board, not just the window frame.
  win.on('focus', takeKeys); win.on('restore', takeKeys);
  // If the interface crashes, reload it instead of showing a dead window. Boards are saved all the time.
  let crashes = 0;
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && win && crashes++ < 5) win.loadURL('wb://app/index.html'); });
  win.loadURL('wb://app/index.html');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('Unimotions.Whiteboard');
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    require('electron').Menu.setApplicationMenu(null);
    protocol.handle('wb', serve);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
