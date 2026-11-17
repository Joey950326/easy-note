function createMediaBridge(ipcRenderer, channels, invokeWithSafeError) {
  return {
    open: (video, sessionContext) => invokeWithSafeError(ipcRenderer, channels.MEDIA_OPEN, video, sessionContext),
    close: (handle) => invokeWithSafeError(ipcRenderer, channels.MEDIA_CLOSE, handle),
  }
}

module.exports = { createMediaBridge }