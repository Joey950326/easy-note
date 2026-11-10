import type { PlatformSessionContext, PlayerBoundary, VideoReference } from '../application/ports'

interface YouTubeIframeLike {
  src: string
  title?: string
  width?: string
  height?: string
  contentWindow?: { postMessage(message: string, targetOrigin: string): void }
  load?(): void
  parentElement?: HTMLElement | null
}

interface YouTubeMessageTarget {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

export interface YouTubePlayerOptions {
  readonly iframe?: YouTubeIframeLike
  readonly document?: Pick<Document, 'createElement'>
  readonly eventTarget?: YouTubeMessageTarget
}

/** 使用 YouTube IFrame 播放器驱动统一受控播放边界。 */
export class YouTubePublicPlayer implements PlayerBoundary {
  readonly name = 'YouTube 公共播放器'
  readonly element: YouTubeIframeLike
  private readonly document?: Pick<Document, 'createElement'>
  private readonly eventTarget?: YouTubeMessageTarget
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly handleMessage = (event: MessageEvent) => this.readPlayerInfo(event)
  private loadedDuration = 0
  private playbackTime = 0

  constructor(options: YouTubePlayerOptions = {}) {
    this.document = options.document ?? (typeof document === 'undefined' ? undefined : document)
    this.element = options.iframe ?? this.createIframe()
    this.eventTarget = options.eventTarget ?? (typeof globalThis.addEventListener === 'function' && typeof globalThis.removeEventListener === 'function' ? globalThis : undefined)
    this.eventTarget?.addEventListener('message', this.handleMessage)
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    if (sessionContext) throw new Error('绑定 YouTube 视频不能使用默认 iframe，请使用 Electron 平台会话播放器')
    if (video.platform !== 'YouTube' || !video.platformVideoId) throw new Error('YouTube 视频信息不完整，无法播放')
    this.loadedDuration = Math.max(0, video.duration ?? 0)
    this.playbackTime = 0
    this.element.src = `https://www.youtube.com/embed/${encodeURIComponent(video.platformVideoId)}?enablejsapi=1&origin=${encodeURIComponent(globalThis.location?.origin ?? 'http://localhost')}`
    this.element.title = video.title
    this.element.load?.()
  }

  play(): Promise<void> {
    this.command('playVideo')
    return Promise.resolve()
  }

  pause(): Promise<void> {
    this.command('pauseVideo')
    return Promise.resolve()
  }

  seek(seconds: number): Promise<void> {
    this.playbackTime = Math.min(Math.max(0, seconds), this.loadedDuration || Number.POSITIVE_INFINITY)
    this.command('seekTo', [this.playbackTime, true])
    return Promise.resolve()
  }

  currentTime(): Promise<number> {
    return Promise.resolve(this.playbackTime)
  }

  duration(): Promise<number> {
    return Promise.resolve(this.loadedDuration)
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

  private command(func: string, args: readonly unknown[] = []): void {
    this.element.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
  }

  private readPlayerInfo(event: MessageEvent): void {
    if (event.source && this.element.contentWindow && event.source !== this.element.contentWindow) return
    if (event.origin && !/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com$/.test(event.origin)) return
    const payload = typeof event.data === 'string' ? this.parseMessage(event.data) : event.data
    if (!payload || payload.event !== 'infoDelivery' || !payload.info || typeof payload.info !== 'object') return
    const info = payload.info as Record<string, unknown>
    const nextTime = typeof info.currentTime === 'number' ? info.currentTime : Number(info.currentTime)
    if (!Number.isFinite(nextTime) || nextTime < 0) return
    this.playbackTime = nextTime
    const nextDuration = typeof info.duration === 'number' ? info.duration : Number(info.duration)
    if (Number.isFinite(nextDuration) && nextDuration > 0) this.loadedDuration = nextDuration
    this.timeUpdateListeners.forEach((listener) => listener(nextTime))
  }

  private parseMessage(data: string): Record<string, unknown> | null {
    try {
      const parsed: unknown = JSON.parse(data)
      return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null
    } catch {
      return null
    }
  }

  private createIframe(): YouTubeIframeLike {
    if (!this.document) throw new Error('YouTube 播放器需要桌面文档环境')
    const iframe = this.document.createElement('iframe') as unknown as YouTubeIframeLike
    iframe.width = '100%'
    iframe.height = '360'
    return iframe
  }
}
