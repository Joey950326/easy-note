const { Menu, Tray, nativeImage } = require('electron')

function createSystemTray({ app, trayIconPath, getMainWindow }) {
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

  function init() {
    if (tray) return
    let image = nativeImage.createFromPath(trayIconPath)
    if (image.isEmpty()) throw new Error(`Tray icon missing or invalid: ${trayIconPath}`)
    if (process.platform === 'win32') {
      const size = image.getSize()
      if (size.width !== 16 || size.height !== 16) {
        image = image.resize({ width: 16, height: 16 })
      }
    }
    tray = new Tray(image)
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
    })
  }

  return { init, attachWindowCloseToTray, showMainWindow, hideMainWindow }
}

module.exports = { createSystemTray }