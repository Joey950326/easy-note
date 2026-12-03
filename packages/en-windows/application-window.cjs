const { closeWindowMediaHandles } = require('./window-media-cleanup.cjs')
const { attachWorkspaceGuestNavigation } = require('./workspace-guest-navigation.cjs')

function createApplicationWindowController({
  BrowserWindow,
  path,
  applicationIcon,
  appRendererPartition,
  preloadPath,
  mediaBridge,
  mediaHandleOwners,
  onMainWindowChanged,
}) {
  let mainApplicationWindow = null

  function getMainApplicationWindow() {
    return mainApplicationWindow
  }

  function stripWindowMenu(window) {
    if (typeof window.setMenuBarVisibility === 'function') window.setMenuBarVisibility(false)
    if (typeof window.removeMenu === 'function') window.removeMenu()
  }

  function assertMediaCaller(event) {
    const sender = event?.sender
    if (!sender || typeof sender !== 'object' || sender.isDestroyed?.()) throw new Error('媒体桥调用方无效')
    if (!mainApplicationWindow && typeof sender.isDestroyed !== 'function') return sender
    const owner = typeof BrowserWindow.fromWebContents === 'function' ? BrowserWindow.fromWebContents(sender) : null
    if (
      !mainApplicationWindow
      || owner !== mainApplicationWindow
      || mainApplicationWindow.webContents !== sender
      || owner.isDestroyed?.()
    ) {
      throw new Error('媒体桥仅允许主应用 renderer 调用')
    }
    return sender
  }

  function isMediaCallerStale(sender) {
    return Boolean(
      mainApplicationWindow
      && (mainApplicationWindow.webContents !== sender || mainApplicationWindow.isDestroyed?.()),
    )
  }

  function applicationRendererOrigin() {
    const developmentUrl = process.env.ELECTRON_RENDERER_URL
    if (!developmentUrl) return 'file://'
    try {
      return new URL(developmentUrl).origin
    } catch {
      return ''
    }
  }

  function createWindow(loadTarget) {
    const window = new BrowserWindow({
      minWidth: 1280,
      minHeight: 800,
      width: 1440,
      height: 900,
      icon: applicationIcon,
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webviewTag: true,
        partition: appRendererPartition,
        preload: preloadPath,
      },
    })

    stripWindowMenu(window)
    mainApplicationWindow = window
    if (typeof onMainWindowChanged === 'function') onMainWindowChanged(window)
    const windowWebContents = window.webContents
    attachWorkspaceGuestNavigation(windowWebContents)
    if (typeof window.webContents.setWindowOpenHandler === 'function') {
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    }
    const cleanupWindowMedia = () => {
      void closeWindowMediaHandles(mediaHandleOwners, windowWebContents, mediaBridge)
      void mediaBridge.closeAll?.()
    }
    window.webContents.on('render-process-gone', cleanupWindowMedia)
    window.webContents.on('did-start-navigation', (_event, _url, _isInPlace, isMainFrame) => {
      if (isMainFrame) cleanupWindowMedia()
    })
    window.on('closed', () => {
      cleanupWindowMedia()
      if (mainApplicationWindow === window) {
        mainApplicationWindow = null
        if (typeof onMainWindowChanged === 'function') onMainWindowChanged(null)
      }
    })

    if (loadTarget.kind === 'url') {
      window.loadURL(loadTarget.url)
    } else {
      window.loadFile(loadTarget.filePath)
    }
  }

  return {
    getMainApplicationWindow,
    stripWindowMenu,
    assertMediaCaller,
    isMediaCallerStale,
    applicationRendererOrigin,
    createWindow,
  }
}

module.exports = { createApplicationWindowController }