import type { PlayerBoundary, VideoReference } from '../application/ports'

interface YouTubeIframeLike {
  src: string
  title?: string
  width?: string
  height?: string
  contentWindow?: { postMessage(message: string, targetOrigin: string): void }
  load?(): void
  parentElement?: HTMLElement | null
}

export interface YouTubePlayerOptions {
  readonly iframe?: YouTubeIframeLike
  readonly document?: Pick<Document, 'createElement'>
}

/** 使用 YouTube IFrame 播放器驱动统一受控播放边界。 */
export class YouTubePublicPlayer implements PlayerBoundary {
  readonly name = 'YouTube 公共播放器'
  readonly element: YouTubeIframeLike
  private readonly document?: Pick<Document, 'createElement'>
  private loadedDuration = 0
  private playbackTime = 0

  constructor(options: YouTubePlayerOptions = {}) {
    this.document = options.document ?? (typeof document === 'undefined' ? undefined : document)
    this.element = options.iframe ?? this.createIframe()
  }

  async load(video: VideoReference): Promise<void> {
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

  private createIframe(): YouTubeIframeLike {
    if (!this.document) throw new Error('YouTube 播放器需要桌面文档环境')
    const iframe = this.document.createElement('iframe') as unknown as YouTubeIframeLike
    iframe.width = '100%'
    iframe.height = '360'
    return iframe
  }
}
