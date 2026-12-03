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
    if (!guest) return
    // YouTube 的首页脚本靠定时器把壳升级成真正的页面。webview 在独立进程里，
    // 即使窗口正在前台，Chromium 仍可能把它当成被挡住而把定时器降到几乎不跑。
    if (typeof guest.setBackgroundThrottling === 'function') guest.setBackgroundThrottling(false)
    if (typeof guest.setWindowOpenHandler !== 'function') return
    guest.setWindowOpenHandler((details) => workspaceGuestWindowOpenHandler(guest, details))
  })
}

module.exports = { attachWorkspaceGuestNavigation, workspaceGuestWindowOpenHandler }