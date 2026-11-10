import type { PlatformSessionContext, PlayerBoundary, VideoReference } from '../application/ports'

type BilibiliFetch = (input: string, init?: RequestInit) => Promise<Response>

interface StreamResponse {
  readonly code?: number
  readonly message?: string
  readonly data?: {
    readonly durl?: readonly { readonly url?: string }[]
  }
}

interface MediaElementLike {
  src: string
  currentTime: number
  readonly duration: number
  load(): void
  play(): Promise<void>
  pause(): void
  addEventListener?(type: 'timeupdate', listener: (event: Event) => void): void
  removeEventListener?(type: 'timeupdate', listener: (event: Event) => void): void
}

export interface BilibiliPlayerOptions {
  readonly fetch?: BilibiliFetch
  readonly apiBaseUrl?: string
  readonly mediaElement?: MediaElementLike
}

/** 使用 Bilibili 公共播放地址驱动 HTML 媒体元素，保留受控播放器边界。 */
export class BilibiliPublicPlayer implements PlayerBoundary {
  readonly name = 'Bilibili 公共播放器'
  readonly element: MediaElementLike
  private readonly fetcher: BilibiliFetch
  private readonly apiBaseUrl: string
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly handleTimeUpdate = () => {
    const seconds = Number(this.element.currentTime)
    if (!Number.isFinite(seconds) || seconds < 0) return
    this.timeUpdateListeners.forEach((listener) => listener(seconds))
  }

  constructor(options: BilibiliPlayerOptions = {}) {
    this.element = options.mediaElement ?? this.createMediaElement()
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://api.bilibili.com').replace(/\/$/, '')
    this.element.addEventListener?.('timeupdate', this.handleTimeUpdate)
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    if (sessionContext) throw new Error('绑定 Bilibili 视频不能使用公共播放地址，请使用 Electron 平台会话播放器')
    if (!video.platformVideoId || !video.platformContentId) throw new Error('Bilibili 视频信息不完整，无法播放')
    const idQuery = video.platformVideoId.startsWith('av')
      ? `aid=${video.platformVideoId.slice(2)}`
      : `bvid=${encodeURIComponent(video.platformVideoId)}`
    const response = await this.fetcher(`${this.apiBaseUrl}/x/player/playurl?${idQuery}&cid=${encodeURIComponent(video.platformContentId)}&fnval=1`)
    if (!response.ok) throw new Error('Bilibili 播放地址加载失败')
    const payload = await response.json() as StreamResponse
    if (payload.code !== 0 || !payload.data?.durl?.[0]?.url) {
      throw new Error(payload.message ? `Bilibili 播放地址加载失败：${payload.message}` : 'Bilibili 播放地址加载失败')
    }
    this.element.src = payload.data.durl[0].url
    this.element.load()
  }

  play(): Promise<void> {
    return this.element.play()
  }

  pause(): Promise<void> {
    this.element.pause()
    return Promise.resolve()
  }

  seek(seconds: number): Promise<void> {
    this.element.currentTime = Math.max(0, seconds)
    return Promise.resolve()
  }

  currentTime(): Promise<number> {
    return Promise.resolve(Number.isFinite(this.element.currentTime) ? this.element.currentTime : 0)
  }

  duration(): Promise<number> {
    return Promise.resolve(Number.isFinite(this.element.duration) ? this.element.duration : 0)
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    return () => this.timeUpdateListeners.delete(listener)
  }

  mount(container: HTMLElement): () => void {
    const element = this.element as unknown as HTMLElement
    container.appendChild(element)
    return () => {
      if (element.parentElement === container) container.removeChild(element)
    }
  }

  private createMediaElement(): MediaElementLike {
    if (typeof document === 'undefined') throw new Error('Bilibili 播放器需要桌面媒体环境')
    return document.createElement('video')
  }
}
