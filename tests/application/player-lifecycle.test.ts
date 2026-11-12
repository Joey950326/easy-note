import { describe, expect, it, vi } from 'vitest'
import type { PlayerBoundary, PlayerPlaybackState, VideoReference } from '../../src/application/ports'
import { ElectronSessionPlayer } from '../../src/platform/electron-session-player'
import { PublicVideoPlayer } from '../../src/platform/video-player'

const video = (platform: 'Bilibili' | 'YouTube', id: string): VideoReference => ({
  url: `https://fixture.test/${platform}/${id}`,
  title: id,
  platform,
  platformVideoId: id,
  platformContentId: id,
})

function staleEventPlayer(name: string) {
  const timeListeners = new Set<(seconds: number) => void>()
  const stateListeners = new Set<(state: PlayerPlaybackState) => void>()
  const errorListeners = new Set<(error: Error) => void>()
  const player: PlayerBoundary & {
    emitTime(seconds: number): void
    emitState(state: PlayerPlaybackState): void
    emitError(error: Error): void
    closeCount: number
  } = {
    name,
    closeCount: 0,
    load: vi.fn(async () => undefined),
    play: vi.fn(async () => undefined),
    pause: vi.fn(async () => undefined),
    seek: vi.fn(async () => undefined),
    currentTime: vi.fn(async () => 0),
    duration: vi.fn(async () => 120),
    close: vi.fn(async () => { player.closeCount += 1 }),
    onTimeUpdate: (listener) => { timeListeners.add(listener); return () => undefined },
    onStateChange: (listener) => { stateListeners.add(listener); return () => undefined },
    onError: (listener) => { errorListeners.add(listener); return () => undefined },
    emitTime: (seconds) => timeListeners.forEach((listener) => listener(seconds)),
    emitState: (state) => stateListeners.forEach((listener) => listener(state)),
    emitError: (error) => errorListeners.forEach((listener) => listener(error)),
  }
  return player
}

describe('播放器生命周期边界', () => {
  it('切换后旧播放器的时间、状态和错误事件不会污染当前视频', async () => {
    const oldPlayer = staleEventPlayer('旧播放器')
    const currentPlayer = staleEventPlayer('新播放器')
    const unified = new PublicVideoPlayer(oldPlayer, currentPlayer, oldPlayer, currentPlayer)
    const times: number[] = []
    const states: PlayerPlaybackState[] = []
    const errors: string[] = []
    unified.onTimeUpdate((seconds) => times.push(seconds))
    unified.onStateChange((state) => states.push(state))
    unified.onError((error) => errors.push(error.message))

    await unified.load(video('Bilibili', 'old'))
    oldPlayer.emitTime(11)
    oldPlayer.emitState('playing')
    oldPlayer.emitError(new Error('old error'))
    await unified.load(video('YouTube', 'new'))
    const countsBeforeLateEvents = { times: times.length, states: states.length, errors: errors.length }

    oldPlayer.emitTime(99)
    oldPlayer.emitState('error')
    oldPlayer.emitError(new Error('late old error'))

    expect(times).toHaveLength(countsBeforeLateEvents.times)
    expect(states).toHaveLength(countsBeforeLateEvents.states)
    expect(errors).toHaveLength(countsBeforeLateEvents.errors)
    expect(oldPlayer.closeCount).toBe(1)
  })

  it('关闭会话播放器时移除 WebView、停止轮询并拒绝迟到的 dom-ready', async () => {
    const timerCallbacks = new Set<() => void>()
    const webview = document.createElement('div') as unknown as HTMLElement & {
      src: string
      partition?: string
      executeJavaScript: (code: string) => Promise<unknown>
    }
    webview.executeJavaScript = async () => 0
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
    const container = document.createElement('div')
    document.body.appendChild(container)
    player.onTimeUpdate?.(() => undefined)

    await player.load(video('Bilibili', 'session'), { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' })
    player.mount(container)
    webview.dispatchEvent(new Event('dom-ready'))
    expect(timerCallbacks).toHaveLength(1)

    await player.close()
    expect(timerCallbacks).toHaveLength(0)
    expect(container.firstChild).toBeNull()
    webview.dispatchEvent(new Event('dom-ready'))
    expect(timerCallbacks).toHaveLength(0)
    await expect(player.currentTime()).resolves.toBe(0)
    container.remove()
  })
})
