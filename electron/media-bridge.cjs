const { randomUUID } = require('node:crypto')

const bilibiliPartition = 'persist:easy-note-platform-bilibili'
const allowedMediaHosts = ['bilibili.com', 'bilivideo.com', 'hdslb.com', 'mountaintoys.cn']
// Observed in authenticated Bilibili playurl; approve only this host, not its domain family.
const additionalMediaHost = 'upos-lcdn-cqgl01.solseed.cn'
const allowedMediaPorts = new Set(['', '443', '4483'])
const allowedResponseHeaders = ['content-type', 'content-length', 'accept-ranges', 'content-range']

class MediaBridgeError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'MediaBridgeError'
    this.kind = kind
  }
}

function fail(kind, message) {
  throw new MediaBridgeError(kind, message)
}

function isBilibiliHost(hostname) {
  const host = hostname.toLowerCase()
  return host === additionalMediaHost || allowedMediaHosts.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
}

function assertBilibiliUrl(input, message) {
  let parsed
  try { parsed = new URL(input) } catch { fail('unavailable', message) }
  if (parsed.protocol !== 'https:' || !isBilibiliHost(parsed.hostname) || !allowedMediaPorts.has(parsed.port) || parsed.username || parsed.password || parsed.hash) fail('permission-denied', message)
  return parsed
}

function assertRequestContext(video, sessionContext) {
  if (sessionContext?.platform !== 'Bilibili' || sessionContext.partition !== bilibiliPartition) fail('permission-denied', 'Bilibili 媒体会话分区无效')
  if (video?.platform !== 'Bilibili' || !video.platformVideoId || !video.platformContentId) fail('unavailable', 'Bilibili 视频身份不完整')
}

function headerValue(headers, name) {
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get(name) || undefined
  for (const [key, value] of typeof headers.entries === 'function' ? headers.entries() : Object.entries(headers)) {
    if (String(key).toLowerCase() === name.toLowerCase()) return Array.isArray(value) ? value.join(', ') : String(value)
  }
  return undefined
}

function responseHeaders(headers, mediaUrl) {
  const result = {}
  for (const name of allowedResponseHeaders) {
    const value = headerValue(headers, name)
    if (value) result[name] = value
  }
  if (!result['content-type']) result['content-type'] = /\.m4s(?:$|\?)/i.test(mediaUrl) ? 'video/mp4' : 'video/mp4'
  return result
}

function apiFailure(status, payload) {
  const code = payload && typeof payload === 'object' ? payload.code : undefined
  const message = payload && typeof payload === 'object' ? String(payload.message || payload.msg || '') : ''
  if (status === 401 || code === -101 || /未登录|登录|login|required|expired/i.test(message)) return new MediaBridgeError('login-required', 'Bilibili 播放需要登录或当前会话已过期')
  if (status === 403 || code === -403 || /无权|权限|permission|forbidden/i.test(message)) return new MediaBridgeError('permission-denied', '当前 Bilibili 会话无权播放该视频')
  if (code !== undefined && code !== 0) return new MediaBridgeError('unavailable', 'Bilibili 当前视频没有可用媒体')
  return null
}

async function mediaFailure(response) {
  const { status } = response
  if (status === 401) return new MediaBridgeError('login-required', 'Bilibili 会话已过期，请重新登录')
  if (status === 410) return new MediaBridgeError('expired-url', 'Bilibili 媒体地址已失效，请重新加载视频')
  if (status === 403) {
    let detail = ''
    try {
      if (typeof response.text === 'function') detail = await response.text()
      else if (typeof response.json === 'function') detail = JSON.stringify(await response.json())
    } catch {}
    if (/expired|expire|signature|signed\s*url|token\s*(?:has\s*)?expired|签名已失效|链接已过期|地址已过期/i.test(detail)) {
      return new MediaBridgeError('expired-url', 'Bilibili 媒体地址已失效，请重新加载视频')
    }
    return new MediaBridgeError('permission-denied', /无权|权限|forbidden|permission|access denied|会员|地区/i.test(detail)
      ? '当前 Bilibili 会话无权播放该视频'
      : 'Bilibili 媒体请求被拒绝，当前会话可能无权播放该视频')
  }
  if (status === 404) return new MediaBridgeError('unavailable', 'Bilibili 媒体地址不可用')
  if (status >= 500) return new MediaBridgeError('network', 'Bilibili 媒体网络请求失败')
  return null
}

function classifyMediaData(data) {
  if (!data || typeof data !== 'object') return fail('unavailable', 'Bilibili 没有返回可用媒体')
  const serialized = JSON.stringify(data)
  if (data.drm || /widevine|fairplay|playready|encrypted|drm/i.test(serialized)) fail('drm-unavailable', 'Bilibili 媒体受 DRM 保护，当前播放器不可用')
  const durl = Array.isArray(data.durl) ? data.durl : []
  const direct = durl.find((item) => item && typeof item.url === 'string' && item.url)
  if (direct) return direct.url
  if (data.dash) fail('unsupported-media', 'Bilibili 当前仅返回分离 DASH 媒体，播放器不支持安全复用')
  fail('unavailable', 'Bilibili 当前视频没有可用媒体')
}

function buildPlayUrl(endpoint, video) {
  const parsed = assertBilibiliUrl(endpoint, 'Bilibili 播放解析地址无效')
  if (parsed.hostname !== 'api.bilibili.com' || parsed.pathname !== '/x/player/playurl') fail('permission-denied', 'Bilibili 播放解析地址无效')
  parsed.searchParams.set('bvid', video.platformVideoId)
  parsed.searchParams.set('cid', video.platformContentId)
  parsed.searchParams.set('fnval', '1')
  parsed.searchParams.set('fnver', '0')
  parsed.searchParams.set('fourk', '1')
  return parsed.toString()
}

function createMediaBridge(options = {}) {
  if (typeof options.sessionForPartition !== 'function') throw new TypeError('媒体桥需要 partition session 工厂')
  const playUrlEndpoint = options.playUrlEndpoint || 'https://api.bilibili.com/x/player/playurl'
  const handles = new Map()
  const pendingOpens = new Set()

  async function open(video, sessionContext) {
    const openRequest = { controller: new AbortController(), promise: null }
    openRequest.promise = openWithRequest(video, sessionContext, openRequest)
    pendingOpens.add(openRequest)
    try {
      return await openRequest.promise
    } finally {
      pendingOpens.delete(openRequest)
    }
  }

  function throwIfAborted(signal) {
    if (!signal?.aborted) return
    const error = new Error('The operation was aborted')
    error.name = 'AbortError'
    throw error
  }

  async function openWithRequest(video, sessionContext, openRequest) {
    assertRequestContext(video, sessionContext)
    const platformSession = options.sessionForPartition(sessionContext.partition)
    if (!platformSession || typeof platformSession.fetch !== 'function') fail('network', 'Bilibili 会话不可用')
    let response
    try {
      response = await platformSession.fetch(buildPlayUrl(playUrlEndpoint, video), {
        method: 'GET',
        headers: { Accept: 'application/json', Referer: 'https://www.bilibili.com/' },
        redirect: 'manual',
        signal: openRequest.controller.signal,
      })
    } catch (error) {
      if (openRequest.controller.signal.aborted || error?.name === 'AbortError') throw error
      fail('network', 'Bilibili 播放解析请求失败')
    }
    throwIfAborted(openRequest.controller.signal)
    if (response.status >= 500) fail('network', 'Bilibili 播放解析请求失败')
    let payload
    try { payload = await response.json() } catch { fail('network', 'Bilibili 播放解析响应不可解析') }
    throwIfAborted(openRequest.controller.signal)
    const failure = apiFailure(response.status, payload)
    if (failure) throw failure
    if (response.status < 200 || response.status >= 300 || payload?.code !== 0) fail('unavailable', 'Bilibili 播放解析未成功')
    const mediaUrl = classifyMediaData(payload?.data)
    const parsedMediaUrl = assertBilibiliUrl(mediaUrl, 'Bilibili 媒体地址不受支持')
    throwIfAborted(openRequest.controller.signal)
    const handle = randomUUID().replace(/-/g, '')
    handles.set(handle, { mediaUrl: parsedMediaUrl.toString(), sessionContext, platformSession, requests: new Set() })
    return { handle, source: `easy-note-media://${handle}`, sourceKind: 'muxed' }
  }

  function createRequestState(entry, signal) {
    const state = {
      controller: new AbortController(),
      reader: null,
      closed: false,
      finalized: false,
      finalizePromise: null,
    }
    const abort = () => state.controller.abort()
    if (signal?.aborted) state.controller.abort()
    else signal?.addEventListener('abort', abort, { once: true })

    state.finalize = async (options = {}) => {
      if (state.finalizePromise) return state.finalizePromise
      state.closed = true
      state.finalizePromise = (async () => {
        if (options.abort !== false) state.controller.abort()
        if (options.cancelReader && state.reader && typeof state.reader.cancel === 'function') {
          const cancellation = Promise.resolve().then(() => state.reader.cancel(options.reason)).catch(() => undefined)
          if (options.waitForReader) await cancellation
        }
        signal?.removeEventListener?.('abort', abort)
        entry.requests.delete(state)
        state.finalized = true
      })()
      return state.finalizePromise
    }
    entry.requests.add(state)
    return state
  }

  function wrapResponseBody(body, state) {
    if (!body || typeof body.getReader !== 'function' || typeof ReadableStream !== 'function') {
      void state.finalize({ abort: false })
      return body
    }
    const reader = body.getReader()
    state.reader = reader
    return new ReadableStream({
      async pull(controller) {
        if (state.closed) return
        try {
          const result = await reader.read()
          if (state.closed) return
          if (result.done) {
            controller.close()
            await state.finalize({ abort: false })
            return
          }
          controller.enqueue(result.value)
        } catch (error) {
          if (state.closed) return
          controller.error(error)
          await state.finalize()
        }
      },
      async cancel(reason) {
        await state.finalize({ cancelReader: true, waitForReader: true, reason })
      },
    })
  }

  async function discardResponseBody(response) {
    try { await response?.body?.cancel?.() } catch {}
  }

  async function request(handle, range, signal) {
    const entry = handles.get(handle)
    if (!entry) fail('expired-url', 'Bilibili 媒体句柄已失效')
    if (typeof range !== 'string' || !/^bytes=\d+(?:-\d*)?$/.test(range)) fail('unavailable', '媒体 Range 请求无效')
    const state = createRequestState(entry, signal)
    let response
    try {
      response = await fetchMedia(entry, range, state.controller.signal)
      const failure = await mediaFailure(response)
      if (failure) {
        await discardResponseBody(response)
        await state.finalize()
        throw failure
      }
      if (!response.body) await state.finalize({ abort: false })
      return {
        status: response.status,
        headers: responseHeaders(response.headers, entry.mediaUrl),
        body: wrapResponseBody(response.body, state),
      }
    } catch (error) {
      await state.finalize({ cancelReader: true })
      if (signal?.aborted || state.controller.signal.aborted || error?.name === 'AbortError') throw error
      if (error instanceof MediaBridgeError) throw error
      fail('network', 'Bilibili 媒体请求失败')
    }
  }

  async function close(handle) {
    const entry = handles.get(handle)
    if (!entry) return
    handles.delete(handle)
    await Promise.all([...entry.requests].map((state) => state.finalize({ cancelReader: true })))
  }

  async function closeAll() {
    for (const openRequest of pendingOpens) openRequest.controller.abort()
    await Promise.all([
      ...[...pendingOpens].map((openRequest) => openRequest.promise?.catch(() => undefined)),
      ...[...handles.keys()].map((handle) => close(handle)),
    ])
  }

  async function fetchMedia(entry, range, signal) {
    let url = entry.mediaUrl
    for (let redirectCount = 0; redirectCount <= 2; redirectCount += 1) {
      const response = await entry.platformSession.fetch(url, {
        method: 'GET',
        headers: { Range: range, Referer: 'https://www.bilibili.com/' },
        redirect: 'manual',
        signal,
      })
      if (![301, 302, 303, 307, 308].includes(response.status)) return response
      await discardResponseBody(response)
      const location = headerValue(response.headers, 'location')
      if (!location) fail('network', 'Bilibili 媒体重定向缺少地址')
      const redirected = new URL(location, url)
      assertBilibiliUrl(redirected.toString(), 'Bilibili 媒体重定向地址不受支持')
      url = redirected.toString()
    }
    fail('network', 'Bilibili 媒体重定向次数过多')
  }

  return { open, request, close, closeAll }
}

module.exports = { createMediaBridge, MediaBridgeError }
