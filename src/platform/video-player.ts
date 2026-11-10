import type { PlatformSessionContext, PlayerBoundary, VideoReference } from '../application/ports'
import { BilibiliPublicPlayer } from './bilibili-player'
import { YouTubePublicPlayer } from './youtube-player'
import { ElectronSessionPlayer } from './electron-session-player'

/** 根据当前视频选择平台播放器，同时保持工作区唯一的受控播放器边界。 */
export class PublicVideoPlayer implements PlayerBoundary {
  readonly name = 'Bilibili 与 YouTube 公共播放器'
  private active: PlayerBoundary | null = null
  private activeTimeUpdateCleanup: (() => void) | null = null
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()

  constructor(
    private readonly bilibili: PlayerBoundary = new BilibiliPublicPlayer(),
    private readonly youtube: PlayerBoundary = new YouTubePublicPlayer(),
    private readonly bilibiliSession: PlayerBoundary = new ElectronSessionPlayer(),
    private readonly youtubeSession: PlayerBoundary = new ElectronSessionPlayer(),
  ) {}

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    this.activeTimeUpdateCleanup?.()
    this.activeTimeUpdateCleanup = null
    const isYouTube = video.platform.toLowerCase().includes('youtube')
    this.active = sessionContext
      ? (isYouTube ? this.youtubeSession : this.bilibiliSession)
      : (isYouTube ? this.youtube : this.bilibili)
    await this.active.load(video, sessionContext)
    if (this.active.onTimeUpdate && this.timeUpdateListeners.size > 0) {
      this.activeTimeUpdateCleanup = this.active.onTimeUpdate((seconds) => {
        this.timeUpdateListeners.forEach((listener) => listener(seconds))
      })
    }
  }

  async play(): Promise<void> {
    return this.requireActive().play()
  }

  async pause(): Promise<void> {
    return this.requireActive().pause()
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

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    if (this.active?.onTimeUpdate && !this.activeTimeUpdateCleanup) {
      this.activeTimeUpdateCleanup = this.active.onTimeUpdate((seconds) => {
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

  mount(container: HTMLElement): () => void {
    if (!this.active?.mount) return () => undefined
    return this.active.mount(container)
  }

  private requireActive(): PlayerBoundary {
    if (!this.active) throw new Error('请先加载视频')
    return this.active
  }
}
