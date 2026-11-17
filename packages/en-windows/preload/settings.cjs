function createYoutubeProxyBridge(ipcRenderer, channels) {
  return {
    get: () => ipcRenderer.invoke(channels.YOUTUBE_PROXY_GET),
    save: (settings) => ipcRenderer.invoke(channels.YOUTUBE_PROXY_SAVE, settings),
  }
}

function createAiConfigBridge(ipcRenderer, channels) {
  return {
    get: () => ipcRenderer.invoke(channels.AI_CONFIG_GET),
    save: (settings) => ipcRenderer.invoke(channels.AI_CONFIG_SAVE, settings),
  }
}

module.exports = { createYoutubeProxyBridge, createAiConfigBridge }