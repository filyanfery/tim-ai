const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  pilihFolder: () => ipcRenderer.invoke('pilih-folder'),
  pilihBerkas: (jenis) => ipcRenderer.invoke('pilih-berkas', jenis),
});
