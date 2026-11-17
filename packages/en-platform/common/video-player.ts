import type { PlatformSessionContext, PlayerBoundary, PlayerPlaybackState, VideoReference } from '@en-app/ports'
import { BilibiliPublicPlayer } from '../bilibili/bilibili-player'
import { YouTubePublicPlayer } from '../youtube/youtube-player'
import { ElectronSessionPlayer } from './electron-session-player'

/** 根据当前视频选择平台播放器，同时保持工作区唯一的受控播放器边界。 */
export class PublicVideoPlayer implements PlayerBoundary {
  readonly name = 'Bilibili 与 YouTube 公共播放器'
  get capabilities() { return this.active?.capabilities }
  private generation = 0
  private active: PlayerBoundary | null = null
  private activeTimeUpdateCleanup: (() => void) | null = null
  private activeAuthenticationExpiredCleanup: (() => void) | null = null
  private activeErrorCleanup: (() => void) | null = null
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly stateListeners = new Set<(state: PlayerPlaybackState) => void>()
  private readonly authenticationExpiredListeners = new Set<(platform: 'Bilibili' | 'YouTube') => void>()
  private readonly errorListeners = new Set<(error: Error) => void>()
  private activeStateCleanup: (() => void) | null = null

  constructor(
    private readonly bilibili: PlayerBoundary = new BilibiliPublicPlayer(),
    private readonly youtube: PlayerBoundary = new YouTubePublicPlayer(),
    private readonly bilibiliSession: PlayerBoundary = new ElectronSessionPlayer(),
    private readonly youtubeSession: PlayerBoundary = new ElectronSessionPlayer(),
  ) {}

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    const generation = ++this.generation
    this.detachActiveListeners()
    this.emitState('loading')
    await this.active?.close?.()
    if (generation !== this.generation) return
    const isYouTube = video.platform.toLowerCase().includes('youtube')
    this.active = sessionContext
      ? (isYouTube ? this.youtubeSession : this.bilibiliSession)
      : (isYouTube ? this.youtube : this.bilibili)
    await this.active.load(video, sessionContext)
    if (generation !== this.generation) return
    this.emitState('ready')
    if (this.active.onStateChange && this.stateListeners.size > 0) {
      const activeGeneration = generation
      this.activeStateCleanup = this.active.onStateChange((state) => {
        if (activeGeneration !== this.generation) return
        this.emitState(state)
      })
    }
    if (this.active.onTimeUpdate && this.timeUpdateListeners.size > 0) {
      const activeGeneration = generation
      this.activeTimeUpdateCleanup = this.active.onTimeUpdate((seconds) => {
        if (activeGeneration !== this.generation) return
        this.timeUpdateListeners.forEach((listener) => listener(seconds))
      })
    }
    if (this.active.onAuthenticationExpired && this.authenticationExpiredListeners.size > 0) {
      const activeGeneration = generation
      this.activeAuthenticationExpiredCleanup = this.active.onAuthenticationExpired((platform) => {
        if (activeGeneration !== this.generation) return
        this.authenticationExpiredListeners.forEach((listener) => listener(platform))
      })
    }
    if (this.active.onError && this.errorListeners.size > 0) {
      const activeGeneration = generation
      this.activeErrorCleanup = this.active.onError((error) => {
        if (activeGeneration !== this.generation) return
        this.errorListeners.forEach((listener) => listener(error))
      })
    }
  }

  async play(): Promise<void> {
    return this.requireActive().play()
  }

  async pause(): Promise<void> {
    return this.requireActive().pause()
  }

  async close(): Promise<void> {
    ++this.generation
    const active = this.active
    this.active = null
    this.detachActiveListeners()
    this.emitState('idle')
    await active?.close?.()
  }

  async seek(seconds: number): Promise<void> {
    return this.requireActive().seek(seconds)
  }

  async currentTime(): Promise<number> {
    return this.active ? this.active.currentTime() : 0
  }

  async duration(): Promise<number> {
    return this.active ? this.active.duration() : 0
  }

  async setVolume(volume: number): Promise<void> { return this.requireActiveControl('setVolume', volume) }
  async volume(): Promise<number> { return this.active?.volume ? this.active.volume() : 1 }
  async setMuted(muted: boolean): Promise<void> { return this.requireActiveControl('setMuted', muted) }
  async muted(): Promise<boolean> { return this.active?.muted ? this.active.muted() : false }
  async setPlaybackRate(rate: number): Promise<void> { return this.requireActiveControl('setPlaybackRate', rate) }
  async playbackRate(): Promise<number> { return this.active?.playbackRate ? this.active.playbackRate() : 1 }
  async enterFullscreen(): Promise<void> { return this.requireActiveControl('enterFullscreen') }
  async exitFullscreen(): Promise<void> { return this.requireActiveControl('exitFullscreen') }

  onAuthenticationExpired(listener: (platform: 'Bilibili' | 'YouTube') => void): () => void {
    this.authenticationExpiredListeners.add(listener)
    if (this.active?.onAuthenticationExpired && !this.activeAuthenticationExpiredCleanup) {
      const activeGeneration = this.generation
      this.activeAuthenticationExpiredCleanup = this.active.onAuthenticationExpired((platform) => {
        if (activeGeneration !== this.generation) return
        this.authenticationExpiredListeners.forEach((registered) => registered(platform))
      })
    }
    return () => {
      this.authenticationExpiredListeners.delete(listener)
      if (this.authenticationExpiredListeners.size === 0) {
        this.activeAuthenticationExpiredCleanup?.()
        this.activeAuthenticationExpiredCleanup = null
      }
    }
  }

  onStateChange(listener: (state: PlayerPlaybackState) => void): () => void {
    this.stateListeners.add(listener)
    if (this.active?.onStateChange && !this.activeStateCleanup) {
      const activeGeneration = this.generation
      this.activeStateCleanup = this.active.onStateChange((state) => {
        if (activeGeneration !== this.generation) return
        this.emitState(state)
      })
    }
    return () => {
      this.stateListeners.delete(listener)
      if (this.stateListeners.size === 0) {
        this.activeStateCleanup?.()
        this.activeStateCleanup = null
      }
    }
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    if (this.active?.onTimeUpdate && !this.activeTimeUpdateCleanup) {
      const activeGeneration = this.generation
      this.activeTimeUpdateCleanup = this.active.onTimeUpdate((seconds) => {
        if (activeGeneration !== this.generation) return
        this.timeUpdateListeners.forEach((registered) => registered(seconds))
      })
    }
    return () => {
      this.timeUpdateListeners.delete(listener)
      if (this.timeUpdateListeners.size === 0) {
        this.activeTimeUpdateCleanup?.()
        this.activeTimeUpdateCleanup = null
      }
    }
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener)
    if (this.active?.onError && !this.activeErrorCleanup) {
      const activeGeneration = this.generation
      this.activeErrorCleanup = this.active.onError((error) => {
        if (activeGeneration !== this.generation) return
        this.errorListeners.forEach((registered) => registered(error))
      })
    }
    return () => {
      this.errorListeners.delete(listener)
      if (this.errorListeners.size === 0) {
        this.activeErrorCleanup?.()
        this.activeErrorCleanup = null
      }
    }
  }

  mount(container: HTMLElement): () => void {
    if (!this.active?.mount) return () => undefined
    return this.active.mount(container)
  }

  private emitState(state: PlayerPlaybackState): void {
    this.stateListeners.forEach((listener) => listener(state))
  }

  private detachActiveListeners(): void {
    this.activeTimeUpdateCleanup?.()
    this.activeTimeUpdateCleanup = null
    this.activeAuthenticationExpiredCleanup?.()
    this.activeAuthenticationExpiredCleanup = null
    this.activeErrorCleanup?.()
    this.activeErrorCleanup = null
    this.activeStateCleanup?.()
    this.activeStateCleanup = null
  }

  private requireActive(): PlayerBoundary {
    if (!this.active) throw new Error('请先加载视频')
    return this.active
  }

  private async requireActiveControl(method: 'setVolume' | 'setMuted' | 'setPlaybackRate' | 'enterFullscreen' | 'exitFullscreen', value?: number | boolean): Promise<void> {
    const active = this.requireActive()
    const operation = active[method]
    if (typeof operation !== 'function') throw new Error('当前播放器不支持该控制')
    if (value === undefined) await (operation as () => Promise<void>).call(active)
    else await (operation as (value: number | boolean) => Promise<void>).call(active, value)
  }
}
