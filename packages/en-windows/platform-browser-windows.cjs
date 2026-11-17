const supportedPlatforms = new Set(['Bilibili', 'YouTube'])
const platformHomepages = { Bilibili: 'https://www.bilibili.com/', YouTube: 'https://www.youtube.com/' }

function assertSupportedPlatform(platform) {
  if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
}

function platformPartition(platform) {
  return `persist:easy-note-platform-${platform.toLowerCase()}`
}

function createPlatformBrowserWindowsController({ BrowserWindow, platformSessionRuntime, stripWindowMenu }) {
  const platformBrowserWindows = new Map()

  function createPlatformBrowserWindow(platform) {
    assertSupportedPlatform(platform)
    const current = platformBrowserWindows.get(platform)
    if (current && !current.window.isDestroyed()) {
      current.window.show()
      current.window.focus()
      return current
    }

    const window = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 960,
      minHeight: 640,
      title: `Easy Note - ${platform} 浏览`,
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        partition: platformPartition(platform),
      },
    })
    stripWindowMenu(window)
    const state = { window, url: platformHomepages[platform], title: platform, closeWaiters: [] }
    platformBrowserWindows.set(platform, state)
    platformSessionRuntime.monitorPlatformSession(platform, window.webContents.session)
    const updateUrl = (_event, url) => {
      state.url = url
    }
    window.webContents.on('did-navigate', updateUrl)
    window.webContents.on('did-navigate-in-page', updateUrl)
    window.webContents.on('page-title-updated', (_event, title) => {
      if (title.trim()) state.title = title.trim()
    })
    window.on('closed', () => {
      platformBrowserWindows.delete(platform)
      const snapshot = { url: state.url, title: state.title, window }
      state.closeWaiters.splice(0).forEach((resolve) => resolve(snapshot))
    })
    window.loadURL(platformHomepages[platform]).catch(() => undefined)
    return state
  }

  return {
    supportedPlatforms,
    platformPartition,
    assertSupportedPlatform,
    platformBrowserWindows,
    createPlatformBrowserWindow,
  }
}

module.exports = { createPlatformBrowserWindowsController }