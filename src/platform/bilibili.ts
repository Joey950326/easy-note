import type { PlatformBoundary, PlatformSessionContext, SubtitleCue, TranscriptText, VideoReference } from '../application/ports'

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
  readonly subtitle?: { readonly list?: readonly BilibiliSubtitleItem[] }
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

function subtitleUrl(value: string): string {
  if (value.startsWith('//')) return `https:${value}`
  if (value.startsWith('/')) return `https://api.bilibili.com${value}`
  return value
}

function isLanguageMatch(value: string, preference: string): boolean {
  const normalizedValue = value.toLowerCase().replace('_', '-')
  const normalizedPreference = preference.toLowerCase().replace('_', '-')
  return normalizedValue === normalizedPreference || normalizedValue.startsWith(`${normalizedPreference}-`) || normalizedPreference.startsWith(`${normalizedValue}-`)
}

function chooseSubtitle(items: readonly BilibiliSubtitleItem[], languagePreference = 'zh-CN'): BilibiliSubtitleItem | null {
  const withUrl = items.filter((item) => item.subtitle_url)
  return withUrl.find((item) => isLanguageMatch(item.lan ?? '', languagePreference) || isLanguageMatch(item.lan_doc ?? '', languagePreference))
    ?? withUrl.find((item) => /^(zh|cmn|中文|简体中文|繁體中文)/i.test(`${item.lan ?? ''} ${item.lan_doc ?? ''}`.trim()))
    ?? withUrl.find((item) => /^(en|英语|英文)/i.test(`${item.lan ?? ''} ${item.lan_doc ?? ''}`.trim()))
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

    return {
      url: input,
      title: view.title,
      platform: 'Bilibili',
      author: view.owner?.name?.trim() || undefined,
      duration: view.duration,
      platformVideoId: view.bvid ?? videoId,
      platformContentId: String(view.cid),
    }
  }

  async getTranscript(video: VideoReference, languagePreference = 'zh-CN', sessionContext?: PlatformSessionContext): Promise<TranscriptText> {
    const videoId = video.platformVideoId
    const cid = video.platformContentId
    if (!videoId || !cid) throw new Error('Bilibili 视频信息不完整，无法获取字幕')
    const idQuery = videoId.startsWith('av') ? `aid=${videoId.slice(2)}` : `bvid=${encodeURIComponent(videoId)}`
    const subtitleResponse = await this.fetcher(`${this.apiBaseUrl}/x/player/v2?${idQuery}&cid=${encodeURIComponent(cid)}`, undefined, sessionContext)
    if (!subtitleResponse.ok) throw new Error('Bilibili 字幕加载失败')
    const subtitleData = apiData<BilibiliSubtitleData>(asApiResponse(await subtitleResponse.json()), 'Bilibili 字幕加载失败')
    const subtitle = chooseSubtitle(subtitleData.subtitle?.list ?? [], languagePreference)
    if (!subtitle?.subtitle_url) throw new Error('视频没有可用字幕')

    const bodyResponse = await this.fetcher(subtitleUrl(subtitle.subtitle_url), undefined, sessionContext)
    if (!bodyResponse.ok) throw new Error('Bilibili 字幕加载失败')
    const cues = subtitleCues(await bodyResponse.json())
    if (!cues.length) throw new Error('视频没有可用字幕')
    return {
      language: subtitle.lan_doc ?? subtitle.lan ?? '未知',
      text: cues.map((cue) => cue.text).join('\n'),
      cues,
    }
  }
}
