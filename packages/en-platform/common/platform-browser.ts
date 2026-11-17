import type { PlatformBrowserBoundary, PlatformSession, SupportedPlatform, VideoReference } from '@en-app/ports'

export interface ElectronPlatformBrowserBridge {
  open(platform: SupportedPlatform): Promise<void>
  login(platform: SupportedPlatform): Promise<PlatformSession>
  selectVideo(platform: SupportedPlatform): Promise<VideoReference>
  getSession(platform: SupportedPlatform): Promise<PlatformSession | null>
  unbind(platform: SupportedPlatform): Promise<void>
}

/** 渲染层只调用主进程浏览会话边界；平台密码不会进入此接口。 */
export class ElectronPlatformBrowser implements PlatformBrowserBoundary {
  readonly platforms: readonly SupportedPlatform[] = ['Bilibili', 'YouTube']

  constructor(private readonly bridge: ElectronPlatformBrowserBridge) {}

  open(platform: SupportedPlatform) { return this.bridge.open(platform) }
  login(platform: SupportedPlatform) { return this.bridge.login(platform) }
  selectVideo(platform: SupportedPlatform) { return this.bridge.selectVideo(platform) }
  getSession(platform: SupportedPlatform) { return this.bridge.getSession(platform) }
  unbind(platform: SupportedPlatform) { return this.bridge.unbind(platform) }
}

const platformHomepages: Record<SupportedPlatform, string> = {
  Bilibili: 'https://www.bilibili.com/',
  YouTube: 'https://www.youtube.com/',
}

function electronPlatformBrowserFromPreload(): ElectronPlatformBrowser | undefined {
  const bridge = typeof window !== 'undefined' ? window.easyNote?.platformBrowser : undefined
  return bridge ? new ElectronPlatformBrowser(bridge) : undefined
}

/**
 * 桌面默认浏览边界：平台页面在独立浏览器窗口中登录和发现，选择结果由可替换适配器回传。
 * 生产集成可用 Electron BrowserWindow/安全存储适配器替换本边界，不读取平台密码。
 */
export class WindowPlatformBrowser implements PlatformBrowserBoundary {
  readonly platforms: readonly SupportedPlatform[] = ['Bilibili', 'YouTube']

  async open(platform: SupportedPlatform): Promise<void> {
    const electronBrowser = electronPlatformBrowserFromPreload()
    if (electronBrowser) return electronBrowser.open(platform)
    const opened = typeof window !== 'undefined' ? window.open(platformHomepages[platform], '_blank', 'noopener,noreferrer') : null
    if (!opened) throw new Error('平台页面无法打开，请允许应用打开新窗口')
  }

  async login(platform: SupportedPlatform): Promise<PlatformSession> {
    const electronBrowser = electronPlatformBrowserFromPreload()
    if (electronBrowser) return electronBrowser.login(platform)
    throw new Error('请在平台页面完成登录后，由安全会话适配器确认绑定')
  }

  async selectVideo(platform: SupportedPlatform): Promise<VideoReference> {
    const electronBrowser = electronPlatformBrowserFromPreload()
    if (electronBrowser) return electronBrowser.selectVideo(platform)
    throw new Error('请由平台浏览适配器回传已选择的视频')
  }

  async getSession(platform: SupportedPlatform): Promise<PlatformSession | null> {
    const electronBrowser = electronPlatformBrowserFromPreload()
    if (electronBrowser) return electronBrowser.getSession(platform)
    return null
  }

  async unbind(platform: SupportedPlatform): Promise<void> {
    const electronBrowser = electronPlatformBrowserFromPreload()
    if (electronBrowser) return electronBrowser.unbind(platform)
    return undefined
  }
}
