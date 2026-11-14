const DEFAULT_MAX_REDIRECTS = 3
const redirectStatuses = new Set([301, 302, 303, 307, 308])

const platformRequestPolicies = Object.freeze({
  Bilibili: Object.freeze({
    api: Object.freeze({
      hosts: Object.freeze(['api.bilibili.com']),
      paths: Object.freeze([
        { exact: '/x/web-interface/view' },
        { exact: '/x/player/v2' },
        { exact: '/x/player/wbi/v2' },
        { exact: '/x/player/playurl' },
        { exact: '/x/web-interface/nav' },
        { prefix: '/x/passport-login/' },
      ]),
    }),
    page: Object.freeze({
      hosts: Object.freeze(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'b23.tv']),
      paths: Object.freeze([{ hosts: Object.freeze(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com']), prefix: '/video/' }, { hosts: Object.freeze(['b23.tv']), prefix: '/' }]),
    }),
    subtitle: Object.freeze({
      hosts: Object.freeze(['api.bilibili.com', 'aisubtitle.hdslb.com', 'subtitle.hdslb.com', 'i0.hdslb.com', 'i1.hdslb.com', 'i2.hdslb.com']),
      paths: Object.freeze([
        { hosts: Object.freeze(['api.bilibili.com']), prefix: '/bfs/subtitle/' },
        { hosts: Object.freeze(['api.bilibili.com']), prefix: '/subtitle/' },
        { hosts: Object.freeze(['aisubtitle.hdslb.com']), prefix: '/bfs/ai_subtitle/' },
        { hosts: Object.freeze(['aisubtitle.hdslb.com', 'subtitle.hdslb.com', 'i0.hdslb.com', 'i1.hdslb.com', 'i2.hdslb.com']), prefix: '/bfs/subtitle/' },
      ]),
    }),
  }),
  YouTube: Object.freeze({
    api: Object.freeze({
      hosts: Object.freeze(['youtube.com', 'www.youtube.com']),
      paths: Object.freeze([{ exact: '/oembed' }, { prefix: '/youtubei/v1/' }]),
    }),
    page: Object.freeze({
      hosts: Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']),
      paths: Object.freeze([{ hosts: Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']), exact: '/watch' }, { hosts: Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']), prefix: '/shorts/' }, { hosts: Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']), prefix: '/embed/' }, { hosts: Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']), prefix: '/live/' }, { hosts: Object.freeze(['youtu.be']), prefix: '/' }]),
    }),
    subtitle: Object.freeze({
      hosts: Object.freeze(['youtube.com', 'www.youtube.com']),
      paths: Object.freeze([{ prefix: '/api/timedtext' }]),
    }),
  }),
})

class PlatformRequestPolicyError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'PlatformRequestPolicyError'
    this.kind = kind
  }
}

function fail(kind, message) {
  throw new PlatformRequestPolicyError(kind, message)
}

function headerValue(headers, name) {
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get(name) || undefined
  for (const [key, value] of typeof headers.entries === 'function' ? headers.entries() : Object.entries(headers)) {
    if (String(key).toLowerCase() === name.toLowerCase()) return Array.isArray(value) ? value.join(', ') : String(value)
  }
  return undefined
}

function parseUrl(input) {
  let parsed
  try { parsed = new URL(input) } catch { fail('blocked-request', '平台请求地址不受支持') }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.hash) fail('blocked-request', '平台请求地址不受支持')
  return parsed
}

function pathAllowed(hostname, pathname, paths) {
  return paths.some((rule) => (!rule.hosts || rule.hosts.includes(hostname))
    && (rule.exact === pathname || (rule.prefix && pathname.startsWith(rule.prefix)) || (rule.pattern && rule.pattern.test(pathname))))
}

function validateUrl(platform, kind, input) {
  const definition = platformRequestPolicies[platform]?.[kind]
  if (!definition || typeof input !== 'string') fail('blocked-request', '平台请求策略不支持该请求')
  const parsed = parseUrl(input)
  const hostname = parsed.hostname.toLowerCase()
  if (!definition.hosts.includes(hostname) || !pathAllowed(hostname, parsed.pathname, definition.paths)) fail('blocked-request', '平台请求地址不受支持')
  return parsed
}

function createPlatformRequestPolicy(options = {}) {
  const maxRedirects = Number.isInteger(options.maxRedirects) && options.maxRedirects >= 0
    ? options.maxRedirects
    : DEFAULT_MAX_REDIRECTS

  function validate(platform, kind, input) {
    return validateUrl(platform, kind, input)
  }

  async function fetch(platform, kind, platformSession, input, init = {}) {
    if (!platformSession || typeof platformSession.fetch !== 'function') fail('network', '平台会话不可用')
    let current = validateUrl(platform, kind, input)
    let redirects = 0
    while (true) {
      let response
      try {
        response = await platformSession.fetch(current.toString(), { ...init, redirect: 'manual' })
      } catch {
        fail('network', '平台请求失败')
      }
      if (!redirectStatuses.has(response.status)) return response
      if (redirects >= maxRedirects) fail('redirect-limit', '平台请求重定向次数过多')
      const location = headerValue(response.headers, 'location')
      if (!location) fail('blocked-redirect', '平台请求重定向地址不受支持')
      let redirected
      try { redirected = new URL(location, current) } catch { fail('blocked-redirect', '平台请求重定向地址不受支持') }
      try {
        validateUrl(platform, kind, redirected.toString())
      } catch (error) {
        if (error instanceof PlatformRequestPolicyError) fail('blocked-redirect', '平台请求重定向地址不受支持')
        throw error
      }
      current = redirected
      redirects += 1
    }
  }

  return { validate, fetch }
}

module.exports = {
  DEFAULT_MAX_REDIRECTS,
  PLATFORM_REQUEST_POLICIES: platformRequestPolicies,
  PlatformRequestPolicyError,
  createPlatformRequestPolicy,
}
