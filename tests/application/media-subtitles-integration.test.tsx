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

function mediaElementFixture() {
  const listeners = new Map<string, Set<() => void>>()
  const element = document.createElement('video') as unknown as NativeVideoElement
  let currentTime = 0
  Object.assign(element, {
    src: '',
    volume: 1,
    muted: false,
    load: vi.fn(),
    play: vi.fn(async () => undefined),
    pause: vi.fn(),
    addEventListener: (type: string, listener: () => void) => {
      const callbacks = listeners.get(type) ?? new Set<() => void>()
      callbacks.add(listener)
      listeners.set(type, callbacks)
    },
    removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
  })
  Object.defineProperty(element, 'currentTime', { configurable: true, get: () => currentTime, set: (value: number) => { currentTime = value } })
  Object.defineProperty(element, 'duration', { configurable: true, value: 120 })
  Object.defineProperty(element, 'paused', { configurable: true, value: true })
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

describe('Bilibili 字幕与纯媒体播放器集成边界', () => {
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
