import type { PlatformBoundary, PlatformSessionContext, SubtitleCue, SubtitleOption, TranscriptText, VideoReference } from '@en-app/ports'

type YouTubeFetch = (input: string, init?: RequestInit, sessionContext?: PlatformSessionContext) => Promise<Response>

export type YouTubeSubtitleErrorKind = 'unavailable' | 'empty' | 'network' | 'rate-limited'

export class YouTubeSubtitleError extends Error {
  readonly kind: YouTubeSubtitleErrorKind

  constructor(kind: YouTubeSubtitleErrorKind, message: string) {
    super(message)
    this.name = 'YouTubeSubtitleError'
    this.kind = kind
  }
}

interface YouTubeCaptionTrack {
  readonly baseUrl: string
  readonly language: string
  readonly languageCode: string
  readonly isTranslatable: boolean
  readonly translationLanguage?: string
}

export const youtubeChineseAutoTranslation = { value: 'youtube-auto-zh-Hans', label: '中文（自动翻译）', target: 'zh-Hans' } as const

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

function resolveCaptionRequestUrl(track: YouTubeCaptionTrack): string {
  try {
    const url = new URL(track.baseUrl, 'https://www.youtube.com')
    if (!url.searchParams.has('fmt')) url.searchParams.set('fmt', 'json3')
    if (track.translationLanguage) url.searchParams.set('tlang', track.translationLanguage)
    return url.toString()
  } catch {
    if (track.translationLanguage) throw new YouTubeSubtitleError('network', 'YouTube 字幕加载失败')
    return track.baseUrl
  }
}

const androidVrClientVersion = '1.65.10'
export const youtubeAndroidVrUserAgent = 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip'

const innertubeCaptionFallbackClient = Object.freeze({
  clientName: 'ANDROID_VR',
  clientVersion: androidVrClientVersion,
  deviceMake: 'Oculus',
  deviceModel: 'Quest 3',
  androidSdkVersion: 32,
  userAgent: youtubeAndroidVrUserAgent,
  osName: 'Android',
  osVersion: '12L',
  hl: 'en',
  gl: 'US',
})

function extractVisitorData(html: string): string | null {
  return html.match(/"VISITOR_DATA":"([^"]+)"/)?.[1]
    ?? html.match(/"visitorData":"([^"]+)"/)?.[1]
    ?? null
}

function isAndroidVrClient(client: Record<string, unknown>): boolean {
  return client.clientName === 'ANDROID_VR'
}

async function fetchInnertubePlayerResponse(
  videoId: string,
  apiKey: string,
  fetcher: YouTubeFetch,
  client: Record<string, unknown>,
  sessionContext?: PlatformSessionContext,
  visitorId?: string | null,
): Promise<unknown> {
  const endpoint = `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: '*/*',
  }
  if (isAndroidVrClient(client)) {
    headers['User-Agent'] = youtubeAndroidVrUserAgent
    headers['X-YouTube-Client-Name'] = '28'
    headers['X-YouTube-Client-Version'] = androidVrClientVersion
    headers.Origin = 'https://www.youtube.com'
    if (visitorId) headers['X-Goog-Visitor-Id'] = visitorId
  } else {
    headers['Accept-Language'] = 'zh-CN,en;q=0.9'
    headers['User-Agent'] = youtubeBrowserUserAgent
  }
  const response = await fetcher(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      context: { client },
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

async function resolvePlayerResponseWithInnertubeCaptions(
  videoId: string,
  html: string,
  playerResponse: unknown,
  fetcher: YouTubeFetch,
  sessionContext?: PlatformSessionContext,
): Promise<unknown> {
  if (captionTracks(playerResponse).length) return playerResponse
  const config = extractInnertubeConfig(html)
  if (!config) return playerResponse
  const visitorId = extractVisitorData(html)
  const clients: Record<string, unknown>[] = [
    { clientName: 'WEB', clientVersion: config.clientVersion, hl: 'zh-CN', gl: 'US' },
    innertubeCaptionFallbackClient,
  ]
  for (const client of clients) {
    const nextResponse = await fetchInnertubePlayerResponse(
      videoId,
      config.apiKey,
      fetcher,
      client,
      sessionContext,
      isAndroidVrClient(client) ? visitorId : undefined,
    )
    if (nextResponse && captionTracks(nextResponse).length) return nextResponse
  }
  return playerResponse
}

async function fetchCaptionCuesForTrack(
  fetcher: YouTubeFetch,
  track: YouTubeCaptionTrack,
  sessionContext?: PlatformSessionContext,
): Promise<SubtitleCue[]> {
  const response = await fetcher(resolveCaptionRequestUrl(track), undefined, sessionContext)
  if (response.status === 429) throw new YouTubeSubtitleError('rate-limited', 'YouTube 暂时限制字幕请求')
  if (!response.ok) throw new YouTubeSubtitleError('network', 'YouTube 字幕加载失败')
  return parseCaptionCues(await response.text())
}

function isChineseFamilyCaptionTrack(track: YouTubeCaptionTrack): boolean {
  return [track.languageCode, track.language].some((value) => /^(zh|cmn|ai-zh|中文|简体中文|繁體中文)/i.test(value))
}

function isEnglishFamilyCaptionTrack(track: YouTubeCaptionTrack): boolean {
  return [track.languageCode, track.language].some((value) => /^(en|英语|英文)/i.test(value))
}

function canTranslateToChinese(track: YouTubeCaptionTrack): boolean {
  return track.isTranslatable && !isChineseFamilyCaptionTrack(track)
}

function captionTrackTryOrder(tracks: readonly YouTubeCaptionTrack[], languagePreference = 'zh-CN'): readonly YouTubeCaptionTrack[] {
  if (languagePreference === 'platform-default') return tracks
  if (languagePreference === youtubeChineseAutoTranslation.value) {
    return tracks.filter(canTranslateToChinese).map((track) => ({
      ...track,
      language: youtubeChineseAutoTranslation.label,
      translationLanguage: youtubeChineseAutoTranslation.target,
    }))
  }
  const preferred = languagePreference.toLowerCase().replace('_', '-')
  const matchesPreference = (track: YouTubeCaptionTrack) => {
    const language = track.languageCode.toLowerCase().replace('_', '-')
    return language === preferred || language.startsWith(`${preferred}-`) || preferred.startsWith(`${language}-`)
  }
  const ordered: YouTubeCaptionTrack[] = []
  const seen = new Set<YouTubeCaptionTrack>()
  const pushTrack = (track: YouTubeCaptionTrack) => {
    if (seen.has(track)) return
    seen.add(track)
    ordered.push(track)
  }
  tracks.filter(matchesPreference).forEach(pushTrack)
  if (/^zh/i.test(preferred)) tracks.filter(isChineseFamilyCaptionTrack).forEach(pushTrack)
  if (/^en/i.test(preferred)) tracks.filter(isEnglishFamilyCaptionTrack).forEach(pushTrack)
  return ordered
}

async function fetchFirstUsableCaption(
  tracks: readonly YouTubeCaptionTrack[],
  languagePreference: string,
  fetcher: YouTubeFetch,
  sessionContext?: PlatformSessionContext,
): Promise<{ track: YouTubeCaptionTrack; cues: SubtitleCue[] } | null> {
  for (const track of captionTrackTryOrder(tracks, languagePreference)) {
    const cues = await fetchCaptionCuesForTrack(fetcher, track, sessionContext)
    if (cues.length) return { track, cues }
  }
  return null
}

async function tryAlternateInnertubeCaptions(
  videoId: string,
  languagePreference: string,
  watchUrlBase: string,
  fetcher: YouTubeFetch,
  sessionContext?: PlatformSessionContext,
): Promise<{ track: YouTubeCaptionTrack; cues: SubtitleCue[]; tracks: readonly YouTubeCaptionTrack[] } | null> {
  const watchUrl = `${watchUrlBase}?v=${encodeURIComponent(videoId)}&hl=zh-CN`
  const pageResponse = await fetcher(watchUrl, { headers: watchPageHeaders }, sessionContext)
  if (!pageResponse.ok) return null
  const page = await pageResponse.text()
  const config = extractInnertubeConfig(page)
  if (!config) return null
  const visitorId = extractVisitorData(page)
  const playerResponse = await fetchInnertubePlayerResponse(
    videoId,
    config.apiKey,
    fetcher,
    innertubeCaptionFallbackClient,
    sessionContext,
    visitorId,
  )
  const tracks = captionTracks(playerResponse)
  if (!tracks.length) return null
  const found = await fetchFirstUsableCaption(tracks, languagePreference, fetcher, sessionContext)
  if (found) return { ...found, tracks }
  return null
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
    return typeof baseUrl === 'string' && baseUrl ? [{
      baseUrl, language: language || languageCode || '未知', languageCode, isTranslatable: record?.isTranslatable === true,
    }] : []
  })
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

    const playerResponse = await this.loadPlayerResponse(videoId, sessionContext)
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

  private async loadPlayerResponse(videoId: string, sessionContext?: PlatformSessionContext): Promise<unknown> {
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
    return resolvePlayerResponseWithInnertubeCaptions(videoId, page, playerResponse, this.fetcher, sessionContext)
  }

  private async getCaptionTracks(videoId: string, sessionContext?: PlatformSessionContext): Promise<readonly YouTubeCaptionTrack[]> {
    const cached = this.tracks.get(videoId)
    if (cached) return cached
    // A restored workspace can request subtitles without first calling openVideo.
    const tracks = captionTracks(await this.loadPlayerResponse(videoId, sessionContext))
    this.tracks.set(videoId, tracks)
    return tracks
  }

  async getSubtitleOptions(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<readonly SubtitleOption[]> {
    const videoId = video.platformVideoId
    if (!videoId) throw new Error('YouTube 视频信息不完整，无法获取字幕')
    const tracks = await this.getCaptionTracks(videoId, sessionContext)
    const options = tracks.map((track) => ({ value: track.languageCode || track.language, label: track.language }))
    if (tracks.some(canTranslateToChinese)) options.push({ value: youtubeChineseAutoTranslation.value, label: youtubeChineseAutoTranslation.label })
    return options
  }

  async getTranscript(video: VideoReference, languagePreference = 'zh-CN', sessionContext?: PlatformSessionContext): Promise<TranscriptText> {
    const videoId = video.platformVideoId
    if (!videoId) throw new Error('YouTube 视频信息不完整，无法获取字幕')
    const tracks = await this.getCaptionTracks(videoId, sessionContext)
    if (!tracks.length) throw new YouTubeSubtitleError('unavailable', '视频没有可用字幕')

    let found = await fetchFirstUsableCaption(tracks, languagePreference, this.fetcher, sessionContext)
    if (!found) {
      const alternate = await tryAlternateInnertubeCaptions(
        videoId,
        languagePreference,
        this.watchUrlBase,
        this.fetcher,
        sessionContext,
      )
      if (alternate) {
        this.tracks.set(videoId, alternate.tracks)
        found = { track: alternate.track, cues: alternate.cues }
      }
    }
    if (!found) throw new YouTubeSubtitleError('empty', 'YouTube 字幕正文为空')
    return { language: found.track.language, text: found.cues.map((cue) => cue.text).join('\n'), cues: found.cues }
  }
}
