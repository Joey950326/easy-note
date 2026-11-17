function createPlatformBrowserBridge(ipcRenderer, channels) {
  return {
    open: (platform) => ipcRenderer.invoke(channels.PLATFORM_BROWSER_OPEN, platform),
    login: (platform) => ipcRenderer.invoke(channels.PLATFORM_BROWSER_LOGIN, platform),
    selectVideo: (platform) => ipcRenderer.invoke(channels.PLATFORM_BROWSER_SELECT, platform),
    getSession: (platform) => ipcRenderer.invoke(channels.PLATFORM_BROWSER_GET_SESSION, platform),
    unbind: (platform) => ipcRenderer.invoke(channels.PLATFORM_BROWSER_UNBIND, platform),
  }
}

module.exports = { createPlatformBrowserBridge }