const { INVOKE_CHANNELS } = require('../../en-core/generated/invoke-channels.cjs')

function registerWindowHandlers({
  ipcMain,
  session,
  randomUUID,
  BrowserWindow,
  clipboard,
  dialog,
  fs,
  platformSessionRuntime,
  platformAuthenticationError,
  platformBrowserWindows,
  assertSupportedPlatform,
  platformPartition,
  browserSession,
  completeNoteWindowHost,
  completeNoteWindows,
}) {
  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_BROWSER_OPEN, async () => undefined)

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_BROWSER_LOGIN, async (_event, platform) => {
    assertSupportedPlatform(platform)
    const platformSession = session.fromPartition(platformPartition(platform))
    platformSessionRuntime.monitorPlatformSession(platform, platformSession)
    if (!(await platformSessionRuntime.hasAuthenticatedPlatformCookie(platform, platformSession))) {
      throw new Error(`未检测到 ${platform} 登录状态，请在工作区网页中完成登录后再确认绑定`)
    }
    platformSessionRuntime.clearPlatformSessionExpired(platform)
    return { ...browserSession(platform), session: `electron-platform-cookie:${platform}:${randomUUID()}` }
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_BROWSER_SELECT, async (_event, platform) => {
    assertSupportedPlatform(platform)
    if (platformSessionRuntime.isPlatformSessionExpired(platform)) throw new Error(platformAuthenticationError)
    throw new Error(`请在工作区主区域打开 ${platform} 视频详情页后加载视频`)
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_BROWSER_GET_SESSION, async (_event, platform) => {
    assertSupportedPlatform(platform)
    const platformSession = session.fromPartition(platformPartition(platform))
    platformSessionRuntime.monitorPlatformSession(platform, platformSession)
    if (platformSessionRuntime.isPlatformSessionExpired(platform)) return { ...browserSession(platform), expired: true }
    if (await platformSessionRuntime.hasAuthenticatedPlatformCookie(platform, platformSession)) {
      return browserSession(platform)
    }
    return null
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_BROWSER_UNBIND, async (_event, platform) => {
    assertSupportedPlatform(platform)
    const state = platformBrowserWindows.get(platform)
    if (state && !state.window.isDestroyed()) state.window.close()
    const platformSession = session.fromPartition(platformPartition(platform))
    await platformSession.clearStorageData({ storages: ['cookies', 'localstorage', 'serviceworkers'] })
    platformSessionRuntime.clearPlatformSessionExpired(platform)
  })

  ipcMain.handle(INVOKE_CHANNELS.MARKDOWN_EXPORT, async (event, { filename, content }) => {
    if (typeof filename !== 'string' || !filename.trim() || typeof content !== 'string') {
      throw new Error('Markdown 导出内容无效')
    }
    const owner = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showSaveDialog(owner, {
      title: '导出 Markdown 笔记',
      defaultPath: filename,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (result.canceled || !result.filePath) return
    await fs.promises.writeFile(result.filePath, content, 'utf8')
  })

  ipcMain.handle(INVOKE_CHANNELS.COMPLETE_NOTE_OPEN, async (_event, input) => {
    const noteWindow = await completeNoteWindowHost.open(input)
    if (completeNoteWindows.has(noteWindow)) return
    completeNoteWindows.add(noteWindow)
    noteWindow.on('closed', () => completeNoteWindows.delete(noteWindow))
  })

  ipcMain.handle(INVOKE_CHANNELS.COMPLETE_NOTE_READ, async (event) => completeNoteWindowHost.read(event.sender))

  ipcMain.handle(INVOKE_CHANNELS.COMPLETE_NOTE_OPEN_LINK, async (_event, { url }) => {
    if (typeof url !== 'string') throw new Error('链接无法打开')
    await completeNoteWindowHost.openLink(url)
  })

  ipcMain.handle(INVOKE_CHANNELS.COMPLETE_NOTE_COPY, async (_event, { content }) => {
    if (typeof content !== 'string') throw new Error('复制内容无效')
    clipboard.writeText(content)
  })

  ipcMain.handle(INVOKE_CHANNELS.COMPLETE_NOTE_EXPORT, async (event, { filename, content }) => {
    if (typeof filename !== 'string' || !filename.trim() || typeof content !== 'string') {
      throw new Error('Markdown 导出内容无效')
    }
    const owner = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showSaveDialog(owner, {
      title: '导出 Markdown 笔记',
      defaultPath: filename,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (result.canceled || !result.filePath) return
    await fs.promises.writeFile(result.filePath, content, 'utf8')
  })
}

module.exports = { registerWindowHandlers }