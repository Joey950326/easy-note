function createPlatformSessionStore({ app, fs, path, safeStorage, resolveSessionFile }) {
  function readPlatformSessions() {
    try {
      const value = JSON.parse(fs.readFileSync(resolveSessionFile(), 'utf8'))
      return value && typeof value === 'object' ? value : {}
    } catch {
      return {}
    }
  }

  function writePlatformSessions(value) {
    fs.mkdirSync(path.dirname(resolveSessionFile()), { recursive: true })
    fs.writeFileSync(resolveSessionFile(), JSON.stringify(value), { mode: 0o600 })
  }

  function decryptPlatformSession(platform) {
    const encrypted = readPlatformSessions()[platform]
    if (typeof encrypted !== 'string' || !safeStorage.isEncryptionAvailable()) return null
    try {
      return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, 'base64')))
    } catch {
      return null
    }
  }

  function encryptPlatformSession(session) {
    const sessions = readPlatformSessions()
    sessions[session.platform] = safeStorage.encryptString(JSON.stringify(session)).toString('base64')
    writePlatformSessions(sessions)
  }

  function removePlatformSession(platform) {
    const sessions = readPlatformSessions()
    delete sessions[platform]
    writePlatformSessions(sessions)
  }

  function clearPlatformSessionsFile() {
    try {
      fs.unlinkSync(resolveSessionFile())
    } catch (cause) {
      if (cause.code !== 'ENOENT') throw cause
    }
  }

  return {
    readPlatformSessions,
    writePlatformSessions,
    decryptPlatformSession,
    encryptPlatformSession,
    removePlatformSession,
    clearPlatformSessionsFile,
  }
}

module.exports = { createPlatformSessionStore }