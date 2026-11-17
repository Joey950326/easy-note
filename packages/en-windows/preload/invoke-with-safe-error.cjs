function invokeWithSafeError(ipcRenderer, channel, ...args) {
  return ipcRenderer
    .invoke(channel, ...args)
    .then((result) => {
      const payload = result && typeof result === 'object' ? result.__easyNoteError : undefined
      if (payload && typeof payload === 'object' && typeof payload.kind === 'string') {
        const error = new Error(typeof payload.message === 'string' ? payload.message : '平台请求失败')
        error.name = typeof payload.name === 'string' ? payload.name : 'PlatformBridgeError'
        error.kind = payload.kind
        throw error
      }
      return result
    })
    .catch((cause) => {
      if (cause && typeof cause === 'object' && typeof cause.kind === 'string') {
        const error = new Error(typeof cause.message === 'string' ? cause.message : '平台请求失败')
        error.name = typeof cause.name === 'string' ? cause.name : 'PlatformBridgeError'
        error.kind = cause.kind
        throw error
      }
      throw cause
    })
}

module.exports = { invokeWithSafeError }