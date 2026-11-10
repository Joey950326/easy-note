import { describe, expect, it } from 'vitest'
import { ElectronSessionPlayer } from '../../src/platform/electron-session-player'
import { BilibiliPublicPlayer } from '../../src/platform/bilibili-player'
import { YouTubePublicPlayer } from '../../src/platform/youtube-player'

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

  it('没有平台会话上下文时明确拒绝受控播放', async () => {
    const player = new ElectronSessionPlayer({ document })

    await expect(player.load(video)).rejects.toThrow('绑定平台视频需要 Electron 会话播放器，未提供平台会话上下文')
  })

  it('公共 Bilibili 和 YouTube 播放器不会吞掉绑定会话上下文', async () => {
    const bilibili = new BilibiliPublicPlayer({ mediaElement: { src: '', currentTime: 0, duration: 0, load: () => undefined, play: async () => undefined, pause: () => undefined } })
    const youtube = new YouTubePublicPlayer({ document: { createElement: () => document.createElement('iframe') } })

    await expect(bilibili.load(video, sessionContext)).rejects.toThrow('不能使用公共播放地址')
    await expect(youtube.load({ ...video, platform: 'YouTube', platformVideoId: 'yt-bound' }, { ...sessionContext, platform: 'YouTube' })).rejects.toThrow('不能使用默认 iframe')
  })
})
