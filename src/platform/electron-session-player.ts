import type { PlatformSessionContext, PlayerBoundary, VideoReference } from '../application/ports'

interface SessionWebviewLike extends HTMLElement {
  src: string
  partition?: string
  executeJavaScript?(code: string): Promise<unknown>
}

export interface ElectronSessionPlayerOptions {
  readonly document?: Pick<Document, 'createElement'>
}

/**
 * 受控播放器的 Electron 会话边界。
 * WebView 与平台浏览窗口使用同一个 persist partition，避免把绑定会话降级为公共请求。
 */
export class ElectronSessionPlayer implements PlayerBoundary {
  readonly name = 'Electron 平台会话播放器'
  private readonly document?: Pick<Document, 'createElement'>
  private webview: SessionWebviewLike | null = null
  private video: VideoReference | null = null
  private sessionContext: PlatformSessionContext | null = null

  constructor(options: ElectronSessionPlayerOptions = {}) {
    this.document = options.document ?? (typeof document === 'undefined' ? undefined : document)
  }

  async load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void> {
    if (!sessionContext) throw new Error('绑定平台视频需要 Electron 会话播放器，未提供平台会话上下文')
    if (sessionContext.platform !== video.platform) throw new Error('播放器平台会话与当前视频不匹配')
    this.video = video
    this.sessionContext = sessionContext
    this.configureWebview()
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

  mount(container: HTMLElement): () => void {
    if (!this.document) throw new Error('绑定平台视频需要 Electron WebView 环境')
    if (!this.webview) this.webview = this.document.createElement('webview') as unknown as SessionWebviewLike
    this.configureWebview()
    const element = this.webview
    container.appendChild(element)
    return () => {
      if (element.parentElement === container) container.removeChild(element)
    }
  }

  private configureWebview(): void {
    if (!this.webview || !this.video || !this.sessionContext) return
    this.webview.partition = this.sessionContext.partition
    this.webview.setAttribute('partition', this.sessionContext.partition)
    this.webview.src = this.video.url
  }

  private async evaluate(code: string): Promise<unknown> {
    if (!this.webview?.executeJavaScript) throw new Error('绑定平台视频需要 Electron WebView 环境')
    return this.webview.executeJavaScript(code)
  }
}
