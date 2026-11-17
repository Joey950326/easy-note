import type { PlatformSessionContext, PlayerBoundary, VideoReference } from '@en-app/ports'
import { VideoJsDirectMediaPlayer, type VideoJsDirectMediaPlayerOptions } from '../common/videojs-direct-player'

export interface BilibiliDirectMediaOpenResult {
  readonly handle: string
  readonly source: string
  readonly sourceKind: 'muxed'
}

export interface BilibiliDirectMediaBridge {
  open(video: VideoReference, sessionContext: PlatformSessionContext): Promise<BilibiliDirectMediaOpenResult>
  close(handle: string): Promise<void>
}

export interface BilibiliDirectMediaPlayerOptions extends Pick<VideoJsDirectMediaPlayerOptions, 'document' | 'videojs'> {
  readonly bridge: BilibiliDirectMediaBridge
}

export const BILIBILI_MEDIA_PARTITION = 'persist:easy-note-platform-bilibili'

type BilibiliMediaErrorKind =
  | 'login-required'
  | 'permission-denied'
  | 'network'
  | 'unavailable'
  | 'expired-url'
  | 'unsupported-media'
  | 'drm-unavailable'

const bridgeErrorMessages: Record<BilibiliMediaErrorKind, string> = {
  'login-required': 'Bilibili 播放需要登录或当前会话已过期',
  'permission-denied': '当前 Bilibili 视频无权播放',
  network: 'Bilibili 播放网络请求失败',
  unavailable: 'Bilibili 当前视频没有可用媒体',
  'expired-url': 'Bilibili 媒体地址已失效，请重新加载视频',
  'unsupported-media': 'Bilibili 当前仅支持可直接播放的媒体',
  'drm-unavailable': 'Bilibili 媒体受 DRM 保护，当前播放器不可用',
}

/** 通过主进程 opaque 媒体桥把可直接播放的 Bilibili 公共视频接入 Video.js。 */
export class BilibiliDirectMediaPlayer implements PlayerBoundary {
  readonly name = 'Bilibili Video.js 直接媒体播放器'
  readonly capabilities = { volume: true, muted: true, playbackRate: true, fullscreen: true } as const
  private readonly bridge: BilibiliDirectMediaBridge
  private readonly direct: VideoJsDirectMediaPlayer
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private generation = 0
  private handle: string | null = null

  constructor(options: BilibiliDirectMediaPlayerOptions) {
    this.bridge = options.bridge
    this.direct = new VideoJsDirectMediaPlayer({ ...options, allowOpaqueSource: true })
    this.direct.onTimeUpdate((seconds) => {
      this.timeUpdateListeners.forEach((listener) => listener(seconds))
    })
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    if (video.platform !== 'Bilibili') throw new Error('播放器平台不匹配')
    if (sessionContext) throw new Error('绑定 Bilibili 视频不能使用直接媒体播放器，请使用平台会话播放器')
    if (!video.platformVideoId || !video.platformContentId) throw new Error('Bilibili 视频信息不完整，无法播放')

    const generation = ++this.generation
    let opened: BilibiliDirectMediaOpenResult
    try {
      opened = await this.bridge.open(video, {
        platform: 'Bilibili',
        partition: BILIBILI_MEDIA_PARTITION,
      })
    } catch (cause) {
      throw this.publicBridgeError(cause)
    }
    if (generation !== this.generation) {
      await this.closeOpenedHandle(opened)
      return
    }
    if (opened.sourceKind !== 'muxed' || !opened.handle || !/^easy-note-media:\/\/[A-Za-z0-9_-]+$/.test(opened.source)) {
      await this.closeOpenedHandle(opened)
      throw new Error('Bilibili 媒体桥返回了无效的 opaque 媒体地址')
    }

    try {
      await this.direct.load({ ...video, url: opened.source })
    } catch {
      await this.closeOpenedHandle(opened)
      throw new Error('Bilibili 直接媒体加载失败')
    }
    if (generation !== this.generation) {
      await this.direct.close()
      await this.closeOpenedHandle(opened)
      return
    }

    const previousHandle = this.handle
    this.handle = opened.handle
    if (previousHandle) await this.bridge.close(previousHandle).catch(() => undefined)
  }

  async play(): Promise<void> {
    this.requireHandle()
    try {
      await this.direct.play()
    } catch {
      throw new Error('Bilibili 直接媒体播放失败')
    }
  }

  async pause(): Promise<void> {
    this.requireHandle()
    try {
      await this.direct.pause()
    } catch {
      throw new Error('Bilibili 直接媒体播放失败')
    }
  }

  async seek(seconds: number): Promise<void> {
    this.requireHandle()
    try {
      await this.direct.seek(seconds)
    } catch {
      throw new Error('Bilibili 直接媒体跳转失败')
    }
  }

  async currentTime(): Promise<number> {
    if (!this.handle) return 0
    try {
      return await this.direct.currentTime()
    } catch {
      throw new Error('Bilibili 直接媒体时间读取失败')
    }
  }

  async duration(): Promise<number> {
    if (!this.handle) return 0
    return this.direct.duration()
  }

  async setVolume(volume: number): Promise<void> {
    this.requireHandle()
    return this.direct.setVolume(volume)
  }

  async volume(): Promise<number> {
    return this.handle ? this.direct.volume() : 0
  }

  async setMuted(muted: boolean): Promise<void> {
    this.requireHandle()
    return this.direct.setMuted(muted)
  }

  async muted(): Promise<boolean> {
    return this.handle ? this.direct.muted() : false
  }

  async setPlaybackRate(rate: number): Promise<void> {
    this.requireHandle()
    return this.direct.setPlaybackRate(rate)
  }

  async playbackRate(): Promise<number> {
    return this.handle ? this.direct.playbackRate() : 1
  }

  async enterFullscreen(): Promise<void> {
    this.requireHandle()
    return this.direct.enterFullscreen()
  }

  async exitFullscreen(): Promise<void> {
    return this.direct.exitFullscreen()
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    return () => this.timeUpdateListeners.delete(listener)
  }

  mount(container: HTMLElement): () => void {
    this.requireHandle()
    const unmount = this.direct.mount(container)
    let active = true
    return () => {
      if (!active) return
      active = false
      unmount()
      void this.close()
    }
  }

  async close(): Promise<void> {
    ++this.generation
    const handle = this.handle
    this.handle = null
    await this.direct.close()
    if (handle) await this.bridge.close(handle).catch(() => undefined)
  }

  private requireHandle(): void {
    if (!this.handle) throw new Error('请先加载 Bilibili 直接媒体')
  }

  private async closeOpenedHandle(opened: BilibiliDirectMediaOpenResult): Promise<void> {
    if (opened && typeof opened.handle === 'string' && opened.handle) await this.bridge.close(opened.handle).catch(() => undefined)
  }

  private publicBridgeError(cause: unknown): Error {
    const kind = cause && typeof cause === 'object' && 'kind' in cause && typeof cause.kind === 'string'
      ? cause.kind as BilibiliMediaErrorKind
      : 'network'
    return new Error(bridgeErrorMessages[kind] ?? bridgeErrorMessages.network)
  }
}
