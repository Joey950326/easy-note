function createNoteExportBridge(ipcRenderer, channels) {
  return {
    exportMarkdown: (filename, content) =>
      ipcRenderer.invoke(channels.MARKDOWN_EXPORT, { filename, content }),
  }
}

module.exports = { createNoteExportBridge }