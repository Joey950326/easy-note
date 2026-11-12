import { describe, expect, it, vi } from 'vitest'
import { BilibiliDirectMediaPlayer, type BilibiliDirectMediaBridge } from '../../src/platform/bilibili-direct-media-player'
import type { PlayerBoundary } from '../../src/application/ports'
import { PublicVideoPlayer } from '../../src/platform/video-player'
import type { VideoJsFactory, VideoJsPlayerLike } from '../../src/platform/videojs-direct-player'

const video = {
  url: 'https://www.bilibili.com/video/BV1fixture',
  title: 'Bilibili 公共视频',
  platform: 'Bilibili',
  platformVideoId: 'BV1fixture',
  platformContentId: '42',
}

function playerFixture() {
  const listeners = new Map<string, Set<() => void>>()
  let position = 0
  const player: VideoJsPlayerLike & { emit(type: string): void } = {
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
    duration: vi.fn(() => 120),
    dispose: vi.fn(),
    emit: (type) => listeners.get(type)?.forEach((listener) => listener()),
  }
  return player
}

describe('Bilibili 公共直接媒体播放器边界', () => {
  it('公共 Bilibili 视频由统一播放器路由到直接媒体，绑定会话仍路由到会话播放器', async () => {
    const direct = { name: 'direct', load: vi.fn(async () => undefined), play: vi.fn(async () => undefined), pause: vi.fn(async () => undefined), seek: vi.fn(async () => undefined), currentTime: vi.fn(async () => 0), duration: vi.fn(async () => 120) } satisfies PlayerBoundary
    const session = { name: 'session', load: vi.fn(async () => undefined), play: vi.fn(async () => undefined), pause: vi.fn(async () => undefined), seek: vi.fn(async () => undefined), currentTime: vi.fn(async () => 0), duration: vi.fn(async () => 120) } satisfies PlayerBoundary
    const inert = { name: 'inert', load: vi.fn(async () => undefined), play: vi.fn(async () => undefined), pause: vi.fn(async () => undefined), seek: vi.fn(async () => undefined), currentTime: vi.fn(async () => 0), duration: vi.fn(async () => 0) } satisfies PlayerBoundary
    const unified = new PublicVideoPlayer(direct, inert, session, inert)

    await unified.load(video)
    await unified.load(video, { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' })

    expect(direct.load).toHaveBeenCalledWith(video, undefined)
    expect(session.load).toHaveBeenCalledWith(video, { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' })
  })

  it('通过主进程媒体桥取得 opaque 媒体并交给 Video.js，保留播放控制和时间更新', async () => {
    const player = playerFixture()
    const bridge: BilibiliDirectMediaBridge = {
      open: vi.fn(async () => ({ handle: 'handle-public', source: 'easy-note-media://handle-public', sourceKind: 'muxed' as const })),
      close: vi.fn(async () => undefined),
    }
    const factory: VideoJsFactory = () => player
    const adapter = new BilibiliDirectMediaPlayer({ bridge, videojs: factory })
    const container = document.createElement('div')
    const updates: number[] = []
    adapter.onTimeUpdate?.((seconds) => updates.push(seconds))

    await adapter.load(video)
    const unmount = adapter.mount(container)
    await adapter.play()
    await adapter.pause()
    await adapter.seek(42)
    player.currentTime(43)
    player.emit('timeupdate')

    expect(bridge.open).toHaveBeenCalledWith(video, {
      platform: 'Bilibili',
      partition: 'persist:easy-note-platform-bilibili',
    })
    expect(player.src).toHaveBeenCalledWith('easy-note-media://handle-public')
    expect(player.play).toHaveBeenCalledOnce()
    expect(player.pause).toHaveBeenCalledOnce()
    expect(await adapter.currentTime()).toBe(43)
    expect(await adapter.duration()).toBe(120)
    expect(updates).toEqual([43])

    unmount()
    await vi.waitFor(() => expect(bridge.close).toHaveBeenCalledWith('handle-public'))
  })

  it('切换和关闭时释放 opaque 句柄，不把媒体地址或内部错误暴露给工作区', async () => {
    const first = playerFixture()
    const second = playerFixture()
    const players = [first, second]
    const bridge: BilibiliDirectMediaBridge = {
      open: vi.fn()
        .mockResolvedValueOnce({ handle: 'handle-one', source: 'easy-note-media://handle-one', sourceKind: 'muxed' as const })
        .mockResolvedValueOnce({ handle: 'handle-two', source: 'easy-note-media://handle-two', sourceKind: 'muxed' as const }),
      close: vi.fn(async () => undefined),
    }
    const adapter = new BilibiliDirectMediaPlayer({ bridge, videojs: () => players.shift()! })

    await adapter.load(video)
    await adapter.load({ ...video, title: '第二个视频' })
    await adapter.close()

    expect(bridge.close).toHaveBeenCalledWith('handle-one')
    expect(bridge.close).toHaveBeenCalledWith('handle-two')
    expect(first.dispose).toHaveBeenCalledOnce()
    expect(second.dispose).toHaveBeenCalledOnce()
  })

  it.each([
    ['login-required', 'Bilibili 播放需要登录或当前会话已过期'],
    ['permission-denied', '当前 Bilibili 视频无权播放'],
    ['network', 'Bilibili 播放网络请求失败'],
    ['unsupported-media', 'Bilibili 当前仅支持可直接播放的媒体'],
    ['drm-unavailable', 'Bilibili 媒体受 DRM 保护，当前播放器不可用'],
  ] as const)('将媒体桥的 %s 分类转换成明确错误且不泄露内部信息', async (kind, message) => {
    const bridge: BilibiliDirectMediaBridge = {
      open: vi.fn(async () => { throw Object.assign(new Error('internal https://cdn.invalid/video?token=secret'), { kind }) }),
      close: vi.fn(async () => undefined),
    }
    const adapter = new BilibiliDirectMediaPlayer({ bridge, videojs: () => playerFixture() })

    await expect(adapter.load(video)).rejects.toMatchObject({ message })
    await expect(adapter.load(video)).rejects.not.toThrow(/cdn\.invalid|token=secret/)
  })
})
