function createPlatformSessionBridge(ipcRenderer, channels, eventChannels) {
  const expiredEvent = eventChannels.PLATFORM_SESSION_EXPIRED
  return {
    get: (platform) => ipcRenderer.invoke(channels.PLATFORM_SESSION_GET, platform),
    save: (session) => ipcRenderer.invoke(channels.PLATFORM_SESSION_SAVE, session),
    remove: (platform) => ipcRenderer.invoke(channels.PLATFORM_SESSION_REMOVE, platform),
    onExpired: (listener) => {
      const handler = (_event, platform) => listener(platform)
      ipcRenderer.on(expiredEvent, handler)
      return () => ipcRenderer.removeListener(expiredEvent, handler)
    },
  }
}

function createPlatformFetchBridge(ipcRenderer, channels, invokeWithSafeError) {
  return (input, init, sessionContext) =>
    invokeWithSafeError(ipcRenderer, channels.PLATFORM_FETCH, input, init, sessionContext)
}

module.exports = { createPlatformSessionBridge, createPlatformFetchBridge }