const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, safeStorage, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { loadExternalEnvironment } = require('./config.cjs')
const { createMediaBridge, MediaBridgeError } = require('./media-bridge.cjs')
const { createMediaProtocolHandler } = require('./media-protocol.cjs')
const { createPlatformRequestPolicy, PlatformRequestPolicyError } = require('./platform-request-policy.cjs')
const { closeWindowMediaHandles } = require('./window-media-cleanup.cjs')
const { createYouTubeProxyController } = require('./youtube-proxy.cjs')
const { createAiConfigController } = require('./ai-config.cjs')
const { createNoteRunBridge } = require('./note-run-bridge.cjs')
const { attachWorkspaceGuestNavigation } = require('./workspace-guest-navigation.cjs')
const { createCompleteNoteWindowHost } = require('./complete-note-window.cjs')
const generatedPrismaClient = path.join(process.resourcesPath || '', 'node_modules/.prisma/client/default.js')
const { PrismaClient } = require(fs.existsSync(generatedPrismaClient) ? generatedPrismaClient : '@prisma/client')
const bundledPrismaEngine = path.join(process.resourcesPath || '', 'prisma-engine/query_engine-windows.dll.node')
if (fs.existsSync(bundledPrismaEngine)) process.env.PRISMA_QUERY_ENGINE_LIBRARY = bundledPrismaEngine


const platformSessionFile = () => path.join(app.getPath('userData'), 'platform-sessions.json')
const workspaceDatabaseFile = () => path.join(app.getPath('userData'), 'easy-note.sqlite')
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
let databasePromise
let youtubeProxyController = null
let aiConfigController = null
let noteRunBridge = null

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

function stripWindowMenu(window) {
  if (typeof window.setMenuBarVisibility === 'function') window.setMenuBarVisibility(false)
  if (typeof window.removeMenu === 'function') window.removeMenu()
}

if (protocol?.registerSchemesAsPrivileged) {
  protocol.registerSchemesAsPrivileged([{
    scheme: 'easy-note-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  }])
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
  monitorPlatformSession(platform, window.webContents.session)
  const updateUrl = (_event, url) => { state.url = url }
  window.webContents.on('did-navigate', updateUrl)
  window.webContents.on('did-navigate-in-page', updateUrl)
  window.webContents.on('page-title-updated', (_event, title) => { if (title.trim()) state.title = title.trim() })
  window.on('closed', () => {
    platformBrowserWindows.delete(platform)
    const snapshot = { url: state.url, title: state.title, window }
    state.closeWaiters.splice(0).forEach((resolve) => resolve(snapshot))
  })
  window.loadURL(platformHomepages[platform]).catch(() => undefined)
  return state
}

function waitForPlatformBrowserClose(platform) {
  const state = createPlatformBrowserWindow(platform)
  return new Promise((resolve) => state.closeWaiters.push(resolve))
}

function platformVideoFromUrl(platform, url, title) {
  let parsed
  try { parsed = new URL(url) } catch { throw new Error(`请选择有效的 ${platform} 视频页面`) }
  const hostname = parsed.hostname.toLowerCase()
  if (platform === 'YouTube' && (hostname === 'youtube.com' || hostname.endsWith('.youtube.com') || hostname === 'youtu.be')) {
    const id = hostname === 'youtu.be' ? parsed.pathname.slice(1).split('/')[0] : parsed.searchParams.get('v') || parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1]
    if (id) return { url, title: title || 'YouTube 视频', platform, platformVideoId: id }
  }
  if (platform === 'Bilibili' && (hostname === 'bilibili.com' || hostname.endsWith('.bilibili.com'))) {
    const id = parsed.pathname.match(/^\/video\/([^/?]+)/)?.[1]
    if (id) return { url, title: title || 'Bilibili 视频', platform, platformVideoId: id }
  }
  throw new Error(`当前页面不是可选择的 ${platform} 视频，请打开视频详情页后关闭浏览窗口确认`)
}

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
const expiredPlatforms = new Set()
const platformSessionMonitors = new WeakSet()
const platformAuthenticationError = '平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留'

function markPlatformSessionExpired(platform) {
  expiredPlatforms.add(platform)
  if (typeof BrowserWindow.getAllWindows === 'function') {
    BrowserWindow.getAllWindows().forEach((window) => window.webContents.send('easy-note:platform-session:expired', platform))
  }
  const stored = decryptPlatformSession(platform)
  if (!stored || stored.expired === true) return
  const sessions = readPlatformSessions()
  sessions[platform] = safeStorage.encryptString(JSON.stringify({ ...stored, expired: true, expiresAt: Date.now() })).toString('base64')
  writePlatformSessions(sessions)
}

function clearPlatformSessionExpired(platform) {
  expiredPlatforms.delete(platform)
  const stored = decryptPlatformSession(platform)
  if (!stored || stored.expired !== true) return
  const sessions = readPlatformSessions()
  const { expired: _expired, expiresAt: _expiresAt, ...active } = stored
  sessions[platform] = safeStorage.encryptString(JSON.stringify(active)).toString('base64')
  writePlatformSessions(sessions)
}

function isPlatformSessionExpired(platform) {
  if (expiredPlatforms.has(platform)) return true
  const stored = decryptPlatformSession(platform)
  return Boolean(stored?.expired || (stored?.expiresAt !== undefined && stored.expiresAt <= Date.now()))
}

function isPlatformUrl(platform, input) {
  try {
    const parsed = new URL(input)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    return platformHosts[platform].some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`))
  } catch {
    return false
  }
}

function isPlatformAuthenticationEndpoint(platform, input) {
  try {
    const parsed = new URL(input)
    return isPlatformUrl(platform, input) && platformAuthenticationPathPrefixes[platform].some((prefix) => prefix.endsWith('/') ? parsed.pathname.startsWith(prefix) : parsed.pathname === prefix)
  } catch {
    return false
  }
}

function platformRequestKind(platform, input) {
  for (const kind of platformRequestKinds) {
    try {
      platformRequestPolicy.validate(platform, kind, input)
      return kind
    } catch (error) {
      if (!(error instanceof PlatformRequestPolicyError)) throw error
    }
  }
  throw new PlatformRequestPolicyError('blocked-request', '平台请求地址不受支持')
}

function platformRequestErrorPayload(error) {
  if (error instanceof PlatformRequestPolicyError) return { name: error.name, kind: error.kind, message: error.message }
  return error
}

function ipcErrorEnvelope(error) {
  const payload = error instanceof PlatformRequestPolicyError
    ? platformRequestErrorPayload(error)
    : error instanceof MediaBridgeError
      ? mediaErrorPayload(error)
      : error && typeof error === 'object' && typeof error.kind === 'string'
        ? { name: typeof error.name === 'string' ? error.name : 'PlatformBridgeError', kind: error.kind, message: typeof error.message === 'string' ? error.message : '平台请求失败' }
        : null
  return payload ? { __easyNoteError: payload } : null
}

const youtubeBrowserUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function safePlatformRequestInit(init) {
  if (!init || typeof init !== 'object') return init
  const headers = new Headers(init.headers)
  for (const name of ['cookie', 'authorization', 'proxy-authorization']) headers.delete(name)
  return { ...init, headers }
}

function enrichYouTubePlatformRequestInit(platform, kind, init) {
  const next = safePlatformRequestInit(init ?? {})
  if (platform !== 'YouTube') return next
  const headers = new Headers(next.headers)
  if (!headers.has('User-Agent')) headers.set('User-Agent', youtubeBrowserUserAgent)
  if ((kind === 'page' || kind === 'api' || kind === 'subtitle') && !headers.has('Accept-Language')) {
    headers.set('Accept-Language', 'zh-CN,zh;q=0.9,en;q=0.8')
  }
  return { ...next, headers }
}

function hasAuthenticationChallenge(headers) {
  return Object.entries(headers || {}).some(([name, values]) => name.toLowerCase() === 'www-authenticate' && (Array.isArray(values) ? values.length > 0 : Boolean(values)))
}

function hasExplicitAuthenticationFailure(body) {
  if (typeof body !== 'string' || !body) return false
  if (/(?:\"code\"|\"status\")\s*:\s*-101\b/i.test(body)) return true
  return /(?:登录已失效|会话已过期|认证已失效|账号未登录|LOGIN_REQUIRED|UNAUTHENTICATED|AUTHENTICATION_REQUIRED)/i.test(body)
}

function isPlatformAuthenticationFailure(platform, input, statusCode, headers, body) {
  if (!isPlatformUrl(platform, input)) return false
  if (hasExplicitAuthenticationFailure(body)) return true
  if (statusCode !== 401 && statusCode !== 403) return false
  return isPlatformAuthenticationEndpoint(platform, input) || hasAuthenticationChallenge(headers)
}

function monitorPlatformSession(platform, platformSession) {
  if (!platformSession?.webRequest || platformSessionMonitors.has(platformSession)) return
  platformSessionMonitors.add(platformSession)
  platformSession.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, (details, callback) => {
    if (isPlatformAuthenticationFailure(platform, details.url, details.statusCode, details.responseHeaders)) markPlatformSessionExpired(platform)
    callback({})
  })
}

async function hasAuthenticatedPlatformCookie(platform, windowOrSession) {
  const cookies = await (windowOrSession.webContents ? windowOrSession.webContents.session : windowOrSession).cookies.get({})
  return cookies.some((cookie) => authenticatedCookieNames[platform].has(cookie.name))
}

function browserSession(platform) {
  return {
    platform,
    session: `electron-platform-cookie:${platform}`,
    sessionContext: { platform, partition: platformPartition(platform) },
  }
}

ipcMain.handle('easy-note:youtube-proxy:get', async () => {
  if (!youtubeProxyController) throw new Error('YouTube 代理尚未初始化')
  return youtubeProxyController.load()
})

ipcMain.handle('easy-note:youtube-proxy:save', async (_event, value) => {
  if (!youtubeProxyController) throw new Error('YouTube 代理尚未初始化')
  if (!value || typeof value !== 'object') throw new Error('YouTube 代理配置无效')
  return youtubeProxyController.save(value)
})

ipcMain.handle('easy-note:ai-config:get', async () => getAiConfigController().getPublicView())

ipcMain.handle('easy-note:ai-config:save', async (_event, value) => {
  if (!value || typeof value !== 'object') throw new Error('AI 配置无效')
  return getAiConfigController().save(value)
})

ipcMain.handle('easy-note:platform-fetch', async (_event, input, init, sessionContext) => {
  if (typeof input !== 'string' || !sessionContext || !supportedPlatforms.has(sessionContext.platform) || sessionContext.partition !== platformPartition(sessionContext.platform)) throw new Error('平台会话上下文无效')
  const kind = platformRequestKind(sessionContext.platform, input)
  const platformSession = session.fromPartition(sessionContext.partition)
  monitorPlatformSession(sessionContext.platform, platformSession)
  let response
  try {
    response = await platformRequestPolicy.fetch(sessionContext.platform, kind, platformSession, input, enrichYouTubePlatformRequestInit(sessionContext.platform, kind, init))
  } catch (error) {
    const failure = ipcErrorEnvelope(error)
    if (failure) return failure
    throw error
  }
  const body = await response.text()
  const headers = Object.fromEntries(response.headers.entries())
  if (isPlatformAuthenticationFailure(sessionContext.platform, input, response.status, headers, body)) {
    markPlatformSessionExpired(sessionContext.platform)
    return { __easyNoteError: { name: 'PlatformSessionError', kind: 'login-required', message: platformAuthenticationError } }
  }
  return {
    ok: response.ok,
    status: response.status,
    url: response.url,
    headers,
    body,
  }
})

function assertMediaCaller(event) {
  const sender = event?.sender
  if (!sender || typeof sender !== 'object' || sender.isDestroyed?.()) throw new Error('媒体桥调用方无效')
  if (!mainApplicationWindow && typeof sender.isDestroyed !== 'function') return sender
  const owner = typeof BrowserWindow.fromWebContents === 'function' ? BrowserWindow.fromWebContents(sender) : null
  if (!mainApplicationWindow || owner !== mainApplicationWindow || mainApplicationWindow.webContents !== sender || owner.isDestroyed?.()) throw new Error('媒体桥仅允许主应用 renderer 调用')
  return sender
}

function applicationRendererOrigin() {
  const developmentUrl = process.env.ELECTRON_RENDERER_URL
  if (!developmentUrl) return 'file://'
  try { return new URL(developmentUrl).origin } catch { return '' }
}

function mediaErrorPayload(error) {
  if (error instanceof MediaBridgeError) return { name: error.name, kind: error.kind, message: error.message }
  return error
}

ipcMain.handle('easy-note:media:open', async (event, video, sessionContext) => {
  const sender = assertMediaCaller(event)
  try {
    const opened = await mediaBridge.open(video, sessionContext)
    if (sender.isDestroyed?.() || (mainApplicationWindow && (mainApplicationWindow.webContents !== sender || mainApplicationWindow.isDestroyed?.()))) {
      await mediaBridge.close(opened.handle).catch(() => undefined)
      throw new Error('媒体桥调用方已销毁')
    }
    mediaHandleOwners.set(opened.handle, { sender, origin: applicationRendererOrigin() })
    return opened
  } catch (error) {
    const failure = ipcErrorEnvelope(error)
    if (failure) return failure
    throw error
  }
})

ipcMain.handle('easy-note:media:close', async (event, handle) => {
  const sender = assertMediaCaller(event)
  if (typeof handle !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(handle)) throw new Error('媒体句柄无效')
  if (mediaHandleOwners.get(handle)?.sender !== sender) throw new Error('媒体句柄不属于当前调用方')
  mediaHandleOwners.delete(handle)
  await mediaBridge.close(handle)
})

function registerMediaProtocol() {
  const appProtocol = session.fromPartition(appRendererPartition).protocol
  if (!appProtocol || typeof appProtocol.handle !== 'function') return
  const handler = createMediaProtocolHandler({
    bridge: mediaBridge,
    owners: mediaHandleOwners,
    isAuthorizedRequest: (request, owner) => Boolean(
      mainApplicationWindow && !mainApplicationWindow.isDestroyed() &&
      mainApplicationWindow.webContents === owner.sender &&
      request.initiatorOrigin === owner.origin,
    ),
  })
  appProtocol.handle('easy-note-media', handler)
}

ipcMain.handle('easy-note:platform-browser:open', async () => undefined)

ipcMain.handle('easy-note:platform-browser:login', async (_event, platform) => {
  assertSupportedPlatform(platform)
  const platformSession = session.fromPartition(platformPartition(platform))
  monitorPlatformSession(platform, platformSession)
  if (!await hasAuthenticatedPlatformCookie(platform, platformSession)) {
    throw new Error(`未检测到 ${platform} 登录状态，请在工作区网页中完成登录后再确认绑定`)
  }
  clearPlatformSessionExpired(platform)
  return { ...browserSession(platform), session: `electron-platform-cookie:${platform}:${randomUUID()}` }
})

ipcMain.handle('easy-note:platform-browser:select', async (_event, platform) => {
  assertSupportedPlatform(platform)
  if (isPlatformSessionExpired(platform)) throw new Error(platformAuthenticationError)
  throw new Error(`请在工作区主区域打开 ${platform} 视频详情页后加载视频`)
})

ipcMain.handle('easy-note:platform-browser:get-session', async (_event, platform) => {
  assertSupportedPlatform(platform)
  const platformSession = session.fromPartition(platformPartition(platform))
  monitorPlatformSession(platform, platformSession)
  if (isPlatformSessionExpired(platform)) return { ...browserSession(platform), expired: true }
  if (await hasAuthenticatedPlatformCookie(platform, platformSession)) return browserSession(platform)
  return null
})

ipcMain.handle('easy-note:platform-browser:unbind', async (_event, platform) => {
  assertSupportedPlatform(platform)
  const state = platformBrowserWindows.get(platform)
  if (state && !state.window.isDestroyed()) state.window.close()
  const platformSession = session.fromPartition(platformPartition(platform))
  await platformSession.clearStorageData({ storages: ['cookies', 'localstorage', 'serviceworkers'] })
  clearPlatformSessionExpired(platform)
})

async function database() {
  if (!databasePromise) {
    const client = new PrismaClient({ datasources: { db: { url: `file:${workspaceDatabaseFile()}` } } })
    databasePromise = initializeDatabase(client).then(() => client)
  }
  return databasePromise
}

async function initializeDatabase(client) {
  await client.$connect()
  await client.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "_easy_note_migrations" ("name" TEXT NOT NULL PRIMARY KEY, "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)')
  const migrationRoot = [
    path.join(__dirname, '../prisma/migrations'),
    path.join(process.resourcesPath || '', 'prisma/migrations'),
  ].find((candidate) => fs.existsSync(candidate))
  if (!migrationRoot) throw new Error('Prisma migration files not found')
  const migrations = fs.readdirSync(migrationRoot).filter((name) => name !== 'migration_lock.toml').sort()
  for (const name of migrations) {
    const applied = await client.$queryRawUnsafe('SELECT "name" FROM "_easy_note_migrations" WHERE "name" = ?', name)
    if (applied.length) continue
    const sql = fs.readFileSync(path.join(migrationRoot, name, 'migration.sql'), 'utf8')
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map((value) => value.replace(/--[^\n]*/g, '').trim()).filter(Boolean)) {
      await client.$executeRawUnsafe(statement)
    }
    await client.$executeRawUnsafe('INSERT INTO "_easy_note_migrations" ("name") VALUES (?)', name)
  }
}

function readPlatformSessions() {
  try {
    const value = JSON.parse(fs.readFileSync(platformSessionFile(), 'utf8'))
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function writePlatformSessions(value) {
  fs.mkdirSync(path.dirname(platformSessionFile()), { recursive: true })
  fs.writeFileSync(platformSessionFile(), JSON.stringify(value), { mode: 0o600 })
}

function decryptPlatformSession(platform) {
  const encrypted = readPlatformSessions()[platform]
  if (typeof encrypted !== 'string' || !safeStorage.isEncryptionAvailable()) return null
  try {
    return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, 'base64')))
  } catch {
    return null
  }
}

ipcMain.handle('easy-note:platform-session:get', async (_event, platform) => {
  if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
  return decryptPlatformSession(platform)
})

ipcMain.handle('easy-note:platform-session:save', async (_event, session) => {
  if (!session || !supportedPlatforms.has(session.platform) || typeof session.session !== 'string' || !session.session) throw new Error('平台会话无效')
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，无法保存平台会话')
  const sessions = readPlatformSessions()
  sessions[session.platform] = safeStorage.encryptString(JSON.stringify(session)).toString('base64')
  writePlatformSessions(sessions)
  const db = await database()
  const user = await db.localUser.upsert({ where: { username: 'user' }, create: { username: 'user' }, update: {} })
  await db.platformBinding.upsert({ where: { userId_platform: { userId: user.id, platform: session.platform } }, create: { userId: user.id, platform: session.platform, sessionRef: 'secure-storage' }, update: { sessionRef: 'secure-storage' } })
})

ipcMain.handle('easy-note:platform-session:remove', async (_event, platform) => {
  if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
  const sessions = readPlatformSessions()
  delete sessions[platform]
  writePlatformSessions(sessions)
  const db = await database()
  const user = await db.localUser.findUnique({ where: { username: 'user' } })
  if (user) await db.platformBinding.deleteMany({ where: { userId: user.id, platform } })
})

async function upsertVideo(db, video) {
  if (!video || typeof video.url !== 'string' || typeof video.title !== 'string' || typeof video.platform !== 'string') throw new Error('视频数据无效')
  return db.video.upsert({
    where: { url: video.url },
    create: { url: video.url, title: video.title, platform: video.platform, author: typeof video.author === 'string' ? video.author : null, duration: typeof video.duration === 'number' ? video.duration : null, platformVideoId: video.platformVideoId || null, platformContentId: video.platformContentId || null },
    update: { title: video.title, platform: video.platform, author: typeof video.author === 'string' ? video.author : null, duration: typeof video.duration === 'number' ? video.duration : null, platformVideoId: video.platformVideoId || null, platformContentId: video.platformContentId || null },
  })
}

async function saveWorkspace(db, video, transcript) {
  if (!transcript || typeof transcript.language !== 'string' || typeof transcript.text !== 'string' || !Array.isArray(transcript.cues)) throw new Error('字幕数据无效')
  const user = await db.localUser.upsert({ where: { username: 'user' }, create: { username: 'user' }, update: {} })
  const storedVideo = await upsertVideo(db, video)
  await db.transcript.upsert({ where: { videoId: storedVideo.id }, create: { videoId: storedVideo.id, language: transcript.language, text: transcript.text, cuesJson: JSON.stringify(transcript.cues) }, update: { language: transcript.language, text: transcript.text, cuesJson: JSON.stringify(transcript.cues) } })
  await db.videoHighlight.deleteMany({ where: { videoId: storedVideo.id } })
  await db.videoNote.deleteMany({ where: { videoId: storedVideo.id } })
  await db.noteConversation.deleteMany({ where: { videoId: storedVideo.id } })
  await db.workspace.upsert({ where: { userId: user.id }, create: { userId: user.id, videoId: storedVideo.id }, update: { videoId: storedVideo.id } })
}

function videoReference(video) {
  return { url: video.url, title: video.title, platform: video.platform, ...(video.author ? { author: video.author } : {}), ...(video.duration === null ? {} : { duration: video.duration }), ...(video.platformVideoId ? { platformVideoId: video.platformVideoId } : {}), ...(video.platformContentId ? { platformContentId: video.platformContentId } : {}) }
}

async function loadWorkspace(db) {
  const user = await db.localUser.findUnique({ where: { username: 'user' }, include: { workspace: { include: { video: { include: { transcript: true, highlights: true, note: { include: { keyPoints: true, actionItems: true } }, conversation: { include: { messages: { orderBy: { sequence: 'asc' } } } } } } } } } })
  const video = user?.workspace?.video
  if (!video?.transcript) return null
  return {
    video: videoReference(video),
    transcript: { language: video.transcript.language, text: video.transcript.text, cues: JSON.parse(video.transcript.cuesJson) },
    analysisResult: video.note ? { highlights: video.highlights.map((item) => ({ startTime: item.startTime, title: item.title, description: item.description })), note: { overview: video.note.overview, keyPoints: video.note.keyPoints.map((item) => ({ text: item.text, ...(item.timestamp === null ? {} : { timestamp: item.timestamp }) })), actionItems: video.note.actionItems.map((item) => item.text), summary: video.note.summary } } : undefined,
    conversation: video.conversation?.messages.map((item) => ({ role: item.role, content: item.content })) || [],
  }
}

ipcMain.handle('easy-note:workspace:save', async (_event, { video, transcript }) => saveWorkspace(await database(), video, transcript))
ipcMain.handle('easy-note:workspace:load', async () => loadWorkspace(await database()))
ipcMain.handle('easy-note:analysis:save', async (_event, { video, transcript, analysisResult }) => {
  const db = await database()
  await saveWorkspace(db, video, transcript)
  const storedVideo = await db.video.findUnique({ where: { url: video.url } })
  if (!storedVideo || !analysisResult || !Array.isArray(analysisResult.highlights)) throw new Error('分析结果无效')
  const note = typeof analysisResult.note === 'string' ? { overview: analysisResult.note, keyPoints: [], actionItems: [], summary: analysisResult.note } : analysisResult.note
  await db.$transaction(async (tx) => {
    await tx.videoHighlight.deleteMany({ where: { videoId: storedVideo.id } })
    await tx.videoNote.deleteMany({ where: { videoId: storedVideo.id } })
    await tx.videoHighlight.createMany({ data: analysisResult.highlights.slice(0, 10).map((item) => ({ videoId: storedVideo.id, startTime: item.startTime, title: item.title, description: item.description })) })
    await tx.videoNote.create({ data: { videoId: storedVideo.id, overview: note.overview, summary: note.summary, keyPoints: { create: note.keyPoints.map((item) => ({ text: item.text, timestamp: item.timestamp ?? null })) }, actionItems: { create: note.actionItems.map((item) => ({ text: item })) } } })
  })
})
ipcMain.handle('easy-note:conversation:save', async (_event, { video, conversation }) => {
  const db = await database()
  const storedVideo = await db.video.findUnique({ where: { url: video.url } })
  if (!storedVideo || !Array.isArray(conversation)) throw new Error('笔记对话数据无效')
  await db.noteConversation.upsert({ where: { videoId: storedVideo.id }, create: { videoId: storedVideo.id, messages: { create: conversation.map((item, sequence) => ({ role: item.role, content: item.content, sequence })) } }, update: { messages: { deleteMany: {}, create: conversation.map((item, sequence) => ({ role: item.role, content: item.content, sequence })) } } })
})
ipcMain.handle('easy-note:data:clear', async () => {
  const db = await database()
  await db.$transaction(async (tx) => {
    await tx.workspace.deleteMany()
    await tx.video.deleteMany()
    await tx.platformBinding.deleteMany()
    await tx.localUser.deleteMany()
  })
  try { fs.unlinkSync(platformSessionFile()) } catch (cause) { if (cause.code !== 'ENOENT') throw cause }
})

ipcMain.handle('easy-note:markdown-export', async (event, { filename, content }) => {
  if (typeof filename !== 'string' || !filename.trim() || typeof content !== 'string') throw new Error('Markdown 导出内容无效')
  const owner = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(owner, {
    title: '导出 Markdown 笔记',
    defaultPath: filename,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  })
  if (result.canceled || !result.filePath) return
  await fs.promises.writeFile(result.filePath, content, 'utf8')
})

ipcMain.handle('easy-note:deepseek-analyze', async (_event, input) => {
  if (!input || typeof input.transcript !== 'string' || !input.video) throw new Error('视频请求输入无效')
  return getNoteRunBridge().analyze(input)
})
ipcMain.handle('easy-note:deepseek-ask', async (_event, input) => {
  if (!input || typeof input.transcript !== 'string' || !input.video) throw new Error('视频请求输入无效')
  return getNoteRunBridge().ask(input)
})
ipcMain.handle('easy-note:note-tidy', async (_event, input) => {
  if (!input || !input.video || !input.note) throw new Error('整理笔记输入无效')
  return getNoteRunBridge().tidyNote(input)
})
ipcMain.handle('easy-note:note-run-cancel', async (_event, { videoUrl }) => {
  if (typeof videoUrl !== 'string' || !videoUrl.trim()) throw new Error('视频地址无效')
  await getNoteRunBridge().cancel(videoUrl)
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
  if (typeof filename !== 'string' || !filename.trim() || typeof content !== 'string') throw new Error('Markdown 导出内容无效')
  const owner = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(owner, { title: '导出 Markdown 笔记', defaultPath: filename, filters: [{ name: 'Markdown', extensions: ['md'] }] })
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
  registerMediaProtocol()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
  try { await database() } catch (cause) {
    console.error('本地数据库初始化失败', cause)
    try { fs.writeFileSync(path.join(app.getPath('userData'), 'database-error.log'), String(cause?.stack || cause)) } catch {}
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
