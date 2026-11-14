function isHttpUrl(url) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function workspaceGuestWindowOpenHandler(guest, details) {
  const url = details && typeof details.url === 'string' ? details.url : ''
  if (isHttpUrl(url) && guest && typeof guest.loadURL === 'function') guest.loadURL(url)
  return { action: 'deny' }
}

function attachWorkspaceGuestNavigation(host) {
  if (!host || typeof host.on !== 'function') return
  host.on('did-attach-webview', (_event, guest) => {
    if (!guest || typeof guest.setWindowOpenHandler !== 'function') return
    guest.setWindowOpenHandler((details) => workspaceGuestWindowOpenHandler(guest, details))
  })
}

module.exports = { attachWorkspaceGuestNavigation, workspaceGuestWindowOpenHandler }
