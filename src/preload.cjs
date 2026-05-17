const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("clipboardSync", {
  getConfig: () => ipcRenderer.invoke("config:get"),
  saveConfig: (config) => ipcRenderer.invoke("config:save", config),
  uploadNow: () => ipcRenderer.invoke("action:upload"),
  downloadNow: () => ipcRenderer.invoke("action:download"),
  openServer: () => ipcRenderer.invoke("action:open-server"),
  testConnection: () => ipcRenderer.invoke("action:test-connection")
});

