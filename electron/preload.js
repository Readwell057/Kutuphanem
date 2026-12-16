const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kutuphanemHttp', { get: (url, binary = false) => ipcRenderer.invoke('http-get', { url, binary }) });
