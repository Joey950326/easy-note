import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApplicationServices, PlayerBoundary, PlatformSessionContext, VideoReference } from '@en-app/ports'
import { BilibiliSubtitleError } from '@en-platform/bilibili/bilibili'
import { EasyNoteApp } from '@en-ui/renderer/App'
import { BilibiliSessionPlayer, type BilibiliMediaBridge, type NativeVideoElement } from '@en-platform/bilibili/bilibili-session-player'
import { PublicVideoPlayer } from '@en-platform/common/video-player'
import { loadWorkspaceVideo } from './workspace-load-helpers'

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

function mediaElementFixture(onPlay: (seconds: number) => void = () => undefined, options?: { holdSeekMs?: number; pauseOnSeek?: boolean }) {
  const listeners = new Map<string, Set<() => void>>()
  const element = document.createElement('video') as unknown as NativeVideoElement
  let currentTime = 0
  let paused = true
  let seeking = false
  let seekToken = 0
  const emit = (type: string) => listeners.get(type)?.forEach((listener) => listener())
  Object.assign(element, {
    src: '',
    volume: 1,
    muted: false,
    load: vi.fn(),
    play: vi.fn(async () => {
      if (seeking) throw new DOMException('The play() request was interrupted by a new load request.', 'AbortError')
      onPlay(currentTime)
      paused = false
    }),
    pause: vi.fn(() => { paused = true }),
    addEventListener: (type: string, listener: () => void) => {
      const callbacks = listeners.get(type) ?? new Set<() => void>()
      callbacks.add(listener)
      listeners.set(type, callbacks)
    },
    removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
  })
  Object.defineProperty(element, 'currentTime', {
    configurable: true,
    get: () => currentTime,
    set: (value: number) => {
      currentTime = value
      if (options?.pauseOnSeek) paused = true
      if (!options?.holdSeekMs) return
      seeking = true
      const token = ++seekToken
      setTimeout(() => {
        if (token !== seekToken) return
        seeking = false
        emit('seeked')
      }, options.holdSeekMs)
    },
  })
  Object.defineProperty(element, 'duration', { configurable: true, value: 120 })
  Object.defineProperty(element, 'paused', { configurable: true, get: () => paused })
  Object.defineProperty(element, 'seeking', { configurable: true, get: () => seeking })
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

beforeEach(() => { vi.stubGlobal('confirm', vi.fn(() => true)) })
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

async function renderHighlightWorkspace(persistence?: ApplicationServices['persistence'], highlights = [{ startTime: 42, title: '关键看点', description: '离线说明' }], mediaOptions?: { holdSeekMs?: number; pauseOnSeek?: boolean }) {
  const playedAt: number[] = []
  const element = mediaElementFixture((seconds) => { playedAt.push(seconds) }, mediaOptions)
  const bridge: BilibiliMediaBridge = {
    open: vi.fn(async () => ({ handle: 'handle-highlight', source: 'easy-note-media://handle-highlight', sourceKind: 'muxed' as const })),
    close: vi.fn(async () => undefined),
  }
  const nativePlayer = new BilibiliSessionPlayer({ bridge, document: { createElement: () => element } })
  const player: PlayerBoundary = new PublicVideoPlayer(inertPlayer('公共 Bilibili'), inertPlayer('YouTube'), nativePlayer, inertPlayer('YouTube 会话'))
  const services: ApplicationServices = {
    persistence,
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
    ai: { name: '离线 AI', analyze: async () => ({ highlights, note: '离线笔记' }) },
  }
  render(<EasyNoteApp services={services} />)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  loadWorkspaceVideo(video.url)
  await screen.findByRole('heading', { name: video.title })
  await screen.findByText('字幕语言：中文')
  fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
  const highlight = await screen.findByRole('button', { name: /00:42关键看点/ })
  return { element, bridge, player, highlight, playedAt, services }
}

const interruption = 'The play() request was interrupted by a call to pause().'

function pendingNativePlay(element: NativeVideoElement) {
  const rejected: DOMException[] = []
  const originalPause = element.pause.bind(element)
  let rejectPlay: ((error: DOMException) => void) | undefined
  vi.mocked(element.play).mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectPlay = reject }))
  element.pause = vi.fn(() => {
    originalPause()
    if (rejectPlay) {
      const error = new DOMException(interruption, 'AbortError')
      rejected.push(error)
      rejectPlay(error)
      rejectPlay = undefined
    }
  })
  return rejected
}

describe('Bilibili 字幕与纯媒体播放器集成边界', () => {
  it('元数据 pending 时清数据失败，保留 A 的播放暂停和 seek，丢弃迟到 B', async () => {
    const persistence = {
      saveWorkspace: vi.fn(async (_video: VideoReference) => undefined),
      clearData: vi.fn(async () => { throw new Error('清除失败：数据库锁定') }),
    }
    const { element, bridge, services } = await renderHighlightWorkspace(persistence)
    let finishMetadata!: (value: VideoReference) => void
    services.platform.openVideo = vi.fn(() => new Promise<VideoReference>((resolve) => { finishMetadata = resolve }))
    loadWorkspaceVideo('https://www.bilibili.com/video/BVsecond')
    await waitFor(() => expect(finishMetadata).toBeTypeOf('function'))
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    expect(screen.getByRole('button', { name: '开始播放' })).toBeDisabled()
    expect(screen.queryByRole('slider', { name: '播放进度' })).not.toBeInTheDocument()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
    fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('清除失败：数据库锁定')
    fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '返回播放页' }))
    expect(screen.getByRole('heading', { name: video.title })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled()
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(true))
    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '25' } })
    await waitFor(() => expect(screen.getByText('当前时间：00:25')).toBeVisible())
    await act(async () => { finishMetadata({ ...video, title: '迟到 B', platformVideoId: 'BVsecond' }) })
    expect(screen.queryByRole('heading', { name: '迟到 B' })).not.toBeInTheDocument()
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled()
    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '30' } })
    await waitFor(() => expect(element.currentTime).toBe(30))
    expect(bridge.open).toHaveBeenCalledTimes(1)
    expect(bridge.close).not.toHaveBeenCalled()
    expect(persistence.saveWorkspace).toHaveBeenCalledTimes(1)
    expect(persistence.saveWorkspace).toHaveBeenCalledWith(video, expect.objectContaining({ language: '中文' }))
  })

  it.each(['返回', '失败'] as const)('清数据失败后 C 媒体 pending，迟到 B %s 不得解锁 C', async (outcome) => {
    const persistence = {
      saveWorkspace: vi.fn(async (_video: VideoReference) => undefined),
      clearData: async () => { throw new Error('清除失败') },
    }
    const { services, bridge, element } = await renderHighlightWorkspace(persistence)
    let finishB!: (value: VideoReference) => void
    let rejectB!: (cause: Error) => void
    services.platform.openVideo = () => new Promise<VideoReference>((resolve, reject) => { finishB = resolve; rejectB = reject })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(finishB).toBeTypeOf('function'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
    fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('清除失败')
    fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
    let finishC!: () => void
    const videoC = { ...video, title: '新 C', platformVideoId: 'BVthird' }
    services.platform.openVideo = async () => videoC
    vi.mocked(bridge.open).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => { finishC = resolve })
      return { handle: 'handle-C', source: 'easy-note-media://handle-C', sourceKind: 'muxed' }
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(finishC).toBeTypeOf('function'))
    await act(async () => {
      if (outcome === '返回') finishB({ ...video, title: '迟到 B', platformVideoId: 'BVsecond' })
      else rejectB(new Error('迟到 B 失败'))
    })
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(async () => { finishC() })
    await screen.findByRole('heading', { name: '新 C' })
    await waitFor(() => expect(screen.getByRole('button', { name: '加载视频' })).toBeEnabled())
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(persistence.saveWorkspace.mock.calls.map(([savedVideo]) => savedVideo)).toEqual([video, videoC])
    expect(bridge.close).not.toHaveBeenCalledWith('handle-C')
  })

  it.each(['清除成功', '退出登录'] as const)('元数据 pending 后%s，不保留 A 或保存迟到 B，不解锁新 mount 的 C', async (exit) => {
    const persistence = { saveWorkspace: vi.fn(async (_video: VideoReference) => undefined), clearData: vi.fn(async () => undefined) }
    const { services, bridge } = await renderHighlightWorkspace(persistence)
    let finishB!: (value: VideoReference) => void
    services.platform.openVideo = () => new Promise<VideoReference>((resolve) => { finishB = resolve })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(finishB).toBeTypeOf('function'))
    if (exit === '清除成功') {
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      fireEvent.click(screen.getByRole('button', { name: '设置' }))
      fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
      fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
    } else {
      fireEvent.click(screen.getByRole('button', { name: '账户：user' }))
      fireEvent.click(screen.getByRole('button', { name: '退出当前账户' }))
    }
    await screen.findByRole('heading', { name: '登录 Easy Note' })
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(screen.queryByRole('heading', { name: video.title })).not.toBeInTheDocument()
    expect(screen.queryByText('字幕语言：中文')).not.toBeInTheDocument()
    let finishC!: (value: VideoReference) => void
    services.platform.openVideo = () => new Promise<VideoReference>((resolve) => { finishC = resolve })
    loadWorkspaceVideo('https://www.bilibili.com/video/BVthird')
    await waitFor(() => expect(finishC).toBeTypeOf('function'))
    await act(async () => { finishB({ ...video, title: '迟到 B', platformVideoId: 'BVsecond' }) })
    expect(screen.queryByRole('heading', { name: '迟到 B' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '播放' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '加载中…' })).toHaveAttribute('aria-busy', 'true')
    await act(async () => { finishC({ ...video, title: '新 mount C', platformVideoId: 'BVthird' }) })
    await screen.findByRole('heading', { name: '新 mount C' })
    await waitFor(() => expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled())
    expect(bridge.open).toHaveBeenCalledTimes(2)
    expect(persistence.saveWorkspace.mock.calls.map(([savedVideo]) => savedVideo.title)).toEqual([video.title, '新 mount C'])
  })

  it('pending play 切换视频取消旧动作，不污染新视频，切换后播放有效', async () => {
    const { element, bridge, services } = await renderHighlightWorkspace()
    const rejected = pendingNativePlay(element)
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    vi.mocked(bridge.open).mockResolvedValueOnce({ handle: 'handle-second', source: 'easy-note-media://handle-second', sourceKind: 'muxed' })
    services.platform.openVideo = async (url) => ({ ...video, url, platformVideoId: 'BVsecond', title: '第二视频' })
    loadWorkspaceVideo('https://www.bilibili.com/video/BVsecond')
    await screen.findByRole('heading', { name: '第二视频' })
    await waitFor(() => expect(screen.getByRole('button', { name: '加载视频' })).toBeEnabled())
    expect(rejected[0]).toMatchObject({ name: 'AbortError', message: interruption })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(bridge.close).not.toHaveBeenCalledWith('handle-second')
  })

  it('旧 play 即使一直 pending 也不阻塞替换和新视频播放', async () => {
    const { element, services } = await renderHighlightWorkspace()
    vi.mocked(element.play).mockImplementationOnce(() => new Promise<void>(() => {}))
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    services.platform.openVideo = async (url) => ({ ...video, url, title: '第二视频', platformVideoId: 'BVsecond' })
    loadWorkspaceVideo('https://www.bilibili.com/video/BVsecond')
    await screen.findByRole('heading', { name: '第二视频' })
    await waitFor(() => expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled())
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('正常显式暂停取消 pending play，保持暂停且不显示错误', async () => {
    const { element } = await renderHighlightWorkspace()
    const rejected = pendingNativePlay(element)
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(rejected).toHaveLength(1))
    expect(element.paused).toBe(true)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['AbortError', 'NotAllowedError', 'NotSupportedError', 'NetworkError'])('当前媒体 %s 仍然可见，不能全局吞错', async (name) => {
    const { element } = await renderHighlightWorkspace()
    vi.mocked(element.play).mockRejectedValueOnce(new DOMException('当前媒体失败', name))
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    expect(await screen.findByRole('alert')).toBeVisible()
  })

  it('新媒体 open pending 时禁用旧媒体播放、暂停和跳转控件', async () => {
    const { bridge } = await renderHighlightWorkspace()
    let release!: () => void
    vi.mocked(bridge.open).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => { release = resolve })
      return { handle: 'handle-second', source: 'easy-note-media://handle-second', sourceKind: 'muxed' }
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(release).toBeTypeOf('function'))
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeDisabled()
    release()
    await waitFor(() => expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled())
  })

  it('旧看点 seek pending 时切换视频，迟到 seek 不得播放新视频', async () => {
    const { element, player, highlight, services } = await renderHighlightWorkspace()
    let finishSeek!: () => void
    player.seek = async () => { await new Promise<void>((resolve) => { finishSeek = resolve }) }
    fireEvent.click(highlight)
    services.platform.openVideo = async (url) => ({ ...video, url, title: '第二视频', platformVideoId: 'BVsecond' })
    loadWorkspaceVideo('https://www.bilibili.com/video/BVsecond')
    await screen.findByRole('heading', { name: '第二视频' })
    finishSeek()
    await waitFor(() => expect(screen.getByRole('button', { name: '加载视频' })).toBeEnabled())
    expect(element.play).not.toHaveBeenCalled()
    expect(element.paused).toBe(true)
  })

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

  it('连续点击同一视频看点可重复定位并保持播放', async () => {
    const { element, highlight, playedAt } = await renderHighlightWorkspace(undefined, [
      { startTime: 42, title: '关键看点', description: '离线说明' },
      { startTime: 84, title: '第二看点', description: '另一处说明' },
    ])
    const secondHighlight = await screen.findByRole('button', { name: /01:24第二看点/ })
    fireEvent.click(highlight)
    await waitFor(() => expect(element.paused).toBe(false))
    fireEvent.click(secondHighlight)
    await waitFor(() => expect(playedAt).toHaveLength(2))
    expect(element.currentTime).toBe(84)
    fireEvent.click(highlight)
    await waitFor(() => expect(playedAt).toHaveLength(3))
    expect(element.currentTime).toBe(42)
    expect(element.paused).toBe(false)
  })

  it('连续加载新视频只释放旧句柄，设置和 tab 切换不关闭新 video', async () => {
    const { element, bridge, services } = await renderHighlightWorkspace()
    vi.mocked(bridge.open).mockResolvedValueOnce({ handle: 'handle-second', source: 'easy-note-media://handle-second', sourceKind: 'muxed' })
    services.platform.openVideo = async (url) => ({ ...video, url, platformVideoId: 'BVsecond', title: '第二视频' })
    loadWorkspaceVideo('https://www.bilibili.com/video/BVsecond')
    await screen.findByRole('heading', { name: '第二视频' })
    expect(bridge.close).toHaveBeenCalledWith('handle-highlight')
    expect(bridge.close).not.toHaveBeenCalledWith('handle-second')
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '账户' }))
    expect((element as unknown as HTMLElement).isConnected).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '视频播放' }))
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await screen.findByLabelText('笔记条目')
    fireEvent.click(screen.getByLabelText('视频播放画面'))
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

  it('连续快速点击字幕与看点仍串行跳转且可继续播放', async () => {
    const { element, player, highlight } = await renderHighlightWorkspace()
    const seeks: number[] = []
    const originalSeek = player.seek.bind(player)
    player.seek = async (seconds) => {
      seeks.push(seconds)
      await originalSeek(seconds)
      await new Promise<void>((resolve) => { setTimeout(resolve, 5) })
    }
    fireEvent.click(screen.getByRole('tab', { name: '字幕' }))
    const firstCue = screen.getByRole('button', { name: /00:10/ })
    fireEvent.click(firstCue)
    fireEvent.click(firstCue)
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    const highlightAgain = await screen.findByRole('button', { name: /00:42关键看点/ })
    fireEvent.click(highlightAgain)
    fireEvent.click(highlightAgain)
    await waitFor(() => expect(seeks.length).toBeGreaterThanOrEqual(2))
    expect(seeks).toContain(10)
    expect(seeks).toContain(42)
    expect(seeks.length).toBeLessThanOrEqual(4)
    expect(screen.queryByText('播放状态：seeking')).not.toBeInTheDocument()
    fireEvent.click(highlightAgain)
    await waitFor(() => expect(seeks.at(-1)).toBe(42))
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    const wasPaused = element.paused
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(!wasPaused))
  })

  it('播放中多次前进后视频仍在播放且可以暂停', async () => {
    const { element } = await renderHighlightWorkspace(undefined, undefined, { pauseOnSeek: true })
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    const forward = screen.getByRole('button', { name: '前进 10 秒' })
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(forward)
      await waitFor(() => expect(forward).toBeEnabled())
    }
    expect(element.paused).toBe(false)
    expect(screen.getByText('播放状态：playing')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(element.paused).toBe(true))
    expect(screen.getByText('播放状态：paused')).toBeInTheDocument()
  })

  it('暂停后多次前进，跳转落点后再恢复播放', async () => {
    const { element } = await renderHighlightWorkspace(undefined, undefined, { holdSeekMs: 200 })
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(element.paused).toBe(true))
    const forward = screen.getByRole('button', { name: '前进 10 秒' })
    fireEvent.click(forward)
    fireEvent.click(forward)
    fireEvent.click(forward)
    await waitFor(() => expect(forward).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('连续点击前进后仍可播放暂停', async () => {
    const { element, player } = await renderHighlightWorkspace()
    const originalSeek = player.seek.bind(player)
    player.seek = async (seconds) => {
      await new Promise<void>((resolve) => { setTimeout(resolve, 8) })
      await originalSeek(seconds)
    }
    const forward = screen.getByRole('button', { name: '前进 10 秒' })
    fireEvent.click(forward)
    fireEvent.click(forward)
    fireEvent.click(forward)
    fireEvent.click(forward)
    fireEvent.click(forward)
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(element.paused).toBe(true))
    expect(screen.queryByText('播放状态：seeking')).not.toBeInTheDocument()
  })

  it('连点前进 1 分钟合并为少量 seek 且跳转时显示遮罩', async () => {
    const { element, player } = await renderHighlightWorkspace()
    const seeks: number[] = []
    const originalSeek = player.seek.bind(player)
    player.seek = async (seconds) => {
      seeks.push(seconds)
      await new Promise<void>((resolve) => { setTimeout(resolve, 30) })
      await originalSeek(seconds)
    }
    const forward = screen.getByRole('button', { name: '前进 1 分钟' })
    for (let index = 0; index < 8; index += 1) fireEvent.click(forward)
    expect(screen.getByText('正在跳转…')).toBeInTheDocument()
    await waitFor(() => expect(seeks).toEqual([60]))
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
  })

  it('播放中连续点击前进后退仍可恢复播控', async () => {
    const { element, player } = await renderHighlightWorkspace()
    let playCalls = 0
    const originalPlay = player.play.bind(player)
    player.play = async () => {
      playCalls += 1
      await originalPlay()
    }
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    playCalls = 0
    const forward = screen.getByRole('button', { name: '前进 1 分钟' })
    const back = screen.getByRole('button', { name: '倒退 10 秒' })
    fireEvent.click(forward)
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    expect(playCalls).toBe(0)
    fireEvent.click(back)
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    expect(playCalls).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(element.paused).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
  })

  it('播放中连点前进 1 分钟只跳一次并保持可暂停', async () => {
    const { element, player } = await renderHighlightWorkspace()
    const seeks: number[] = []
    const originalSeek = player.seek.bind(player)
    player.seek = async (seconds) => {
      seeks.push(seconds)
      await new Promise<void>((resolve) => { setTimeout(resolve, 20) })
      await originalSeek(seconds)
    }
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    const forward = screen.getByRole('button', { name: '前进 1 分钟' })
    for (let index = 0; index < 6; index += 1) fireEvent.click(forward)
    expect(screen.getByText('正在跳转…')).toBeInTheDocument()
    expect(forward).toBeDisabled()
    await waitFor(() => expect(seeks).toEqual([60]))
    await waitFor(() => expect(element.paused).toBe(false))
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    await waitFor(() => expect(forward).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(element.paused).toBe(true))
  })

  it('连续快速点击进度条合并 seek 且跳转期间锁定控件', async () => {
    const { element, player } = await renderHighlightWorkspace()
    const seeks: number[] = []
    const originalSeek = player.seek.bind(player)
    player.seek = async (seconds) => {
      seeks.push(seconds)
      await new Promise<void>((resolve) => { setTimeout(resolve, 25) })
      await originalSeek(seconds)
    }
    const progress = screen.getByRole('slider', { name: '播放进度' })
    fireEvent.pointerDown(progress)
    fireEvent.change(progress, { target: { value: '15' } })
    fireEvent.change(progress, { target: { value: '35' } })
    fireEvent.change(progress, { target: { value: '55' } })
    fireEvent.pointerUp(progress)
    expect(screen.getByText('正在跳转…')).toBeInTheDocument()
    await waitFor(() => expect(seeks.length).toBe(1))
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    expect(seeks.at(-1)).toBe(55)
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
  })

  it('连续拖动进度条后播放控制仍可响应', async () => {
    const { element, player } = await renderHighlightWorkspace()
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    const progress = screen.getByRole('slider', { name: '播放进度' })
    fireEvent.pointerDown(progress)
    fireEvent.change(progress, { target: { value: '20' } })
    fireEvent.change(progress, { target: { value: '40' } })
    fireEvent.change(progress, { target: { value: '60' } })
    fireEvent.pointerUp(progress)
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('当前时间：01:00')).toBeVisible())
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    await waitFor(() => expect(element.paused).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: '开始播放' }))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(screen.queryByText('播放状态：seeking')).not.toBeInTheDocument()
  })

  it('暂停后连续点击字幕后仍可恢复播放', async () => {
    const { element, player } = await renderHighlightWorkspace()
    const originalSeek = player.seek.bind(player)
    let inFlight = 0
    player.seek = async (seconds) => {
      inFlight += 1
      try {
        await new Promise<void>((resolve) => { setTimeout(resolve, 15) })
        await originalSeek(seconds)
      } finally {
        inFlight -= 1
      }
    }
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    fireEvent.click(screen.getByRole('tab', { name: '字幕' }))
    const cue = screen.getByRole('button', { name: /00:10/ })
    fireEvent.click(cue)
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(true))
    fireEvent.click(cue)
    fireEvent.click(cue)
    fireEvent.click(cue)
    fireEvent.click(cue)
    await waitFor(() => expect(screen.queryByText('正在跳转…')).not.toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('视频播放画面'))
    await waitFor(() => expect(element.paused).toBe(false))
    expect(screen.queryByText('播放状态：seeking')).not.toBeInTheDocument()
    await waitFor(() => expect(inFlight).toBe(0))
  })

  it('统一进度条和字幕点击保持暂停，不隐式开始播放', async () => {
    const { element, playedAt } = await renderHighlightWorkspace()
    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '25' } })
    await waitFor(() => expect(screen.getByText('当前时间：00:25')).toBeVisible())
    fireEvent.mouseDown(screen.getByRole('slider', { name: '播放进度' }))
    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '30' } })
    fireEvent.mouseUp(screen.getByRole('slider', { name: '播放进度' }))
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
    loadWorkspaceVideo(video.url)

    expect(await screen.findByRole('heading', { name: video.title })).toBeVisible()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('字幕需要登录或当前会话无权访问'))
    expect(screen.getByLabelText('视频播放画面')).toBeVisible()
  })
})
