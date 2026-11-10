const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('easyNote', {
  ai: {
    analyze: (input) => ipcRenderer.invoke('easy-note:deepseek-analyze', input),
  },
  platformSession: {
    get: (platform) => ipcRenderer.invoke('easy-note:platform-session:get', platform),
    save: (session) => ipcRenderer.invoke('easy-note:platform-session:save', session),
    remove: (platform) => ipcRenderer.invoke('easy-note:platform-session:remove', platform),
  },
})
