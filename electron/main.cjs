const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, safeStorage, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { loadExternalEnvironment } = require('./config.cjs')
const { createMediaBridge } = require('./media-bridge.cjs')
const { createPlatformRequestPolicy } = require('./platform-request-policy.cjs')
const { closeWindowMediaHandles } = require('./window-media-cleanup.cjs')
const { createYouTubeProxyController } = require('./youtube-proxy.cjs')
const { createAiConfigController } = require('./ai-config.cjs')
const { createNoteRunBridge } = require('./note-run-bridge.cjs')
const { attachWorkspaceGuestNavigation } = require('./workspace-guest-navigation.cjs')
const { createCompleteNoteWindowHost } = require('./complete-note-window.cjs')
const { createPrismaDatabase } = require('../packages/en-core/prisma/database.cjs')
const { createPlatformSessionStore } = require('../packages/en-core/platform-session-store.cjs')
const { createPlatformSessionRuntime } = require('../packages/en-core/platform-session-runtime.cjs')
const { registerMediaProtocol } = require('../packages/en-core/media-protocol-register.cjs')
const { registerCoreHandlers } = require('../packages/en-core/ipc/register-core-handlers.cjs')
const generatedPrismaClient = path.join(process.resourcesPath || '', 'node_modules/.prisma/client/default.js')
const { PrismaClient } = require(fs.existsSync(generatedPrismaClient) ? generatedPrismaClient : '@prisma/client')
const bundledPrismaEngine = path.join(process.resourcesPath || '', 'prisma-engine/query_engine-windows.dll.node')
if (fs.existsSync(bundledPrismaEngine)) process.env.PRISMA_QUERY_ENGINE_LIBRARY = bundledPrismaEngine

const supportedPlatforms = new Set(['Bilibili', 'YouTube'])
const platformHomepages = { Bilibili: 'https://www.bilibili.com/', YouTube: 'https://www.youtube.com/' }
const platformBrowserWindows = new Map()
const completeNoteWindows = new Set()
const mediaHandleOwners = new Map()
const appRendererPartition = 'persist:easy-note-app'
let mainApplicationWindow = null
const mediaBridge = createMediaBridge({ sessionForPartition: (partition) => session.fromPartition(partition) })
const platformRequestPolicy = createPlatformRequestPolicy({ maxRedirects: 3 })
const platformRequestKinds = ['api', 'page', 'subtitle']
let youtubeProxyController = null
let aiConfigController = null
let noteRunBridge = null

const authenticatedCookieNames = {
  Bilibili: new Set(['SESSDATA', 'DedeUserID', 'bili_jct']),
  YouTube: new Set(['SID', 'HSID', 'SSID', 'SAPISID', '__Secure-3PSID', 'LOGIN_INFO']),
}
const platformHosts = {
  Bilibili: ['bilibili.com', 'b23.tv'],
  YouTube: ['youtube.com', 'youtu.be'],
}
const platformAuthenticationPathPrefixes = {
  Bilibili: ['/x/passport-login/', '/x/web-interface/nav'],
  YouTube: ['/youtubei/v1/account/', '/youtubei/v1/identity/', '/signin/'],
}
const platformAuthenticationError = '平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留'

const platformSessionStore = createPlatformSessionStore({
  app,
  fs,
  path,
  safeStorage,
  resolveSessionFile: () => path.join(app.getPath('userData'), 'platform-sessions.json'),
})

function notifyPlatformSessionExpired(platform) {
  if (typeof BrowserWindow.getAllWindows === 'function') {
    BrowserWindow.getAllWindows().forEach((window) =>
      window.webContents.send('easy-note:platform-session:expired', platform),
    )
  }
}

const platformSessionRuntime = createPlatformSessionRuntime({
  supportedPlatforms,
  platformHosts,
  platformAuthenticationPathPrefixes,
  authenticatedCookieNames,
  platformAuthenticationError,
  platformRequestPolicy,
  platformRequestKinds,
  platformSessionStore,
  safeStorage,
  onPlatformSessionExpired: notifyPlatformSessionExpired,
})

const { database } = createPrismaDatabase({
  fs,
  path,
  PrismaClient,
  resolveDatabaseFile: () => path.join(app.getPath('userData'), 'easy-note.sqlite'),
  resolveMigrationRoots: () => [
    path.join(__dirname, '../prisma/migrations'),
    path.join(process.resourcesPath || '', 'prisma/migrations'),
  ],
})

function getNoteRunBridge() {
  if (!noteRunBridge) {
    noteRunBridge = createNoteRunBridge({
      getEffectiveConfig: () => getAiConfigController().getEffectiveConfig(),
      fetchTranscript: async () => {
        throw new Error('字幕未就绪，请在工作区加载字幕后重试')
      },
    })
  }
  return noteRunBridge
}

function getAiConfigController() {
  if (!aiConfigController) aiConfigController = createAiConfigController({ app })
  return aiConfigController
}

function getYoutubeProxyController() {
  return youtubeProxyController
}

function stripWindowMenu(window) {
  if (typeof window.setMenuBarVisibility === 'function') window.setMenuBarVisibility(false)
  if (typeof window.removeMenu === 'function') window.removeMenu()
}

if (protocol?.registerSchemesAsPrivileged) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'easy-note-media',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ])
}

function assertSupportedPlatform(platform) {
  if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
}

function platformPartition(platform) {
  return `persist:easy-note-platform-${platform.toLowerCase()}`
}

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

function platformVideoFromUrl(platform, url, title) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`请选择有效的 ${platform} 视频页面`)
  }
  const hostname = parsed.hostname.toLowerCase()
  if (
    platform === 'YouTube' &&
    (hostname === 'youtube.com' || hostname.endsWith('.youtube.com') || hostname === 'youtu.be')
  ) {
    const id =
      hostname === 'youtu.be'
        ? parsed.pathname.slice(1).split('/')[0]
        : parsed.searchParams.get('v') || parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1]
    if (id) return { url, title: title || 'YouTube 视频', platform, platformVideoId: id }
  }
  if (platform === 'Bilibili' && (hostname === 'bilibili.com' || hostname.endsWith('.bilibili.com'))) {
    const id = parsed.pathname.match(/^\/video\/([^/?]+)/)?.[1]
    if (id) return { url, title: title || 'Bilibili 视频', platform, platformVideoId: id }
  }
  throw new Error(`当前页面不是可选择的 ${platform} 视频，请打开视频详情页后关闭浏览窗口确认`)
}

function browserSession(platform) {
  return {
    platform,
    session: `electron-platform-cookie:${platform}`,
    sessionContext: { platform, partition: platformPartition(platform) },
  }
}

function assertMediaCaller(event) {
  const sender = event?.sender
  if (!sender || typeof sender !== 'object' || sender.isDestroyed?.()) throw new Error('媒体桥调用方无效')
  if (!mainApplicationWindow && typeof sender.isDestroyed !== 'function') return sender
  const owner = typeof BrowserWindow.fromWebContents === 'function' ? BrowserWindow.fromWebContents(sender) : null
  if (
    !mainApplicationWindow ||
    owner !== mainApplicationWindow ||
    mainApplicationWindow.webContents !== sender ||
    owner.isDestroyed?.()
  ) {
    throw new Error('媒体桥仅允许主应用 renderer 调用')
  }
  return sender
}

function isMediaCallerStale(sender) {
  return Boolean(
    mainApplicationWindow &&
      (mainApplicationWindow.webContents !== sender || mainApplicationWindow.isDestroyed?.()),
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

registerCoreHandlers({
  ipcMain,
  session,
  safeStorage,
  platformPartition,
  platformRequestPolicy,
  platformSessionRuntime,
  platformSessionStore,
  mediaBridge,
  mediaHandleOwners,
  assertMediaCaller,
  isMediaCallerStale,
  applicationRendererOrigin,
  getAiConfigController,
  getYoutubeProxyController,
  getNoteRunBridge,
  database,
})

function setupMediaProtocol() {
  registerMediaProtocol({
    session,
    appRendererPartition,
    mediaBridge,
    mediaHandleOwners,
    isAuthorizedRequest: (request, owner) =>
      Boolean(
        mainApplicationWindow &&
          !mainApplicationWindow.isDestroyed() &&
          mainApplicationWindow.webContents === owner.sender &&
          request.initiatorOrigin === owner.origin,
      ),
  })
}

ipcMain.handle('easy-note:platform-browser:open', async () => undefined)

ipcMain.handle('easy-note:platform-browser:login', async (_event, platform) => {
  assertSupportedPlatform(platform)
  const platformSession = session.fromPartition(platformPartition(platform))
  platformSessionRuntime.monitorPlatformSession(platform, platformSession)
  if (!(await platformSessionRuntime.hasAuthenticatedPlatformCookie(platform, platformSession))) {
    throw new Error(`未检测到 ${platform} 登录状态，请在工作区网页中完成登录后再确认绑定`)
  }
  platformSessionRuntime.clearPlatformSessionExpired(platform)
  return { ...browserSession(platform), session: `electron-platform-cookie:${platform}:${randomUUID()}` }
})

ipcMain.handle('easy-note:platform-browser:select', async (_event, platform) => {
  assertSupportedPlatform(platform)
  if (platformSessionRuntime.isPlatformSessionExpired(platform)) throw new Error(platformAuthenticationError)
  throw new Error(`请在工作区主区域打开 ${platform} 视频详情页后加载视频`)
})

ipcMain.handle('easy-note:platform-browser:get-session', async (_event, platform) => {
  assertSupportedPlatform(platform)
  const platformSession = session.fromPartition(platformPartition(platform))
  platformSessionRuntime.monitorPlatformSession(platform, platformSession)
  if (platformSessionRuntime.isPlatformSessionExpired(platform)) return { ...browserSession(platform), expired: true }
  if (await platformSessionRuntime.hasAuthenticatedPlatformCookie(platform, platformSession)) {
    return browserSession(platform)
  }
  return null
})

ipcMain.handle('easy-note:platform-browser:unbind', async (_event, platform) => {
  assertSupportedPlatform(platform)
  const state = platformBrowserWindows.get(platform)
  if (state && !state.window.isDestroyed()) state.window.close()
  const platformSession = session.fromPartition(platformPartition(platform))
  await platformSession.clearStorageData({ storages: ['cookies', 'localstorage', 'serviceworkers'] })
  platformSessionRuntime.clearPlatformSessionExpired(platform)
})

ipcMain.handle('easy-note:markdown-export', async (event, { filename, content }) => {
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

function resolveCompleteNotePage() {
  const developmentUrl = process.env.ELECTRON_RENDERER_URL
  if (developmentUrl) {
    const base = developmentUrl.endsWith('/') ? developmentUrl : `${developmentUrl}/`
    return { kind: 'url', url: new URL('complete-note.html', base).href }
  }
  return { kind: 'file', filePath: path.join(__dirname, '../dist/complete-note.html') }
}

const completeNoteWindowHost = createCompleteNoteWindowHost({
  BrowserWindow,
  shell,
  preloadPath: path.join(__dirname, 'preload.cjs'),
  partition: 'easy-note-complete-note',
  resolvePage: resolveCompleteNotePage,
  stripMenu: stripWindowMenu,
})

ipcMain.handle('easy-note:complete-note:open', async (_event, input) => {
  const noteWindow = await completeNoteWindowHost.open(input)
  if (completeNoteWindows.has(noteWindow)) return
  completeNoteWindows.add(noteWindow)
  noteWindow.on('closed', () => completeNoteWindows.delete(noteWindow))
})

ipcMain.handle('easy-note:complete-note:read', async (event) => completeNoteWindowHost.read(event.sender))

ipcMain.handle('easy-note:complete-note:open-link', async (_event, { url }) => {
  if (typeof url !== 'string') throw new Error('链接无法打开')
  await completeNoteWindowHost.openLink(url)
})

ipcMain.handle('easy-note:complete-note:copy', async (_event, { content }) => {
  if (typeof content !== 'string') throw new Error('复制内容无效')
  clipboard.writeText(content)
})

ipcMain.handle('easy-note:complete-note:export', async (event, { filename, content }) => {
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

const { resolveApplicationIconPath } = require('../packages/en-envs/icon-paths.cjs')
const applicationIcon = resolveApplicationIconPath(path.join(__dirname, '..'))

function createWindow() {
  const window = new BrowserWindow({
    minWidth: 1280,
    minHeight: 800,
    width: 1440,
    height: 900,
    icon: applicationIcon,
    backgroundColor: '#141414',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      partition: appRendererPartition,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  stripWindowMenu(window)
  mainApplicationWindow = window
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
  window.webContents.on('did-start-navigation', (_event, _url, _isInPlace, _isMainFrame) => {
    if (_isMainFrame) cleanupWindowMedia()
  })
  window.on('closed', () => {
    cleanupWindowMedia()
    if (mainApplicationWindow === window) mainApplicationWindow = null
  })

  const developmentUrl = process.env.ELECTRON_RENDERER_URL
  if (developmentUrl) {
    window.loadURL(developmentUrl)
  } else {
    window.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  loadExternalEnvironment({ app, cwd: process.cwd(), dirname: __dirname, execPath: process.execPath })
  aiConfigController = createAiConfigController({ app })
  youtubeProxyController = createYouTubeProxyController({
    app,
    session,
    appRendererPartition,
    platformPartition,
  })
  await youtubeProxyController.applyToYouTubeSessions()
  setupMediaProtocol()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
  try {
    await database()
  } catch (cause) {
    console.error('本地数据库初始化失败', cause)
    try {
      fs.writeFileSync(path.join(app.getPath('userData'), 'database-error.log'), String(cause?.stack || cause))
    } catch {}
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})