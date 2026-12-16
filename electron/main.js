// Windows sürümü: aynı web uygulamasını bir pencerede açar.
const { app, BrowserWindow, Menu, shell, ipcMain, net } = require('electron');
const path = require('path');

// Kitapyurdu sayfaları tarayıcı kurallarına (CORS) takılmasın diye istekler buradan yapılır.
const OK_HOSTS = new Set(['www.kitapyurdu.com', 'img.kitapyurdu.com']);
ipcMain.handle('http-get', async (_e, { url, binary }) => {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !OK_HOSTS.has(u.hostname)) throw new Error('İzin verilmeyen adres');
  const r = await net.fetch(url, { headers: { 'Accept-Language': 'tr-TR,tr;q=0.9' } });
  if (binary) return { status: r.status, data: Buffer.from(await r.arrayBuffer()).toString('base64') };
  return { status: r.status, data: await r.text() };
});

function open() {
  Menu.setApplicationMenu(null);
  const w = new BrowserWindow({
    width: 1280, height: 800, minWidth: 360, minHeight: 500, backgroundColor: '#14110e', title: 'Kütüphanem',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}
const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else app.whenReady().then(open);
app.on('window-all-closed', () => app.quit());
