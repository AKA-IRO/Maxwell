// Maxwell デスクトップ版（Electron）
// dist/ を独自スキーム app://maxwell/ で配信する。
// 起動ごとに同じ「場所」になるので、自動保存（ブラウザ内保存）が次回も読める。
const { app, BrowserWindow, Menu, dialog, shell, ipcMain, protocol, net } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DIST = path.join(__dirname, '..', 'dist');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const MIME = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json' };

// 引数で渡されたファイル（関連付けからの起動）
const OPENABLE = /\.(mxw|duo|psd|psb|svg|ai|pdf|png|jpe?g|jfif|webp|gif|bmp|ico|avif|tiff?)$/i;
const filesFromArgv = (argv) => argv.slice(1).filter(a => !a.startsWith('-') && OPENABLE.test(a) && fs.existsSync(a));
let win = null, rendererReady = false;
const pending = [];
function sendFile(f) {
  fs.readFile(f, (err, data) => {
    if (err) return;
    win.webContents.send('open-file', { name: path.basename(f), data });
  });
}
function openFiles(list) {
  for (const f of list) { if (rendererReady) sendFile(f); else pending.push(f); }
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
}
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', (_e, argv) => openFiles(filesFromArgv(argv)));
ipcMain.on('renderer-ready', () => { rendererReady = true; pending.splice(0).forEach(sendFile); });

app.whenReady().then(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    dialog.showErrorBox('Maxwell', 'dist フォルダがありません。先に「npm run build」を実行してください。');
    app.quit(); return;
  }
  protocol.handle('app', async (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/' || p === '') p = '/index.html';
    const f = path.normalize(path.join(DIST, p));
    if (!f.startsWith(DIST) || !fs.existsSync(f)) return new Response('Not found', { status: 404 });
    const r = await net.fetch(pathToFileURL(f).toString());
    const type = MIME[path.extname(f).toLowerCase()];
    if (!type) return r;
    return new Response(r.body, { status: 200, headers: { 'Content-Type': type } });
  });
  Menu.setApplicationMenu(null); // Ctrl+T / Ctrl+N / Ctrl+W などをアプリ側で使えるように
  win = new BrowserWindow({
    width: 1600, height: 1000, backgroundColor: '#1e1e1e', title: 'Maxwell', show: false,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // 未保存の変更があるときの確認
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['保存せずに閉じる', 'キャンセル'], defaultId: 1, cancelId: 1, title: 'Maxwell', message: '保存されていない変更があります。閉じますか？\n（閉じても、次回起動時に復元できます）' });
    if (r === 0) e.preventDefault();
  });
  // 外部リンクは既定のブラウザで
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });
  win.webContents.on('did-start-loading', () => { rendererReady = false; });
  openFiles(filesFromArgv(process.argv));
  win.loadURL('app://maxwell/index.html');
});
app.on('window-all-closed', () => app.quit());
