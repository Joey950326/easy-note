const bilibiliSubtitleHosts = new Set([
  'api.bilibili.com',
  'aisubtitle.hdslb.com',
  'subtitle.hdslb.com',
  'i0.hdslb.com',
  'i1.hdslb.com',
  'i2.hdslb.com',
])

const apiSubtitlePathPrefixes = ['/bfs/subtitle/', '/subtitle/']

export class BilibiliSubtitleUrlError extends Error {
  constructor() {
    super('Bilibili 字幕来源不受支持')
    this.name = 'BilibiliSubtitleUrlError'
  }
}

function isAllowedSubtitlePath(hostname: string, pathname: string): boolean {
  if (hostname === 'aisubtitle.hdslb.com' && pathname.startsWith('/bfs/ai_subtitle/')) return true
  if (hostname === 'api.bilibili.com') {
    return apiSubtitlePathPrefixes.some((prefix) => pathname.startsWith(prefix))
  }
  return pathname.startsWith('/bfs/subtitle/')
}

function parseApiBase(apiBaseUrl: string): URL {
  try {
    const parsed = new URL(apiBaseUrl)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) throw new Error()
    return parsed
  } catch {
    throw new BilibiliSubtitleUrlError()
  }
}

/**
 * 将平台字幕目录返回的 URL 收敛到固定的 HTTPS 字幕来源。
 * 仅允许协议相对 URL；根相对 URL 只能回到本次适配器的 API origin。
 */
export function resolveBilibiliSubtitleUrl(value: string, apiBaseUrl = 'https://api.bilibili.com'): string {
  if (typeof value !== 'string' || !value) throw new BilibiliSubtitleUrlError()
  const base = parseApiBase(apiBaseUrl)
  const isRootRelative = value.startsWith('/') && !value.startsWith('//')
  const candidate = value.startsWith('//') ? `https:${value}` : isRootRelative ? new URL(value, base).toString() : value

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new BilibiliSubtitleUrlError()
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.hash) throw new BilibiliSubtitleUrlError()
  if (isRootRelative && parsed.origin !== base.origin) throw new BilibiliSubtitleUrlError()
  const hostname = parsed.hostname.toLowerCase()
  if (!bilibiliSubtitleHosts.has(hostname) || !isAllowedSubtitlePath(hostname, parsed.pathname)) throw new BilibiliSubtitleUrlError()
  return parsed.toString()
}

export const BILIBILI_SUBTITLE_HOSTS = [...bilibiliSubtitleHosts]
export const BILIBILI_SUBTITLE_PATH_PREFIXES = [...apiSubtitlePathPrefixes]
