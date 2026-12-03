function resolveCompleteNoteLocale(locale) {
  return locale === 'en' ? 'en' : 'zh-CN'
}

function completeNoteWindowTitle(locale, videoTitle) {
  return locale === 'en' ? `Full note - ${videoTitle}` : `完整笔记 - ${videoTitle}`
}

function assertCompleteNoteInput(input) {
  if (
    !input
    || !input.video
    || typeof input.video.title !== 'string'
    || typeof input.markdown !== 'string'
    || typeof input.filename !== 'string'
  ) {
    throw new Error('完整笔记窗口内容无效')
  }
}

function createCompleteNoteWindowHost(deps) {
  const {
    BrowserWindow,
    shell,
    preloadPath,
    partition,
    resolvePage,
    stripMenu,
  } = deps
  const snapshotsByWebContents = new Map()
  let currentWindow = null

  async function open(input) {
    assertCompleteNoteInput(input)
    if (currentWindow && currentWindow.isDestroyed?.() !== true) {
      if (typeof currentWindow.show === 'function') currentWindow.show()
      if (typeof currentWindow.focus === 'function') currentWindow.focus()
      return currentWindow
    }

    const locale = resolveCompleteNoteLocale(input.locale)

    const snapshot = {
      video: { title: input.video.title },
      markdown: input.markdown,
      filename: input.filename,
      locale,
    }

    const noteWindow = new BrowserWindow({
      width: 980,
      height: 760,
      minWidth: 720,
      minHeight: 520,
      title: completeNoteWindowTitle(locale, input.video.title),
      backgroundColor: '#141414',
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        preload: preloadPath,
        partition,
      },
    })

    if (typeof stripMenu === 'function') stripMenu(noteWindow)

    const { webContents } = noteWindow
    currentWindow = noteWindow
    snapshotsByWebContents.set(webContents, snapshot)
    noteWindow.on('closed', () => {
      snapshotsByWebContents.delete(webContents)
      if (currentWindow === noteWindow) currentWindow = null
    })

    if (typeof webContents.setWindowOpenHandler === 'function') {
      webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    }

    const page = resolvePage()
    if (page.kind === 'url') {
      await noteWindow.loadURL(page.url)
    } else if (page.kind === 'file') {
      await noteWindow.loadFile(page.filePath)
    }

    return noteWindow
  }

  function read(sender) {
    const snapshot = snapshotsByWebContents.get(sender)
    if (!snapshot) throw new Error('完整笔记窗口内容无效')
    return snapshot
  }

  async function openLink(url) {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      throw new Error('链接无法打开')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('链接无法打开')
    }
    await shell.openExternal(url)
  }

  return { open, read, openLink }
}

module.exports = { createCompleteNoteWindowHost }