import '@videojs/html/video/player'
import type { PlatformSessionContext, PlayerBoundary, PlayerPlaybackState, VideoReference } from '../application/ports'

export interface VideoJsPlayerLike {
  /** Video.js 10 owns this element; it is the only element mounted by the adapter. */
  readonly element?: HTMLElement
  src(source: string): void
  load(): void
  play(): Promise<void> | void
  pause(): void
  currentTime(value?: number): number
  duration(): number
  volume?(value?: number): number
  muted?(value?: boolean): boolean
  playbackRate?(value?: number): number
  on(type: string, listener: () => void): void
  off(type: string, listener: () => void): void
  dispose(): void
}

export type VideoJsFactory = (mediaElement: HTMLVideoElement, options: Readonly<Record<string, unknown>>) => VideoJsPlayerLike

export interface VideoJsDirectMediaPlayerOptions {
  readonly document?: Pick<Document, 'createElement'>
  readonly videojs?: VideoJsFactory
  /** 仅由受控主进程媒体桥适配器开启，普通直接媒体不接受应用内 opaque 协议。 */
  readonly allowOpaqueSource?: boolean
}

export type DirectMediaPlayerErrorKind = 'invalid-source' | 'load' | 'playback' | 'seek' | 'read'

/** 对外只暴露可理解的播放错误，不把 Video.js、媒体 URL 或认证参数泄漏到工作区。 */
export class DirectMediaPlayerError extends Error {
  readonly kind: DirectMediaPlayerErrorKind

  constructor(kind: DirectMediaPlayerErrorKind, message: string) {
    super(message)
    this.name = 'DirectMediaPlayerError'
    this.kind = kind
  }
}

const publicErrorMessages: Record<Exclude<DirectMediaPlayerErrorKind, 'invalid-source'>, string> = {
  load: '直接媒体加载失败',
  playback: '直接媒体播放失败',
  seek: '直接媒体跳转失败',
  read: '直接媒体时间读取失败',
}

/**
 * 使用 Video.js 10 HTML 播放器承载可直接播放媒体。
 * Video.js 只负责底层媒体，不启用其默认控制条；统一控制层仍属于工作区。
 */
export class VideoJsDirectMediaPlayer implements PlayerBoundary {
  readonly name = 'Video.js 直接媒体播放器'
  readonly capabilities = { volume: true, muted: true, playbackRate: true, fullscreen: true } as const
  private readonly document?: Pick<Document, 'createElement'>
  private readonly factory: VideoJsFactory
  private readonly mediaElement: HTMLVideoElement
  private readonly allowOpaqueSource: boolean
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly timeUpdateHandlers = new WeakMap<VideoJsPlayerLike, () => void>()
  private readonly stateHandlers = new WeakMap<VideoJsPlayerLike, Map<string, () => void>>()
  private readonly stateListeners = new Set<(state: PlayerPlaybackState) => void>()
  private readonly errorListeners = new Set<(error: Error) => void>()
  private player: VideoJsPlayerLike | null = null
  private mountedElement: HTMLElement | null = null
  private loaded = false

  constructor(options: VideoJsDirectMediaPlayerOptions = {}) {
    this.document = options.document ?? (typeof document === 'undefined' ? undefined : document)
    if (!this.document) throw new Error('直接媒体播放器需要文档环境')
    this.mediaElement = this.document.createElement('video') as HTMLVideoElement
    this.mediaElement.setAttribute('playsinline', '')
    this.allowOpaqueSource = options.allowOpaqueSource === true
    this.factory = options.videojs ?? createVideoJsFactory(this.document)
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    this.emitState('loading')
    if (sessionContext) throw new DirectMediaPlayerError('load', '直接媒体播放器不处理平台会话视频')
    const source = this.validateSource(video.url)
    await this.releasePlayer()
    let player: VideoJsPlayerLike | undefined
    try {
      const createdPlayer = this.factory(this.mediaElement, {
        controls: false,
        autoplay: false,
        preload: 'auto',
      })
      player = createdPlayer
      const handleTimeUpdate = () => this.handleTimeUpdate(createdPlayer)
      this.timeUpdateHandlers.set(createdPlayer, handleTimeUpdate)
      createdPlayer.on('timeupdate', handleTimeUpdate)
      const handlers = new Map<string, () => void>([
        ['waiting', () => this.emitIfActive(createdPlayer, 'buffering')],
        ['playing', () => this.emitIfActive(createdPlayer, 'playing')],
        ['pause', () => this.emitIfActive(createdPlayer, 'paused')],
        ['seeking', () => this.emitIfActive(createdPlayer, 'seeking')],
        ['seeked', () => this.emitIfActive(createdPlayer, 'paused')],
        ['ended', () => this.emitIfActive(createdPlayer, 'ended')],
        ['error', () => this.reportError(createdPlayer)],
      ])
      this.stateHandlers.set(createdPlayer, handlers)
      handlers.forEach((handler, type) => createdPlayer.on(type, handler))
      createdPlayer.src(source)
      const metadataReady = this.waitForMetadata(createdPlayer)
      createdPlayer.load()
      await metadataReady
    } catch {
      await this.releasePlayer(player)
      throw new DirectMediaPlayerError('load', publicErrorMessages.load)
    }
    this.player = player
    this.loaded = true
    this.emitState('ready')
  }

  async play(): Promise<void> {
    const player = this.requirePlayer()
    try {
      await player.play()
      this.emitIfActive(player, 'playing')
    } catch {
      throw new DirectMediaPlayerError('playback', publicErrorMessages.playback)
    }
  }

  async pause(): Promise<void> {
    const player = this.requirePlayer()
    try {
      player.pause()
      this.emitIfActive(player, 'paused')
    } catch {
      throw new DirectMediaPlayerError('playback', publicErrorMessages.playback)
    }
  }

  async seek(seconds: number): Promise<void> {
    const player = this.requirePlayer()
    if (!Number.isFinite(seconds)) throw new DirectMediaPlayerError('seek', '播放跳转时间无效')
    try {
      this.emitIfActive(player, 'seeking')
      player.currentTime(Math.max(0, seconds))
    } catch {
      throw new DirectMediaPlayerError('seek', publicErrorMessages.seek)
    }
  }

  async currentTime(): Promise<number> {
    return this.readTime('currentTime')
  }

  async duration(): Promise<number> {
    if (!this.player || !this.loaded) return 0
    try {
      const value = this.player.duration()
      return Number.isFinite(value) && value >= 0 ? value : 0
    } catch {
      return 0
    }
  }

  async setVolume(volume: number): Promise<void> {
    const player = this.requirePlayer()
    if (!Number.isFinite(volume)) throw new DirectMediaPlayerError('playback', '音量无效')
    this.requireControl(player.volume)
    player.volume!(Math.min(1, Math.max(0, volume)))
  }

  async volume(): Promise<number> {
    const player = this.requirePlayer()
    this.requireControl(player.volume)
    const value = player.volume!()
    if (!Number.isFinite(value)) throw new DirectMediaPlayerError('read', publicErrorMessages.read)
    return Math.min(1, Math.max(0, value))
  }

  async setMuted(muted: boolean): Promise<void> {
    const player = this.requirePlayer()
    this.requireControl(player.muted)
    player.muted!(Boolean(muted))
  }

  async muted(): Promise<boolean> {
    const player = this.requirePlayer()
    this.requireControl(player.muted)
    return Boolean(player.muted!())
  }

  async setPlaybackRate(rate: number): Promise<void> {
    const player = this.requirePlayer()
    if (!Number.isFinite(rate) || rate <= 0) throw new DirectMediaPlayerError('playback', '播放速度无效')
    this.requireControl(player.playbackRate)
    player.playbackRate!(rate)
  }

  async playbackRate(): Promise<number> {
    const player = this.requirePlayer()
    this.requireControl(player.playbackRate)
    const value = player.playbackRate!()
    if (!Number.isFinite(value) || value <= 0) throw new DirectMediaPlayerError('read', publicErrorMessages.read)
    return value
  }

  async enterFullscreen(): Promise<void> {
    const element = this.player?.element ?? this.mediaElement
    if (!this.loaded || typeof element.requestFullscreen !== 'function') throw new DirectMediaPlayerError('playback', '当前环境不支持全屏')
    await element.requestFullscreen()
  }

  async exitFullscreen(): Promise<void> {
    if (typeof document.exitFullscreen !== 'function') throw new DirectMediaPlayerError('playback', '当前环境不支持退出全屏')
    if (document.fullscreenElement) await document.exitFullscreen()
  }

  onStateChange(listener: (state: PlayerPlaybackState) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener)
    return () => this.errorListeners.delete(listener)
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    return () => this.timeUpdateListeners.delete(listener)
  }

  mount(container: HTMLElement): () => void {
    const player = this.requirePlayer()
    const element = player.element ?? this.mediaElement
    if (this.mountedElement && this.mountedElement !== container && element.parentElement === this.mountedElement) {
      this.mountedElement.removeChild(element)
    }
    container.appendChild(element)
    this.mountedElement = container
    let active = true
    return () => {
      if (!active) return
      active = false
      if (element.parentElement === container) container.removeChild(element)
      if (this.mountedElement === container) this.mountedElement = null
      void this.close()
    }
  }

  async close(): Promise<void> {
    await this.releasePlayer()
  }

  private async waitForMetadata(player: VideoJsPlayerLike): Promise<void> {
    try {
      if (Number.isFinite(player.duration()) && player.duration() > 0) return
    } catch {
      // Wait for the media event before classifying the duration as unavailable.
    }
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        globalThis.clearTimeout(timeout)
        player.off('loadedmetadata', finish)
        player.off('durationchange', finish)
        player.off('error', finish)
        resolve()
      }
      const timeout = globalThis.setTimeout(finish, 1000)
      player.on('loadedmetadata', finish)
      player.on('durationchange', finish)
      player.on('error', finish)
    })
  }

  private async releasePlayer(player = this.player): Promise<void> {
    if (!player) return
    if (this.player === player) {
      this.player = null
      this.loaded = false
    }
    const element = player.element ?? this.mediaElement
    if (element.parentElement) element.parentElement.removeChild(element)
    try {
      const handleTimeUpdate = this.timeUpdateHandlers.get(player)
      if (handleTimeUpdate) player.off('timeupdate', handleTimeUpdate)
      this.timeUpdateHandlers.delete(player)
      const handlers = this.stateHandlers.get(player)
      handlers?.forEach((handler, type) => player.off(type, handler))
      this.stateHandlers.delete(player)
      player.pause()
      player.src('')
      player.load()
      player.dispose()
    } catch {
      // 释放路径必须幂等；底层已经销毁时不再向工作区报告内部错误。
    }
    if (this.mountedElement && element.parentElement !== this.mountedElement) this.mountedElement = null
  }

  private requirePlayer(): VideoJsPlayerLike {
    if (!this.player || !this.loaded) throw new DirectMediaPlayerError('load', '请先加载直接媒体')
    return this.player
  }

  private requireControl<T>(control: T | undefined): asserts control is NonNullable<T> {
    if (typeof control !== 'function') throw new DirectMediaPlayerError('playback', '当前媒体不支持该控制')
  }

  private async readTime(method: 'currentTime'): Promise<number> {
    if (!this.player || !this.loaded) return 0
    try {
      const value = this.player[method]()
      return Number.isFinite(value) && value >= 0 ? value : 0
    } catch {
      throw new DirectMediaPlayerError('read', publicErrorMessages.read)
    }
  }

  private emitState(state: PlayerPlaybackState): void {
    this.stateListeners.forEach((listener) => listener(state))
  }

  private emitIfActive(player: VideoJsPlayerLike, state: PlayerPlaybackState): void {
    if (this.player === player && this.loaded) this.emitState(state)
  }

  private reportError(player: VideoJsPlayerLike): void {
    if (this.player !== player || !this.loaded) return
    this.emitState('error')
    this.errorListeners.forEach((listener) => listener(new DirectMediaPlayerError('playback', publicErrorMessages.playback)))
  }

  private handleTimeUpdate(player: VideoJsPlayerLike): void {
    if (this.player !== player || !this.loaded) return
    try {
      const seconds = player.currentTime()
      if (!Number.isFinite(seconds) || seconds < 0) return
      this.timeUpdateListeners.forEach((listener) => listener(seconds))
    } catch {
      // 事件回调不能把 Video.js 内部异常泄漏到应用事件循环。
    }
  }

  private validateSource(source: string): string {
    try {
      const parsed = new URL(source)
      if (parsed.protocol === 'easy-note-media:') {
        if (!this.allowOpaqueSource || !/^easy-note-media:\/\/[A-Za-z0-9_-]+$/.test(source)) throw new Error('invalid opaque source')
        return source
      }
      if (!['http:', 'https:', 'file:', 'blob:'].includes(parsed.protocol)) throw new Error('unsupported protocol')
      return source
    } catch {
      throw new DirectMediaPlayerError('invalid-source', '直接媒体地址无效')
    }
  }
}

function createVideoJsFactory(documentRef: Pick<Document, 'createElement'>): VideoJsFactory {
  return (mediaElement) => {
    const playerElement = documentRef.createElement('video-player') as HTMLElement
    mediaElement.controls = false
    mediaElement.autoplay = false
    mediaElement.preload = 'auto'
    if (mediaElement.parentElement !== playerElement) playerElement.appendChild(mediaElement)
    return {
      element: playerElement,
      src: (source) => { mediaElement.src = source },
      load: () => { mediaElement.load() },
      play: () => mediaElement.play(),
      pause: () => { mediaElement.pause() },
      currentTime: (value) => value === undefined ? mediaElement.currentTime : (mediaElement.currentTime = value),
      duration: () => mediaElement.duration,
      volume: (value) => value === undefined ? mediaElement.volume : (mediaElement.volume = value),
      muted: (value) => value === undefined ? mediaElement.muted : (mediaElement.muted = value),
      playbackRate: (value) => value === undefined ? mediaElement.playbackRate : (mediaElement.playbackRate = value),
      on: (type, listener) => { mediaElement.addEventListener(type, listener) },
      off: (type, listener) => { mediaElement.removeEventListener(type, listener) },
      dispose: () => {
        mediaElement.pause()
        mediaElement.removeAttribute('src')
        mediaElement.load()
        playerElement.remove()
      },
    }
  }
}
