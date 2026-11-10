import type { PlatformSessionContext, PlayerBoundary, SupportedPlatform, VideoReference } from '../application/ports'

interface SessionWebviewLike extends HTMLElement {
  src: string
  partition?: string
  executeJavaScript?(code: string): Promise<unknown>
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
  private readonly document?: Pick<Document, 'createElement'>
  private readonly timer: SessionTimer
  private readonly timeUpdateListeners = new Set<(seconds: number) => void>()
  private readonly authenticationExpiredListeners = new Set<(platform: SupportedPlatform) => void>()
  private readonly removeSessionExpiredListener: (() => void) | null
  private webview: SessionWebviewLike | null = null
  private video: VideoReference | null = null
  private sessionContext: PlatformSessionContext | null = null
  private pollingHandle: SessionTimerHandle | null = null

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
    if (!sessionContext) throw new Error('绑定平台视频需要 Electron 会话播放器，未提供平台会话上下文')
    if (sessionContext.platform !== video.platform) throw new Error('播放器平台会话与当前视频不匹配')
    this.stopPolling()
    this.video = video
    this.sessionContext = sessionContext
    this.ensureWebview()
    this.configureWebview()
    this.startPolling()
  }

  async play(): Promise<void> {
    await this.evaluate("document.querySelector('video')?.play()")
  }

  async pause(): Promise<void> {
    await this.evaluate("document.querySelector('video')?.pause()")
  }

  async seek(seconds: number): Promise<void> {
    const target = Math.max(0, seconds)
    await this.evaluate(`(() => { const video = document.querySelector('video'); if (video) video.currentTime = ${JSON.stringify(target)} })()`)
  }

  async currentTime(): Promise<number> {
    const value = await this.evaluate("document.querySelector('video')?.currentTime || 0")
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  }

  async duration(): Promise<number> {
    const value = await this.evaluate("document.querySelector('video')?.duration || 0")
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  }

  onTimeUpdate(listener: (seconds: number) => void): () => void {
    this.timeUpdateListeners.add(listener)
    this.startPolling()
    return () => this.timeUpdateListeners.delete(listener)
  }

  onAuthenticationExpired(listener: (platform: SupportedPlatform) => void): () => void {
    this.authenticationExpiredListeners.add(listener)
    return () => this.authenticationExpiredListeners.delete(listener)
  }

  mount(container: HTMLElement): () => void {
    if (!this.document) throw new Error('绑定平台视频需要 Electron WebView 环境')
    this.ensureWebview()
    this.configureWebview()
    this.startPolling()
    const element = this.webview
    if (!element) throw new Error('绑定平台视频需要 Electron WebView 环境')
    container.appendChild(element)
    return () => {
      if (element.parentElement === container) container.removeChild(element)
      this.stopPolling()
    }
  }

  private ensureWebview(): void {
    if (!this.webview && this.document) this.webview = this.document.createElement('webview') as unknown as SessionWebviewLike
  }

  private configureWebview(): void {
    if (!this.webview || !this.video || !this.sessionContext) return
    this.webview.partition = this.sessionContext.partition
    this.webview.setAttribute('partition', this.sessionContext.partition)
    this.webview.src = this.video.url
  }

  private startPolling(): void {
    if (!this.webview || this.pollingHandle) return
    this.pollingHandle = this.timer.setInterval(() => { void this.pollTime() }, ElectronSessionPlayer.pollingIntervalMs)
  }

  private stopPolling(): void {
    if (!this.pollingHandle) return
    this.timer.clearInterval(this.pollingHandle)
    this.pollingHandle = null
  }

  private async pollTime(): Promise<void> {
    if (!this.timeUpdateListeners.size || !this.webview) return
    try {
      const value = await this.currentTime()
      if (Number.isFinite(value) && value >= 0) this.timeUpdateListeners.forEach((listener) => listener(value))
    } catch {
      // WebView 在页面导航期间可能暂时无法执行脚本；下一轮继续读取实际时间。
    }
  }

  private async evaluate(code: string): Promise<unknown> {
    if (!this.webview?.executeJavaScript) throw new Error('绑定平台视频需要 Electron WebView 环境')
    return this.webview.executeJavaScript(code)
  }
}
