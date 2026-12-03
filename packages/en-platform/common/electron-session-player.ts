import type { PlatformSessionContext, PlayerBoundary, PlayerPlaybackState, SupportedPlatform, VideoReference } from '@en-app/ports'

interface SessionWebviewLike extends HTMLElement {
  src: string
  partition?: string
  stop?(): void
  loadURL?(url: string): Promise<void> | void
  executeJavaScript?(code: string): Promise<unknown>
}

const platformPartitions: Record<SupportedPlatform, string> = {
  Bilibili: 'persist:easy-note-platform-bilibili',
  YouTube: 'persist:easy-note-platform-youtube',
}

type SessionTimerHandle = ReturnType<typeof setInterval>

interface SessionTimer {
  setInterval(callback: () => void, delay: number): SessionTimerHandle
  clearInterval(handle: SessionTimerHandle): void
}

export interface ElectronSessionPlayerOptions {
  readonly document?: Pick<Document, 'createElement'>
  readonly timer?: SessionTimer
  readonly sessionExpired?: (listener: (platform: SupportedPlatform) => void) => () => void
}

/**
 * 受控播放器的 Electron 会话边界。
 * WebView 与平台浏览窗口使用同一个 persist partition，避免把绑定会话降级为公共请求。
 */
export class ElectronSessionPlayer implements PlayerBoundary {
  readonly name = 'Electron 平台会话播放器'
  /** 会话页面仅通过页面公开 video API 控制媒体；WebView 全屏不作为可用能力。 */
  readonly capabilities = { volume: true, muted: true, playbackRate: true, fullscreen: false } as const
  private readonly document?: Pick<Document, 'createElement'>
  private readonly timer: SessionTimer
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly stateListeners = new Set<(state: PlayerPlaybackState) => void>()
  private readonly authenticationExpiredListeners = new Set<(platform: SupportedPlatform) => void>()
  private readonly removeSessionExpiredListener: (() => void) | null
  private webview: SessionWebviewLike | null = null
  private video: VideoReference | null = null
  private sessionContext: PlatformSessionContext | null = null
  private pollingHandle: SessionTimerHandle | null = null
  private domReady = false
  private suspendedForBrowse = false
  private playbackIntent: 'playing' | 'paused' = 'paused'

  private static readonly pollingIntervalMs = 250

  constructor(options: ElectronSessionPlayerOptions = {}) {
    this.document = options.document ?? (typeof document === 'undefined' ? undefined : document)
    this.timer = options.timer ?? {
      setInterval: (callback, delay) => globalThis.setInterval(callback, delay),
      clearInterval: (handle) => globalThis.clearInterval(handle),
    }
    const sessionExpired = options.sessionExpired ?? (typeof window !== 'undefined' ? window.easyNote?.platformSession?.onExpired : undefined)
    this.removeSessionExpiredListener = sessionExpired?.((platform) => {
      if (this.sessionContext?.platform === platform) this.authenticationExpiredListeners.forEach((listener) => listener(platform))
    }) ?? null
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    this.suspendedForBrowse = false
    this.emitState('loading')
    if (!sessionContext) throw new Error('绑定平台视频需要 Electron 会话播放器，未提供平台会话上下文')
    if (sessionContext.platform !== video.platform) throw new Error('播放器平台会话与当前视频不匹配')
    if (sessionContext.partition !== platformPartitions[sessionContext.platform]) throw new Error('会话分区无效')
    this.stopPolling()
    this.releaseWebview()
    // A new view also allows switching partitions without mutating an attached guest.
    this.video = video
    this.sessionContext = sessionContext
    this.ensureWebview()
    this.configureWebview()
    this.emitState('ready')
  }

  async play(): Promise<void> {
    if (this.suspendedForBrowse) return
    this.playbackIntent = 'playing'
    await this.evaluate("document.querySelector('video')?.play()")
    this.emitState('playing')
  }

  async pause(): Promise<void> {
    this.playbackIntent = 'paused'
    await this.evaluate("document.querySelector('video')?.pause()")
    this.emitState('paused')
  }

  async seek(seconds: number): Promise<void> {
    this.emitState('seeking')
    const target = Math.max(0, seconds)
    const resume = this.playbackIntent === 'playing'
    await this.evaluate(`(() => { const video = document.querySelector('video'); if (!video) return; video.currentTime = ${JSON.stringify(target)}; if (${resume}) { const pending = video.play(); if (pending && typeof pending.catch === 'function') pending.catch(() => undefined) } })()`)
    this.emitState(this.playbackIntent)
  }

  async currentTime(): Promise<number> {
    if (!this.canEvaluate()) return 0
    const value = await this.evaluate("document.querySelector('video')?.currentTime || 0")
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  }

  async duration(): Promise<number> {
    const metadataDuration = this.video?.duration ?? 0
    if (!this.canEvaluate()) return metadataDuration
    const value = await this.evaluate("document.querySelector('video')?.duration || 0")
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : metadataDuration
  }

  async setVolume(volume: number): Promise<void> {
    if (!Number.isFinite(volume)) throw new Error('音量无效')
    await this.evaluate(`(() => { const video = document.querySelector('video'); if (video) video.volume = ${JSON.stringify(Math.min(1, Math.max(0, volume)))} })()`)
  }

  async volume(): Promise<number> {
    const value = await this.evaluate("document.querySelector('video')?.volume ?? 1")
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1
  }

  async setMuted(muted: boolean): Promise<void> {
    await this.evaluate(`(() => { const video = document.querySelector('video'); if (video) video.muted = ${Boolean(muted)} })()`)
  }

  async muted(): Promise<boolean> {
    const value = await this.evaluate("document.querySelector('video')?.muted ?? false")
    return Boolean(value)
  }

  async setPlaybackRate(rate: number): Promise<void> {
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('播放速度无效')
    await this.evaluate(`(() => { const video = document.querySelector('video'); if (video) video.playbackRate = ${JSON.stringify(rate)} })()`)
  }

  async playbackRate(): Promise<number> {
    const value = await this.evaluate("document.querySelector('video')?.playbackRate ?? 1")
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1
  }

  onStateChange(listener: (state: PlayerPlaybackState) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    this.startPolling()
    return () => {
      this.timeUpdateListeners.delete(listener)
      if (this.timeUpdateListeners.size === 0) this.stopPolling()
    }
  }

  onAuthenticationExpired(listener: (platform: SupportedPlatform) => void): () => void {
    this.authenticationExpiredListeners.add(listener)
    return () => this.authenticationExpiredListeners.delete(listener)
  }

  async close(): Promise<void> {
    this.stopPolling()
    this.releaseWebview()
    this.video = null
    this.sessionContext = null
    this.suspendedForBrowse = false
  }

  async suspendForBrowse(): Promise<void> {
    this.playbackIntent = 'paused'
    this.suspendedForBrowse = true
    this.stopPolling()
    this.domReady = false
    // 播放器在浏览和卡片页里被 hidden 藏起来，Chromium 会冻住这个访客。
    // 此时再 stop、执行脚本或 loadURL('about:blank')，调用会卡大约 20 秒，
    // 同一次点击里打开 YouTube 的导航也要等它返回。观看页留在原地，不再跟它通信。
  }

  mount(container: HTMLElement): () => void {
    if (!this.document) throw new Error('绑定平台视频需要 Electron WebView 环境')
    this.ensureWebview()
    const element = this.webview
    if (!element) throw new Error('绑定平台视频需要 Electron WebView 环境')
    container.appendChild(element)
    return () => {
      if (element.parentElement === container) container.removeChild(element)
      if (this.webview === element) void this.close()
    }
  }

  private emitState(state: PlayerPlaybackState): void {
    this.stateListeners.forEach((listener) => listener(state))
  }

  private ensureWebview(): void {
    if (this.webview || !this.document) return
    const element = this.document.createElement('webview') as unknown as SessionWebviewLike
    this.webview = element
    element.addEventListener('dom-ready', () => {
      if (this.webview !== element || !element.isConnected || this.suspendedForBrowse) return
      this.domReady = true
      this.startPolling()
    })
    const markNotReady = () => {
      if (this.webview !== element) return
      this.domReady = false
      this.stopPolling()
    }
    element.addEventListener('did-start-loading', markNotReady)
    element.addEventListener('did-fail-load', markNotReady)
    element.addEventListener('destroyed', markNotReady)
  }

  private canEvaluate(): boolean {
    return this.domReady && Boolean(this.webview?.isConnected)
  }

  private configureWebview(): void {
    if (!this.webview || !this.video || !this.sessionContext) return
    this.webview.partition = this.sessionContext.partition
    this.webview.setAttribute('partition', this.sessionContext.partition)
    this.webview.src = this.video.url
  }

  private startPolling(): void {
    if (this.suspendedForBrowse || !this.canEvaluate() || !this.timeUpdateListeners.size || this.pollingHandle !== null) return
    this.pollingHandle = this.timer.setInterval(() => { void this.pollTime() }, ElectronSessionPlayer.pollingIntervalMs)
  }

  private stopPolling(): void {
    if (this.pollingHandle === null) return
    this.timer.clearInterval(this.pollingHandle)
    this.pollingHandle = null
  }

  private releaseWebview(): void {
    const element = this.webview
    if (!element) {
      this.domReady = false
      return
    }
    this.domReady = false
    this.stopPolling()
    if (element.parentElement) element.parentElement.removeChild(element)
    this.webview = null
  }

  private async pollTime(): Promise<void> {
    if (!this.timeUpdateListeners.size || !this.canEvaluate()) return
    const element = this.webview
    try {
      const value = await this.currentTime()
      if (this.webview === element && this.canEvaluate() && Number.isFinite(value) && value >= 0) this.timeUpdateListeners.forEach((listener) => listener(value))
    } catch {
      // WebView 在页面导航期间可能暂时无法执行脚本；下一轮继续读取实际时间。
    }
  }

  private async evaluate(code: string): Promise<unknown> {
    if (!this.canEvaluate()) throw new Error('播放器尚未就绪，请等待视频页面加载完成后重试')
    if (!this.webview?.executeJavaScript) throw new Error('绑定平台视频需要 Electron WebView 环境')
    return this.webview.executeJavaScript(code)
  }
}
