import { describe, expect, it, vi } from 'vitest'
import { ElectronSessionPlayer } from '@en-platform/common/electron-session-player'
import { BilibiliPublicPlayer } from '@en-platform/bilibili/bilibili-player'
import { YouTubePublicPlayer } from '@en-platform/youtube/youtube-player'

const video = {
  url: 'https://www.bilibili.com/video/BV1bound',
  title: '需要绑定会话的视频',
  platform: 'Bilibili',
}
const sessionContext = {
  platform: 'Bilibili' as const,
  partition: 'persist:easy-note-platform-bilibili',
}

describe('Electron 平台会话播放器边界', () => {
  it('将绑定平台的 partition 传递给受控 WebView，而不是创建公共媒体元素', async () => {
    const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.executeJavaScript = async () => 0
    const player = new ElectronSessionPlayer({ document: { createElement: () => webview as unknown as HTMLElement } })
    const container = document.createElement('div')

    await player.load(video, sessionContext)
    const unmount = player.mount(container)

    expect(webview.partition).toBe(sessionContext.partition)
    expect(webview.src).toBe(video.url)
    expect(webview.getAttribute('partition')).toBe(sessionContext.partition)
    expect(container.firstChild).toBe(webview)
    unmount()
    expect(container.firstChild).toBeNull()
  })

  it('绑定会话 WebView 通过定时读取实际 video.currentTime 持续通知工作区', async () => {
    const timerCallbacks = new Set<() => void>()
    let playbackTime = 0
    const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.executeJavaScript = async (code) => code.includes('currentTime') ? playbackTime : 0
    const player = new ElectronSessionPlayer({
      document: { createElement: () => webview as unknown as HTMLElement },
      timer: {
        setInterval: (callback: () => void) => {
          timerCallbacks.add(callback)
          return callback as unknown as ReturnType<typeof setInterval>
        },
        clearInterval: (handle: ReturnType<typeof setInterval>) => timerCallbacks.delete(handle as unknown as () => void),
      },
    })
    const updates: number[] = []
    player.onTimeUpdate?.((seconds) => updates.push(seconds))

    const container = document.createElement('div')
    document.body.appendChild(container)
    await player.load(video, sessionContext)
    const unmount = player.mount(container)
    expect(timerCallbacks.size).toBe(0)
    webview.dispatchEvent(new Event('dom-ready'))
    expect(timerCallbacks.size).toBe(1)
    playbackTime = 12
    timerCallbacks.forEach((callback) => callback())
    await new Promise((resolve) => setTimeout(resolve, 0))
    playbackTime = 13
    timerCallbacks.forEach((callback) => callback())
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(updates).toEqual([12, 13])
    webview.dispatchEvent(new Event('did-start-loading'))
    expect(timerCallbacks.size).toBe(0)
    await expect(player.currentTime()).resolves.toBe(0)
    webview.dispatchEvent(new Event('dom-ready'))
    expect(timerCallbacks.size).toBe(1)
    unmount()
    expect(timerCallbacks.size).toBe(0)
    container.remove()
  })

  it('受控播放器收到平台会话失效信号时通知工作区重新登录', async () => {
    let expiredListener: ((platform: 'Bilibili' | 'YouTube') => void) | undefined
    const webview = document.createElement('div') as unknown as HTMLElement & { src: string; partition?: string; executeJavaScript: (code: string) => Promise<unknown> }
    webview.executeJavaScript = async () => 0
    const player = new ElectronSessionPlayer({
      document: { createElement: () => webview as unknown as HTMLElement },
      sessionExpired: (listener) => {
        expiredListener = listener
        return () => { expiredListener = undefined }
      },
    })
    const expired: string[] = []
    player.onAuthenticationExpired?.((platform) => expired.push(platform))

    await player.load(video, sessionContext)
    expiredListener?.('Bilibili')

    expect(expired).toEqual(['Bilibili'])
  })

  it('挂载和 dom-ready 前可读取元数据而不会调用 WebView', async () => {
    const webview = document.createElement('div') as HTMLDivElement & { src: string; executeJavaScript: (code: string) => Promise<unknown> }
    const executed: string[] = []
    let ready = false
    webview.executeJavaScript = async (code) => {
      if (!webview.isConnected || !ready) throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted before this method can be called.')
      executed.push(code)
      return code.includes('duration') ? 120 : 25
    }
    const player = new ElectronSessionPlayer({ document: { createElement: () => webview } })
    await player.load({ ...video, duration: 120 }, sessionContext)
    await expect(player.duration()).resolves.toBe(120)
    await expect(player.currentTime()).resolves.toBe(0)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const unmount = player.mount(container)
    try {
      await expect(player.currentTime()).resolves.toBe(0)
      expect(executed).toEqual([])
      await expect(player.play()).rejects.toThrow('播放器尚未就绪')
      ready = true
      webview.dispatchEvent(new Event('dom-ready'))
      await expect(player.play()).resolves.toBeUndefined()
      await expect(player.currentTime()).resolves.toBe(25)
      unmount()
      await expect(player.currentTime()).resolves.toBe(0)
      await expect(player.pause()).rejects.toThrow('播放器尚未就绪')
    } finally {
      unmount()
      container.remove()
    }
  })

  it.each([
    ['Bilibili', 'persist:easy-note-platform-bilibili'],
    ['YouTube', 'persist:easy-note-platform-youtube'],
  ] as const)('%s 会话视频使用对应的 Electron platform partition，并持续提供统一控制边界', async (platform, partition) => {
    const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      executeJavaScript: (code: string) => Promise<unknown>
    }
    const executed: string[] = []
    webview.executeJavaScript = async (code) => {
      executed.push(code)
      return code.includes('duration') ? 120 : code.includes('currentTime') ? 24 : undefined
    }
    const player = new ElectronSessionPlayer({ document: { createElement: () => webview as unknown as HTMLElement } })
    const sessionVideo = {
      ...video,
      platform,
      url: platform === 'YouTube' ? 'https://www.youtube.com/watch?v=session' : video.url,
    }

    await player.load(sessionVideo, { platform, partition })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const unmount = player.mount(container)
    webview.dispatchEvent(new Event('dom-ready'))

    expect(webview.partition).toBe(partition)
    expect(webview.getAttribute('partition')).toBe(partition)
    await player.play()
    await player.pause()
    await player.seek(36)
    await expect(player.currentTime()).resolves.toBe(24)
    await expect(player.duration()).resolves.toBe(120)
    expect(executed.some((code) => code.includes('.play()'))).toBe(true)
    expect(executed.some((code) => code.includes('.pause()'))).toBe(true)
    expect(executed.some((code) => code.includes('currentTime = 36'))).toBe(true)

    unmount()
    container.remove()
  })

  it.each([
    ['Bilibili', 'persist:easy-note-platform-bilibili'],
    ['YouTube', 'persist:easy-note-platform-youtube'],
  ] as const)('%s 会话视频拒绝错误的 Electron platform partition', async (platform, partition) => {
    const player = new ElectronSessionPlayer({ document })
    const sessionVideo = { ...video, platform }

    await expect(player.load(sessionVideo, { platform, partition: `${partition}-wrong` })).rejects.toThrow('会话分区无效')
  })

  it('没有平台会话上下文时明确拒绝受控播放', async () => {
    const player = new ElectronSessionPlayer({ document })

    await expect(player.load(video)).rejects.toThrow('绑定平台视频需要 Electron 会话播放器，未提供平台会话上下文')
  })

  it('挂起浏览时不再向隐藏的观看页发指令', async () => {
    const stop = vi.fn()
    const loadURL = vi.fn(async () => undefined)
    const executeJavaScript = vi.fn(async () => 0)
    const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      stop?: () => void
      loadURL?: (url: string) => Promise<void>
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.stop = stop
    webview.loadURL = loadURL
    webview.executeJavaScript = executeJavaScript
    const youtubeVideo = {
      url: 'https://www.youtube.com/watch?v=still-playing',
      title: '仍在播放的 YouTube',
      platform: 'YouTube' as const,
    }
    const youtubeSession = {
      platform: 'YouTube' as const,
      partition: 'persist:easy-note-platform-youtube',
    }
    const player = new ElectronSessionPlayer({ document: { createElement: () => webview as unknown as HTMLElement } })
    const container = document.createElement('div')
    document.body.appendChild(container)

    await player.load(youtubeVideo, youtubeSession)
    const unmount = player.mount(container)
    webview.dispatchEvent(new Event('dom-ready'))
    webview.dispatchEvent(new Event('did-start-loading'))

    await player.suspendForBrowse?.()

    expect(container.contains(webview)).toBe(true)
    expect(stop).not.toHaveBeenCalled()
    expect(loadURL).not.toHaveBeenCalled()
    expect(executeJavaScript).not.toHaveBeenCalled()
    await expect(player.play()).resolves.toBeUndefined()
    expect(executeJavaScript).not.toHaveBeenCalled()

    unmount()
    container.remove()
  })

  it('挂起浏览后再次 load 仍加载观看页', async () => {
    const executed: string[] = []
  const stop = vi.fn()
  const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      stop?: () => void
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.stop = stop
    webview.executeJavaScript = async (code) => {
      executed.push(code)
      return 0
    }
    const youtubeVideo = {
      url: 'https://www.youtube.com/watch?v=suspend-browse',
      title: 'YouTube 挂起测试',
      platform: 'YouTube' as const,
    }
    const youtubeSession = {
      platform: 'YouTube' as const,
      partition: 'persist:easy-note-platform-youtube',
    }
    const player = new ElectronSessionPlayer({ document: { createElement: () => webview as unknown as HTMLElement } })
    const container = document.createElement('div')
    document.body.appendChild(container)

    await player.load(youtubeVideo, youtubeSession)
    const unmount = player.mount(container)
    expect(stop).not.toHaveBeenCalled()
    webview.dispatchEvent(new Event('dom-ready'))

    await player.suspendForBrowse?.()
    expect(container.contains(webview)).toBe(true)
    expect(stop).not.toHaveBeenCalled()
    expect(executed).toEqual([])

    await player.load(youtubeVideo, youtubeSession)
    expect(webview.src).toBe(youtubeVideo.url)

    unmount()
    container.remove()
  })

  it('挂起浏览时 WebView 没有 stop 也不抛错', async () => {
    const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.executeJavaScript = async () => 0
    const player = new ElectronSessionPlayer({ document: { createElement: () => webview as unknown as HTMLElement } })

    await player.load({ ...video, platform: 'YouTube', url: 'https://www.youtube.com/watch?v=no-stop' }, {
      platform: 'YouTube',
      partition: 'persist:easy-note-platform-youtube',
    })
    await expect(player.suspendForBrowse?.()).resolves.toBeUndefined()
  })

  it('公共 Bilibili 和 YouTube 播放器不会吞掉绑定会话上下文', async () => {
    const bilibili = new BilibiliPublicPlayer({ mediaElement: { src: '', currentTime: 0, duration: 0, load: () => undefined, play: async () => undefined, pause: () => undefined } })
    const youtube = new YouTubePublicPlayer({ document: { createElement: () => document.createElement('iframe') } })

    await expect(bilibili.load(video, sessionContext)).rejects.toThrow('不能使用公共播放地址')
    await expect(youtube.load({ ...video, platform: 'YouTube', platformVideoId: 'yt-bound' }, { ...sessionContext, platform: 'YouTube' })).rejects.toThrow('不能使用默认 iframe')
  })
})
