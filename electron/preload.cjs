const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('easyNote', {
  ai: {
    analyze: (input) => ipcRenderer.invoke('easy-note:deepseek-analyze', input),
    ask: (input) => ipcRenderer.invoke('easy-note:deepseek-ask', input),
  },
  platformSession: {
    get: (platform) => ipcRenderer.invoke('easy-note:platform-session:get', platform),
    save: (session) => ipcRenderer.invoke('easy-note:platform-session:save', session),
    remove: (platform) => ipcRenderer.invoke('easy-note:platform-session:remove', platform),
  },
  noteExport: {
    exportMarkdown: (filename, content) => ipcRenderer.invoke('easy-note:markdown-export', { filename, content }),
  },
  workspacePersistence: {
    saveWorkspace: (video, transcript) => ipcRenderer.invoke('easy-note:workspace:save', { video, transcript }),
    loadWorkspace: () => ipcRenderer.invoke('easy-note:workspace:load'),
    saveAnalysis: (video, transcript, analysisResult) => ipcRenderer.invoke('easy-note:analysis:save', { video, transcript, analysisResult }),
    saveConversation: (video, conversation) => ipcRenderer.invoke('easy-note:conversation:save', { video, conversation }),
    clearData: () => ipcRenderer.invoke('easy-note:data:clear'),
  },
})
