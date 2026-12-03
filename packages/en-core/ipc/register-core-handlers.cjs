const { INVOKE_CHANNELS } = require('../generated/invoke-channels.cjs')
const { ipcErrorEnvelope } = require('../platform-session-runtime.cjs')
const { saveWorkspace, loadWorkspace } = require('../prisma/workspace.cjs')
const { MediaBridgeError } = require('../media-bridge.cjs')

function registerCoreHandlers({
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
}) {
  const {
    platformRequestKind,
    enrichYouTubePlatformRequestInit,
    isPlatformAuthenticationFailure,
    monitorPlatformSession,
    markPlatformSessionExpired,
    platformAuthenticationError,
    supportedPlatforms,
  } = platformSessionRuntime

  ipcMain.handle(INVOKE_CHANNELS.YOUTUBE_PROXY_GET, async () => {
    const youtubeProxyController = getYoutubeProxyController()
    if (!youtubeProxyController) throw new Error('YouTube 代理尚未初始化')
    return youtubeProxyController.load()
  })

  ipcMain.handle(INVOKE_CHANNELS.YOUTUBE_PROXY_SAVE, async (_event, value) => {
    const youtubeProxyController = getYoutubeProxyController()
    if (!youtubeProxyController) throw new Error('YouTube 代理尚未初始化')
    if (!value || typeof value !== 'object') throw new Error('YouTube 代理配置无效')
    return youtubeProxyController.save(value)
  })

  ipcMain.handle(INVOKE_CHANNELS.AI_CONFIG_GET, async () => getAiConfigController().getPublicView())

  ipcMain.handle(INVOKE_CHANNELS.AI_CONFIG_SAVE, async (_event, value) => {
    if (!value || typeof value !== 'object') throw new Error('AI 配置无效')
    return getAiConfigController().save(value)
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_FETCH, async (_event, input, init, sessionContext) => {
    if (
      typeof input !== 'string' ||
      !sessionContext ||
      !supportedPlatforms.has(sessionContext.platform) ||
      sessionContext.partition !== platformPartition(sessionContext.platform)
    ) {
      throw new Error('平台会话上下文无效')
    }
    const kind = platformRequestKind(sessionContext.platform, input)
    const platformSession = session.fromPartition(sessionContext.partition)
    monitorPlatformSession(sessionContext.platform, platformSession)
    let response
    try {
      response = await platformRequestPolicy.fetch(
        sessionContext.platform,
        kind,
        platformSession,
        input,
        enrichYouTubePlatformRequestInit(sessionContext.platform, kind, init),
      )
    } catch (error) {
      const failure = ipcErrorEnvelope(error)
      if (failure) return failure
      throw error
    }
    const body = await response.text()
    const headers = Object.fromEntries(response.headers.entries())
    if (isPlatformAuthenticationFailure(sessionContext.platform, input, response.status, headers, body)) {
      markPlatformSessionExpired(sessionContext.platform)
      return {
        __easyNoteError: { name: 'PlatformSessionError', kind: 'login-required', message: platformAuthenticationError },
      }
    }
    return {
      ok: response.ok,
      status: response.status,
      url: response.url,
      headers,
      body,
    }
  })

  ipcMain.handle(INVOKE_CHANNELS.MEDIA_OPEN, async (event, video, sessionContext) => {
    const sender = assertMediaCaller(event)
    try {
      const opened = await mediaBridge.open(video, sessionContext)
      if (sender.isDestroyed?.() || isMediaCallerStale(sender)) {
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

  ipcMain.handle(INVOKE_CHANNELS.MEDIA_CLOSE, async (event, handle) => {
    const sender = assertMediaCaller(event)
    if (typeof handle !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(handle)) throw new Error('媒体句柄无效')
    if (mediaHandleOwners.get(handle)?.sender !== sender) throw new Error('媒体句柄不属于当前调用方')
    mediaHandleOwners.delete(handle)
    await mediaBridge.close(handle)
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_SESSION_GET, async (_event, platform) => {
    if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
    return platformSessionStore.decryptPlatformSession(platform)
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_SESSION_SAVE, async (_event, sessionValue) => {
    if (
      !sessionValue ||
      !supportedPlatforms.has(sessionValue.platform) ||
      typeof sessionValue.session !== 'string' ||
      !sessionValue.session
    ) {
      throw new Error('平台会话无效')
    }
    if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，无法保存平台会话')
    platformSessionStore.encryptPlatformSession(sessionValue)
    const db = await database()
    const user = await db.localUser.upsert({
      where: { username: 'user' },
      create: { username: 'user' },
      update: {},
    })
    await db.platformBinding.upsert({
      where: { userId_platform: { userId: user.id, platform: sessionValue.platform } },
      create: { userId: user.id, platform: sessionValue.platform, sessionRef: 'secure-storage' },
      update: { sessionRef: 'secure-storage' },
    })
  })

  ipcMain.handle(INVOKE_CHANNELS.PLATFORM_SESSION_REMOVE, async (_event, platform) => {
    if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
    platformSessionStore.removePlatformSession(platform)
    const db = await database()
    const user = await db.localUser.findUnique({ where: { username: 'user' } })
    if (user) await db.platformBinding.deleteMany({ where: { userId: user.id, platform } })
  })

  ipcMain.handle(INVOKE_CHANNELS.WORKSPACE_SAVE, async (_event, { video, transcript }) =>
    saveWorkspace(await database(), video, transcript),
  )
  ipcMain.handle(INVOKE_CHANNELS.WORKSPACE_LOAD, async () => loadWorkspace(await database()))

  ipcMain.handle(INVOKE_CHANNELS.ANALYSIS_SAVE, async (_event, { video, transcript, analysisResult }) => {
    const db = await database()
    await saveWorkspace(db, video, transcript)
    const storedVideo = await db.video.findUnique({ where: { url: video.url } })
    if (!storedVideo || !analysisResult || !Array.isArray(analysisResult.highlights)) throw new Error('分析结果无效')
    const note =
      typeof analysisResult.note === 'string'
        ? { overview: analysisResult.note, keyPoints: [], actionItems: [], summary: analysisResult.note }
        : analysisResult.note
    await db.$transaction(async (tx) => {
      await tx.videoHighlight.deleteMany({ where: { videoId: storedVideo.id } })
      await tx.videoNote.deleteMany({ where: { videoId: storedVideo.id } })
      await tx.videoHighlight.createMany({
        data: analysisResult.highlights
          .slice(0, 10)
          .map((item) => ({
            videoId: storedVideo.id,
            startTime: item.startTime,
            title: item.title,
            description: item.description,
          })),
      })
      await tx.videoNote.create({
        data: {
          videoId: storedVideo.id,
          overview: note.overview,
          summary: note.summary,
          keyPoints: { create: note.keyPoints.map((item) => ({ text: item.text, timestamp: item.timestamp ?? null })) },
          actionItems: { create: note.actionItems.map((item) => ({ text: item })) },
        },
      })
    })
  })

  ipcMain.handle(INVOKE_CHANNELS.CONVERSATION_SAVE, async (_event, { video, conversation }) => {
    const db = await database()
    const storedVideo = await db.video.findUnique({ where: { url: video.url } })
    if (!storedVideo || !Array.isArray(conversation)) throw new Error('笔记对话数据无效')
    await db.noteConversation.upsert({
      where: { videoId: storedVideo.id },
      create: {
        videoId: storedVideo.id,
        messages: {
          create: conversation.map((item, sequence) => ({ role: item.role, content: item.content, sequence })),
        },
      },
      update: {
        messages: {
          deleteMany: {},
          create: conversation.map((item, sequence) => ({ role: item.role, content: item.content, sequence })),
        },
      },
    })
  })

  ipcMain.handle(INVOKE_CHANNELS.DATA_CLEAR, async () => {
    const db = await database()
    await db.$transaction(async (tx) => {
      await tx.workspace.deleteMany()
      await tx.video.deleteMany()
      await tx.platformBinding.deleteMany()
      await tx.localUser.deleteMany()
    })
    platformSessionStore.clearPlatformSessionsFile()
  })

  ipcMain.handle(INVOKE_CHANNELS.DEEPSEEK_ANALYZE, async (_event, input) => {
    if (!input || typeof input.transcript !== 'string' || !input.video) throw new Error('视频请求输入无效')
    return getNoteRunBridge().analyze(input)
  })
  ipcMain.handle(INVOKE_CHANNELS.DEEPSEEK_ASK, async (_event, input) => {
    if (!input || typeof input.transcript !== 'string' || !input.video) throw new Error('视频请求输入无效')
    return getNoteRunBridge().ask(input)
  })
  ipcMain.handle(INVOKE_CHANNELS.NOTE_TIDY, async (_event, input) => {
    if (!input || !input.video || !input.note) throw new Error('整理笔记输入无效')
    return getNoteRunBridge().tidyNote(input)
  })
  ipcMain.handle(INVOKE_CHANNELS.SUBTITLE_TRANSLATE, async (_event, input) => {
    try {
      return await getNoteRunBridge().translateSubtitles(input)
    } catch {
      // Do not surface provider errors that might contain request details.
      throw new Error('AI 字幕翻译失败')
    }
  })
  ipcMain.handle(INVOKE_CHANNELS.NOTE_RUN_CANCEL, async (_event, { videoUrl }) => {
    if (typeof videoUrl !== 'string' || !videoUrl.trim()) throw new Error('视频地址无效')
    await getNoteRunBridge().cancel(videoUrl)
  })
}

module.exports = { registerCoreHandlers, MediaBridgeError }