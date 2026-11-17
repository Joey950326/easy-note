import { describe, expect, it, vi } from 'vitest'
import { BilibiliSessionPlayer, type BilibiliMediaBridge, type NativeVideoElement } from '@en-platform/bilibili/bilibili-session-player'

const video = {
  url: 'https://www.bilibili.com/video/BV1bound',
  title: '绑定态视频',
  platform: 'Bilibili',
  platformVideoId: 'BV1bound',
  platformContentId: '12345',
}
const sessionContext = {
  platform: 'Bilibili' as const,
  partition: 'persist:easy-note-platform-bilibili',
}

function stuckSeekElement() {
  const listeners = new Map<string, Set<() => void>>()
  const element = document.createElement('video') as unknown as NativeVideoElement & { dispatch(type: string): void }
  let currentTime = 0
  let paused = true
  let seeking = false
  const playWaiters: Array<() => void> = []
  const releasePlay = () => {
    playWaiters.splice(0).forEach((resolve) => resolve())
  }
  Object.assign(element, {
    src: '',
    load: vi.fn(),
    muted: false,
    play: vi.fn(() => new Promise<void>((resolve) => {
      if (!seeking) {
        paused = false
        resolve()
        return
      }
      playWaiters.push(() => {
        paused = false
        resolve()
      })
    })),
    pause: vi.fn(() => { paused = true }),
    addEventListener: (type: string, listener: () => void) => {
      const callbacks = listeners.get(type) ?? new Set<() => void>()
      callbacks.add(listener)
      listeners.set(type, callbacks)
    },
    removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
    dispatch(type: string) { listeners.get(type)?.forEach((listener) => listener()) },
  })
  Object.defineProperties(element, {
    currentTime: {
      configurable: true,
      get: () => currentTime,
      set: (value: number) => {
        currentTime = value
        if (value >= 0 && value < 40) {
          seeking = true
          queueMicrotask(() => {
            seeking = false
            element.dispatch('seeked')
            releasePlay()
          })
          return
        }
        seeking = true
      },
    },
    duration: { configurable: true, value: 600 },
    paused: { configurable: true, get: () => paused },
    seeking: { configurable: true, get: () => seeking },
    buffered: { configurable: true, value: { length: 1, start: () => 0, end: () => 40 } },
  })
  return element
}

function mediaElementFixture() {
  const listeners = new Map<string, Set<() => void>>()
  const element = document.createElement('video') as unknown as NativeVideoElement & { dispatch(type: string): void }
  let currentTime = 0
  let paused = true
  Object.assign(element, {
    src: '',
    load: vi.fn(),
    muted: false,
    play: vi.fn(async () => { paused = false }),
    pause: vi.fn(() => { paused = true }),
    addEventListener: (type: string, listener: () => void) => {
      const callbacks = listeners.get(type) ?? new Set<() => void>()
      callbacks.add(listener)
      listeners.set(type, callbacks)
    },
    removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
    dispatch(type: string) { listeners.get(type)?.forEach((listener) => listener()) },
  })
  Object.defineProperties(element, {
    currentTime: { configurable: true, get: () => currentTime, set: (value: number) => { currentTime = value } },
    duration: { configurable: true, value: 120 },
    paused: { configurable: true, get: () => paused },
  })
  return element
}

describe('Bilibili 绑定态原生视频播放器', () => {
  it('重复 play 没有暂停/替换意图时，较早请求的 AbortError 仍拒绝', async () => {
    const element = mediaElementFixture()
    const player = new BilibiliSessionPlayer({ bridge: {
      open: async () => ({ handle: 'fixture', source: 'easy-note-media://fixture', sourceKind: 'muxed' }),
      close: async () => {},
    }, document: { createElement: () => element } })
    await player.load(video, sessionContext)
    let reject!: (cause: DOMException) => void
    vi.mocked(element.play).mockImplementationOnce(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    const first = player.play()
    const outcome = expect(first).rejects.toMatchObject({ name: 'AbortError' })
    await player.play()
    reject(new DOMException('unrelated cancellation', 'AbortError'))
    await outcome
  })

  it('seek 替换 pending play 后，浏览器 AbortError 不应阻塞后续播放', async () => {
    const element = mediaElementFixture()
    const player = new BilibiliSessionPlayer({ bridge: {
      open: async () => ({ handle: 'fixture', source: 'easy-note-media://fixture', sourceKind: 'muxed' }),
      close: async () => {},
    }, document: { createElement: () => element } })
    await player.load(video, sessionContext)
    let reject!: (cause: DOMException) => void
    vi.mocked(element.play).mockImplementationOnce(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    const pending = player.play()
    await player.seek(42)
    reject(new DOMException('seek interrupted playback', 'AbortError'))
    await expect(pending).resolves.toBeUndefined()
  })

  it('跳转没有完成时，不把已缓冲位置冒充成目标并拒绝播放', async () => {
    const element = stuckSeekElement()
    const player = new BilibiliSessionPlayer({ bridge: {
      open: async () => ({ handle: 'fixture', source: 'easy-note-media://fixture', sourceKind: 'muxed' }),
      close: async () => {},
    }, document: { createElement: () => element } })
    await player.load(video, sessionContext)
    const pendingSeek = player.seek(180)
    await Promise.resolve()
    expect(element.seeking).toBe(true)
    await expect(player.play()).rejects.toThrow('播放器仍在跳转')
    await expect(pendingSeek).rejects.toThrow('播放器跳转超时')
    expect(element.paused).toBe(true)
    expect(element.seeking).toBe(true)
    expect(element.currentTime).toBe(180)
  })

  it('缓冲耗尽时播放状态改为 buffering，并从已缓冲位置继续', async () => {
    const listeners = new Map<string, Set<() => void>>()
    const element = document.createElement('video') as unknown as NativeVideoElement & { dispatch(type: string): void }
    let currentTime = 40
    Object.assign(element, {
      src: '',
      load: vi.fn(),
      muted: false,
      play: vi.fn(async () => undefined),
      pause: vi.fn(),
      addEventListener: (type: string, listener: () => void) => {
        const callbacks = listeners.get(type) ?? new Set<() => void>()
        callbacks.add(listener)
        listeners.set(type, callbacks)
      },
      removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
      dispatch(type: string) { listeners.get(type)?.forEach((listener) => listener()) },
    })
    Object.defineProperties(element, {
      currentTime: { configurable: true, get: () => currentTime, set: (value: number) => { currentTime = value } },
      duration: { configurable: true, value: 600 },
      paused: { configurable: true, get: () => false },
      seeking: { configurable: true, get: () => false },
      readyState: { configurable: true, value: 2 },
      buffered: { configurable: true, value: { length: 1, start: () => 0, end: () => 40 } },
    })
    const player = new BilibiliSessionPlayer({ bridge: {
      open: async () => ({ handle: 'fixture', source: 'easy-note-media://fixture', sourceKind: 'muxed' }),
      close: async () => {},
    }, document: { createElement: () => element } })
    const states: string[] = []
    player.onStateChange?.((state) => states.push(state))
    await player.load(video, sessionContext)
    await player.play()
    element.dispatch('stalled')
    expect(states).toContain('buffering')
    expect(element.currentTime).toBeLessThan(40)
    expect(element.paused).toBe(false)
  })

  it('暂停后旧 play 的真实格式失败不冒充成功', async () => {
    const element = mediaElementFixture()
    const player = new BilibiliSessionPlayer({ bridge: {
      open: async () => ({ handle: 'fixture', source: 'easy-note-media://fixture', sourceKind: 'muxed' }),
      close: async () => {},
    }, document: { createElement: () => element } })
    await player.load(video, sessionContext)
    let reject!: (cause: DOMException) => void
    vi.mocked(element.play).mockImplementationOnce(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    const pending = player.play()
    const outcome = expect(pending).rejects.toMatchObject({ name: 'NotSupportedError' })
    await player.pause()
    reject(new DOMException('bad format', 'NotSupportedError'))
    await outcome
  })

  it('通过媒体桥加载 opaque 应用地址，并挂载原生 video 而不是详情页 WebView', async () => {
    const element = mediaElementFixture()
    const bridge: BilibiliMediaBridge = {
      open: vi.fn(async () => ({ handle: 'handle-1', source: 'easy-note-media://handle-1', sourceKind: 'muxed' as const })),
      close: vi.fn(async () => undefined),
    }
    const player = new BilibiliSessionPlayer({ bridge, document: { createElement: () => element } })
    const container = document.createElement('div')

    await player.load(video, sessionContext)
    const unmount = player.mount(container)

    expect(bridge.open).toHaveBeenCalledWith(video, sessionContext)
    expect(element.src).toBe('easy-note-media://handle-1')
    expect(container.firstChild).toBe(element)
    expect((container.firstChild as HTMLElement).tagName).not.toBe('WEBVIEW')
    unmount()
    expect(container.firstChild).toBeNull()
    expect(bridge.close).toHaveBeenCalledWith('handle-1')
  })

  it('将播放、暂停、seek、duration、timeupdate 和声音能力交给原生 video', async () => {
    const element = mediaElementFixture()
    const bridge: BilibiliMediaBridge = {
      open: vi.fn(async () => ({ handle: 'handle-2', source: 'easy-note-media://handle-2', sourceKind: 'muxed' as const })),
      close: vi.fn(async () => undefined),
    }
    const player = new BilibiliSessionPlayer({ bridge, document: { createElement: () => element } })
    const updates: number[] = []
    player.onTimeUpdate?.((seconds) => updates.push(seconds))

    await player.load(video, sessionContext)
    await player.play()
    expect(element.play).toHaveBeenCalledOnce()
    expect(element.paused).toBe(false)
    await player.pause()
    expect(element.pause).toHaveBeenCalledOnce()
    expect(element.paused).toBe(true)
    await player.seek(42)
    expect(element.currentTime).toBe(42)
    expect(await player.currentTime()).toBe(42)
    expect(await player.duration()).toBe(120)
    element.volume = 0.65
    element.currentTime = 43
    element.dispatch('timeupdate')
    expect(updates).toEqual([43])
    expect(element.volume).toBe(0.65)
  })

  it('拒绝非 Bilibili、错误分区或缺少视频身份的输入', async () => {
    const bridge: BilibiliMediaBridge = {
      open: vi.fn(),
      close: vi.fn(async () => undefined),
    }
    const player = new BilibiliSessionPlayer({ bridge, document: { createElement: () => mediaElementFixture() } })

    await expect(player.load({ ...video, platform: 'YouTube' }, sessionContext)).rejects.toThrow('播放器平台不匹配')
    await expect(player.load(video, { platform: 'Bilibili', partition: 'persist:other' })).rejects.toThrow('会话分区无效')
    await expect(player.load({ ...video, platformVideoId: undefined }, sessionContext)).rejects.toThrow('视频身份不完整')
    expect(bridge.open).not.toHaveBeenCalled()
  })
})
