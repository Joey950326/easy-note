const { contextBridge, ipcRenderer } = require('electron')

function invokeWithSafeError(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args).then((result) => {
    const payload = result && typeof result === 'object' ? result.__easyNoteError : undefined
    if (payload && typeof payload === 'object' && typeof payload.kind === 'string') {
      const error = new Error(typeof payload.message === 'string' ? payload.message : '平台请求失败')
      error.name = typeof payload.name === 'string' ? payload.name : 'PlatformBridgeError'
      error.kind = payload.kind
      throw error
    }
    return result
  }).catch((cause) => {
    if (cause && typeof cause === 'object' && typeof cause.kind === 'string') {
      const error = new Error(typeof cause.message === 'string' ? cause.message : '平台请求失败')
      error.name = typeof cause.name === 'string' ? cause.name : 'PlatformBridgeError'
      error.kind = cause.kind
      throw error
    }
    throw cause
  })
}

contextBridge.exposeInMainWorld('easyNote', {
  ai: {
    analyze: (input) => ipcRenderer.invoke('easy-note:deepseek-analyze', input),
    ask: (input) => ipcRenderer.invoke('easy-note:deepseek-ask', input),
    tidyNote: (input) => ipcRenderer.invoke('easy-note:note-tidy', input),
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
  platformFetch: (input, init, sessionContext) => invokeWithSafeError('easy-note:platform-fetch', input, init, sessionContext),
  mediaBridge: {
    open: (video, sessionContext) => invokeWithSafeError('easy-note:media:open', video, sessionContext),
    close: (handle) => invokeWithSafeError('easy-note:media:close', handle),
  },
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
    read: () => ipcRenderer.invoke('easy-note:complete-note:read'),
    copy: (content) => ipcRenderer.invoke('easy-note:complete-note:copy', { content }),
    exportMarkdown: (filename, content) => ipcRenderer.invoke('easy-note:complete-note:export', { filename, content }),
    openLink: (url) => ipcRenderer.invoke('easy-note:complete-note:open-link', { url }),
  },
  youtubeProxy: {
    get: () => ipcRenderer.invoke('easy-note:youtube-proxy:get'),
    save: (settings) => ipcRenderer.invoke('easy-note:youtube-proxy:save', settings),
  },
  aiConfig: {
    get: () => ipcRenderer.invoke('easy-note:ai-config:get'),
    save: (settings) => ipcRenderer.invoke('easy-note:ai-config:save', settings),
  },
  workspacePersistence: {
    saveWorkspace: (video, transcript) => ipcRenderer.invoke('easy-note:workspace:save', { video, transcript }),
    loadWorkspace: () => ipcRenderer.invoke('easy-note:workspace:load'),
    saveAnalysis: (video, transcript, analysisResult) => ipcRenderer.invoke('easy-note:analysis:save', { video, transcript, analysisResult }),
    saveConversation: (video, conversation) => ipcRenderer.invoke('easy-note:conversation:save', { video, conversation }),
    clearData: () => ipcRenderer.invoke('easy-note:data:clear'),
  },
})
