import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import type { ApplicationServices } from '@en-app/ports'
import { YouTubePublicPlatform } from '@en-platform/youtube/youtube'
import { YouTubePublicPlayer } from '@en-platform/youtube/youtube-player'
import { ElectronPlatformBrowser } from '@en-platform/common/platform-browser'
import { DeepSeekAiService } from '@en-app/deepseek'
import { ElectronSessionPlayer } from '@en-platform/common/electron-session-player'
import { PublicVideoPlayer } from '@en-platform/common/video-player'
import { loadWorkspaceVideo } from './workspace-load-helpers'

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

function expandNoteEntry() {
  const toggle = screen.getByLabelText('笔记条目').querySelector('.note-entry-summary') as HTMLButtonElement | null
  if (toggle && toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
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
    loadWorkspaceVideo('https://www.bilibili.com/video/BV19P4i68Eqg/')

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

    fireEvent.click(screen.getByRole('button', { name: '账户：user' }))
    fireEvent.click(screen.getByRole('button', { name: '退出当前账户' }))

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()
  })

  it('登录后展示应用导航和网页浏览首页，不展示视频内容栏', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('navigation', { name: '应用导航' })).toBeVisible()
    for (const name of ['笔记工作区', '设置', '账户：user']) {
      const button = screen.getByRole('button', { name })
      expect(button).toBeVisible()
      expect(button.className).toContain('app-rail-btn')
    }
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频内容栏' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '网页浏览' })).toBeVisible()
    const videoUrl = screen.getByRole('textbox', { name: '浏览地址' })
    expect(videoUrl).toBeVisible()
    fireEvent.change(videoUrl, { target: { value: 'https://www.youtube.com/watch?v=test' } })
    expect(videoUrl).toHaveValue('https://www.youtube.com/watch?v=test')
  })

  it('可以在笔记工作区和账户设置之间切换并保留视频区域', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))

    fireEvent.click(screen.getByRole('button', { name: '账户' }))
    expect(screen.getByRole('dialog', { name: '设置对话框' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '账户' })).toBeVisible()
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))

    expect(screen.queryByRole('dialog', { name: '设置对话框' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '网页浏览' })).toBeVisible()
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
    loadWorkspaceVideo('https://fixture.test/video/controlled-player')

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
    loadWorkspaceVideo('https://fixture.test/video/unified-surface')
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

  it('进度条下方播放组件可前进后退并切换播放', async () => {
    let currentTime = 30
    let playCount = 0
    let pauseCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '传输控制测试', platform: '测试平台' })
    services.player.play = async () => { playCount += 1 }
    services.player.pause = async () => { pauseCount += 1 }
    services.player.seek = async (seconds) => { currentTime = seconds }
    services.player.currentTime = async () => currentTime
    services.player.duration = async () => 125

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/video/transport')
    await waitFor(() => expect(screen.getByRole('heading', { name: '传输控制测试' })).toBeVisible())

    fireEvent.click(screen.getByRole('button', { name: '倒退 10 秒' }))
    await waitFor(() => expect(currentTime).toBe(20))
    fireEvent.click(screen.getByRole('button', { name: '前进 1 分钟' }))
    await waitFor(() => expect(currentTime).toBe(80))
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(playCount).toBe(1))
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(pauseCount).toBe(1))
    expect(screen.queryByRole('button', { name: '播放' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '暂停' })).not.toBeInTheDocument()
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
    loadWorkspaceVideo('https://fixture.test/video/controlled-player')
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
    loadWorkspaceVideo('https://fixture.test/video/unknown-duration')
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
    loadWorkspaceVideo('https://fixture.test/video/metadata-duration')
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
    loadWorkspaceVideo('https://fixture.test/not-supported')

    expect(await screen.findByRole('alert')).toHaveTextContent('不支持的视频 URL')
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    expect(screen.getByRole('button', { name: '视频播放' })).toBeDisabled()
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
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1fixture')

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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=ytfixture')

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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=time-sync')
    expect(await screen.findByRole('heading', { name: '时间同步视频' })).toBeVisible()

    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'infoDelivery', id: 1, channel: 'widget', info: { currentTime: 37, duration: 125 } }) } as unknown as MessageEvent))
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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=error-fixture')
    expect(await screen.findByRole('heading', { name: '保留数据的 YouTube 视频' })).toBeVisible()
    expect(screen.getByText('已有字幕')).toBeVisible()

    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onError', id: 1, channel: 'widget', info: 150 }) } as unknown as MessageEvent))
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
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1malformed')
    expect(await screen.findByRole('heading', { name: '畸形响应测试视频' })).toBeVisible()

    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(await screen.findByText('分析失败：DeepSeek 视频看点格式无效', {}, { timeout: 5000 })).toBeVisible()
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'), { timeout: 5000 })
    expect(screen.getByRole('button', { name: '重试分析' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '畸形响应测试视频' })).toBeVisible()

    services.ai = new DeepSeekAiService({
      apiKey: 'fixture-key',
      fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        highlights: [{ startTime: 12, title: '恢复后的看点', description: '说明' }],
        note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' },
      }) } }] }), { status: 200 }),
    })
    fireEvent.click(screen.getByRole('button', { name: '重试分析' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('恢复后的看点')).toBeVisible()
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
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1analysis')
    expect(await screen.findByRole('heading', { name: '待分析的 Bilibili 视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()

    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('分析失败：AI 暂时不可用')).toBeVisible()
    expect(screen.getByRole('button', { name: '重试分析' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '重试分析' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(await screen.findByText('关键转折')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /00:42关键转折/ }))
    await waitFor(() => expect(screen.getByText('当前时间：00:42')).toBeVisible())
    fireEvent.click(screen.getByRole('button', { name: /视频看点标记：00:42/ }))
    await waitFor(() => expect(currentTime).toBe(42))

    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('一个值得实践的方法。')).toBeVisible()
    expect(screen.queryByText('视频介绍一种有效的方法。')).not.toBeInTheDocument()
    expandNoteEntry()
    expect(screen.getByText('视频介绍一种有效的方法。')).toBeVisible()
    expect(screen.getByText('核心方法可以拆成几个步骤。')).toBeVisible()
    expect(screen.getByText('实践这个方法')).toBeVisible()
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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=ytanalysis')

    expect(await screen.findByRole('heading', { name: 'YouTube 待分析视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))

    expect(await screen.findByRole('button', { name: /01:15YouTube 关键转折/ })).toBeVisible()
    expect(analyzeInput).toEqual({ platform: 'YouTube', transcript: 'YouTube 第一段字幕\nYouTube 第二段字幕' })
    fireEvent.click(screen.getByRole('button', { name: /01:15YouTube 关键转折/ }))
    await waitFor(() => expect(screen.getByText('当前时间：01:15')).toBeVisible())

    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('YouTube 视频一句话总结。')).toBeVisible()
    expandNoteEntry()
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
    loadWorkspaceVideo('https://fixture.test/video/highlight-refresh')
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
    loadWorkspaceVideo(url)
    await screen.findByRole('heading', { name: '可刷新视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByText('旧分析 1')).toBeVisible()

    loadWorkspaceVideo(url)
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
    loadWorkspaceVideo('https://fixture.test/video/note-layout')
    await screen.findByRole('heading', { name: '笔记布局测试视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))

    expect(screen.getByRole('tabpanel')).toHaveClass('note-tab-viewport')
    const thread = screen.getByRole('list', { name: '视频笔记线程' })
    const entry = screen.getByRole('article', { name: '笔记条目' })
    const dock = screen.getByRole('region', { name: '笔记对话' })
    expect(thread.firstElementChild).toContainElement(entry)
    expect(within(entry).getByText('AI 摘要')).toBeVisible()
    expect(within(entry).getByRole('button', { expanded: false })).toBeVisible()
    expect(within(entry).getByRole('button', { name: '查看完整内容' })).toBeVisible()
    expect(within(dock).getByRole('textbox', { name: '向 AI 提问' })).not.toHaveAttribute('maxlength')
    expect(thread.nextElementSibling).toBe(dock)
  })

  it('视频笔记默认折叠概览，Enter 发送且 Shift+Enter 不换行发送', async () => {
    let asked = ''
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '键盘测试视频', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.ai.analyze = async () => ({ highlights: [], note: { overview: '键盘概览', keyPoints: [], actionItems: [], summary: '键盘总结' } })
    services.ai.ask = async ({ question }) => { asked = question; return '键盘回答' }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/keyboard')
    await screen.findByRole('heading', { name: '键盘测试视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.getByText('键盘总结')).toBeVisible()
    expect(screen.queryByText('键盘概览')).not.toBeInTheDocument()
    expandNoteEntry()
    expect(screen.getByText('键盘概览')).toBeVisible()

    const input = screen.getByRole('textbox', { name: '向 AI 提问' })
    fireEvent.change(input, { target: { value: '第一行\n第二行' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(asked).toBe('')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText('键盘回答')).toBeVisible()
    expect(asked).toBe('第一行\n第二行')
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
    loadWorkspaceVideo('https://www.bilibili.com/video/BVconversation')
    expect(await screen.findByRole('heading', { name: '对话测试视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频笔记' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('原始总结')).toBeVisible()
    expect(screen.queryByText('原始概览')).not.toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: '向 AI 提问' }), { target: { value: '这个方法如何实践？' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('对话失败：AI 对话暂时不可用')).toBeVisible()
    expect(screen.getByRole('button', { name: '重试提问' })).toBeVisible()
    expect(screen.getAllByText('这个方法如何实践？')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '重试提问' }))

    const answer = await screen.findByText('回答：这个方法如何实践？')
    expect(answer).toBeVisible()
    expect(within(answer.closest('li')!).getByText('AI', { exact: true })).toBeVisible()
    expect(within(screen.getByText('这个方法如何实践？').closest('li')!).getByText('你', { exact: true })).toBeVisible()
    expandNoteEntry()
    expect(screen.getByText('原始概览')).toBeVisible()
    expect(screen.getByText('原始总结')).toBeVisible()
    expect(screen.getAllByText('这个方法如何实践？')).toHaveLength(1)
  })

  it('没有视频笔记时不调用整理笔记模型', async () => {
    const tidyNote = vi.fn()
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '无笔记技能测试', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.ai.analyze = async () => { throw new Error('分析失败') }
    ;(services.ai as typeof services.ai & { tidyNote: typeof tidyNote }).tidyNote = tidyNote

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/no-note-tidy')
    await screen.findByRole('heading', { name: '无笔记技能测试' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('分析失败'))

    const input = screen.getByRole('textbox', { name: '向 AI 提问' })
    fireEvent.change(input, { target: { value: '/整理笔记' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))

    expect(await screen.findByText('请先做视频分析')).toBeVisible()
    expect(tidyNote).not.toHaveBeenCalled()
  })

  it('整段 /整理笔记 会整理笔记、写入对话且保持条目折叠', async () => {
    const tidyNote = vi.fn(async () => ({
      overview: '整理后概览',
      keyPoints: [{ text: '整理观点' }],
      actionItems: ['整理行动'],
      summary: '整理后总结',
    }))
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '整理技能测试', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.ai.analyze = async () => ({ highlights: [{ startTime: 1, title: '保留看点', description: '说明' }], note: { overview: '原始概览', keyPoints: [], actionItems: [], summary: '原始总结' } })
    ;(services.ai as typeof services.ai & { tidyNote: typeof tidyNote }).tidyNote = tidyNote

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/tidy-skill')
    await screen.findByRole('heading', { name: '整理技能测试' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.getByText('原始总结')).toBeVisible()
    expect(screen.queryByText('原始概览')).not.toBeInTheDocument()

    const input = screen.getByRole('textbox', { name: '向 AI 提问' })
    fireEvent.change(input, { target: { value: '/整理笔记' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(await screen.findByText('整理后总结')).toBeVisible()
    expect(screen.getAllByText('/整理笔记')).toHaveLength(1)
    expect(await screen.findByText(/## 内容概览[\s\S]*整理后概览/)).toBeVisible()
    expect(screen.queryByText('原始概览')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByText('保留看点')).toBeVisible()
    expect(tidyNote).toHaveBeenCalledTimes(1)
  })

  it('取消整理后笔记与对话保持不变', async () => {
    let finishTidy!: (value: { overview: string; keyPoints: readonly []; actionItems: readonly []; summary: string }) => void
    const tidyNote = vi.fn(() => new Promise<{ overview: string; keyPoints: readonly []; actionItems: readonly []; summary: string }>((resolve) => { finishTidy = resolve }))
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '取消整理测试', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.ai.analyze = async () => ({ highlights: [], note: { overview: '取消前概览', keyPoints: [], actionItems: [], summary: '取消前总结' } })
    ;(services.ai as typeof services.ai & { tidyNote: typeof tidyNote }).tidyNote = tidyNote

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/tidy-cancel')
    await screen.findByRole('heading', { name: '取消整理测试' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))

    const input = screen.getByRole('textbox', { name: '向 AI 提问' })
    fireEvent.change(input, { target: { value: '/整理笔记' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByRole('status')).toHaveTextContent('整理中…')
    fireEvent.click(screen.getByRole('button', { name: '取消整理' }))
    finishTidy({ overview: '不应写入', keyPoints: [], actionItems: [], summary: '不应写入总结' })
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(screen.getByText('取消前总结')).toBeVisible()
    expect(screen.queryByText('不应写入总结')).not.toBeInTheDocument()
    expect(screen.queryByText('/整理笔记')).not.toBeInTheDocument()
  })

  it('单独输入 / 时按 Enter 不发送', async () => {
    const tidyNote = vi.fn()
    let asked = ''
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '技能菜单测试', platform: 'Bilibili', duration: 120 })
    services.platform.getTranscript = async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 3, text: '字幕' }] })
    services.ai.analyze = async () => ({ highlights: [], note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' } })
    ;(services.ai as typeof services.ai & { tidyNote: typeof tidyNote }).tidyNote = tidyNote
    services.ai.ask = async ({ question }) => { asked = question; return '回答' }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/skill-slash')
    await screen.findByRole('heading', { name: '技能菜单测试' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))

    const input = screen.getByRole('textbox', { name: '向 AI 提问' })
    fireEvent.change(input, { target: { value: '/' } })
    expect(screen.getByRole('list', { name: '笔记技能' })).toBeVisible()
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(tidyNote).not.toHaveBeenCalled()
    expect(asked).toBe('')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=regenerate')
    expect(await screen.findByRole('heading', { name: '重新生成测试视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频笔记' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('第一次总结')).toBeVisible()

    confirm.mockReturnValue(false)
    fireEvent.click(screen.getByRole('button', { name: '重新生成视频笔记' }))
    expect(confirm).toHaveBeenCalledWith('重新生成将替换当前视频看点和视频笔记，并清空笔记对话。正在进行的回答也会取消。是否继续？')
    expect(analyzeCount).toBe(1)
    expect(screen.getByText('第一次总结')).toBeVisible()

    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '重新生成视频笔记' }))
    expect(await screen.findByRole('tab', { name: '视频笔记' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('覆盖后的总结')).toBeVisible()
    expandNoteEntry()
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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=yt-no-captions')

    expect(await screen.findByRole('alert')).toHaveTextContent('视频没有可用字幕')
    expect(screen.getByRole('heading', { name: 'YouTube 无字幕视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByRole('button', { name: '需要字幕才能分析' })).toBeDisabled()
  })

  it('设置页展示 Bilibili 和 YouTube 平台绑定状态', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))

    const panel = within(screen.getByRole('dialog', { name: '设置对话框' }))
    expect(panel.getByText('Bilibili')).toBeVisible()
    expect(panel.getByText('YouTube')).toBeVisible()
    expect(panel.getAllByText('绑定状态：未绑定')).toHaveLength(2)
  })

  it('在工作区网页浏览后加载视频并自动解析 Bilibili content ID', async () => {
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
        selectVideo: async (platform) => { calls.push(`select:${platform}`); throw new Error('unused') },
        getSession: async () => ({ platform: 'Bilibili' as const, session: 'opaque-fixture-session', sessionContext }),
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
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认 Bilibili 绑定' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }))
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1selected')

    expect(await screen.findByRole('heading', { name: '浏览选择的视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(transcriptVideo).toMatchObject({ platformVideoId: 'BV1selected', platformContentId: '42' })
    expect(openedContext).toEqual(sessionContext)
    expect(transcriptContext).toEqual(sessionContext)
    expect(playerContext).toEqual(sessionContext)
    expect(calls).toEqual(['login:Bilibili'])
  })

  it('未绑定平台账号时仍允许加载公开视频', async () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    loadWorkspaceVideo('https://www.youtube.com/watch?v=publicfixture')

    expect(await screen.findByRole('heading', { name: '测试视频' })).toBeVisible()
  })

  it('未绑定 Bilibili 时加载视频仍传递平台分区上下文', async () => {
    let openVideoContext: unknown
    const bilibiliPartition = 'persist:easy-note-platform-bilibili'
    const services = {
      ...createJourneyServices(),
      platform: {
        ...createJourneyServices().platform,
        openVideo: async (url: string, context?: unknown) => {
          openVideoContext = context
          return {
            url,
            title: '未绑定时的 B 站视频',
            platform: 'Bilibili',
            platformVideoId: 'BV1unbound',
            platformContentId: '1',
          }
        },
      },
      platformBrowser: {
        platforms: ['Bilibili', 'YouTube'],
        open: async () => undefined,
        login: async () => ({ platform: 'Bilibili' as const, session: 'opaque-fixture-session' }),
        selectVideo: async () => null,
        getSession: async () => null,
        unbind: async () => undefined,
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1unbound')

    expect(await screen.findByRole('heading', { name: '未绑定时的 B 站视频' })).toBeVisible()
    expect(openVideoContext).toEqual({ platform: 'Bilibili', partition: bilibiliPartition })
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
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认 Bilibili 绑定' }))
    expect(await screen.findByText(/已绑定/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1bound')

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
        login: async () => {
          if (expired) throw new Error('平台会话已过期，请重新登录 Bilibili')
          return { platform: 'Bilibili', session: 'opaque-fixture-session' }
        },
        selectVideo: async () => ({ url: 'https://www.bilibili.com/video/BV1selected', title: '已有工作区视频', platform: 'Bilibili', duration: 120 }),
        getSession: async () => expired ? { platform: 'Bilibili', session: 'expired-fixture-session', expired: true } : null,
        unbind: async () => undefined,
      },
    } as ApplicationServices

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/video/existing-workspace')
    expect(await screen.findByRole('heading', { name: '测试视频' })).toBeVisible()

    expired = true
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认 Bilibili 绑定' }))

    expect(await within(screen.getByRole('dialog', { name: '设置对话框' })).findByRole('alert')).toHaveTextContent('平台会话已过期，请重新登录 Bilibili')
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }))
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
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认 Bilibili 绑定' }))
    await waitFor(() => expect(localStorage.getItem('easy-note.platform-sessions')).toContain('opaque-restart-session'))
    firstRender.unmount()

    render(<EasyNoteApp services={services} />)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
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
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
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
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认 Bilibili 绑定' }))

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
    loadWorkspaceVideo('https://www.bilibili.com/video/BVfullnote')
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
    loadWorkspaceVideo('https://www.youtube.com/watch?v=export-failure')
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
    loadWorkspaceVideo('https://fixture.test/recover')
    expect(await screen.findByRole('heading', { name: '可恢复视频' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await screen.findByRole('tab', { name: '视频看点' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    fireEvent.change(screen.getByRole('textbox', { name: '向 AI 提问' }), { target: { value: '如何复习？' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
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
    expect(screen.getByText('恢复总结')).toBeVisible()
    expandNoteEntry()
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
    loadWorkspaceVideo('https://www.bilibili.com/video/BV1nosubtitle')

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
    expect(screen.queryByRole('tablist', { name: '视频内容' })).not.toBeInTheDocument()
    loadWorkspaceVideo('https://fixture.test/video')
    await screen.findByRole('button', { name: /00:05字幕fixture/ })
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['字幕', '视频看点', '视频笔记'])
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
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
    loadWorkspaceVideo('https://fixture.test/a')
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
    const notePanel = document.getElementById('panel-note')!
    fireEvent.click(within(notePanel).getByRole('button', { name: '重试分析' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(await within(notePanel).findByText('重试成功')).toBeVisible()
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
    loadWorkspaceVideo('https://fixture.test/b')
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

describe('设置子菜单保持笔记工作区挂载', () => {
  it('工作区网页浏览与设置对话框不重载或关闭当前播放器', async () => {
    const services = createJourneyServices()
    const close = vi.fn()
    services.player.mount = vi.fn(() => close)
    services.player.load = vi.fn(async () => undefined)
    services.platform.getTranscript = async () => ({ language: '中文', text: '设置fixture', cues: [{ startTime: 0, endTime: 5, text: '设置fixture' }] })
    services.platformBrowser = { platforms: ['Bilibili', 'YouTube'], getSession: async () => null, open: vi.fn(async () => undefined), login: async () => ({ platform: 'Bilibili', session: 'fixture' }), unbind: async () => undefined, selectVideo: async () => ({ url: 'https://fixture.test/selected', title: 'selected', platform: 'Bilibili' }) }
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    loadWorkspaceVideo('https://fixture.test/current')
    await screen.findByText('字幕语言：中文')
    const playerSurface = screen.getByLabelText('视频播放画面')
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute('aria-expanded', 'true')
    for (const name of ['平台管理', '字幕偏好', 'AI 配置', '账户', '本地数据']) expect(screen.getByRole('button', { name })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '在工作区打开 Bilibili' }))
    expect(screen.getByLabelText('视频播放画面')).toBe(playerSurface)
    expect(close).not.toHaveBeenCalled()
    expect(services.player.load).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '返回播放页' }))
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await screen.findByText('AI 没有生成可用看点。')
    expect(close).not.toHaveBeenCalled()
    expect(services.player.load).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.keyDown(screen.getByRole('button', { name: '平台管理' }), { key: 'Escape' })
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
    loadWorkspaceVideo('https://fixture.test/timeline-marker')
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
    loadWorkspaceVideo('https://fixture.test/timeline-marker-limited')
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
    loadWorkspaceVideo('https://fixture.test/timeline')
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
    loadWorkspaceVideo('https://fixture.test/clear')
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
    loadWorkspaceVideo('https://fixture.test/pending-subtitles')
    await screen.findByRole('heading', { name: '测试视频' })
    const subtitleTab = screen.getByRole('tab', { name: '字幕' })
    fireEvent.keyDown(subtitleTab, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: '视频看点' })).toHaveFocus()
    expect(subtitleTab).toHaveAttribute('aria-selected', 'true')
    expect(services.ai.analyze).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('正在加载字幕…')).toBeVisible()
    expect(services.ai.analyze).not.toHaveBeenCalled()
    finishTranscript({ language: '中文', text: '刚就绪', cues: [{ startTime: 0, endTime: 1, text: '刚就绪' }] })
    expect(await screen.findByLabelText('笔记条目')).toBeVisible()
    expect(screen.getByText('就绪笔记')).toBeVisible()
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
    loadWorkspaceVideo('https://fixture.test/bv?p=1')
    await screen.findByText('字幕语言：中文')
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await screen.findByLabelText('笔记条目')
    expect(screen.getByText('分集1笔记')).toBeVisible()
    part = 2
    loadWorkspaceVideo('https://fixture.test/bv?p=2')
    await screen.findByRole('heading', { name: '分集2' })
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.queryAllByText('分集1笔记')).toHaveLength(0)
    expect(services.ai.analyze).toHaveBeenCalledTimes(2)
    expect(screen.getByText('分集2笔记')).toBeVisible()
    expandNoteEntry()
    expect(screen.getAllByText('分集2笔记')).toHaveLength(2)
  })
})
