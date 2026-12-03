import type { PlatformSessionContext, PlayerBoundary, PlayerPlaybackState, VideoReference } from '@en-app/ports'

interface YouTubeIframeLike {
  src: string
  title?: string
  width?: string
  height?: string
  allow?: string
  allowFullscreen?: boolean
  contentWindow?: { postMessage(message: string, targetOrigin: string): void }
  requestFullscreen?(): Promise<void>
  addEventListener?(type: 'error', listener: () => void): void
  removeEventListener?(type: 'error', listener: () => void): void
  load?(): void
  parentElement?: HTMLElement | null
}

interface YouTubeMessageTarget {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

type YouTubeTimerHandle = ReturnType<typeof setInterval>

interface YouTubeTimer {
  setInterval(callback: () => void, delay: number): YouTubeTimerHandle
  clearInterval(handle: YouTubeTimerHandle): void
}

export interface YouTubePlayerOptions {
  readonly iframe?: YouTubeIframeLike
  readonly document?: Pick<Document, 'createElement'>
  readonly eventTarget?: YouTubeMessageTarget
  readonly timer?: YouTubeTimer
}

/** 使用 YouTube IFrame 播放器驱动统一受控播放边界。 */
export class YouTubePublicPlayer implements PlayerBoundary {
  readonly name = 'YouTube 公共播放器'
  readonly capabilities = { volume: true, muted: true, playbackRate: true, fullscreen: true } as const
  readonly element: YouTubeIframeLike
  private readonly document?: Pick<Document, 'createElement'>
  private readonly eventTarget?: YouTubeMessageTarget
  private readonly timer: YouTubeTimer
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly stateListeners = new Set<(state: PlayerPlaybackState) => void>()
  private readonly errorListeners = new Set<(error: Error) => void>()
  private readonly handleMessage = (event: MessageEvent) => this.readPlayerInfo(event)
  private readonly handleIframeError = () => this.reportError()
  private loadedDuration = 0
  private playbackTime = 0
  private currentVolume = 1
  private isMuted = false
  private currentPlaybackRate = 1
  private playbackIntent: 'playing' | 'paused' = 'paused'
  private ready = false
  private pendingPlay?: { promise: Promise<void>; finish: (error?: Error) => void }
  private pollingHandle: YouTubeTimerHandle | null = null
  private loadGeneration = 0
  // YouTube replies on the fixed widget channel; only the id is echoed per load.
  private get messageAssociation() { return { id: this.loadGeneration, channel: 'widget' } }

  private static readonly pollingIntervalMs = 250

  constructor(options: YouTubePlayerOptions = {}) {
    this.document = options.document ?? (typeof document === 'undefined' ? undefined : document)
    this.element = options.iframe ?? this.createIframe()
    this.eventTarget = options.eventTarget ?? (typeof globalThis.addEventListener === 'function' && typeof globalThis.removeEventListener === 'function' ? globalThis : undefined)
    this.timer = options.timer ?? {
      setInterval: (callback, delay) => globalThis.setInterval(callback, delay),
      clearInterval: (handle) => globalThis.clearInterval(handle),
    }
    this.attachListeners()
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    this.pendingPlay?.finish()
    this.ready = false
    this.playbackIntent = 'paused'
    ++this.loadGeneration
    this.emitState('loading')
    if (sessionContext) throw new Error('绑定 YouTube 视频不能使用默认 iframe，请使用 Electron 平台会话播放器')
    if (video.platform !== 'YouTube' || !video.platformVideoId) throw new Error('YouTube 视频信息不完整，无法播放')
    this.attachListeners()
    this.pollingHandle && this.timer.clearInterval(this.pollingHandle)
    this.pollingHandle = null
    this.loadedDuration = Math.max(0, video.duration ?? 0)
    this.playbackTime = 0
    this.currentVolume = 1
    this.isMuted = false
    this.currentPlaybackRate = 1
    const embed = new URL(`https://www.youtube.com/embed/${encodeURIComponent(video.platformVideoId)}`)
    embed.searchParams.set('enablejsapi', '1')
    const origin = globalThis.location?.origin
    if (origin && /^https?:\/\//.test(origin)) embed.searchParams.set('origin', origin)
    this.element.src = embed.href
    this.element.title = video.title
    this.element.load?.()
    this.subscribeToPlayer()
    this.pollingHandle = this.timer.setInterval(() => this.requestPlaybackInfo(), YouTubePublicPlayer.pollingIntervalMs)
    this.emitState('ready')
  }

  play(): Promise<void> {
    this.playbackIntent = 'playing'
    if (this.ready) {
      this.command('playVideo')
      return Promise.resolve()
    }
    if (this.pendingPlay) return this.pendingPlay.promise
    // The iframe drops commands received before the player API is ready.
    let finish!: (error?: Error) => void
    const promise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error('YouTube 视频加载失败，请检查视频是否可播放')), 10_000)
      finish = (error) => {
        clearTimeout(timeout)
        this.pendingPlay = undefined
        if (error) reject(error)
        else resolve()
      }
    })
    this.pendingPlay = { promise, finish }
    this.emitState('buffering')
    return promise
  }

  pause(): Promise<void> {
    this.playbackIntent = 'paused'
    this.pendingPlay?.finish()
    if (this.ready) this.command('pauseVideo')
    this.emitState('paused')
    return Promise.resolve()
  }

  seek(seconds: number): Promise<void> {
    this.emitState('seeking')
    this.playbackTime = Math.min(Math.max(0, seconds), this.loadedDuration || Number.POSITIVE_INFINITY)
    this.command('seekTo', [this.playbackTime, true])
    this.timeUpdateListeners.forEach((listener) => listener(this.playbackTime))
    // iframe may not echo state after a paused seek; mirror user intent so UI can resume.
    this.emitState(this.playbackIntent)
    return Promise.resolve()
  }

  currentTime(): Promise<number> {
    return Promise.resolve(this.playbackTime)
  }

  duration(): Promise<number> {
    return Promise.resolve(this.loadedDuration)
  }

  setVolume(volume: number): Promise<void> {
    if (!Number.isFinite(volume)) throw new Error('音量无效')
    this.currentVolume = Math.min(1, Math.max(0, volume))
    this.command('setVolume', [Math.round(this.currentVolume * 100)])
    return Promise.resolve()
  }

  volume(): Promise<number> { return Promise.resolve(this.currentVolume) }

  setMuted(muted: boolean): Promise<void> {
    this.isMuted = Boolean(muted)
    this.command(this.isMuted ? 'mute' : 'unMute')
    return Promise.resolve()
  }

  muted(): Promise<boolean> { return Promise.resolve(this.isMuted) }

  setPlaybackRate(rate: number): Promise<void> {
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('播放速度无效')
    this.currentPlaybackRate = rate
    this.command('setPlaybackRate', [rate])
    return Promise.resolve()
  }

  playbackRate(): Promise<number> { return Promise.resolve(this.currentPlaybackRate) }

  async enterFullscreen(): Promise<void> {
    if (!this.element.requestFullscreen) throw new Error('当前环境不支持全屏')
    await this.element.requestFullscreen()
  }

  async exitFullscreen(): Promise<void> {
    if (typeof document.exitFullscreen !== 'function') throw new Error('当前环境不支持退出全屏')
    if (document.fullscreenElement) await document.exitFullscreen()
  }

  onStateChange(listener: (state: PlayerPlaybackState) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    return () => this.timeUpdateListeners.delete(listener)
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener)
    return () => this.errorListeners.delete(listener)
  }

  async close(): Promise<void> {
    this.pendingPlay?.finish()
    this.ready = false
    ++this.loadGeneration
    if (this.pollingHandle) this.timer.clearInterval(this.pollingHandle)
    this.pollingHandle = null
    this.detachListeners()
    this.element.src = ''
    this.element.load?.()
    this.loadedDuration = 0
    this.playbackTime = 0
    this.currentVolume = 1
    this.isMuted = false
    this.currentPlaybackRate = 1
  }

  mount(container: HTMLElement): () => void {
    const element = this.element as unknown as HTMLElement
    container.appendChild(element)
    return () => {
      if (element.parentElement === container) container.removeChild(element)
      void this.close()
    }
  }

  private command(func: string, args: readonly unknown[] = []): void {
    this.element.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, ...this.messageAssociation }), 'https://www.youtube.com')
  }

  private subscribeToPlayer(): void {
    this.sendListening()
    this.command('addEventListener', ['onStateChange'])
  }

  private requestPlaybackInfo(): void {
    // iframe 初次加载期间可能丢弃消息；轮询时重复 listening 确保订阅最终建立。
    this.sendListening()
    this.command('getCurrentTime')
    this.command('getDuration')
  }

  private sendListening(): void {
    this.element.contentWindow?.postMessage(JSON.stringify({ event: 'listening', ...this.messageAssociation }), 'https://www.youtube.com')
  }

  private readPlayerInfo(event: MessageEvent): void {
    if (!this.element.contentWindow || event.source !== this.element.contentWindow) return
    if (!/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com$/.test(event.origin)) return
    const payload = typeof event.data === 'string' ? this.parseMessage(event.data) : event.data
    if (!payload || !this.matchesCurrentLoad(payload)) return
    if (payload.event === 'onReady' || payload.event === 'initialDelivery' || payload.event === 'infoDelivery') {
      if (!this.ready) {
        this.ready = true
        this.command('addEventListener', ['onStateChange'])
        this.command('addEventListener', ['onError'])
        if (this.pendingPlay) {
          this.command('playVideo')
          this.pendingPlay.finish()
        }
      }
    }
    if (payload.event === 'onError') {
      this.reportError()
      return
    }
    if (payload.event === 'onStateChange') {
      const state = Number(typeof payload.info === 'number' ? payload.info : payload.info?.playerState)
      const mapped: PlayerPlaybackState | undefined = state === 0 ? 'ended' : state === 1 ? 'playing' : state === 2 ? 'paused' : state === 3 ? 'buffering' : state === 5 ? 'ready' : undefined
      if (mapped) this.emitState(mapped)
      return
    }
    if (payload.event !== 'infoDelivery' || !payload.info || typeof payload.info !== 'object') return
    const info = payload.info as Record<string, unknown>
    const nextTime = typeof info.currentTime === 'number' ? info.currentTime : Number(info.currentTime)
    const nextDuration = typeof info.duration === 'number' ? info.duration : Number(info.duration)
    if (Number.isFinite(nextDuration) && nextDuration > 0) this.loadedDuration = nextDuration
    if (!Number.isFinite(nextTime) || nextTime < 0) return
    this.playbackTime = nextTime
    this.timeUpdateListeners.forEach((listener) => listener(nextTime))
  }

  private matchesCurrentLoad(payload: Record<string, unknown>): boolean {
    return payload.id !== undefined
      && payload.channel !== undefined
      && String(payload.id) === String(this.messageAssociation.id)
      && payload.channel === this.messageAssociation.channel
  }

  private parseMessage(data: string): Record<string, unknown> | null {
    try {
      const parsed: unknown = JSON.parse(data)
      return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null
    } catch {
      return null
    }
  }

  private attachListeners(): void {
    this.eventTarget?.removeEventListener('message', this.handleMessage)
    this.eventTarget?.addEventListener('message', this.handleMessage)
    this.element.removeEventListener?.('error', this.handleIframeError)
    this.element.addEventListener?.('error', this.handleIframeError)
  }

  private detachListeners(): void {
    this.eventTarget?.removeEventListener('message', this.handleMessage)
    this.element.removeEventListener?.('error', this.handleIframeError)
  }

  private emitState(state: PlayerPlaybackState): void {
    this.stateListeners.forEach((listener) => listener(state))
  }

  private reportError(): void {
    this.emitState('error')
    const error = new Error('YouTube 视频加载失败，请检查视频是否可播放')
    this.pendingPlay?.finish(error)
    this.errorListeners.forEach((listener) => listener(error))
  }

  private createIframe(): YouTubeIframeLike {
    if (!this.document) throw new Error('YouTube 播放器需要桌面文档环境')
    const iframe = this.document.createElement('iframe') as unknown as YouTubeIframeLike
    iframe.width = '100%'
    iframe.height = '360'
    iframe.allow = 'autoplay'
    iframe.allowFullscreen = true
    return iframe
  }
}
