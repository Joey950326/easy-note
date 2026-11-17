function createCompleteNoteWindowBridge(ipcRenderer, channels) {
  return {
    open: (input) => ipcRenderer.invoke(channels.COMPLETE_NOTE_OPEN, input),
  }
}

function createCompleteNoteBridge(ipcRenderer, channels) {
  return {
    read: () => ipcRenderer.invoke(channels.COMPLETE_NOTE_READ),
    copy: (content) => ipcRenderer.invoke(channels.COMPLETE_NOTE_COPY, { content }),
    exportMarkdown: (filename, content) =>
      ipcRenderer.invoke(channels.COMPLETE_NOTE_EXPORT, { filename, content }),
    openLink: (url) => ipcRenderer.invoke(channels.COMPLETE_NOTE_OPEN_LINK, { url }),
  }
}

module.exports = { createCompleteNoteWindowBridge, createCompleteNoteBridge }