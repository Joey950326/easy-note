const PLATFORM_SESSION_EXPIRED_EVENT = 'easy-note:platform-session:expired'

function createPlatformSessionBridge(ipcRenderer, channels) {
  return {
    get: (platform) => ipcRenderer.invoke(channels.PLATFORM_SESSION_GET, platform),
    save: (session) => ipcRenderer.invoke(channels.PLATFORM_SESSION_SAVE, session),
    remove: (platform) => ipcRenderer.invoke(channels.PLATFORM_SESSION_REMOVE, platform),
    onExpired: (listener) => {
      const handler = (_event, platform) => listener(platform)
      ipcRenderer.on(PLATFORM_SESSION_EXPIRED_EVENT, handler)
      return () => ipcRenderer.removeListener(PLATFORM_SESSION_EXPIRED_EVENT, handler)
    },
  }
}

function createPlatformFetchBridge(ipcRenderer, channels, invokeWithSafeError) {
  return (input, init, sessionContext) =>
    invokeWithSafeError(ipcRenderer, channels.PLATFORM_FETCH, input, init, sessionContext)
}

module.exports = { createPlatformSessionBridge, createPlatformFetchBridge, PLATFORM_SESSION_EXPIRED_EVENT }