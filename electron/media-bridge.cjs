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

  async function open(video, sessionContext) {
    assertRequestContext(video, sessionContext)
    const platformSession = options.sessionForPartition(sessionContext.partition)
    if (!platformSession || typeof platformSession.fetch !== 'function') fail('network', 'Bilibili 会话不可用')
    let response
    try {
      response = await platformSession.fetch(buildPlayUrl(playUrlEndpoint, video), {
        method: 'GET',
        headers: { Accept: 'application/json', Referer: 'https://www.bilibili.com/' },
        redirect: 'manual',
      })
    } catch {
      fail('network', 'Bilibili 播放解析请求失败')
    }
    if (response.status >= 500) fail('network', 'Bilibili 播放解析请求失败')
    let payload
    try { payload = await response.json() } catch { fail('network', 'Bilibili 播放解析响应不可解析') }
    const failure = apiFailure(response.status, payload)
    if (failure) throw failure
    if (response.status < 200 || response.status >= 300 || payload?.code !== 0) fail('unavailable', 'Bilibili 播放解析未成功')
    const mediaUrl = classifyMediaData(payload?.data)
    const parsedMediaUrl = assertBilibiliUrl(mediaUrl, 'Bilibili 媒体地址不受支持')
    const handle = randomUUID().replace(/-/g, '')
    handles.set(handle, { mediaUrl: parsedMediaUrl.toString(), sessionContext, platformSession })
    return { handle, source: `easy-note-media://${handle}`, sourceKind: 'muxed' }
  }

  async function request(handle, range) {
    const entry = handles.get(handle)
    if (!entry) fail('expired-url', 'Bilibili 媒体句柄已失效')
    if (typeof range !== 'string' || !/^bytes=\d+(?:-\d*)?$/.test(range)) fail('unavailable', '媒体 Range 请求无效')
    let response
    try {
      response = await fetchMedia(entry, range)
    } catch (error) {
      if (error instanceof MediaBridgeError) throw error
      fail('network', 'Bilibili 媒体请求失败')
    }
    const failure = await mediaFailure(response)
    if (failure) throw failure
    return {
      status: response.status,
      headers: responseHeaders(response.headers, entry.mediaUrl),
      body: response.body,
    }
  }

  async function close(handle) {
    handles.delete(handle)
  }

  async function fetchMedia(entry, range) {
    let url = entry.mediaUrl
    for (let redirectCount = 0; redirectCount <= 2; redirectCount += 1) {
      const response = await entry.platformSession.fetch(url, {
        method: 'GET',
        headers: { Range: range, Referer: 'https://www.bilibili.com/' },
        redirect: 'manual',
      })
      if (![301, 302, 303, 307, 308].includes(response.status)) return response
      const location = headerValue(response.headers, 'location')
      if (!location) fail('network', 'Bilibili 媒体重定向缺少地址')
      const redirected = new URL(location, url)
      assertBilibiliUrl(redirected.toString(), 'Bilibili 媒体重定向地址不受支持')
      url = redirected.toString()
    }
    fail('network', 'Bilibili 媒体重定向次数过多')
  }

  return { open, request, close }
}

module.exports = { createMediaBridge, MediaBridgeError }
