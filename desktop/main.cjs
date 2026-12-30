// DEVHAI desktop shell: serves the game from inside the app, no server or internet needed
const { app, BrowserWindow, protocol, shell, Menu, dialog } = require('electron');
const { readFile } = require('node:fs/promises'); const path = require('node:path');
const ROOT = path.join(__dirname, '..'), OPEN = ['index.html', 'CREDITS.md', 'src', 'vendor', 'assets'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
app.commandLine.appendSwitch('force_high_performance_gpu'); app.commandLine.appendSwitch('ignore-gpu-blocklist'); app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
let win; if (!app.requestSingleInstanceLock()) app.quit(); else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', async q => { const u = decodeURIComponent(new URL(q.url).pathname).replace(/^\/+/, '') || 'index.html', p = path.normalize(path.join(ROOT, u)), rel = path.relative(ROOT, p); if (rel.startsWith('..') || path.isAbsolute(rel) || !OPEN.includes(rel.split(path.sep)[0])) return new Response('Not found', { status: 404 }); try { return new Response(await readFile(p), { headers: { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' } }); } catch { return new Response('Not found', { status: 404 }); } });
    win = new BrowserWindow({ width: 1440, height: 860, minWidth: 900, minHeight: 560, backgroundColor: '#0a0a0d', title: 'DEVHAI Pimple Simulator', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true, show: false, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true } });
    win.once('ready-to-show', () => { win.maximize(); win.show(); });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; }); win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://game/')) e.preventDefault(); });
    win.webContents.on('before-input-event', (e, k) => { if (k.type !== 'keyDown') return; if (k.key === 'F11' || (k.alt && k.key === 'Enter')) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } else if (k.key === 'Escape' && win.isFullScreen()) win.setFullScreen(false); });
    win.webContents.on('render-process-gone', (e, d) => { if (d.reason === 'clean-exit') return; const r = dialog.showMessageBoxSync(win, { type: 'warning', title: 'DEVHAI', message: 'Đồ họa bị dừng đột ngột.', detail: 'Hãy cập nhật driver card màn hình, hoặc chọn mức đồ họa thấp hơn.', buttons: ['Mở lại', 'Thoát'] }); r === 0 ? win.reload() : app.quit(); });
    win.loadURL('app://game/index.html' + (process.env.DEVHAI_QUERY || ''));
  });
  app.on('window-all-closed', () => app.quit());
}
