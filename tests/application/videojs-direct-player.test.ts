import { describe, expect, it, vi } from 'vitest'
import { VideoJsDirectMediaPlayer, type VideoJsFactory, type VideoJsPlayerLike } from '@en-platform/common/videojs-direct-player'

const video = {
  url: 'https://media.example/video.mp4',
  title: '直接媒体测试视频',
  platform: 'DirectMedia',
}

function playerFixture() {
  const listeners = new Map<string, Set<() => void>>()
  let position = 0
  let length = 120
  const player: VideoJsPlayerLike & { emit(type: string): void; setDuration(value: number): void } = {
    on: vi.fn((type: string, listener: () => void) => {
      const callbacks = listeners.get(type) ?? new Set<() => void>()
      callbacks.add(listener)
      listeners.set(type, callbacks)
    }),
    off: vi.fn((type: string, listener: () => void) => listeners.get(type)?.delete(listener)),
    src: vi.fn(),
    load: vi.fn(),
    play: vi.fn(async () => undefined),
    pause: vi.fn(),
    currentTime: vi.fn((value?: number) => {
      if (value !== undefined) position = value
      return position
    }),
    duration: vi.fn(() => length),
    volume: vi.fn((value?: number) => value === undefined ? 1 : value),
    muted: vi.fn((value?: boolean) => value === undefined ? false : value),
    playbackRate: vi.fn((value?: number) => value === undefined ? 1 : value),
    dispose: vi.fn(),
    emit(type: string) { listeners.get(type)?.forEach((listener) => listener()) },
    setDuration(value: number) { length = value },
  }
  return player
}

describe('Video.js 直接媒体播放器边界', () => {
  it('通过 Video.js 加载并挂载直接媒体，隐藏默认控制条并转发播放控制和时间更新', async () => {
    const element = document.createElement('video')
    const player = playerFixture()
    let options: Record<string, unknown> | undefined
    const factory: VideoJsFactory = (_element, nextOptions) => {
      options = nextOptions
      return player
    }
    const adapter = new VideoJsDirectMediaPlayer({
      document: { createElement: () => element },
      videojs: factory,
    })
    const container = document.createElement('div')
    const updates: number[] = []
    adapter.onTimeUpdate?.((seconds) => updates.push(seconds))

    await adapter.load(video)
    const unmount = adapter.mount(container)
    await adapter.play()
    await adapter.pause()
    await adapter.seek(42)

    expect(options).toMatchObject({ controls: false, autoplay: false })
    expect(player.src).toHaveBeenCalledWith(video.url)
    expect(player.load).toHaveBeenCalledOnce()
    expect(player.play).toHaveBeenCalledOnce()
    expect(player.pause).toHaveBeenCalledOnce()
    expect(player.currentTime).toHaveBeenCalledWith(42)
    expect(container.firstChild).toBe(element)
    expect(await adapter.currentTime()).toBe(42)
    expect(await adapter.duration()).toBe(120)
    player.currentTime(43)
    player.emit('timeupdate')
    expect(updates).toEqual([43])

    unmount()
    expect(container.firstChild).toBeNull()
    expect(player.dispose).toHaveBeenCalledOnce()
  })

  it('加载会等待媒体元数据就绪后再暴露可用于进度控制的时长', async () => {
    const player = playerFixture()
    player.setDuration(0)
    vi.mocked(player.load).mockImplementation(() => {
      setTimeout(() => {
        player.setDuration(120)
        player.emit('loadedmetadata')
      }, 0)
    })
    const adapter = new VideoJsDirectMediaPlayer({ videojs: () => player })

    await adapter.load(video)

    expect(await adapter.duration()).toBe(120)
  })

  it('声明并执行音量、静音和倍速能力，不依赖 Video.js 默认控制条', async () => {
    const player = playerFixture()
    const adapter = new VideoJsDirectMediaPlayer({ videojs: () => player })
    await adapter.load(video)

    expect(adapter.capabilities).toEqual({ volume: true, muted: true, playbackRate: true, fullscreen: true })
    await adapter.setVolume(0.4)
    await adapter.setMuted(true)
    await adapter.setPlaybackRate(1.5)

    expect(player.volume).toHaveBeenCalledWith(0.4)
    expect(player.muted).toHaveBeenCalledWith(true)
    expect(player.playbackRate).toHaveBeenCalledWith(1.5)
  })

  it('关闭时释放 Video.js 实例，并允许下一次加载重新创建底层播放器', async () => {
    const first = playerFixture()
    const second = playerFixture()
    const players = [first, second]
    const factory: VideoJsFactory = () => players.shift()!
    const adapter = new VideoJsDirectMediaPlayer({ videojs: factory })

    await adapter.load(video)
    await adapter.close()
    expect(first.dispose).toHaveBeenCalledOnce()

    await adapter.load({ ...video, url: 'https://media.example/second.mp4' })
    expect(second.src).toHaveBeenCalledWith('https://media.example/second.mp4')
  })

  it('将 Video.js 内部失败转换成不包含媒体地址或内部对象的公开错误', async () => {
    const player = playerFixture()
    vi.mocked(player.src).mockImplementation(() => {
      throw new Error('request failed for https://media.example/video.mp4?token=secret')
    })
    const adapter = new VideoJsDirectMediaPlayer({ videojs: () => player })

    await expect(adapter.load({ ...video, url: 'https://media.example/video.mp4?token=secret' })).rejects.toMatchObject({
      name: 'DirectMediaPlayerError',
      message: '直接媒体加载失败',
    })
    await expect(adapter.load({ ...video, url: 'javascript:alert(1)' })).rejects.toThrow('直接媒体地址无效')
    await expect(adapter.load({ ...video, url: 'easy-note-media://opaque-handle' })).rejects.toThrow('直接媒体地址无效')
  })
})
