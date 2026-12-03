const { Menu, Tray, nativeImage, nativeTheme } = require('electron')

function createSystemTray({ app, getTrayIconPath, getMainWindow }) {
  let tray = null
  let quitting = false
  const attachedWindows = new WeakSet()

  function showMainWindow() {
    const window = getMainWindow()
    if (!window || window.isDestroyed?.()) return
    if (!window.isVisible()) window.show()
    if (window.isMinimized()) window.restore()
    window.focus()
  }

  function hideMainWindow() {
    const window = getMainWindow()
    if (!window || window.isDestroyed?.()) return
    window.hide()
  }

  function attachWindowCloseToTray(window) {
    if (!window || window.isDestroyed?.() || attachedWindows.has(window)) return
    window.on('close', (event) => {
      if (quitting) return
      event.preventDefault()
      window.hide()
    })
    attachedWindows.add(window)
  }

  function loadIcon(iconPath) {
    const image = nativeImage.createFromPath(iconPath)
    if (image.isEmpty()) throw new Error(`Tray icon missing or invalid: ${iconPath}`)
    return image
  }

  function currentIconPath() {
    return getTrayIconPath(nativeTheme.shouldUseDarkColorsForSystemIntegratedUI !== false)
  }

  function init() {
    if (tray) return
    let iconPath = currentIconPath()
    tray = new Tray(loadIcon(iconPath))
    const updateIcon = () => {
      const nextPath = currentIconPath()
      if (nextPath === iconPath) return
      tray.setImage(loadIcon(nextPath))
      iconPath = nextPath
    }
    if (process.platform === 'win32') nativeTheme.on('updated', updateIcon)
    tray.setToolTip('Easy Note')
    const menu = Menu.buildFromTemplate([
      { label: '显示 Easy Note', click: () => showMainWindow() },
      { label: '隐藏到托盘', click: () => hideMainWindow() },
      { type: 'separator' },
      {
        label: '退出 Easy Note',
        click: () => {
          quitting = true
          app.quit()
        },
      },
    ])
    tray.setContextMenu(menu)
    tray.on('click', () => showMainWindow())

    const window = getMainWindow()
    attachWindowCloseToTray(window)

    app.on('before-quit', () => {
      quitting = true
      if (process.platform === 'win32') nativeTheme.removeListener('updated', updateIcon)
    })
  }

  return { init, attachWindowCloseToTray, showMainWindow, hideMainWindow }
}

module.exports = { createSystemTray }