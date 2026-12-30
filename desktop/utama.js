// Jendela desktop Tim AI. Servernya berjalan di dalam aplikasi ini dan ikut mati saat jendela ditutup.
import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { homedir } from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.TIM_AI_PORT) || 4780;
// Tidak memakai app.getPath('documents'): di komputer ini jalur itu dialihkan ke OneDrive.
process.env.TIM_AI_DASAR ||= path.join(homedir(), 'Documents', 'Tim-AI');
app.setAppUserModelId('id.timai.desktop');

let jendela = null;
let alamat = null;
let server = null;
let menutup = false;

const tanya = (message, detail, lanjut) => dialog.showMessageBoxSync(jendela, {
  type: 'warning', title: 'Tim AI', message, detail, buttons: [lanjut, 'Batal'], defaultId: 1, cancelId: 1, noLink: true,
}) === 0;

const timAILain = () => fetch(`http://127.0.0.1:${PORT}/api/tim`, { signal: AbortSignal.timeout(2000) })
  .then((r) => r.json()).then((t) => Array.isArray(t) && 'tidakBoleh' in (t[0] || {}), () => false);

async function nyalakanServer() {
  server = await import('../server.js');
  try { return await server.nyalakan(PORT); } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    // Dua server atas data yang sama akan saling menimpa susunan tim.
    if (await timAILain()) throw new Error('Tim AI masih menyala di jendela lain. Tutup dulu yang itu, lalu buka lagi.');
    return server.nyalakan(0);
  }
}

function pasangMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Tampilan', submenu: [
    { role: 'zoomIn', label: 'Perbesar' }, { role: 'zoomIn', accelerator: 'CommandOrControl+=', visible: false },
    { role: 'zoomOut', label: 'Perkecil' }, { role: 'resetZoom', label: 'Ukuran normal' },
    { type: 'separator' }, { role: 'togglefullscreen', label: 'Layar penuh' },
  ] }]));
}

function bukaJendela() {
  jendela = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 520, title: 'Tim AI', backgroundColor: '#11181c', autoHideMenuBar: true, show: false,
    icon: path.join(import.meta.dirname, 'ikon.ico'),
    webPreferences: { preload: path.join(import.meta.dirname, 'pramuat.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const isi = jendela.webContents;
  isi.setWindowOpenHandler(() => ({ action: 'deny' }));
  isi.on('will-navigate', (e) => { if (new URL(e.url).origin !== alamat) e.preventDefault(); });
  isi.session.setPermissionRequestHandler((_, izin, jawab) => jawab(izin === 'clipboard-sanitized-write'));
  isi.on('context-menu', (_, p) => {
    const m = p.isEditable ? [{ role: 'cut', label: 'Potong' }, { role: 'copy', label: 'Salin' }, { role: 'paste', label: 'Tempel' }, { role: 'selectAll', label: 'Pilih semua' }]
      : p.selectionText ? [{ role: 'copy', label: 'Salin' }] : [];
    if (m.length) Menu.buildFromTemplate(m).popup({ window: jendela });
  });
  isi.on('will-prevent-unload', (e) => {
    if (tanya('Ada perubahan yang belum disimpan.', 'Kalau ditutup sekarang, perubahannya hilang.', 'Tutup tanpa menyimpan')) e.preventDefault();
  });
  jendela.on('close', (e) => {
    if (menutup || !server.sedangBekerja()) return;
    e.preventDefault();
    if (!tanya('Tim masih bekerja.', 'Menutup aplikasi akan menghentikan pekerjaan yang sedang berjalan.', 'Hentikan dan tutup')) return;
    server.hentikanSemua().finally(() => { menutup = true; jendela.close(); });
  });
  jendela.once('ready-to-show', () => jendela.show());
  jendela.loadURL(alamat);
}

ipcMain.handle('pilih-folder', async (e) => {
  if (e.senderFrame?.origin !== alamat) return null;
  const h = await dialog.showOpenDialog(jendela, { title: 'Pilih folder kerja', properties: ['openDirectory', 'createDirectory'] });
  return h.canceled ? null : h.filePaths[0];
});

ipcMain.handle('pilih-berkas', async (e, jenis) => {
  if (e.senderFrame?.origin !== alamat || !Array.isArray(jenis)) return [];
  const h = await dialog.showOpenDialog(jendela, { title: 'Lampirkan berkas', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Dokumen dan gambar', extensions: jenis.map(String) }] });
  return h.canceled ? [] : h.filePaths;
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (jendela) { if (jendela.isMinimized()) jendela.restore(); jendela.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    pasangMenu();
    alamat = await nyalakanServer();
    bukaJendela();
  }).catch((e) => { dialog.showErrorBox('Tim AI tidak bisa dibuka', e.message); app.exit(1); });
}
