const { contextBridge, ipcRenderer } = require('electron');

const { apiBase, token } = ipcRenderer.sendSync('spotifree:get-config');

contextBridge.exposeInMainWorld('spotifree', {
  apiBase,
  token,
  openExternal: (url) => ipcRenderer.invoke('spotifree:open-external', url),
  chooseFolder: () => ipcRenderer.invoke('spotifree:choose-folder'),
});
