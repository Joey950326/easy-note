function createAiBridge(ipcRenderer, channels) {
  return {
    analyze: (input) => ipcRenderer.invoke(channels.DEEPSEEK_ANALYZE, input),
    ask: (input) => ipcRenderer.invoke(channels.DEEPSEEK_ASK, input),
    tidyNote: (input) => ipcRenderer.invoke(channels.NOTE_TIDY, input),
    translateSubtitles: (input) => ipcRenderer.invoke(channels.SUBTITLE_TRANSLATE, input),
    cancelRun: (videoUrl) => ipcRenderer.invoke(channels.NOTE_RUN_CANCEL, { videoUrl }),
  }
}

module.exports = { createAiBridge }