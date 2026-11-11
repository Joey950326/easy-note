import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApplicationServices, PlayerBoundary, PlatformSessionContext, VideoReference } from '../../src/application/ports'
import { BilibiliSubtitleError } from '../../src/platform/bilibili'
import { EasyNoteApp } from '../../src/renderer/App'
import { BilibiliSessionPlayer, type BilibiliMediaBridge, type NativeVideoElement } from '../../src/platform/bilibili-session-player'
import { PublicVideoPlayer } from '../../src/platform/video-player'

const sessionContext: PlatformSessionContext = {
  platform: 'Bilibili',
  partition: 'persist:easy-note-platform-bilibili',
}

const video: VideoReference = {
  url: 'https://www.bilibili.com/video/BV1integration',
  title: '集成视频',
  platform: 'Bilibili',
  platformVideoId: 'BV1integration',
  platformContentId: '123',
}

function mediaElementFixture(onPlay: (seconds: number) => void = () => undefined) {
  const listeners = new Map<string, Set<() => void>>()
  const element = document.createElement('video') as unknown as NativeVideoElement
  let currentTime = 0
  let paused = true
  Object.assign(element, {
    src: '',
    volume: 1,
    muted: false,
    load: vi.fn(),
    play: vi.fn(async () => { onPlay(currentTime); paused = false }),
    pause: vi.fn(() => { paused = true }),
    addEventListener: (type: string, listener: () => void) => {
      const callbacks = listeners.get(type) ?? new Set<() => void>()
      callbacks.add(listener)
      listeners.set(type, callbacks)
    },
    removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
  })
  Object.defineProperty(element, 'currentTime', { configurable: true, get: () => currentTime, set: (value: number) => { currentTime = value } })
  Object.defineProperty(element, 'duration', { configurable: true, value: 120 })
  Object.defineProperty(element, 'paused', { configurable: true, get: () => paused })
  return element
}

function inertPlayer(name: string): PlayerBoundary {
  return {
    name,
    load: vi.fn(async () => undefined),
    play: vi.fn(async () => undefined),
    pause: vi.fn(async () => undefined),
    seek: vi.fn(async () => undefined),
    currentTime: vi.fn(async () => 0),
    duration: vi.fn(async () => 0),
  }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

async function renderHighlightWorkspace() {
  const playedAt: number[] = []
  const element = mediaElementFixture((seconds) => { playedAt.push(seconds) })
  const bridge: BilibiliMediaBridge = {
    open: vi.fn(async () => ({ handle: 'handle-highlight', source: 'easy-note-media://handle-highlight', sourceKind: 'muxed' as const })),
    close: vi.fn(async () => undefined),
  }
  const nativePlayer = new BilibiliSessionPlayer({ bridge, document: { createElement: () => element } })
  const player: PlayerBoundary = new PublicVideoPlayer(inertPlayer('公共 Bilibili'), inertPlayer('YouTube'), nativePlayer, inertPlayer('YouTube 会话'))
  const services: ApplicationServices = {
    platform: {
      name: '离线平台',
      openVideo: async () => video,
      getTranscript: async () => ({ language: '中文', text: '离线字幕', cues: [{ startTime: 10, endTime: 12, text: '离线字幕' }] }),
    },
    platformBrowser: {
      platforms: ['Bilibili', 'YouTube'],
      getSession: async () => ({ platform: 'Bilibili', session: 'opaque-fixture', sessionContext }),
      open: async () => undefined,
      login: async () => ({ platform: 'Bilibili', session: 'opaque-fixture', sessionContext }),
      unbind: async () => undefined,
      selectVideo: async () => video,
    },
    player,
    ai: { name: '离线 AI', analyze: async () => ({ highlights: [{ startTime: 42, title: '关键看点', description: '离线说明' }], note: '离线笔记' }) },
  }
  render(<EasyNoteApp services={services} />)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: video.url } })
  fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
  await screen.findByRole('heading', { name: video.title })
  await screen.findByText('字幕语言：中文')
  fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
  const highlight = await screen.findByRole('button', { name: /00:42关键看点/ })
  return { element, bridge, player, highlight, playedAt, services }
}

describe('Bilibili 字幕与纯媒体播放器集成边界', () => {
  it('暂停态点击视频看点定位后开始播放，不重新打开或关闭媒体', async () => {
    const { element, bridge, highlight, playedAt } = await renderHighlightWorkspace()
    expect(element.paused).toBe(true)
    fireEvent.click(highlight)
    await waitFor(() => expect(element.paused).toBe(false))
    expect(element.currentTime).toBe(42)
    expect(playedAt).toEqual([42])
    expect(bridge.open).toHaveBeenCalledTimes(1)
    expect(bridge.close).not.toHaveBeenCalled()
  })

  it('连续加载新视频只释放旧句柄，设置和 tab 切换不关闭新 video', async () => {
    const { element, bridge, services } = await renderHighlightWorkspace()
    vi.mocked(bridge.open).mockResolvedValueOnce({ handle: 'handle-second', source: 'easy-note-media://handle-second', sourceKind: 'muxed' })
    services.platform.openVideo = async (url) => ({ ...video, url, platformVideoId: 'BVsecond', title: '第二视频' })
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://www.bilibili.com/video/BVsecond' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '第二视频' })
    expect(bridge.close).toHaveBeenCalledWith('handle-highlight')
    expect(bridge.close).not.toHaveBeenCalledWith('handle-second')
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '账户' }))
    expect((element as unknown as HTMLElement).isConnected).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '视频助手' }))
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await screen.findByRole('heading', { name: '原始视频笔记' })
    fireEvent.click(screen.getByRole('button', { name: '播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(bridge.open).toHaveBeenCalledTimes(2)
    expect(bridge.close).not.toHaveBeenCalledWith('handle-second')
  })

  it('看点等待异步 seek 完成才播放', async () => {
    const { element, player, highlight, playedAt } = await renderHighlightWorkspace()
    let finishSeek!: () => void
    const seek = player.seek.bind(player)
    player.seek = (seconds) => new Promise<void>((resolve) => {
      finishSeek = () => { void Promise.resolve(seek(seconds)).then(resolve) }
    })
    fireEvent.click(highlight)
    expect(element.paused).toBe(true)
    expect(playedAt).toEqual([])
    finishSeek()
    await waitFor(() => expect(element.paused).toBe(false))
    expect(playedAt).toEqual([42])
  })

  it('看点播放拒绝在现有错误区域显示', async () => {
    const { element, highlight } = await renderHighlightWorkspace()
    vi.mocked(element.play).mockRejectedValueOnce(new Error('媒体恢复播放失败'))
    fireEvent.click(highlight)
    expect(await screen.findByRole('alert')).toHaveTextContent('媒体恢复播放失败')
    expect(element.currentTime).toBe(42)
    expect(element.paused).toBe(true)
  })

  it('看点 seek 拒绝时显示错误且不从旧时间开始播放', async () => {
    const { element, player, highlight, playedAt } = await renderHighlightWorkspace()
    player.seek = async () => { throw new Error('媒体跳转失败') }
    fireEvent.click(highlight)
    expect(await screen.findByRole('alert')).toHaveTextContent('媒体跳转失败')
    expect(element.currentTime).toBe(0)
    expect(playedAt).toEqual([])
  })

  it('手工跳转、进度条和字幕点击保持暂停，不隐式开始播放', async () => {
    const { element, playedAt } = await renderHighlightWorkspace()
    fireEvent.change(screen.getByRole('spinbutton', { name: '跳转时间（秒）' }), { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    await waitFor(() => expect(screen.getByText('当前时间：00:25')).toBeVisible())
    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '30' } })
    await waitFor(() => expect(screen.getByText('当前时间：00:30')).toBeVisible())
    fireEvent.click(screen.getByRole('tab', { name: '字幕' }))
    fireEvent.click(screen.getByRole('button', { name: /00:10离线字幕/ }))
    await waitFor(() => expect(screen.getByText('当前时间：00:10')).toBeVisible())
    expect(element.paused).toBe(true)
    expect(playedAt).toEqual([])
  })

  it('绑定态 Bilibili 选择原生 video 播放器，切换时释放旧 opaque 句柄', async () => {
    const handles = ['handle-integration-1', 'handle-integration-2']
    const bridge: BilibiliMediaBridge = {
      open: vi.fn(async () => ({ handle: handles.shift()!, source: `easy-note-media://${handles.length ? 'handle-integration-1' : 'handle-integration-2'}`, sourceKind: 'muxed' as const })),
      close: vi.fn(async () => undefined),
    }
    const player = new BilibiliSessionPlayer({ bridge, document: { createElement: () => mediaElementFixture() } })
    const publicPlayer = new PublicVideoPlayer(inertPlayer('公共 Bilibili'), inertPlayer('YouTube'), player, inertPlayer('YouTube 会话'))
    const container = document.createElement('div')

    await publicPlayer.load(video, sessionContext)
    const unmount = publicPlayer.mount(container)
    expect(container.querySelector('video')).toBeTruthy()
    expect(container.querySelector('webview')).toBeNull()
    await publicPlayer.load({ ...video, url: `${video.url}?p=2` }, sessionContext)
    unmount()
    expect(bridge.close).toHaveBeenCalledWith('handle-integration-1')
    expect(bridge.close).toHaveBeenCalledWith('handle-integration-2')
  })

  it('字幕权限失败显示可识别提示，同时保留已加载的纯视频区域', async () => {
    const platformPlayer = inertPlayer('Bilibili 原生视频')
    const services: ApplicationServices = {
      platform: {
        name: 'Bilibili',
        openVideo: async (url) => ({ ...video, url }),
        getTranscript: async () => { throw new BilibiliSubtitleError('login-required', '内部错误不应直接成为 UI 契约') },
      },
      player: platformPlayer,
      ai: { name: '测试 AI', analyze: async () => ({ highlights: [], note: 'note' }) },
    }
    render(<EasyNoteApp services={services} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: video.url } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: video.title })).toBeVisible()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('字幕需要登录或当前会话无权访问'))
    expect(screen.getByLabelText('视频播放画面')).toBeVisible()
  })
})
