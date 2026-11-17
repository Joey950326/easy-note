const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  protocol,
  safeStorage,
  session,
  shell,
} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { loadExternalEnvironment } = require('../../electron/config.cjs')
const { createMediaBridge } = require('../en-core/media-bridge.cjs')
const { createPlatformRequestPolicy } = require('../en-core/platform-request-policy.cjs')
const { createYouTubeProxyController } = require('../en-core/youtube-proxy.cjs')
const { createAiConfigController } = require('../en-core/ai-config.cjs')
const { createNoteRunBridge } = require('../en-core/note-run-bridge.cjs')
const { EVENT_CHANNELS } = require('../en-core/generated/invoke-channels.cjs')
const { createPrismaDatabase } = require('../en-core/prisma/database.cjs')
const { createPlatformSessionStore } = require('../en-core/platform-session-store.cjs')
const { createPlatformSessionRuntime } = require('../en-core/platform-session-runtime.cjs')
const { registerMediaProtocol } = require('../en-core/media-protocol-register.cjs')
const { resolveApplicationIconPath } = require('../en-envs/icon-paths.cjs')
const { createCompleteNoteWindowHost } = require('./complete-note-window.cjs')
const { createPlatformBrowserWindowsController } = require('./platform-browser-windows.cjs')
const { createApplicationWindowController } = require('./application-window.cjs')
const { registerIpcHandlers } = require('./ipc/register-ipc.cjs')

const electronDir = path.join(__dirname, '../../electron')
const repoRoot = path.join(__dirname, '../..')
const preloadPath = path.join(__dirname, 'preload/index.cjs')

const generatedPrismaClient = path.join(process.resourcesPath || '', 'node_modules/.prisma/client/default.js')
const { PrismaClient } = require(fs.existsSync(generatedPrismaClient) ? generatedPrismaClient : '@prisma/client')
const bundledPrismaEngine = path.join(process.resourcesPath || '', 'prisma-engine/query_engine-windows.dll.node')
if (fs.existsSync(bundledPrismaEngine)) process.env.PRISMA_QUERY_ENGINE_LIBRARY = bundledPrismaEngine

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

const platformRequestKinds = ['api', 'page', 'subtitle']
const appRendererPartition = 'persist:easy-note-app'
const completeNoteWindows = new Set()
const mediaHandleOwners = new Map()
const mediaBridge = createMediaBridge({ sessionForPartition: (partition) => session.fromPartition(partition) })
const platformRequestPolicy = createPlatformRequestPolicy({ maxRedirects: 3 })

let youtubeProxyController = null
let aiConfigController = null
let noteRunBridge = null
let mainApplicationWindowRef = null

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
      window.webContents.send(EVENT_CHANNELS.PLATFORM_SESSION_EXPIRED, platform),
    )
  }
}

const platformSessionRuntime = createPlatformSessionRuntime({
  supportedPlatforms: new Set(['Bilibili', 'YouTube']),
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
    path.join(repoRoot, 'prisma/migrations'),
    path.join(process.resourcesPath || '', 'prisma/migrations'),
  ],
})

const applicationWindow = createApplicationWindowController({
  BrowserWindow,
  path,
  applicationIcon: resolveApplicationIconPath(repoRoot),
  appRendererPartition,
  preloadPath,
  mediaBridge,
  mediaHandleOwners,
  onMainWindowChanged: (window) => {
    mainApplicationWindowRef = window
  },
})

const platformBrowser = createPlatformBrowserWindowsController({
  BrowserWindow,
  platformSessionRuntime,
  stripWindowMenu: applicationWindow.stripWindowMenu,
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

function browserSession(platform) {
  return {
    platform,
    session: `electron-platform-cookie:${platform}`,
    sessionContext: { platform, partition: platformBrowser.platformPartition(platform) },
  }
}

if (protocol?.registerSchemesAsPrivileged) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'easy-note-media',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ])
}

function resolveCompleteNotePage() {
  const developmentUrl = process.env.ELECTRON_RENDERER_URL
  if (developmentUrl) {
    const base = developmentUrl.endsWith('/') ? developmentUrl : `${developmentUrl}/`
    return { kind: 'url', url: new URL('complete-note.html', base).href }
  }
  return { kind: 'file', filePath: path.join(repoRoot, 'dist/complete-note.html') }
}

const completeNoteWindowHost = createCompleteNoteWindowHost({
  BrowserWindow,
  shell,
  preloadPath,
  partition: 'easy-note-complete-note',
  resolvePage: resolveCompleteNotePage,
  stripMenu: applicationWindow.stripWindowMenu,
})

registerIpcHandlers({
  coreDeps: {
    ipcMain,
    session,
    safeStorage,
    platformPartition: platformBrowser.platformPartition,
    platformRequestPolicy,
    platformSessionRuntime,
    platformSessionStore,
    mediaBridge,
    mediaHandleOwners,
    assertMediaCaller: applicationWindow.assertMediaCaller,
    isMediaCallerStale: applicationWindow.isMediaCallerStale,
    applicationRendererOrigin: applicationWindow.applicationRendererOrigin,
    getAiConfigController,
    getYoutubeProxyController,
    getNoteRunBridge,
    database,
  },
  windowDeps: {
    ipcMain,
    session,
    randomUUID,
    BrowserWindow,
    clipboard,
    dialog,
    fs,
    platformSessionRuntime,
    platformAuthenticationError,
    platformBrowserWindows: platformBrowser.platformBrowserWindows,
    assertSupportedPlatform: platformBrowser.assertSupportedPlatform,
    platformPartition: platformBrowser.platformPartition,
    browserSession,
    completeNoteWindowHost,
    completeNoteWindows,
  },
})

function setupMediaProtocol() {
  registerMediaProtocol({
    session,
    appRendererPartition,
    mediaBridge,
    mediaHandleOwners,
    isAuthorizedRequest: (request, owner) =>
      Boolean(
        mainApplicationWindowRef
        && !mainApplicationWindowRef.isDestroyed()
        && mainApplicationWindowRef.webContents === owner.sender
        && request.initiatorOrigin === owner.origin,
      ),
  })
}

function resolveMainLoadTarget() {
  const developmentUrl = process.env.ELECTRON_RENDERER_URL
  if (developmentUrl) return { kind: 'url', url: developmentUrl }
  return { kind: 'file', filePath: path.join(repoRoot, 'dist/index.html') }
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  loadExternalEnvironment({ app, cwd: process.cwd(), dirname: electronDir, execPath: process.execPath })
  aiConfigController = createAiConfigController({ app })
  youtubeProxyController = createYouTubeProxyController({
    app,
    session,
    appRendererPartition,
    platformPartition: platformBrowser.platformPartition,
  })
  await youtubeProxyController.applyToYouTubeSessions()
  setupMediaProtocol()
  applicationWindow.createWindow(resolveMainLoadTarget())
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) applicationWindow.createWindow(resolveMainLoadTarget())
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