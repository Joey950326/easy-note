import type { PlatformSessionContext, PlayerBoundary, VideoReference } from '../application/ports'

export interface NativeVideoElement {
  src: string
  currentTime: number
  readonly duration: number
  volume?: number
  muted?: boolean
  playbackRate?: number
  requestFullscreen?(): Promise<void>
  readonly paused: boolean
  load(): void
  play(): Promise<void> | void
  pause(): void
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export interface BilibiliMediaOpenResult {
  readonly handle: string
  readonly source: string
  readonly sourceKind: 'muxed'
}

export interface BilibiliMediaBridge {
  open(video: VideoReference, sessionContext: PlatformSessionContext): Promise<BilibiliMediaOpenResult>
  close(handle: string): Promise<void>
}

export interface BilibiliSessionPlayerOptions {
  readonly bridge: BilibiliMediaBridge
  readonly document?: { createElement(tagName: 'video'): NativeVideoElement }
}

const bilibiliPartition = 'persist:easy-note-platform-bilibili'

/** 仅使用主进程 opaque 媒体地址的 Bilibili 原生 video 播放边界。 */
export class BilibiliSessionPlayer implements PlayerBoundary {
  readonly name = 'Bilibili 绑定态原生视频播放器'
  readonly capabilities = { volume: true, muted: true, playbackRate: true, fullscreen: true } as const
  readonly element: NativeVideoElement
  private readonly bridge: BilibiliMediaBridge
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private generation = 0
  private playbackCancellation = 0
  private handle: string | null = null
  private mountedContainer: HTMLElement | null = null

  constructor(options: BilibiliSessionPlayerOptions) {
    this.bridge = options.bridge
    const documentRef = options.document ?? (typeof document === 'undefined' ? undefined : document as unknown as { createElement(tagName: 'video'): NativeVideoElement })
    if (!documentRef) throw new Error('Bilibili 原生视频播放器需要文档环境')
    this.element = documentRef.createElement('video') as unknown as NativeVideoElement
    this.element.addEventListener('timeupdate', () => {
      if (!this.handle) return
      const seconds = this.element.currentTime
      if (!Number.isFinite(seconds) || seconds < 0) return
      this.timeUpdateListeners.forEach((listener) => listener(seconds))
    })
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    this.assertVideo(video, sessionContext)
    ++this.playbackCancellation
    const generation = ++this.generation
    const opened = await this.bridge.open(video, sessionContext)
    // A late open owns only its returned handle, never the current video.
    if (generation !== this.generation) {
      await this.bridge.close(opened.handle)
      return
    }
    if (opened.sourceKind !== 'muxed' || !opened.handle || !/^easy-note-media:\/\/[A-Za-z0-9_-]+$/.test(opened.source)) {
      await this.bridge.close(opened.handle).catch(() => undefined)
      throw new Error('Bilibili 媒体桥返回了无效的 opaque 媒体地址')
    }
    await this.releaseCurrentHandle()
    if (generation !== this.generation) {
      await this.bridge.close(opened.handle)
      return
    }
    this.handle = opened.handle
    this.element.src = opened.source
    this.element.load()
  }

  async close(): Promise<void> {
    ++this.playbackCancellation
    ++this.generation
    await this.releaseCurrentHandle()
  }

  private async releaseCurrentHandle(): Promise<void> {
    const handle = this.handle
    if (!handle) return
    this.handle = null
    ++this.playbackCancellation
    this.element.pause()
    this.element.src = ''
    this.element.load()
    await this.bridge.close(handle)
  }

  async play(): Promise<void> {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    const cancellation = this.playbackCancellation
    try {
      await this.element.play()
    } catch (cause) {
      // Only a superseded native play may be cancelled by our pause/replacement.
      if (cancellation !== this.playbackCancellation && cause && typeof cause === 'object' && 'name' in cause && cause.name === 'AbortError') return
      throw cause
    }
  }

  async pause(): Promise<void> {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    ++this.playbackCancellation
    this.element.pause()
  }

  async seek(seconds: number): Promise<void> {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    if (!Number.isFinite(seconds)) throw new Error('播放跳转时间无效')
    // Changing currentTime can abort a pending native play request. Mark that
    // request as superseded so its AbortError cannot poison the next play.
    ++this.playbackCancellation
    this.element.currentTime = Math.max(0, seconds)
  }

  async currentTime(): Promise<number> {
    return this.handle ? this.safeTime(this.element.currentTime) : 0
  }

  async duration(): Promise<number> {
    return this.handle ? this.safeTime(this.element.duration) : 0
  }

  async setVolume(volume: number): Promise<void> {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    if (!Number.isFinite(volume)) throw new Error('音量无效')
    this.element.volume = Math.min(1, Math.max(0, volume))
  }

  async volume(): Promise<number> { return this.handle && typeof this.element.volume === 'number' ? this.element.volume : 1 }

  async setMuted(muted: boolean): Promise<void> {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    this.element.muted = Boolean(muted)
  }

  async muted(): Promise<boolean> { return this.handle && typeof this.element.muted === 'boolean' ? this.element.muted : false }

  async setPlaybackRate(rate: number): Promise<void> {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('播放速度无效')
    this.element.playbackRate = rate
  }

  async playbackRate(): Promise<number> { return this.handle && typeof this.element.playbackRate === 'number' ? this.element.playbackRate : 1 }

  async enterFullscreen(): Promise<void> {
    if (!this.element.requestFullscreen) throw new Error('当前环境不支持全屏')
    await this.element.requestFullscreen()
  }

  async exitFullscreen(): Promise<void> {
    if (typeof document.exitFullscreen !== 'function') throw new Error('当前环境不支持退出全屏')
    if (document.fullscreenElement) await document.exitFullscreen()
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    return () => this.timeUpdateListeners.delete(listener)
  }

  mount(container: HTMLElement): () => void {
    if (!this.handle) throw new Error('请先加载 Bilibili 视频')
    if (this.mountedContainer && this.mountedContainer !== container) this.mountedContainer.removeChild(this.element as unknown as Node)
    container.appendChild(this.element as unknown as Node)
    this.mountedContainer = container
    return () => {
      if (this.mountedContainer !== container) return
      if (container.contains(this.element as unknown as Node)) container.removeChild(this.element as unknown as Node)
      this.mountedContainer = null
      void this.close()
    }
  }

  private assertVideo(video: VideoReference, sessionContext?: PlatformSessionContext): asserts sessionContext is PlatformSessionContext {
    if (video.platform !== 'Bilibili' || sessionContext?.platform !== 'Bilibili') throw new Error('播放器平台不匹配')
    if (sessionContext.partition !== bilibiliPartition) throw new Error('会话分区无效')
    if (!video.platformVideoId || !video.platformContentId) throw new Error('视频身份不完整')
  }

  private safeTime(value: number): number {
    return Number.isFinite(value) && value >= 0 ? value : 0
  }
}
