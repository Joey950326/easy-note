function createAiBridge(ipcRenderer, channels) {
  return {
    analyze: (input) => ipcRenderer.invoke(channels.DEEPSEEK_ANALYZE, input),
    ask: (input) => ipcRenderer.invoke(channels.DEEPSEEK_ASK, input),
    tidyNote: (input) => ipcRenderer.invoke(channels.NOTE_TIDY, input),
  }
}

module.exports = { createAiBridge }