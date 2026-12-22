// window.LN for the screens: the same calls the phone's WebView gives them (answers come back at once).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('LN', {
  get: () => ipcRenderer.sendSync('ln', 'get'),
  put: (k, v) => ipcRenderer.sendSync('ln', 'put', k, v),
  status: () => ipcRenderer.sendSync('ln', 'status'),
  action: (a, arg) => ipcRenderer.sendSync('ln', 'action', a, arg == null ? '' : String(arg)),
});
