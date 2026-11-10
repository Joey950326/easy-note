import type { PlayerBoundary, VideoReference } from '../application/ports'
import { BilibiliPublicPlayer } from './bilibili-player'
import { YouTubePublicPlayer } from './youtube-player'

/** 根据当前视频选择平台播放器，同时保持工作区唯一的受控播放器边界。 */
export class PublicVideoPlayer implements PlayerBoundary {
  readonly name = 'Bilibili 与 YouTube 公共播放器'
  private active: PlayerBoundary | null = null

  constructor(
    private readonly bilibili: PlayerBoundary = new BilibiliPublicPlayer(),
    private readonly youtube: PlayerBoundary = new YouTubePublicPlayer(),
  ) {}

  async load(video: VideoReference): Promise<void> {
    this.active = video.platform.toLowerCase().includes('youtube') ? this.youtube : this.bilibili
    await this.active.load(video)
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

  mount(container: HTMLElement): () => void {
    if (!this.active?.mount) return () => undefined
    return this.active.mount(container)
  }

  private requireActive(): PlayerBoundary {
    if (!this.active) throw new Error('请先加载视频')
    return this.active
  }
}
