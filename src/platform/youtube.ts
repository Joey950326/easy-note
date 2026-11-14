import type { PlatformBoundary, PlatformSessionContext, SubtitleCue, SubtitleOption, TranscriptText, VideoReference } from '../application/ports'

type YouTubeFetch = (input: string, init?: RequestInit, sessionContext?: PlatformSessionContext) => Promise<Response>

interface YouTubeCaptionTrack {
  readonly baseUrl: string
  readonly language: string
  readonly languageCode: string
}

const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])

export const youtubeBrowserUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function isVideoId(value: string | null): value is string {
  return Boolean(value && /^[A-Za-z0-9_-]{6,}$/.test(value))
}

export function extractYouTubeVideoId(input: string): string | null {
  try {
    const url = new URL(input)
    const host = url.hostname.toLowerCase()
    if (!['http:', 'https:'].includes(url.protocol) || !youtubeHosts.has(host)) return null

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? null
      return isVideoId(id) ? id : null
    }

    const queryId = url.searchParams.get('v')
    if (isVideoId(queryId)) return queryId
    const pathMatch = url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,})/)
    return isVideoId(pathMatch?.[1] ?? null) ? pathMatch![1] : null
  } catch {
    return null
  }
}

export function isYouTubeVideoUrl(input: string): boolean {
  return extractYouTubeVideoId(input) !== null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
}

function nestedRecord(value: unknown, ...keys: string[]): Record<string, unknown> | null {
  let current = asRecord(value)
  for (const key of keys) {
    current = current ? asRecord(current[key]) : null
  }
  return current
}

function parseBalancedJsonObject(source: string, start: number): unknown {
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < source.length; index += 1) {
    const character = source[index]
    if (inString) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') {
      inString = true
    } else if (character === '{') {
      depth += 1
    } else if (character === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, index + 1))
        } catch {
          return null
        }
      }
    }
  }
  return null
}

function extractJsonObject(html: string, marker: string): unknown {
  const markerIndex = html.indexOf(marker)
  if (markerIndex < 0) return null
  const start = html.indexOf('{', markerIndex + marker.length)
  return parseBalancedJsonObject(html, start)
}

function extractPlayerResponseFromHtml(html: string): unknown {
  const parsed = extractJsonObject(html, 'ytInitialPlayerResponse')
  if (parsed) return parsed
  const assignment = html.match(/ytInitialPlayerResponse\s*=\s*\{/)
  if (assignment?.index !== undefined) {
    const braceIndex = assignment[0].indexOf('{')
    return parseBalancedJsonObject(html, assignment.index + braceIndex)
  }
  return null
}

interface InnertubeConfig {
  readonly apiKey: string
  readonly clientVersion: string
}

function extractInnertubeConfig(html: string): InnertubeConfig | null {
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1]
  const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1]
  if (!apiKey || !clientVersion) return null
  return { apiKey, clientVersion }
}

function resolveCaptionRequestUrl(baseUrl: string): string {
  try {
    const url = new URL(baseUrl, 'https://www.youtube.com')
    if (!url.searchParams.has('fmt')) url.searchParams.set('fmt', 'json3')
    return url.toString()
  } catch {
    return baseUrl
  }
}

async function fetchInnertubePlayerResponse(
  videoId: string,
  html: string,
  fetcher: YouTubeFetch,
  sessionContext?: PlatformSessionContext,
): Promise<unknown> {
  const config = extractInnertubeConfig(html)
  if (!config) return null
  const endpoint = `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(config.apiKey)}&prettyPrint=false`
  const response = await fetcher(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: '*/*',
      'Accept-Language': 'zh-CN,en;q=0.9',
      'User-Agent': youtubeBrowserUserAgent,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: config.clientVersion,
          hl: 'zh-CN',
          gl: 'US',
        },
      },
      videoId,
    }),
  }, sessionContext)
  if (!response.ok) return null
  try {
    return await response.json()
  } catch {
    return null
  }
}

const watchPageHeaders: HeadersInit = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'User-Agent': youtubeBrowserUserAgent,
}

function decodeHtml(value: string): string {
  const named: Record<string, string> = {
    amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"', '#39': "'",
  }
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z0-9#]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match)
    .replace(/<[^>]+>/g, '')
    .trim()
}

function parseAttribute(attributes: string, name: string): number | null {
  const match = attributes.match(new RegExp(`${name}=["']([^"']+)["']`))
  const value = match ? Number(match[1]) : Number.NaN
  return Number.isFinite(value) ? value : null
}

function parseCaptionCues(value: string): SubtitleCue[] {
  const trimmed = value.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      const events = Array.isArray(parsed) ? parsed : asRecord(parsed)?.events
      if (!Array.isArray(events)) return []
      return events.flatMap((event) => {
        const record = asRecord(event)
        const startTime = Number(record?.tStartMs) / 1000
        const duration = Number(record?.dDurationMs) / 1000
        const text = Array.isArray(record?.segs)
          ? record.segs.map((segment) => asRecord(segment)?.utf8).filter((part): part is string => typeof part === 'string').join('')
          : ''
        if (!Number.isFinite(startTime) || !Number.isFinite(duration) || !text.trim()) return []
        return [{ startTime: Math.max(0, startTime), endTime: Math.max(startTime, startTime + duration), text: decodeHtml(text) }]
      })
    } catch {
      return []
    }
  }

  const tagPattern = /<(?:text|p)\b([^>]*)>([\s\S]*?)<\/(?:text|p)>/gi
  const cues: SubtitleCue[] = []
  for (const match of value.matchAll(tagPattern)) {
    const startTime = parseAttribute(match[1], 'start') ?? ((parseAttribute(match[1], 't') ?? Number.NaN) / 1000)
    const duration = parseAttribute(match[1], 'dur') ?? ((parseAttribute(match[1], 'd') ?? Number.NaN) / 1000)
    const text = decodeHtml(match[2])
    if (!Number.isFinite(startTime) || !Number.isFinite(duration) || !text) continue
    cues.push({ startTime: Math.max(0, startTime), endTime: Math.max(startTime, startTime + duration), text })
  }
  return cues
}

function captionTracks(playerResponse: unknown): YouTubeCaptionTrack[] {
  const tracks = nestedRecord(playerResponse, 'captions', 'playerCaptionsTracklistRenderer')?.captionTracks
  if (!Array.isArray(tracks)) return []
  return tracks.flatMap((value) => {
    const record = asRecord(value)
    const baseUrl = record?.baseUrl
    const languageCode = typeof record?.languageCode === 'string' ? record.languageCode : ''
    const name = asRecord(record?.name)
    const language = typeof name?.simpleText === 'string'
      ? name.simpleText
      : Array.isArray(name?.runs) ? name.runs.map((run) => asRecord(run)?.text).filter((text): text is string => typeof text === 'string').join('') : languageCode
    return typeof baseUrl === 'string' && baseUrl ? [{ baseUrl, language: language || languageCode || '未知', languageCode }] : []
  })
}

function chooseCaptionTrack(tracks: readonly YouTubeCaptionTrack[], languagePreference = 'zh-CN'): YouTubeCaptionTrack | null {
  if (languagePreference === 'platform-default') return tracks[0] ?? null
  const matchesPreference = (track: YouTubeCaptionTrack) => {
    const preferred = languagePreference.toLowerCase().replace('_', '-')
    const language = track.languageCode.toLowerCase().replace('_', '-')
    return language === preferred || language.startsWith(`${preferred}-`) || preferred.startsWith(`${language}-`)
  }
  return tracks.find(matchesPreference)
    ?? tracks.find((track) => [track.languageCode, track.language].some((value) => /^(zh|cmn|ai-zh|中文|简体中文|繁體中文)/i.test(value)))
    ?? tracks.find((track) => [track.languageCode, track.language].some((value) => /^(en|英语|英文)/i.test(value)))
    ?? tracks[0]
    ?? null
}

export interface YouTubePlatformOptions {
  readonly fetch?: YouTubeFetch
  readonly oembedUrl?: string
  readonly watchUrlBase?: string
}

/** YouTube 公共视频适配器；页面与字幕请求通过 fetch 注入，测试不依赖实时网络。 */
export class YouTubePublicPlatform implements PlatformBoundary {
  readonly name = 'YouTube 公共视频'
  private readonly fetcher: YouTubeFetch
  private readonly oembedUrl: string
  private readonly watchUrlBase: string
  private readonly tracks = new Map<string, readonly YouTubeCaptionTrack[]>()

  constructor(options: YouTubePlatformOptions = {}) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.oembedUrl = (options.oembedUrl ?? 'https://www.youtube.com/oembed').replace(/\/$/, '')
    this.watchUrlBase = (options.watchUrlBase ?? 'https://www.youtube.com/watch').replace(/\/$/, '')
  }

  async openVideo(input: string, sessionContext?: PlatformSessionContext): Promise<VideoReference> {
    const videoId = extractYouTubeVideoId(input)
    if (!videoId) throw new Error('无法识别的 YouTube 视频链接')

    let oembedTitle = ''
    const oembedResponse = await this.fetcher(`${this.oembedUrl}?url=${encodeURIComponent(input)}&format=json`, undefined, sessionContext)
    if (oembedResponse.ok) {
      try {
        const payload = asRecord(await oembedResponse.json())
        oembedTitle = typeof payload?.title === 'string' ? payload.title : ''
      } catch {
        // 页面响应仍可提供完整元数据。
      }
    }

    const watchUrl = `${this.watchUrlBase}?v=${encodeURIComponent(videoId)}&hl=zh-CN`
    const pageResponse = await this.fetcher(watchUrl, { headers: watchPageHeaders }, sessionContext)
    if (!pageResponse.ok) throw new Error('YouTube 视频不存在、私密或已失效')
    const page = await pageResponse.text()
    let playerResponse: unknown = null
    try {
      if (page.trim().startsWith('{')) playerResponse = JSON.parse(page)
    } catch {
      playerResponse = null
    }
    playerResponse ??= extractPlayerResponseFromHtml(page)
    if (!captionTracks(playerResponse).length) {
      const innertubeResponse = await fetchInnertubePlayerResponse(videoId, page, this.fetcher, sessionContext)
      if (innertubeResponse && captionTracks(innertubeResponse).length) playerResponse = innertubeResponse
    }

    const details = nestedRecord(playerResponse, 'videoDetails')
    const microformat = nestedRecord(playerResponse, 'microformat', 'playerMicroformatRenderer')
    const playabilityStatus = nestedRecord(playerResponse, 'playabilityStatus')?.status
    if (typeof playabilityStatus === 'string' && playabilityStatus !== 'OK') {
      throw new Error('YouTube 视频不存在、私密或不可播放')
    }
    const title = typeof details?.title === 'string' ? details.title : oembedTitle
    const author = typeof details?.author === 'string'
      ? details.author.trim()
      : typeof microformat?.ownerChannelName === 'string' ? microformat.ownerChannelName.trim() : ''
    const duration = Number(details?.lengthSeconds)
    if (!title || !Number.isFinite(duration) || duration <= 0) throw new Error('YouTube 视频信息不完整')

    this.tracks.set(videoId, captionTracks(playerResponse))
    return {
      url: input,
      title,
      platform: 'YouTube',
      author: author || undefined,
      duration,
      platformVideoId: videoId,
      platformContentId: videoId,
    }
  }

  async getSubtitleOptions(video: VideoReference): Promise<readonly SubtitleOption[]> {
    const videoId = video.platformVideoId
    if (!videoId) throw new Error('YouTube 视频信息不完整，无法获取字幕')
    return (this.tracks.get(videoId) ?? []).map((track) => ({ value: track.languageCode || track.language, label: track.language }))
  }

  async getTranscript(video: VideoReference, languagePreference = 'zh-CN', sessionContext?: PlatformSessionContext): Promise<TranscriptText> {
    const videoId = video.platformVideoId
    if (!videoId) throw new Error('YouTube 视频信息不完整，无法获取字幕')
    const tracks = this.tracks.get(videoId) ?? []
    const track = chooseCaptionTrack(tracks, languagePreference)
    if (!track) throw new Error('视频没有可用字幕')

    const response = await this.fetcher(resolveCaptionRequestUrl(track.baseUrl), undefined, sessionContext)
    if (!response.ok) throw new Error('YouTube 字幕加载失败')
    const cues = parseCaptionCues(await response.text())
    if (!cues.length) throw new Error('视频没有可用字幕')
    return { language: track.language, text: cues.map((cue) => cue.text).join('\n'), cues }
  }
}
