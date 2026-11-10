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
    onExpired: (listener) => {
      const handler = (_event, platform) => listener(platform)
      ipcRenderer.on('easy-note:platform-session:expired', handler)
      return () => ipcRenderer.removeListener('easy-note:platform-session:expired', handler)
    },
  },
  platformFetch: (input, init, sessionContext) => ipcRenderer.invoke('easy-note:platform-fetch', input, init, sessionContext),
  platformBrowser: {
    open: (platform) => ipcRenderer.invoke('easy-note:platform-browser:open', platform),
    login: (platform) => ipcRenderer.invoke('easy-note:platform-browser:login', platform),
    selectVideo: (platform) => ipcRenderer.invoke('easy-note:platform-browser:select', platform),
    getSession: (platform) => ipcRenderer.invoke('easy-note:platform-browser:get-session', platform),
    unbind: (platform) => ipcRenderer.invoke('easy-note:platform-browser:unbind', platform),
  },
  noteExport: {
    exportMarkdown: (filename, content) => ipcRenderer.invoke('easy-note:markdown-export', { filename, content }),
  },
  completeNoteWindow: {
    open: (input) => ipcRenderer.invoke('easy-note:complete-note:open', input),
  },
  completeNote: {
    copy: (content) => ipcRenderer.invoke('easy-note:complete-note:copy', { content }),
    exportMarkdown: (filename, content) => ipcRenderer.invoke('easy-note:complete-note:export', { filename, content }),
  },
  workspacePersistence: {
    saveWorkspace: (video, transcript) => ipcRenderer.invoke('easy-note:workspace:save', { video, transcript }),
    loadWorkspace: () => ipcRenderer.invoke('easy-note:workspace:load'),
    saveAnalysis: (video, transcript, analysisResult) => ipcRenderer.invoke('easy-note:analysis:save', { video, transcript, analysisResult }),
    saveConversation: (video, conversation) => ipcRenderer.invoke('easy-note:conversation:save', { video, conversation }),
    clearData: () => ipcRenderer.invoke('easy-note:data:clear'),
  },
})
