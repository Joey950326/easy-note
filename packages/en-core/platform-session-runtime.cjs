const { PlatformRequestPolicyError } = require('./platform-request-policy.cjs')
const { MediaBridgeError } = require('./media-bridge.cjs')

function createPlatformSessionRuntime({
  supportedPlatforms,
  platformHosts,
  platformAuthenticationPathPrefixes,
  authenticatedCookieNames,
  platformAuthenticationError,
  platformRequestPolicy,
  platformRequestKinds,
  platformSessionStore,
  safeStorage,
  onPlatformSessionExpired,
}) {
  const expiredPlatforms = new Set()
  const platformSessionMonitors = new WeakSet()

  function markPlatformSessionExpired(platform) {
    expiredPlatforms.add(platform)
    onPlatformSessionExpired?.(platform)
    const stored = platformSessionStore.decryptPlatformSession(platform)
    if (!stored || stored.expired === true) return
    const sessions = platformSessionStore.readPlatformSessions()
    sessions[platform] = safeStorage
      .encryptString(JSON.stringify({ ...stored, expired: true, expiresAt: Date.now() }))
      .toString('base64')
    platformSessionStore.writePlatformSessions(sessions)
  }

  function clearPlatformSessionExpired(platform) {
    expiredPlatforms.delete(platform)
    const stored = platformSessionStore.decryptPlatformSession(platform)
    if (!stored || stored.expired !== true) return
    const sessions = platformSessionStore.readPlatformSessions()
    const { expired: _expired, expiresAt: _expiresAt, ...active } = stored
    sessions[platform] = safeStorage.encryptString(JSON.stringify(active)).toString('base64')
    platformSessionStore.writePlatformSessions(sessions)
  }

  function isPlatformSessionExpired(platform) {
    if (expiredPlatforms.has(platform)) return true
    const stored = platformSessionStore.decryptPlatformSession(platform)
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
      return (
        isPlatformUrl(platform, input) &&
        platformAuthenticationPathPrefixes[platform].some((prefix) =>
          prefix.endsWith('/') ? parsed.pathname.startsWith(prefix) : parsed.pathname === prefix,
        )
      )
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

  const youtubeBrowserUserAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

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
    return Object.entries(headers || {}).some(
      ([name, values]) =>
        name.toLowerCase() === 'www-authenticate' && (Array.isArray(values) ? values.length > 0 : Boolean(values)),
    )
  }

  function hasExplicitAuthenticationFailure(body) {
    if (typeof body !== 'string' || !body) return false
    if (/(?:\"code\"|\"status\")\s*:\s*-101\b/i.test(body)) return true
    return /(?:登录已失效|会话已过期|认证已失效|账号未登录|LOGIN_REQUIRED|UNAUTHENTICATED|AUTHENTICATION_REQUIRED)/i.test(
      body,
    )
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
      if (
        isPlatformAuthenticationFailure(platform, details.url, details.statusCode, details.responseHeaders, undefined)
      ) {
        markPlatformSessionExpired(platform)
      }
      callback({})
    })
  }

  async function hasAuthenticatedPlatformCookie(platform, windowOrSession) {
    const cookies = await (windowOrSession.webContents
      ? windowOrSession.webContents.session
      : windowOrSession
    ).cookies.get({})
    return cookies.some((cookie) => authenticatedCookieNames[platform].has(cookie.name))
  }

  return {
    markPlatformSessionExpired,
    clearPlatformSessionExpired,
    isPlatformSessionExpired,
    isPlatformUrl,
    platformRequestKind,
    enrichYouTubePlatformRequestInit,
    isPlatformAuthenticationFailure,
    monitorPlatformSession,
    hasAuthenticatedPlatformCookie,
    platformAuthenticationError,
    supportedPlatforms,
  }
}

function ipcErrorEnvelope(error) {
  const platformRequestErrorPayload = (err) => {
    if (err instanceof PlatformRequestPolicyError) {
      return { name: err.name, kind: err.kind, message: err.message }
    }
    return err
  }
  const mediaErrorPayload = (err) => {
    if (err instanceof MediaBridgeError) {
      return { name: err.name, kind: err.kind, message: err.message }
    }
    return err
  }
  const payload =
    error instanceof PlatformRequestPolicyError
      ? platformRequestErrorPayload(error)
      : error instanceof MediaBridgeError
        ? mediaErrorPayload(error)
        : error && typeof error === 'object' && typeof error.kind === 'string'
          ? {
              name: typeof error.name === 'string' ? error.name : 'PlatformBridgeError',
              kind: error.kind,
              message: typeof error.message === 'string' ? error.message : '平台请求失败',
            }
          : null
  return payload ? { __easyNoteError: payload } : null
}

module.exports = { createPlatformSessionRuntime, ipcErrorEnvelope }