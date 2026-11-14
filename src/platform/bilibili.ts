import type { PlatformBoundary, PlatformSessionContext, SubtitleCue, SubtitleOption, TranscriptText, VideoReference } from '../application/ports'
import { buildWbiPlayerV2Query, wbiKeysFromNavPayload } from './bilibili-wbi'
import { resolveBilibiliSubtitleUrl } from './bilibili-subtitle-url'

type BilibiliFetch = (input: string, init?: RequestInit, sessionContext?: PlatformSessionContext) => Promise<Response>

interface BilibiliApiResponse {
  readonly code?: number
  readonly message?: string
  readonly data?: unknown
}

interface BilibiliViewData {
  readonly bvid?: string
  readonly aid?: number
  readonly cid?: number
  readonly title?: string
  readonly owner?: { readonly name?: string }
  readonly duration?: number
}

interface BilibiliSubtitleItem {
  readonly lan?: string
  readonly lan_doc?: string
  readonly subtitle_url?: string
}

interface BilibiliSubtitleData {
  readonly need_login_subtitle?: boolean
  readonly subtitle?: {
    readonly list?: readonly BilibiliSubtitleItem[]
    readonly subtitles?: readonly BilibiliSubtitleItem[]
    readonly need_login_subtitle?: boolean
  }
}

export type BilibiliSubtitleErrorKind = 'login-required' | 'permission-denied' | 'unavailable' | 'empty' | 'network'

export class BilibiliSubtitleError extends Error {
  readonly kind: BilibiliSubtitleErrorKind

  constructor(kind: BilibiliSubtitleErrorKind, message: string) {
    super(message)
    this.name = 'BilibiliSubtitleError'
    this.kind = kind
  }
}

interface BilibiliSubtitleBodyItem {
  readonly from?: number
  readonly to?: number
  readonly content?: string
}

const bilibiliHosts = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'b23.tv'])

export function extractBilibiliVideoId(input: string): string | null {
  try {
    const url = new URL(input)
    if (!['http:', 'https:'].includes(url.protocol) || !bilibiliHosts.has(url.hostname.toLowerCase())) return null
    const match = url.pathname.match(/\/video\/(BV[0-9A-Za-z]+|av[0-9]+)/i)
    if (match) return match[1].startsWith('av') ? `av${match[1].slice(2)}` : match[1]
    const bvid = url.searchParams.get('bvid')
    if (bvid && /^BV[0-9A-Za-z]+$/.test(bvid)) return bvid
    const aid = url.searchParams.get('aid')
    if (aid && /^\d+$/.test(aid)) return `av${aid}`
  } catch {
    return null
  }
  return null
}

export function isBilibiliVideoUrl(input: string): boolean {
  try {
    const url = new URL(input)
    if (!['http:', 'https:'].includes(url.protocol) || !bilibiliHosts.has(url.hostname.toLowerCase())) return false
    return Boolean(extractBilibiliVideoId(input)) || url.hostname.toLowerCase() === 'b23.tv'
  } catch {
    return false
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
}

function asApiResponse(value: unknown): BilibiliApiResponse {
  const record = asRecord(value)
  return record ? record as BilibiliApiResponse : {}
}

function apiData<T extends object>(response: BilibiliApiResponse, message: string): T {
  if (typeof response.code === 'number' && response.code !== 0) {
    throw new Error(response.message ? `${message}：${response.message}` : message)
  }
  const data = asRecord(response.data)
  if (!data) throw new Error(message)
  return data as T
}

function isLanguageMatch(value: string, preference: string): boolean {
  const normalizedValue = value.toLowerCase().replace('_', '-')
  const normalizedPreference = preference.toLowerCase().replace('_', '-')
  return normalizedValue === normalizedPreference || normalizedValue.startsWith(`${normalizedPreference}-`) || normalizedPreference.startsWith(`${normalizedValue}-`)
}

function chooseSubtitle(items: readonly BilibiliSubtitleItem[], languagePreference = 'zh-CN'): BilibiliSubtitleItem | null {
  const withUrl = items.filter((item) => item.subtitle_url)
  if (languagePreference === 'platform-default') return withUrl[0] ?? null
  return withUrl.find((item) => isLanguageMatch(item.lan ?? '', languagePreference) || isLanguageMatch(item.lan_doc ?? '', languagePreference))
    ?? withUrl.find((item) => [item.lan, item.lan_doc].some((value) => /^(zh|cmn|ai-zh|中文|简体中文|繁體中文)/i.test(value ?? '')))
    ?? withUrl.find((item) => [item.lan, item.lan_doc].some((value) => /^(en|英语|英文)/i.test(value ?? '')))
    ?? withUrl[0]
    ?? null
}

function subtitleCues(value: unknown): SubtitleCue[] {
  const record = asRecord(value)
  const body = record && Array.isArray(record.body) ? record.body : Array.isArray(value) ? value : []
  return body.flatMap((item) => {
    const cue = asRecord(item) as BilibiliSubtitleBodyItem | null
    const startTime = cue?.from
    const endTime = cue?.to
    const text = cue?.content?.trim()
    if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || !text) return []
    return [{ startTime: Math.max(0, startTime as number), endTime: Math.max(startTime as number, endTime as number), text }]
  })
}

export interface BilibiliPlatformOptions {
  readonly fetch?: BilibiliFetch
  readonly apiBaseUrl?: string
}

/** Bilibili 公共接口适配器；网络请求通过 fetch 注入，测试不依赖真实平台。 */
export class BilibiliPublicPlatform implements PlatformBoundary {
  readonly name = 'Bilibili 公共视频'
  private readonly fetcher: BilibiliFetch
  private readonly apiBaseUrl: string

  constructor(options: BilibiliPlatformOptions = {}) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://api.bilibili.com').replace(/\/$/, '')
  }

  async openVideo(input: string, sessionContext?: PlatformSessionContext): Promise<VideoReference> {
    let videoId = extractBilibiliVideoId(input)
    if (!videoId && isBilibiliVideoUrl(input) && new URL(input).hostname.toLowerCase() === 'b23.tv') {
      const redirect = await this.fetcher(input, { redirect: 'follow' }, sessionContext)
      videoId = extractBilibiliVideoId(redirect.url)
    }
    if (!videoId) throw new Error('无法识别的 Bilibili 视频链接')

    const query = videoId.startsWith('av') ? `aid=${videoId.slice(2)}` : `bvid=${encodeURIComponent(videoId)}`
    const response = await this.fetcher(`${this.apiBaseUrl}/x/web-interface/view?${query}`, undefined, sessionContext)
    if (!response.ok) throw new Error('Bilibili 视频信息加载失败')
    const view = apiData<BilibiliViewData>(asApiResponse(await response.json()), 'Bilibili 视频不存在或已失效')
    if (!view.title || !Number.isFinite(view.duration) || !view.cid) throw new Error('Bilibili 视频信息不完整')
    if (!Number.isFinite(view.aid) || (view.aid ?? 0) <= 0) throw new Error('Bilibili 视频信息不完整')

    return {
      url: input,
      title: view.title,
      platform: 'Bilibili',
      author: view.owner?.name?.trim() || undefined,
      duration: view.duration,
      platformVideoId: view.bvid ?? videoId,
      platformContentId: String(view.cid),
      platformArchiveId: String(view.aid),
    }
  }

  async getSubtitleOptions(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<readonly SubtitleOption[]> {
    const items = await this.loadSubtitleItems(video, sessionContext)
    const seen = new Set<string>()
    return items.flatMap((item) => {
      const value = item.lan ?? item.lan_doc ?? ''
      const label = item.lan_doc ?? item.lan ?? '未知'
      if (!value || seen.has(value)) return []
      seen.add(value)
      return [{ value, label }]
    })
  }

  async getTranscript(video: VideoReference, languagePreference = 'zh-CN', sessionContext?: PlatformSessionContext): Promise<TranscriptText> {
    const items = await this.loadSubtitleItems(video, sessionContext)
    const subtitle = chooseSubtitle(items, languagePreference)
    if (!subtitle?.subtitle_url) throw new BilibiliSubtitleError('unavailable', '视频没有可用字幕目录')

    let bodyResponse: Response
    try {
      bodyResponse = await this.fetcher(resolveBilibiliSubtitleUrl(subtitle.subtitle_url, this.apiBaseUrl), undefined, sessionContext)
    } catch {
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    if (!bodyResponse.ok) {
      if (bodyResponse.status === 401) throw new BilibiliSubtitleError('login-required', 'Bilibili 字幕需要登录或当前会话无权访问')
      if (bodyResponse.status === 403) throw new BilibiliSubtitleError('permission-denied', 'Bilibili 字幕访问被拒绝')
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    let bodyPayload: unknown
    try {
      bodyPayload = await bodyResponse.json()
    } catch {
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    const cues = subtitleCues(bodyPayload)
    if (!cues.length) throw new BilibiliSubtitleError('empty', 'Bilibili 字幕正文为空')
    return {
      language: subtitle.lan_doc ?? subtitle.lan ?? '未知',
      text: cues.map((cue) => cue.text).join('\n'),
      cues,
    }
  }

  private async resolveArchiveId(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<string> {
    if (video.platformArchiveId) return video.platformArchiveId
    const videoId = video.platformVideoId
    if (!videoId) throw new BilibiliSubtitleError('unavailable', 'Bilibili 视频信息不完整，无法获取字幕')
    if (videoId.startsWith('av')) return videoId.slice(2)
    const response = await this.fetcher(`${this.apiBaseUrl}/x/web-interface/view?bvid=${encodeURIComponent(videoId)}`, undefined, sessionContext)
    if (!response.ok) throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    const view = apiData<BilibiliViewData>(asApiResponse(await response.json()), 'Bilibili 视频不存在或已失效')
    if (!Number.isFinite(view.aid) || (view.aid ?? 0) <= 0) throw new BilibiliSubtitleError('unavailable', 'Bilibili 视频信息不完整，无法获取字幕')
    return String(view.aid)
  }

  private async loadWbiKeys(sessionContext?: PlatformSessionContext): Promise<{ readonly imgKey: string; readonly subKey: string }> {
    let navResponse: Response
    try {
      navResponse = await this.fetcher(`${this.apiBaseUrl}/x/web-interface/nav`, undefined, sessionContext)
    } catch {
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    if (!navResponse.ok) throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    let navPayload: unknown
    try {
      navPayload = await navResponse.json()
    } catch {
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    const keys = wbiKeysFromNavPayload(asApiResponse(navPayload).data)
    if (!keys) throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    return keys
  }

  private async loadSubtitleItems(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<readonly BilibiliSubtitleItem[]> {
    const cid = video.platformContentId
    if (!video.platformVideoId || !cid) throw new BilibiliSubtitleError('unavailable', 'Bilibili 视频信息不完整，无法获取字幕')
    const aid = await this.resolveArchiveId(video, sessionContext)
    const { imgKey, subKey } = await this.loadWbiKeys(sessionContext)
    const query = buildWbiPlayerV2Query(aid, cid, imgKey, subKey)
    let subtitleResponse: Response
    try {
      subtitleResponse = await this.fetcher(`${this.apiBaseUrl}/x/player/wbi/v2?${query}`, undefined, sessionContext)
    } catch {
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    if (subtitleResponse.status === 412) throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    if (!subtitleResponse.ok) {
      if (subtitleResponse.status === 401) throw new BilibiliSubtitleError('login-required', 'Bilibili 字幕需要登录或当前会话无权访问')
      if (subtitleResponse.status === 403) throw new BilibiliSubtitleError('permission-denied', 'Bilibili 字幕访问被拒绝')
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }

    let subtitlePayload: unknown
    try {
      subtitlePayload = await subtitleResponse.json()
    } catch {
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }
    const subtitleApi = asApiResponse(subtitlePayload)
    const apiMessage = subtitleApi.message ?? ''
    if (typeof subtitleApi.code === 'number' && subtitleApi.code !== 0) {
      if (subtitleApi.code === -101 || /登录|login|not[ -]?logged/i.test(apiMessage)) throw new BilibiliSubtitleError('login-required', 'Bilibili 字幕需要登录或当前会话无权访问')
      if (subtitleApi.code === -403 || /无权|权限|禁止|forbidden|permission/i.test(apiMessage)) throw new BilibiliSubtitleError('permission-denied', 'Bilibili 字幕访问被拒绝')
      throw new BilibiliSubtitleError('network', 'Bilibili 字幕网络请求失败')
    }

    const subtitleData = asRecord(subtitleApi.data) as BilibiliSubtitleData | null
    if (subtitleData?.need_login_subtitle === true || subtitleData?.subtitle?.need_login_subtitle === true) throw new BilibiliSubtitleError('login-required', 'Bilibili 字幕需要登录或当前会话无权访问')
    return subtitleData?.subtitle?.subtitles ?? subtitleData?.subtitle?.list ?? []
  }
}
