import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices } from '../../src/application/ports'
import { YouTubePublicPlatform } from '../../src/platform/youtube'
import { YouTubePublicPlayer } from '../../src/platform/youtube-player'
import { ElectronPlatformBrowser } from '../../src/platform/platform-browser'
import { DeepSeekAiService } from '../../src/application/deepseek'
import { ElectronSessionPlayer } from '../../src/platform/electron-session-player'
import { PublicVideoPlayer } from '../../src/platform/video-player'

function createJourneyServices(): ApplicationServices {
  return {
    platform: {
      name: '测试平台边界',
      openVideo: async (url) => ({ url, title: '测试视频', platform: '测试平台' }),
    },
    player: {
      name: '测试播放器边界',
      load: async () => undefined,
      play: async () => undefined,
      pause: async () => undefined,
      seek: async () => undefined,
      currentTime: async () => 0,
      duration: async () => 0,
    },
    ai: {
      name: '测试 AI 服务边界',
      analyze: async () => ({ highlights: [], note: '测试笔记' }),
    },
  }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

function loginToWorkspace() {
  if (!vi.isMockFunction(window.confirm)) vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

describe('已绑定平台 WebView 加载旅程', () => {
  it('先显示并挂载播放器，dom-ready 后才执行 WebView 脚本', async () => {
    let ready = false
    const executed: string[] = []
    const webview = document.createElement('div') as HTMLDivElement & {
      src: string
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.executeJavaScript = async (code) => {
      if (!webview.isConnected || !ready) {
        throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted before this method can be called.')
      }
      executed.push(code)
      return code.includes('duration') ? 180 : 17
    }
    const sessionPlayer = new ElectronSessionPlayer({
      document: { createElement: () => webview },
      timer: { setInterval: () => 1 as unknown as ReturnType<typeof setInterval>, clearInterval: () => undefined },
    })
    const base = createJourneyServices()
    const services: ApplicationServices = { ...base, player: new PublicVideoPlayer(base.player, base.player, sessionPlayer, sessionPlayer) }
    services.platform.openVideo = async (url) => ({ url, title: '已登录视频', platform: 'Bilibili', duration: 180 })
    services.platform.getTranscript = async () => ({ language: 'zh-CN', text: '字幕内容', cues: [{ startTime: 0, endTime: 10, text: '字幕内容' }] })
    services.platformBrowser = {
      platforms: ['Bilibili', 'YouTube'], open: async () => undefined, unbind: async () => undefined,
      login: async () => ({ platform: 'Bilibili', session: 'opaque-fixture-session' }),
      selectVideo: async () => ({ url: '', title: '', platform: 'Bilibili' }),
      getSession: async () => ({ platform: 'Bilibili', session: 'opaque-fixture-session', sessionContext: { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' } }),
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.bilibili.com/video/BV19P4i68Eqg/' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: '已登录视频' })).toBeVisible()
    expect(webview.isConnected).toBe(true)
    expect(executed).toEqual([])
    expect(screen.getByText('时长：03:00')).toBeVisible()
    ready = true
    fireEvent(webview, new Event('dom-ready'))
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(screen.getByText('当前时间：00:17')).toBeVisible())
    expect(screen.queryByText(/The WebView must be attached/)).not.toBeInTheDocument()
  })
})

describe('本地用户登录用户旅程', () => {
  it('未登录时阻止进入工作区，使用默认凭证登录后进入基础工作区', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
    expect(screen.getByText(/测试平台边界/)).toBeVisible()
  })

  it('错误凭证显示明确提示并保持在登录页', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'wrong' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('alert')).toHaveTextContent('用户名或密码错误')
    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
  })

  it('选择记住登录状态后重新加载可以恢复会话', () => {
    const firstRender = render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByLabelText('记住登录状态'))
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    firstRender.unmount()

    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
  })

  it('可以主动退出登录并再次受到工作区保护', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    fireEvent.click(screen.getByRole('button', { name: '退出登录' }))

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()
  })

  it('登录后展示侧边栏、视频区域和 AI 助手空状态', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('navigation', { name: '应用导航' })).toBeVisible()
    expect(screen.getByRole('button', { name: '视频助手' })).toBeVisible()
    expect(screen.getByRole('button', { name: '设置' })).toBeVisible()
    expect(screen.getByRole('button', { name: '账户：user' })).toBeVisible()
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'AI 助手区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
    const videoUrl = screen.getByRole('textbox', { name: '视频 URL' })
    expect(videoUrl).toBeVisible()
    fireEvent.change(videoUrl, { target: { value: 'https://www.youtube.com/watch?v=test' } })
    expect(videoUrl).toHaveValue('https://www.youtube.com/watch?v=test')
  })

  it('可以在视频助手和账户设置之间切换并保留视频区域', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))

    fireEvent.click(screen.getByRole('button', { name: '账户' }))
    expect(screen.getByRole('heading', { name: '账户' })).toBeVisible()
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '视频助手' }))

    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
  })

  it('输入测试视频 URL 后加载当前视频及其标题、来源和时长', async () => {
    let openedUrl = ''
    let loadedTitle = ''
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => {
      openedUrl = url
      return { url, title: '测试视频', platform: '测试平台' }
    }
    services.player.load = async (video) => {
      loadedTitle = video.title
    }
    services.player.duration = async () => 125

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/video/controlled-player' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: '测试视频' })).toBeVisible())
    expect(openedUrl).toBe('https://fixture.test/video/controlled-player')
    expect(loadedTitle).toBe('测试视频')
    expect(screen.getByText('来源：测试平台')).toBeVisible()
    expect(screen.getByText('时长：02:05')).toBeVisible()
    expect(screen.getByRole('region', { name: '当前视频' })).toBeVisible()
  })

  it('点击视频画面切换播放暂停，控制区域不会误触发且不显示外置按钮', async () => {
    let currentTime = 0
    let playCount = 0
    let pauseCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '一体化测试视频', platform: '测试平台' })
    services.player.play = async () => { playCount += 1 }
    services.player.pause = async () => { pauseCount += 1 }
    services.player.seek = async (seconds) => { currentTime = seconds }
    services.player.currentTime = async () => currentTime
    services.player.duration = async () => 125

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/video/unified-surface' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: '一体化测试视频' })).toBeVisible())

    expect(screen.queryByRole('button', { name: '播放' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '暂停' })).not.toBeInTheDocument()
    const surface = screen.getByLabelText('视频播放画面')
    fireEvent.click(surface)
    await waitFor(() => expect(playCount).toBe(1))
    fireEvent.click(surface)
    await waitFor(() => expect(pauseCount).toBe(1))

    expect(screen.queryByRole('spinbutton', { name: '跳转时间（秒）' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '跳转' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '42' } })
    await waitFor(() => expect(currentTime).toBe(42))
    expect(playCount).toBe(1)
    expect(pauseCount).toBe(1)
  })

  it('通过统一进度条播放、暂停、点击和拖动调整进度', async () => {
    let currentTime = 0
    let playCount = 0
    let pauseCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '受控测试视频', platform: '测试平台' })
    services.player.load = async () => undefined
    services.player.play = async () => { playCount += 1 }
    services.player.pause = async () => { pauseCount += 1 }
    services.player.seek = async (seconds) => { currentTime = seconds }
    services.player.currentTime = async () => currentTime
    services.player.duration = async () => 125

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/video/controlled-player' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: '受控测试视频' })).toBeVisible())

    fireEvent.click(screen.getByLabelText('视频播放画面'))
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    expect(playCount).toBe(1)
    expect(pauseCount).toBe(1)

    const progress = screen.getByRole('slider', { name: '播放进度' })
    fireEvent.mouseDown(progress)
    fireEvent.change(progress, { target: { value: '42' } })
    fireEvent.mouseUp(progress)
    await waitFor(() => expect(screen.getByText('当前时间：00:42')).toBeVisible())

    fireEvent.change(progress, { target: { value: '88' } })
    await waitFor(() => expect(screen.getByText('当前时间：01:28')).toBeVisible())
    expect(screen.getByText('总时长：02:05')).toBeVisible()
    expect(playCount).toBe(1)
    expect(pauseCount).toBe(1)
  })

  it('播放器无法提供可靠时长时限制进度跳转并显示受限状态', async () => {
    let seekCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '无可靠时长视频', platform: '测试平台' })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.player.duration = async () => 0
    services.player.seek = async () => { seekCount += 1 }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://fixture.test/video/unknown-duration' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '无可靠时长视频' })

    expect(screen.getByText('总时长：不可用')).toBeVisible()
    expect(screen.getByText('视频时长不可用，进度跳转受限')).toBeVisible()
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeDisabled()
    expect(screen.getByRole('slider', { name: '播放进度' })).toHaveAttribute('max', '0')
    expect(seekCount).toBe(0)
  })

  it('播放器即时未返回时长时，使用视频元数据保持进度条可用', async () => {
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '带元数据时长视频', platform: 'Bilibili', duration: 125 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.player.duration = async () => 0

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://fixture.test/video/metadata-duration' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '带元数据时长视频' })

    expect(screen.getByText('总时长：02:05')).toBeVisible()
    expect(screen.getByRole('slider', { name: '播放进度' })).not.toBeDisabled()
    expect(screen.getByRole('slider', { name: '播放进度' })).toHaveAttribute('max', '125')
    expect(screen.queryByText('视频时长不可用，进度跳转受限')).not.toBeInTheDocument()
  })

  it('测试平台拒绝无效视频 URL 时显示明确错误', async () => {
    const services = createJourneyServices()
    services.platform.openVideo = async () => {
      throw new Error('不支持的视频 URL')
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/not-supported' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('不支持的视频 URL')
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
  })

  it('加载 Bilibili 视频后显示带时间信息的字幕并交给本地保存边界', async () => {
    const saved: Array<{ video: string; transcript: string }> = []
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({
      url,
      title: 'Bilibili 测试视频',
      author: 'Bilibili 测试作者',
      platform: 'Bilibili',
      duration: 125,
    })
    services.platform.getTranscript = async () => ({
      language: '中文',
      text: '第一段字幕\\n第二段字幕',
      cues: [
        { startTime: 0, endTime: 4, text: '第一段字幕' },
        { startTime: 4, endTime: 9, text: '第二段字幕' },
      ],
    })
    services.persistence = {
      saveWorkspace: async (video, transcript) => {
        saved.push({ video: video.title, transcript: transcript.text })
      },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.bilibili.com/video/BV1fixture' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: 'Bilibili 测试视频' })).toBeVisible()
    expect(screen.getByText('作者：Bilibili 测试作者')).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(screen.getByRole('button', { name: /00:00第一段字幕/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /00:04第二段字幕/ })).toBeVisible()
    await waitFor(() => expect(saved).toEqual([{ video: 'Bilibili 测试视频', transcript: '第一段字幕\\n第二段字幕' }]))
  })

  it('加载 YouTube 公共视频后显示元数据、播放器和带时间信息的字幕', async () => {
    const youtubePlatform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) {
          return new Response(JSON.stringify({ title: 'YouTube 测试视频' }), { status: 200 })
        }
        if (input.includes('youtube.com/watch')) {
          return new Response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"YouTube 测试视频","author":"YouTube 测试作者","lengthSeconds":"125"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://fixture.youtube.test/captions","languageCode":"zh-CN","name":{"simpleText":"中文"}}]}}};</script>', { status: 200 })
        }
        return new Response('<text start="0" dur="4">第一句</text><text start="4" dur="5">第二句</text>', { status: 200 })
      },
    })
    const services: ApplicationServices = {
      ...createJourneyServices(),
      platform: youtubePlatform,
      player: {
        name: 'YouTube 测试播放器',
        load: async () => undefined,
        play: async () => undefined,
        pause: async () => undefined,
        seek: async () => undefined,
        currentTime: async () => 0,
        duration: async () => 125,
      },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.youtube.com/watch?v=ytfixture' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: 'YouTube 测试视频' })).toBeVisible()
    expect(screen.getByText('来源：YouTube')).toBeVisible()
    expect(screen.getByText('作者：YouTube 测试作者')).toBeVisible()
    expect(screen.getByText('时长：02:05')).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(screen.getByRole('button', { name: /00:04第二句/ })).toBeVisible()
  })

  it('YouTube 实际播放时间事件会同步到工作区当前时间', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const iframeWindow = { postMessage: () => undefined }
    const player = new YouTubePublicPlayer({
      iframe: { src: '', contentWindow: iframeWindow },
      eventTarget: {
        addEventListener: (_type, listener) => { listeners.add(listener) },
        removeEventListener: (_type, listener) => { listeners.delete(listener) },
      },
    })
    const services: ApplicationServices = {
      ...createJourneyServices(),
      platform: {
        ...createJourneyServices().platform,
        openVideo: async (url) => ({ url, title: '时间同步视频', platform: 'YouTube', duration: 125, platformVideoId: 'time-sync' }),
      },
      player,
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=time-sync' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '时间同步视频' })).toBeVisible()

    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'infoDelivery', id: 1, channel: 'easy-note-1', info: { currentTime: 37, duration: 125 } }) } as unknown as MessageEvent))
    await waitFor(() => expect(screen.getByText('当前时间：00:37')).toBeVisible())
  })

  it('YouTube iframe 加载失败时显示明确错误并保留当前视频工作区', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const iframeWindow = { postMessage: () => undefined }
    const player = new YouTubePublicPlayer({
      iframe: { src: '', contentWindow: iframeWindow },
      eventTarget: {
        addEventListener: (_type, listener) => { listeners.add(listener) },
        removeEventListener: (_type, listener) => { listeners.delete(listener) },
      },
    })
    const services: ApplicationServices = {
      ...createJourneyServices(),
      platform: {
        name: 'YouTube fixture',
        openVideo: async (url) => ({ url, title: '保留数据的 YouTube 视频', platform: 'YouTube', duration: 125, platformVideoId: 'error-fixture' }),
        getTranscript: async () => ({ language: '中文', text: '已有字幕', cues: [{ startTime: 0, endTime: 4, text: '已有字幕' }] }),
      },
      player,
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=error-fixture' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '保留数据的 YouTube 视频' })).toBeVisible()
    expect(screen.getByText('已有字幕')).toBeVisible()

    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onError', id: 1, channel: 'easy-note-1', info: 150 }) } as unknown as MessageEvent))
    expect(await screen.findByRole('alert')).toHaveTextContent('YouTube 视频加载失败，请检查视频是否可播放')
    expect(screen.getByRole('heading', { name: '保留数据的 YouTube 视频' })).toBeVisible()
    expect(screen.getByText('已有字幕')).toBeVisible()
  })

  it('畸形 AI 分析响应不会使工作区崩溃并显示明确的可重试错误', async () => {
    const baseServices = createJourneyServices()
    baseServices.platform.openVideo = async (url) => ({ url, title: '畸形响应测试视频', platform: 'Bilibili', duration: 180 })
    baseServices.platform.getTranscript = async () => ({
      language: '中文',
      text: '测试字幕',
      cues: [{ startTime: 0, endTime: 3, text: '测试字幕' }],
    })
    const services: ApplicationServices = {
      ...baseServices,
      ai: new DeepSeekAiService({
        apiKey: 'fixture-key',
        fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          highlights: [{ startTime: '错误类型', title: '错误', description: '错误' }],
          note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' },
        }) } }] }), { status: 200 }),
      }),
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.bilibili.com/video/BV1malformed' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '畸形响应测试视频' })).toBeVisible()

    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('分析失败：DeepSeek 视频看点格式无效')).toBeVisible()
    expect(screen.getByRole('button', { name: '重试分析' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '畸形响应测试视频' })).toBeVisible()
  })

  it('Bilibili 视频分析同时展示看点、视频笔记并支持时间戳跳转和失败重试', async () => {
    let currentTime = 0
    let analyzeCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '待分析的 Bilibili 视频', platform: 'Bilibili', duration: 300 })
    services.platform.getTranscript = async () => ({
      language: '中文',
      text: '第一段字幕\\n第二段字幕',
      cues: [{ startTime: 0, endTime: 4, text: '第一段字幕' }, { startTime: 4, endTime: 9, text: '第二段字幕' }],
    })
    services.player.duration = async () => 300
    services.player.currentTime = async () => currentTime
    services.player.seek = async (seconds) => { currentTime = seconds }
    services.ai.analyze = async () => {
      analyzeCount += 1
      if (analyzeCount === 1) throw new Error('AI 暂时不可用')
      return {
        highlights: [{ startTime: 42, title: '关键转折', description: '视频在这里提出核心方法。' }],
        note: {
          overview: '视频介绍一种有效的方法。',
          keyPoints: [{ text: '核心方法可以拆成几个步骤。', timestamp: 42 }],
          actionItems: ['实践这个方法'],
          summary: '一个值得实践的方法。',
        },
      }
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.bilibili.com/video/BV1analysis' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '待分析的 Bilibili 视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()

    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('分析失败：AI 暂时不可用')).toBeVisible()
    expect(screen.getByRole('button', { name: '重试分析' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '重试分析' }))
    expect(await screen.findByRole('tab', { name: '视频看点' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByText('关键转折')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /00:42关键转折/ }))
    await waitFor(() => expect(screen.getByText('当前时间：00:42')).toBeVisible())
    fireEvent.click(screen.getByRole('button', { name: /视频看点标记：00:42/ }))
    await waitFor(() => expect(currentTime).toBe(42))

    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('视频概览')).toBeVisible()
    expect(screen.getByText('视频介绍一种有效的方法。')).toBeVisible()
    expect(screen.getByText('核心方法可以拆成几个步骤。')).toBeVisible()
    expect(screen.getByText('实践这个方法')).toBeVisible()
    expect(screen.getByText('一个值得实践的方法。')).toBeVisible()
  })

  it('YouTube 视频分析复用统一看点和视频笔记流程并支持看点跳转', async () => {
    let currentTime = 0
    let analyzeInput: { platform: string; transcript: string } | null = null
    const youtubePlatform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) return new Response(JSON.stringify({ title: 'YouTube 待分析视频' }), { status: 200 })
        if (input.includes('youtube.com/watch')) {
          return new Response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"YouTube 待分析视频","lengthSeconds":"180"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://fixture.youtube.test/captions","languageCode":"zh-CN","name":{"simpleText":"中文"}}]}}};</script>', { status: 200 })
        }
        return new Response('<text start="0" dur="5">YouTube 第一段字幕</text><text start="5" dur="5">YouTube 第二段字幕</text>', { status: 200 })
      },
    })
    const services: ApplicationServices = {
      ...createJourneyServices(),
      platform: youtubePlatform,
      player: {
        name: '统一测试播放器边界',
        load: async () => undefined,
        play: async () => undefined,
        pause: async () => undefined,
        seek: async (seconds) => { currentTime = seconds },
        currentTime: async () => currentTime,
        duration: async () => 180,
      },
      ai: {
        name: '统一测试 AI 服务边界',
        analyze: async ({ video, transcript }) => {
          analyzeInput = { platform: video.platform, transcript }
          return {
            highlights: [{ startTime: 75, title: 'YouTube 关键转折', description: '字幕内容在这里形成核心观点。' }],
            note: {
              overview: 'YouTube 视频概览。',
              keyPoints: [{ text: 'YouTube 视频核心观点。', timestamp: 75 }],
              actionItems: ['回看关键转折'],
              summary: 'YouTube 视频一句话总结。',
            },
          }
        },
      },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=ytanalysis' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: 'YouTube 待分析视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))

    expect(await screen.findByRole('button', { name: /01:15YouTube 关键转折/ })).toBeVisible()
    expect(analyzeInput).toEqual({ platform: 'YouTube', transcript: 'YouTube 第一段字幕\nYouTube 第二段字幕' })
    fireEvent.click(screen.getByRole('button', { name: /01:15YouTube 关键转折/ }))
    await waitFor(() => expect(screen.getByText('当前时间：01:15')).toBeVisible())

    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('视频概览')).toBeVisible()
    expect(screen.getByText('YouTube 视频概览。')).toBeVisible()
    expect(screen.getByText('YouTube 视频核心观点。')).toBeVisible()
    expect(screen.getByText('回看关键转折')).toBeVisible()
    expect(screen.getByText('YouTube 视频一句话总结。')).toBeVisible()
  })

  it('视频看点顶部提供刷新按钮并重新生成看点', async () => {
    let analyzeCount = 0
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '看点刷新测试视频', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '视频字幕内容', cues: [{ startTime: 0, endTime: 5, text: '视频字幕内容' }] })
    services.ai.analyze = async () => {
      analyzeCount += 1
      return { highlights: [{ startTime: analyzeCount, title: `刷新后的看点 ${analyzeCount}`, description: '说明' }], note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' } }
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://fixture.test/video/highlight-refresh' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '看点刷新测试视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.getByText('刷新后的看点 1')).toBeVisible()

    const refresh = screen.getByRole('button', { name: '刷新' })
    expect(refresh).toBeVisible()
    fireEvent.click(refresh)
    expect(confirm).toHaveBeenCalled()
    await waitFor(() => expect(screen.getByText('刷新后的看点 2')).toBeVisible())
    expect(analyzeCount).toBe(2)
    confirm.mockRestore()
  })

  it('同一视频重新加载时确认并重置字幕和旧分析', async () => {
    let transcriptCount = 0
    let analyzeCount = 0
    const services = createJourneyServices()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    services.platform.openVideo = async (url) => ({ url, title: '可刷新视频', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => {
      transcriptCount += 1
      return { language: '中文', text: `字幕 ${transcriptCount}`, cues: [{ startTime: 0, endTime: 5, text: `字幕 ${transcriptCount}` }] }
    }
    services.ai.analyze = async () => {
      analyzeCount += 1
      return { highlights: [{ startTime: 1, title: `旧分析 ${analyzeCount}`, description: '说明' }], note: { overview: `笔记 ${analyzeCount}`, keyPoints: [], actionItems: [], summary: '总结' } }
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    const url = 'https://fixture.test/video/reload-reset'
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: url } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '可刷新视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('旧分析 1')).toBeVisible()

    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: url } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(confirm).toHaveBeenCalled()
    await screen.findByRole('button', { name: /00:00字幕 2/ })
    expect(screen.queryByText('旧分析 1')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('旧分析 2')).toBeVisible()
    expect(analyzeCount).toBe(2)
    confirm.mockRestore()
  })

  it('视频笔记输入区固定在笔记内容底部', async () => {
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '笔记布局测试视频', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '视频字幕内容', cues: [{ startTime: 0, endTime: 5, text: '视频字幕内容' }] })
    services.ai.analyze = async () => ({ highlights: [], note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' } })

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://fixture.test/video/note-layout' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '笔记布局测试视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))

    expect(screen.getByRole('tabpanel')).toHaveClass('note-tab-viewport')
    expect(screen.getByRole('textbox', { name: '向 AI 提问' }).closest('.note-conversation')).toHaveClass('note-conversation-docked')
  })

  it('视频笔记区域支持独立追问、失败重试且不修改原始视频笔记', async () => {
    let askCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '对话测试视频', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({
      language: '中文',
      text: '视频字幕内容',
      cues: [{ startTime: 0, endTime: 5, text: '视频字幕内容' }],
    })
    services.ai.analyze = async () => ({
      highlights: [],
      note: { overview: '原始概览', keyPoints: [], actionItems: [], summary: '原始总结' },
    })
    services.ai.ask = async ({ question }) => {
      askCount += 1
      if (askCount === 1) throw new Error('AI 对话暂时不可用')
      return `回答：${question}`
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.bilibili.com/video/BVconversation' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '对话测试视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频笔记' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('原始概览')).toBeVisible()

    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    fireEvent.change(screen.getByRole('textbox', { name: '向 AI 提问' }), { target: { value: '这个方法如何实践？' } })
    fireEvent.click(screen.getByRole('button', { name: '发送问题' }))
    expect(await screen.findByText('对话失败：AI 对话暂时不可用')).toBeVisible()
    expect(screen.getByRole('button', { name: '重试提问' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '重试提问' }))

    expect(await screen.findByText('回答：这个方法如何实践？')).toBeVisible()
    expect(screen.getByText('原始概览')).toBeVisible()
    expect(screen.getByText('原始总结')).toBeVisible()
    expect(screen.getByText('这个方法如何实践？')).toBeVisible()
  })

  it('重新生成已有视频笔记前确认覆盖，取消不会覆盖且确认后生成新笔记', async () => {
    let analyzeCount = 0
    const confirm = vi.spyOn(window, 'confirm')
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '重新生成测试视频', platform: 'YouTube', duration: 120 })
    services.platform.getTranscript = async () => ({
      language: '中文',
      text: '重新生成字幕内容',
      cues: [{ startTime: 0, endTime: 5, text: '重新生成字幕内容' }],
    })
    services.ai.analyze = async () => {
      analyzeCount += 1
      return {
        highlights: [],
        note: { overview: analyzeCount === 1 ? '第一次概览' : '覆盖后的概览', keyPoints: [], actionItems: [], summary: analyzeCount === 1 ? '第一次总结' : '覆盖后的总结' },
      }
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=regenerate' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '重新生成测试视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频笔记' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('第一次概览')).toBeVisible()

    confirm.mockReturnValue(false)
    fireEvent.click(screen.getByRole('button', { name: '重新生成视频笔记' }))
    expect(confirm).toHaveBeenCalledWith('当前视频已有笔记，重新生成将覆盖当前笔记。是否继续？')
    expect(analyzeCount).toBe(1)
    expect(screen.getByText('第一次概览')).toBeVisible()

    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '重新生成视频笔记' }))
    expect(await screen.findByRole('tab', { name: '视频笔记' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('覆盖后的概览')).toBeVisible()
    expect(screen.queryByText('第一次概览')).not.toBeInTheDocument()
    expect(analyzeCount).toBe(2)
    confirm.mockRestore()
  })

  it('YouTube 字幕缺失时在工作区显示明确错误', async () => {
    const youtubePlatform = new YouTubePublicPlatform({
      fetch: async (input) => input.includes('/oembed')
        ? new Response(JSON.stringify({ title: 'YouTube 无字幕视频' }), { status: 200 })
        : new Response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"YouTube 无字幕视频","lengthSeconds":"60"}};</script>', { status: 200 }),
    })
    const services: ApplicationServices = {
      ...createJourneyServices(),
      platform: youtubePlatform,
      player: { ...createJourneyServices().player, duration: async () => 60 },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=yt-no-captions' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('视频没有可用字幕')
    expect(screen.getByRole('heading', { name: 'YouTube 无字幕视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByRole('button', { name: '需要字幕才能分析' })).toBeDisabled()
  })

  it('设置页展示 Bilibili 和 YouTube 平台绑定状态', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))

    expect(screen.getByText('Bilibili')).toBeVisible()
    expect(screen.getByText('YouTube')).toBeVisible()
    expect(screen.getAllByText('绑定状态：未绑定')).toHaveLength(2)
  })

  it('可以在应用内打开平台页面、登录并选择视频后自动解析 Bilibili content ID 并加载字幕', async () => {
    const calls: string[] = []
    let transcriptVideo: unknown = null
    let openedContext: unknown = null
    let transcriptContext: unknown = null
    let playerContext: unknown = null
    const sessionContext = { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' }
    const services = {
      ...createJourneyServices(),
      platform: {
        ...createJourneyServices().platform,
        openVideo: async (url: string, context?: unknown) => {
          openedContext = context
          return { url, title: '浏览选择的视频', platform: 'Bilibili', duration: 120, platformVideoId: 'BV1selected', platformContentId: '42' }
        },
        getTranscript: async (video: unknown, _language?: string, context?: unknown) => {
          transcriptContext = context
          transcriptVideo = video
          return { language: '中文', text: '浏览选择字幕', cues: [{ startTime: 0, endTime: 5, text: '浏览选择字幕' }] }
        },
      },
      platformBrowser: new ElectronPlatformBrowser({
        open: async (platform) => { calls.push(`open:${platform}`) },
        login: async (platform) => { calls.push(`login:${platform}`); return { platform, session: 'opaque-fixture-session', sessionContext } },
        selectVideo: async (platform) => {
          calls.push(`select:${platform}`)
          return { url: 'https://www.bilibili.com/video/BV1selected', title: '浏览页面标题', platform: 'Bilibili', duration: 120, platformVideoId: 'BV1selected' }
        },
        getSession: async () => sessionContext ? { platform: 'Bilibili' as const, session: 'opaque-fixture-session', sessionContext } : null,
        unbind: async () => undefined,
      }),
      player: {
        ...createJourneyServices().player,
        load: async (_video: unknown, context?: unknown) => { playerContext = context },
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    fireEvent.click(screen.getByRole('button', { name: '打开 Bilibili' }))
    fireEvent.click(screen.getByRole('button', { name: '登录 Bilibili' }))
    fireEvent.click(screen.getByRole('button', { name: '选择 Bilibili 视频' }))

    expect(await screen.findByRole('heading', { name: '浏览选择的视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(transcriptVideo).toMatchObject({ platformVideoId: 'BV1selected', platformContentId: '42' })
    expect(openedContext).toEqual(sessionContext)
    expect(transcriptContext).toEqual(sessionContext)
    expect(playerContext).toEqual(sessionContext)
    expect(calls).toEqual(['open:Bilibili', 'login:Bilibili', 'select:Bilibili'])
  })

  it('未绑定平台账号时仍允许加载公开视频', async () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=publicfixture' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: '测试视频' })).toBeVisible()
  })

  it('绑定平台会话上下文会传播到当前视频的受控播放器', async () => {
    let receivedContext: unknown = null
    const sessionContext = { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' }
    const services = {
      ...createJourneyServices(),
      platform: {
        ...createJourneyServices().platform,
        openVideo: async (url: string) => ({ url, title: '需要绑定会话的视频', platform: 'Bilibili', platformVideoId: 'BV1bound', platformContentId: '42' }),
      },
      player: {
        ...createJourneyServices().player,
        load: async (_video: unknown, context?: unknown) => { receivedContext = context },
      },
      platformBrowser: {
        platforms: ['Bilibili', 'YouTube'],
        open: async () => undefined,
        login: async () => ({ platform: 'Bilibili' as const, session: 'opaque-fixture-session', sessionContext }),
        selectVideo: async () => ({ url: 'https://www.bilibili.com/video/BV1bound', title: '需要绑定会话的视频', platform: 'Bilibili' }),
        getSession: async () => null,
        unbind: async () => undefined,
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    fireEvent.click(screen.getByRole('button', { name: '登录 Bilibili' }))
    expect(await screen.findByText(/已绑定/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '视频助手' }))
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.bilibili.com/video/BV1bound' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: '需要绑定会话的视频' })).toBeVisible()
    expect(receivedContext).toEqual(sessionContext)
  })

  it('平台会话过期时提示重新登录且保留已有工作区数据', async () => {
    let expired = false
    const services = {
      ...createJourneyServices(),
      platformBrowser: {
        platforms: ['Bilibili', 'YouTube'],
        open: async () => undefined,
        login: async () => ({ platform: 'Bilibili', session: 'opaque-fixture-session' }),
        selectVideo: async () => {
          if (expired) throw new Error('平台会话已过期，请重新登录 Bilibili')
          return { url: 'https://www.bilibili.com/video/BV1selected', title: '已有工作区视频', platform: 'Bilibili', duration: 120 }
        },
        getSession: async () => expired ? { platform: 'Bilibili', session: 'expired-fixture-session', expired: true } : null,
        unbind: async () => undefined,
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://fixture.test/video/existing-workspace' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '测试视频' })).toBeVisible()

    expired = true
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    fireEvent.click(screen.getByRole('button', { name: '选择 Bilibili 视频' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('平台会话已过期，请重新登录 Bilibili')
    fireEvent.click(screen.getByRole('button', { name: '视频助手' }))
    expect(screen.getByRole('heading', { name: '测试视频' })).toBeVisible()
  })

  it('平台会话跨应用重启保留绑定状态', async () => {
    const sessions: Record<string, unknown> = {}
    const services = {
      ...createJourneyServices(),
      platformBrowser: {
        platforms: ['Bilibili', 'YouTube'],
        open: async () => undefined,
        login: async () => { const session = { platform: 'Bilibili', session: 'opaque-restart-session' }; sessions.Bilibili = session; return session },
        selectVideo: async () => ({ url: 'https://www.bilibili.com/video/BV1selected', title: '重启视频', platform: 'Bilibili' }),
        getSession: async () => null,
        unbind: async () => undefined,
      },
    } as ApplicationServices

    const firstRender = render(<EasyNoteApp services={services} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByLabelText('记住登录状态'))
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    fireEvent.click(screen.getByRole('button', { name: '登录 Bilibili' }))
    await waitFor(() => expect(localStorage.getItem('easy-note.platform-sessions')).toContain('opaque-restart-session'))
    firstRender.unmount()

    render(<EasyNoteApp services={services} />)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    expect(await screen.findByText('绑定状态：已绑定')).toBeVisible()
    expect(JSON.stringify(localStorage)).not.toContain('password')
  })

  it('解除绑定删除平台会话但不要求删除当前工作区', async () => {
    const sessions: Record<string, unknown> = { Bilibili: { platform: 'Bilibili', session: 'opaque-fixture-session' } }
    const services = {
      ...createJourneyServices(),
      platformBrowser: {
        platforms: ['Bilibili', 'YouTube'],
        open: async () => undefined,
        login: async () => sessions.Bilibili,
        selectVideo: async () => ({ url: 'https://www.bilibili.com/video/BV1selected', title: '绑定视频', platform: 'Bilibili', duration: 120 }),
        getSession: async (platform: string) => sessions[platform] ?? null,
        unbind: async (platform: string) => { delete sessions[platform] },
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    expect(await screen.findByText('绑定状态：已绑定')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '解除 Bilibili 绑定' }))

    await waitFor(() => expect(screen.getByText('绑定状态：未绑定')).toBeVisible())
    expect(sessions.Bilibili).toBeUndefined()
  })

  it('平台会话保存为不含明文密码的可替换会话状态', async () => {
    const services = {
      ...createJourneyServices(),
      platformBrowser: {
        platforms: ['Bilibili', 'YouTube'],
        open: async () => undefined,
        login: async () => ({ platform: 'Bilibili', session: 'opaque-fixture-session' }),
        selectVideo: async () => ({ url: 'https://www.bilibili.com/video/BV1selected', title: '安全测试视频', platform: 'Bilibili' }),
        getSession: async () => null,
        unbind: async () => undefined,
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    fireEvent.click(screen.getByRole('button', { name: '登录 Bilibili' }))

    const serialized = JSON.stringify(localStorage)
    expect(serialized).not.toContain('password')
    expect(serialized).not.toContain('123456')
  })

  it('完整笔记视图展示元数据和时间戳，并支持复制与 Markdown 导出', async () => {
    let copied = ''
    let exported: { filename: string; content: string } | null = null
    const openedWindows: Array<{ video: string; markdown: string }> = []
    const services = {
      ...createJourneyServices(),
      platform: {
        ...createJourneyServices().platform,
        openVideo: async (url: string) => ({ url, title: '完整笔记测试视频', platform: 'Bilibili', duration: 180 }),
        getTranscript: async () => ({
          language: '中文',
          text: '完整笔记字幕',
          cues: [{ startTime: 0, endTime: 5, text: '完整笔记字幕' }],
        }),
      },
      ai: {
        ...createJourneyServices().ai,
        analyze: async () => ({
          highlights: [],
          note: {
            overview: '这是一段完整内容概览。',
            keyPoints: [{ text: '核心观点带有原视频时间点。', timestamp: 42 }],
            actionItems: ['完成一次实践'],
            summary: '用一句话总结视频价值。',
          },
        }),
      },
      completeNoteWindow: {
        open: async ({ video, markdown }) => {
          openedWindows.push({ video: video.title, markdown })
          copied = markdown
          exported = { filename: `${video.title}.md`, content: markdown }
        },
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.bilibili.com/video/BVfullnote' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '完整笔记测试视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频看点' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    fireEvent.click(screen.getByRole('button', { name: '查看完整内容' }))

    await waitFor(() => expect(openedWindows).toHaveLength(1))
    expect(screen.queryByRole('dialog', { name: '完整笔记' })).not.toBeInTheDocument()
    expect(openedWindows[0].video).toBe('完整笔记测试视频')
    expect(copied).toContain('# 完整笔记测试视频')
    expect(copied).toContain('来源：Bilibili')
    expect(exported).not.toBeNull()
    const exportedNote = exported as unknown as { filename: string; content: string }
    expect(exportedNote.filename).toContain('完整笔记测试视频')
    expect(exportedNote.content).toContain('核心观点带有原视频时间点。')
    expect(exportedNote.content).toContain('00:42')
  })

  it('Markdown 导出失败时在完整笔记视图显示明确提示', async () => {
    const services = {
      ...createJourneyServices(),
      platform: {
        ...createJourneyServices().platform,
        openVideo: async (url: string) => ({ url, title: '导出失败测试视频', platform: 'YouTube', duration: 60 }),
        getTranscript: async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 5, text: '字幕' }] }),
      },
      ai: {
        ...createJourneyServices().ai,
        analyze: async () => ({ highlights: [], note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' } }),
      },
      completeNoteWindow: { open: async () => { throw new Error('保存位置不可用') } },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.youtube.com/watch?v=export-failure' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '导出失败测试视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频看点' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    fireEvent.click(screen.getByRole('button', { name: '查看完整内容' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('完整笔记窗口打开失败：保存位置不可用')
  })

  it('应用重启后恢复最近工作区、分析结果和笔记对话并重新连接播放器', async () => {
    let playCount = 0
    let loadCount = 0
    let persisted: any = null
    const persistence = {
      saveWorkspace: async (video: any, transcript: any) => { persisted = { ...(persisted ?? {}), video, transcript } },
      saveAnalysis: async (_video: any, _transcript: any, analysisResult: any) => { persisted = { ...persisted, analysisResult } },
      saveConversation: async (_video: any, conversation: any) => { persisted = { ...persisted, conversation } },
      loadWorkspace: async () => persisted,
      clearData: async () => { persisted = null },
    }
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '可恢复视频', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '可恢复字幕', cues: [{ startTime: 0, endTime: 5, text: '可恢复字幕' }] })
    services.ai.analyze = vi.fn(async () => ({ highlights: [{ startTime: 12, title: '恢复看点', description: '恢复说明' }], note: { overview: '恢复概览', keyPoints: [], actionItems: [], summary: '恢复总结' } }))
    services.ai.ask = async () => '恢复回答'
    services.player.play = async () => { playCount += 1 }
    services.player.load = async () => { loadCount += 1 }
    services.player.mount = vi.fn(() => () => undefined)
    services.persistence = persistence

    const firstRender = render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://fixture.test/recover' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '可恢复视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频看点' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    fireEvent.change(screen.getByRole('textbox', { name: '向 AI 提问' }), { target: { value: '如何复习？' } })
    fireEvent.click(screen.getByRole('button', { name: '发送问题' }))
    expect(await screen.findByText('恢复回答')).toBeVisible()
    const loadCountBeforeRestart = loadCount
    // Simulate a runtime position that must not become persisted restart state.
    services.player.currentTime = async () => 37
    firstRender.unmount()

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    expect(await screen.findByRole('heading', { name: '可恢复视频' })).toBeVisible()
    expect(screen.getByText('当前时间：00:00')).toBeVisible()
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByText('恢复看点')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('恢复概览')).toBeVisible()
    expect(screen.getByText('恢复回答')).toBeVisible()
    expect(playCount).toBe(0)
    expect(loadCount).toBe(loadCountBeforeRestart + 1)
    expect(services.player.mount).toHaveBeenCalledTimes(2)
    expect(services.ai.analyze).toHaveBeenCalledTimes(1)
  })

  it('恢复工作区后点击视频看点会重新连接播放器并跳转', async () => {
    const persisted = {
      video: { url: 'https://www.bilibili.com/video/BVrecovered', title: '恢复视频', platform: 'Bilibili', platformVideoId: 'BVrecovered', platformContentId: '1', duration: 120 },
      transcript: { language: '中文', text: '恢复字幕', cues: [{ startTime: 0, endTime: 5, text: '恢复字幕' }] },
      analysisResult: { highlights: [{ startTime: 42, title: '恢复看点', description: '恢复说明' }], note: { overview: '恢复概览', keyPoints: [], actionItems: [], summary: '恢复总结' } },
    }
    let loaded = false
    let currentTime = 0
    const services = createJourneyServices()
    services.platform.getTranscript = async () => persisted.transcript
    services.persistence = { loadWorkspace: async () => persisted, saveWorkspace: async () => undefined }
    services.player.load = vi.fn(async () => { loaded = true })
    services.player.seek = async (seconds) => {
      if (!loaded) throw new Error('播放器尚未加载')
      currentTime = seconds
    }
    services.player.currentTime = async () => currentTime
    services.player.duration = async () => 120

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    expect(await screen.findByRole('heading', { name: '恢复视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(await screen.findByRole('button', { name: /00:42恢复看点/ })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /00:42恢复看点/ }))

    await waitFor(() => expect(screen.getByText('当前时间：00:42')).toBeVisible())
    expect(services.player.load).toHaveBeenCalledWith(persisted.video, undefined)
  })

  it('设置页清除本地数据后不再恢复工作区并删除平台会话', async () => {
    let persisted: any = { video: { url: 'https://fixture.test/old', title: '旧工作区', platform: 'Bilibili' }, transcript: { language: '中文', text: '旧字幕', cues: [] } }
    const removed: string[] = []
    const services = {
      ...createJourneyServices(),
      persistence: { loadWorkspace: async () => persisted, clearData: async () => { persisted = null }, saveWorkspace: async () => undefined },
      platformSessionStore: { get: async () => ({ platform: 'Bilibili' as const, session: 'opaque' }), save: async () => undefined, remove: async (platform: any) => { removed.push(platform) } },
    } as ApplicationServices
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    expect(await screen.findByRole('heading', { name: '旧工作区' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
    fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible())
    expect(confirm).toHaveBeenCalled()
    expect(removed).toEqual(['Bilibili', 'YouTube'])
    confirm.mockRestore()
  })

  it('Bilibili 视频没有字幕时显示明确提示且不进入保存边界', async () => {
    let saveCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '无字幕视频', platform: 'Bilibili', duration: 60 })
    services.platform.getTranscript = async () => {
      throw new Error('视频没有可用字幕')
    }
    services.persistence = {
      saveWorkspace: async () => { saveCount += 1 },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.bilibili.com/video/BV1nosubtitle' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('视频没有可用字幕')
    expect(screen.getByRole('heading', { name: '无字幕视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByRole('button', { name: '需要字幕才能分析' })).toBeDisabled()
    expect(saveCount).toBe(0)
  })
})

describe('右侧字幕与按需分析', () => {
  it('默认字幕，手动进入 AI tab 共享分析且完成不抢回当前 tab', async () => {
    const services = createJourneyServices()
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕fixture', cues: [{ startTime: 5, endTime: 8, text: '字幕fixture' }] })
    let finish!: (result: Awaited<ReturnType<ApplicationServices['ai']['analyze']>>) => void
    services.ai.analyze = vi.fn(() => new Promise<Awaited<ReturnType<ApplicationServices['ai']['analyze']>>>((resolve) => { finish = resolve }))
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['字幕', '视频看点', '视频笔记'])
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/video' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('button', { name: /00:05字幕fixture/ })
    expect(services.ai.analyze).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('正在分析视频')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(services.ai.analyze).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('tab', { name: '字幕' }))
    finish({ highlights: [{ startTime: 20, title: '看点fixture', description: '' }], note: '笔记fixture' })
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(await screen.findByText('看点fixture')).toBeVisible()
    expect(screen.queryByText(/实际使用字幕/)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '向 AI 提问' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看完整内容' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByRole('textbox', { name: '向 AI 提问' })).toBeVisible()
    expect(services.ai.analyze).toHaveBeenCalledTimes(1)
    const tab = screen.getByRole('tab', { name: '视频笔记' })
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', tab.getAttribute('aria-controls'))
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tab.id)
  })
})

describe('按需分析失败与媒体隔离', () => {
  async function openFixture(services: ApplicationServices) {
    services.platform.getTranscript = async () => ({ language: '中文', text: 'fixture字幕', cues: [{ startTime: 0, endTime: 5, text: 'fixture字幕' }] })
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/a' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
  }

  it('失败切 tab 不自动重试；显式重试后仍留在笔记', async () => {
    const services = createJourneyServices()
    services.ai.analyze = vi.fn().mockRejectedValueOnce(new Error('fixture失败')).mockResolvedValue({ highlights: [], note: '重试成功' })
    await openFixture(services)
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('fixture失败')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false')
    fireEvent.click(screen.getByRole('tab', { name: '字幕' }))
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(services.ai.analyze).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '重试分析' }))
    expect(await screen.findByRole('heading', { name: '原始视频笔记' })).toBeVisible()
    expect(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
    expect(services.ai.analyze).toHaveBeenCalledTimes(2)
  })

  it('换视频后旧分析响应不污染新视频或持久化，默认回字幕', async () => {
    const services = createJourneyServices()
    let finish!: (value: { highlights: []; note: string }) => void
    services.ai.analyze = vi.fn(() => new Promise<Awaited<ReturnType<ApplicationServices['ai']['analyze']>>>((resolve) => { finish = resolve }))
    services.persistence = { saveWorkspace: vi.fn(async () => undefined), saveAnalysis: vi.fn(async () => undefined) }
    await openFixture(services)
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/b' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '加载视频' })).toBeEnabled())
    finish({ highlights: [], note: '旧视频笔记不应出现' })
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByText('旧视频笔记不应出现')).not.toBeInTheDocument()
    expect(services.persistence.saveAnalysis).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(services.ai.analyze).toHaveBeenCalledTimes(2)
  })
})

describe('设置子菜单保持视频助手挂载', () => {
  it('平台浏览归入设置，子视图和内容 tab 不重载或关闭当前播放器', async () => {
    const services = createJourneyServices()
    const close = vi.fn()
    services.player.mount = vi.fn(() => close)
    services.player.load = vi.fn(async () => undefined)
    services.platform.getTranscript = async () => ({ language: '中文', text: '设置fixture', cues: [{ startTime: 0, endTime: 5, text: '设置fixture' }] })
    services.platformBrowser = { platforms: ['Bilibili', 'YouTube'], getSession: async () => null, open: vi.fn(async () => undefined), login: async () => ({ platform: 'Bilibili', session: 'fixture' }), unbind: async () => undefined, selectVideo: async () => ({ url: 'https://fixture.test/selected', title: 'selected', platform: 'Bilibili' }) }
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/current' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
    expect(screen.queryByRole('button', { name: '工作区' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '平台浏览' })).not.toBeInTheDocument()
    const playerSurface = screen.getByLabelText('视频播放画面')
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute('aria-expanded', 'true')
    for (const name of ['平台浏览', '账户', '本地数据']) expect(screen.getByRole('button', { name })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '平台浏览' }))
    fireEvent.click(screen.getByRole('button', { name: '打开 Bilibili' }))
    expect(services.platformBrowser.open).toHaveBeenCalledWith('Bilibili')
    expect(screen.getByLabelText('视频播放画面')).toBe(playerSurface)
    expect(close).not.toHaveBeenCalled()
    expect(services.player.load).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '视频助手' }))
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await screen.findByText('AI 没有生成可用看点。')
    expect(close).not.toHaveBeenCalled()
    expect(services.player.load).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '平台浏览' }), { key: 'Escape' })
    expect(screen.getByRole('button', { name: '设置' })).toHaveFocus()
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('视频看点时间轴标记', () => {
  it('根据可靠时长绘制标记，悬浮显示详情且点击只 seek 不改变播放状态', async () => {
    let currentTime = 0
    let playCount = 0
    const services = createJourneyServices()
    services.platform.getTranscript = async () => ({ language: '中文', text: 'marker字幕', cues: [{ startTime: 0, endTime: 1, text: 'marker字幕' }] })
    services.player.duration = async () => 100
    services.player.currentTime = async () => currentTime
    services.player.seek = vi.fn(async (seconds) => { currentTime = seconds })
    services.player.play = vi.fn(async () => { playCount += 1 })
    services.ai.analyze = async () => ({ highlights: [{ startTime: 25, title: '时间轴看点', description: '时间轴说明' }], note: {
      overview: '概览', keyPoints: [{ text: '核心观点', timestamp: 75 }], actionItems: [], summary: '总结',
    } })

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/timeline-marker' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await screen.findAllByText('时间轴看点')

    const marker = screen.getByRole('button', { name: /视频看点标记：00:25/ })
    expect(marker).toBeDefined()
    expect(marker).toHaveClass('timeline-marker')
    expect(marker).toHaveStyle({ left: '25%' })
    expect(screen.getAllByRole('button').filter((button) => button.classList.contains('timeline-marker'))).toHaveLength(1)
    fireEvent.mouseOver(marker)
    expect(screen.getAllByText('时间轴说明').some((element) => element.closest('.timeline-marker-tooltip')?.classList.contains('visible'))).toBe(true)
    fireEvent.click(marker)
    await waitFor(() => expect(screen.getByText('当前时间：00:25')).toBeVisible())
    expect(services.player.seek).toHaveBeenCalledWith(25)
    expect(playCount).toBe(0)
  })

  it('时长不可靠时不绘制看点位置标记', async () => {
    const services = createJourneyServices()
    services.platform.getTranscript = async () => ({ language: '中文', text: 'limited字幕', cues: [{ startTime: 0, endTime: 1, text: 'limited字幕' }] })
    services.player.duration = async () => 0
    services.ai.analyze = async () => ({ highlights: [{ startTime: 25, title: '不可定位看点', description: '不可定位说明' }], note: 'limited笔记' })

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/timeline-marker-limited' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await screen.findByText('不可定位看点')

    expect(screen.queryAllByRole('button').filter((button) => button.classList.contains('timeline-marker'))).toHaveLength(0)
  })
})

describe('视频看点垂直时间轴', () => {
  it('稳定排序且最多十条，负时间和超片长时间显示并 seek clamp 后播放', async () => {
    const services = createJourneyServices()
    services.platform.getTranscript = async () => ({ language: '中文', text: 'timeline字幕', cues: [{ startTime: 0, endTime: 1, text: 'timeline字幕' }] })
    services.player.duration = async () => 60
    services.player.seek = vi.fn(async () => undefined)
    services.player.play = vi.fn(async () => undefined)
    services.ai.analyze = async () => ({ highlights: [
      { startTime: 90, title: '片尾', description: '' },
      { startTime: 5, title: '同秒先', description: '' },
      { startTime: -4, title: '片头', description: '' },
      { startTime: 5, title: '同秒后', description: '' },
      ...[10, 20, 30, 40, 45, 50, 100].map((startTime) => ({ startTime, title: `片段${startTime}`, description: '' })),
    ], note: 'timeline笔记' })
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/timeline' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await screen.findByText('片尾')
    const buttons = screen.getAllByRole('button').filter((button) => button.classList.contains('highlight-item'))
    expect(buttons.map((button) => button.textContent)).toEqual(['00:00片头', '00:05同秒先', '00:05同秒后', '00:10片段10', '00:20片段20', '00:30片段30', '00:40片段40', '00:45片段45', '00:50片段50', '01:00片尾'])
    fireEvent.click(buttons[9])
    await waitFor(() => expect(services.player.play).toHaveBeenCalledTimes(1))
    expect(services.player.seek).toHaveBeenCalledWith(60)
    fireEvent.click(buttons[0])
    await waitFor(() => expect(services.player.play).toHaveBeenCalledTimes(2))
    expect(services.player.seek).toHaveBeenLastCalledWith(0)
  })
})

describe('退出和清除时丢弃迟到分析', () => {
  it('清除一开始便失效在途分析，清除尚未完成也不能重新保存旧结果', async () => {
    const services = createJourneyServices()
    let finishAnalysis!: (result: Awaited<ReturnType<ApplicationServices['ai']['analyze']>>) => void
    let finishClear!: () => void
    services.ai.analyze = vi.fn(() => new Promise<Awaited<ReturnType<ApplicationServices['ai']['analyze']>>>((resolve) => { finishAnalysis = resolve }))
    services.platform.getTranscript = async () => ({ language: '中文', text: 'clear字幕', cues: [{ startTime: 0, endTime: 1, text: 'clear字幕' }] })
    services.persistence = { saveWorkspace: async () => undefined, saveAnalysis: vi.fn(async () => undefined), clearData: () => new Promise<void>((resolve) => { finishClear = resolve }) }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/clear' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
    fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
    finishAnalysis({ highlights: [], note: '不能写回' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(services.persistence.saveAnalysis).not.toHaveBeenCalled()
    finishClear()
    await screen.findByRole('heading', { name: '登录 Easy Note' })
    confirm.mockRestore()
  })
})

describe('字幕尚未就绪时的显式分析意图', () => {
  it('方向键只移动焦点；显式进入 AI tab 后等待字幕再分析一次', async () => {
    const services = createJourneyServices()
    let finishTranscript!: (value: { language: string; text: string; cues: { startTime: number; endTime: number; text: string }[] }) => void
    services.platform.getTranscript = () => new Promise((resolve) => { finishTranscript = resolve })
    services.ai.analyze = vi.fn(async () => ({ highlights: [], note: '就绪笔记' }))
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    const subtitleTab = screen.getByRole('tab', { name: '字幕' })
    fireEvent.keyDown(subtitleTab, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: '视频看点' })).toHaveFocus()
    expect(subtitleTab).toHaveAttribute('aria-selected', 'true')
    expect(services.ai.analyze).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/pending-subtitles' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '测试视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('正在加载字幕…')).toBeVisible()
    expect(services.ai.analyze).not.toHaveBeenCalled()
    finishTranscript({ language: '中文', text: '刚就绪', cues: [{ startTime: 0, endTime: 1, text: '刚就绪' }] })
    expect(await screen.findByRole('heading', { name: '原始视频笔记' })).toBeVisible()
    expect(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
    expect(services.ai.analyze).toHaveBeenCalledTimes(1)
  })
})

describe('视频笔记的媒体身份隔离', () => {
  it('同一 Bilibili 视频不同 content ID 不复用上一分集分析', async () => {
    const services = createJourneyServices()
    let part = 1
    services.platform.openVideo = async (url) => ({ url, title: `分集${part}`, platform: 'Bilibili', platformVideoId: 'BVfixture', platformContentId: String(part) })
    services.platform.getTranscript = async () => ({ language: '中文', text: `字幕${part}`, cues: [{ startTime: 0, endTime: 5, text: `字幕${part}` }] })
    services.ai.analyze = vi.fn(async () => ({ highlights: [], note: `分集${part}笔记` }))
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/bv?p=1' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByText('字幕语言：中文')
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await screen.findByRole('heading', { name: '原始视频笔记' })
    part = 2
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/bv?p=2' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '分集2' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.queryAllByText('分集1笔记')).toHaveLength(0)
    expect(services.ai.analyze).toHaveBeenCalledTimes(2)
    expect(screen.getAllByText('分集2笔记')).toHaveLength(2)
  })
})
