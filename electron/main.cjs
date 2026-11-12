const { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, safeStorage, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { loadExternalEnvironment } = require('./config.cjs')
const { createMediaBridge, MediaBridgeError } = require('./media-bridge.cjs')
const { createMediaProtocolHandler } = require('./media-protocol.cjs')
const { createPlatformRequestPolicy, PlatformRequestPolicyError } = require('./platform-request-policy.cjs')
const { closeWindowMediaHandles } = require('./window-media-cleanup.cjs')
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
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      partition: platformPartition(platform),
    },
  })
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

function safePlatformRequestInit(init) {
  if (!init || typeof init !== 'object') return init
  const headers = new Headers(init.headers)
  for (const name of ['cookie', 'authorization', 'proxy-authorization']) headers.delete(name)
  return { ...init, headers }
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

ipcMain.handle('easy-note:platform-fetch', async (_event, input, init, sessionContext) => {
  if (typeof input !== 'string' || !sessionContext || !supportedPlatforms.has(sessionContext.platform) || sessionContext.partition !== platformPartition(sessionContext.platform)) throw new Error('平台会话上下文无效')
  const kind = platformRequestKind(sessionContext.platform, input)
  const platformSession = session.fromPartition(sessionContext.partition)
  monitorPlatformSession(sessionContext.platform, platformSession)
  let response
  try {
    response = await platformRequestPolicy.fetch(sessionContext.platform, kind, platformSession, input, safePlatformRequestInit(init))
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

ipcMain.handle('easy-note:platform-browser:open', async (_event, platform) => {
  createPlatformBrowserWindow(platform)
})

ipcMain.handle('easy-note:platform-browser:login', async (_event, platform) => {
  createPlatformBrowserWindow(platform)
  await waitForPlatformBrowserClose(platform)
  const platformSession = session.fromPartition(platformPartition(platform))
  if (!await hasAuthenticatedPlatformCookie(platform, platformSession)) throw new Error(`未检测到 ${platform} 登录状态，请在平台页面完成网页登录后再关闭窗口`)
  clearPlatformSessionExpired(platform)
  return { ...browserSession(platform), session: `electron-platform-cookie:${platform}:${randomUUID()}` }
})

ipcMain.handle('easy-note:platform-browser:select', async (_event, platform) => {
  const state = createPlatformBrowserWindow(platform)
  const snapshot = await waitForPlatformBrowserClose(platform)
  if (isPlatformSessionExpired(platform)) throw new Error(platformAuthenticationError)
  return platformVideoFromUrl(platform, snapshot.url, snapshot.title)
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

async function requestDeepSeek(input, mode) {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  if (!apiKey) throw new Error('DeepSeek API Key 未配置，请在外部配置中设置 DEEPSEEK_API_KEY')
  if (!input || typeof input.transcript !== 'string' || !input.video) throw new Error('视频请求输入无效')
  const endpoint = process.env.DEEPSEEK_API_ENDPOINT || 'https://api.deepseek.com/chat/completions'
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash'
  const isAnalysis = mode === 'analyze'
  const messages = isAnalysis
    ? [
        { role: 'system', content: '你是视频笔记助手。请默认使用中文，保留必要原文和专有名词。只返回 JSON。' },
        { role: 'user', content: JSON.stringify({ task: '根据带时间字幕生成约 5–8 条视频看点（最多 10 条）和结构化视频笔记', video: { title: input.video.title, platform: input.video.platform }, transcript: input.transcript, output: { highlights: [{ startTime: 'number', title: 'string', description: 'string' }], note: { overview: 'string', keyPoints: [{ text: 'string', timestamp: 'number，可选' }], actionItems: ['string'], summary: 'string' } } }) },
      ]
    : [
        { role: 'system', content: '你是视频笔记助手。请根据视频字幕用中文回答用户问题，不要修改或重写原始视频笔记。' },
        ...(Array.isArray(input.history) ? input.history : []).map((message) => ({ role: message.role, content: message.content })),
        { role: 'user', content: JSON.stringify({ task: '回答围绕当前视频的追问', video: { title: input.video.title, platform: input.video.platform }, transcript: input.transcript, question: input.question }) },
      ]
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, temperature: isAnalysis ? 0.2 : 0.3, ...(isAnalysis ? { response_format: { type: 'json_object' } } : {}), messages }),
  })
  if (!response.ok) throw new Error(`DeepSeek 服务请求失败（HTTP ${response.status}）`)
  let payload
  try { payload = await response.json() } catch { throw new Error('DeepSeek 返回内容格式无效') }
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || (!isAnalysis && !content.trim())) throw new Error('DeepSeek 返回内容格式无效')
  if (!isAnalysis) return content.trim()
  let parsed
  try { parsed = JSON.parse(content.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim()) } catch { throw new Error('DeepSeek 返回内容不是有效 JSON') }
  return validateDeepSeekAnalysisResult(parsed)
}

function validateDeepSeekAnalysisResult(value) {
  if (!value || typeof value !== 'object') throw new Error('DeepSeek 分析结果格式无效')
  if (!Array.isArray(value.highlights)) throw new Error('DeepSeek 视频看点格式无效')
  const highlights = value.highlights.map((item) => {
    if (!item || typeof item !== 'object' || typeof item.startTime !== 'number' || !Number.isFinite(item.startTime) || typeof item.title !== 'string' || typeof item.description !== 'string') throw new Error('DeepSeek 视频看点格式无效')
    return { startTime: Math.max(0, item.startTime), title: item.title, description: item.description }
  }).slice(0, 10)
  const note = value.note
  if (!note || typeof note !== 'object' || typeof note.overview !== 'string' || typeof note.summary !== 'string' || !Array.isArray(note.keyPoints) || !Array.isArray(note.actionItems)) throw new Error('DeepSeek 视频笔记格式无效')
  const keyPoints = note.keyPoints.map((item) => {
    if (!item || typeof item !== 'object' || typeof item.text !== 'string' || (item.timestamp !== undefined && (typeof item.timestamp !== 'number' || !Number.isFinite(item.timestamp)))) throw new Error('DeepSeek 核心观点格式无效')
    return { text: item.text, ...(typeof item.timestamp === 'number' ? { timestamp: Math.max(0, item.timestamp) } : {}) }
  })
  if (note.actionItems.some((item) => typeof item !== 'string')) throw new Error('DeepSeek 行动清单格式无效')
  return { highlights, note: { overview: note.overview, keyPoints, actionItems: note.actionItems, summary: note.summary } }
}

ipcMain.handle('easy-note:deepseek-analyze', async (_event, input) => requestDeepSeek(input, 'analyze'))
ipcMain.handle('easy-note:deepseek-ask', async (_event, input) => requestDeepSeek(input, 'ask'))

function escapeHtml(value) {
  return value.replace(/[&<>\"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[character])
}

function completeNoteWindowHtml({ video, markdown, filename }) {
  const serializedMarkdown = JSON.stringify(markdown).replace(/</g, '\\u003c')
  const serializedFilename = JSON.stringify(filename).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>完整笔记 - ${escapeHtml(video.title)}</title><style>body{margin:0;padding:32px;color:#1c2530;background:#f4f7fa;font:16px/1.65 Arial,"Microsoft YaHei",sans-serif}main{max-width:900px;margin:0 auto;padding:28px;border:1px solid #dce8f5;border-radius:16px;background:#fff;box-shadow:0 24px 70px rgb(28 37 48 / 12%)}header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;border-bottom:1px solid #e2eaf3}h1{margin:0 0 20px;font-size:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}button{padding:9px 14px;border:1px solid #cbd7e3;border-radius:8px;color:#245c9e;background:#fff;font:inherit;cursor:pointer}button:hover{background:#edf5ff}.actions{display:flex;gap:8px;flex-wrap:wrap}.status{min-height:1.4em;color:#b42318;font-size:14px}</style></head><body><main><header><div><p>完整笔记</p><h1>${escapeHtml(video.title)}</h1></div><button type="button" onclick="window.close()">关闭</button></header><div class="actions"><button type="button" id="copy">复制完整笔记</button><button type="button" id="export">导出 Markdown</button></div><p class="status" id="status" role="alert"></p><pre id="content">${escapeHtml(markdown)}</pre></main><script>const markdown=${serializedMarkdown};const status=document.getElementById('status');document.getElementById('copy').onclick=async()=>{try{await window.easyNote.completeNote.copy(markdown);status.textContent='已复制'}catch(error){status.textContent='复制失败：'+(error.message||'当前环境不支持复制')}};document.getElementById('export').onclick=async()=>{try{await window.easyNote.completeNote.exportMarkdown(${serializedFilename},markdown);status.textContent='已导出'}catch(error){status.textContent='导出失败：'+(error.message||'无法保存 Markdown 文件')}}</script></body></html>`
}

ipcMain.handle('easy-note:complete-note:open', async (_event, input) => {
  if (!input || !input.video || typeof input.video.title !== 'string' || typeof input.markdown !== 'string' || typeof input.filename !== 'string') throw new Error('完整笔记窗口内容无效')
  const noteWindow = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    title: `完整笔记 - ${input.video.title}`,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.cjs') },
  })
  completeNoteWindows.add(noteWindow)
  noteWindow.on('closed', () => completeNoteWindows.delete(noteWindow))
  await noteWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(completeNoteWindowHtml(input))}`)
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

function createWindow() {
  const window = new BrowserWindow({
    minWidth: 1280,
    minHeight: 800,
    width: 1440,
    height: 900,
    backgroundColor: '#f4f7fa',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      partition: appRendererPartition,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  mainApplicationWindow = window
  const windowWebContents = window.webContents
  if (typeof window.webContents.setWindowOpenHandler === 'function') {
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  }
  window.on('closed', () => {
    void closeWindowMediaHandles(mediaHandleOwners, windowWebContents, mediaBridge)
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
  loadExternalEnvironment({ app, cwd: process.cwd(), dirname: __dirname, execPath: process.execPath })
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
