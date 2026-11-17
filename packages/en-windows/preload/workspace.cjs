function createWorkspacePersistenceBridge(ipcRenderer, channels) {
  return {
    saveWorkspace: (video, transcript) =>
      ipcRenderer.invoke(channels.WORKSPACE_SAVE, { video, transcript }),
    loadWorkspace: () => ipcRenderer.invoke(channels.WORKSPACE_LOAD),
    saveAnalysis: (video, transcript, analysisResult) =>
      ipcRenderer.invoke(channels.ANALYSIS_SAVE, { video, transcript, analysisResult }),
    saveConversation: (video, conversation) =>
      ipcRenderer.invoke(channels.CONVERSATION_SAVE, { video, conversation }),
    clearData: () => ipcRenderer.invoke(channels.DATA_CLEAR),
  }
}

module.exports = { createWorkspacePersistenceBridge }