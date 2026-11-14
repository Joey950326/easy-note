import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices, PlayerPlaybackState } from '../../src/application/ports'
import { loadWorkspaceVideo } from './workspace-load-helpers'

function fixturePlayer() {
  const states = new Set<(state: PlayerPlaybackState) => void>()
  let currentTime = 60
  let playCount = 0
  let pauseCount = 0
  let seekCount = 0
  const player = {
    name: '悬浮交互测试播放器',
    load: async () => undefined,
    play: async () => { playCount += 1 },
    pause: async () => { pauseCount += 1 },
    seek: async (seconds: number) => { currentTime = seconds; seekCount += 1 },
    currentTime: async () => currentTime,
    duration: async () => 120,
    onStateChange: (listener: (state: PlayerPlaybackState) => void) => { states.add(listener); return () => states.delete(listener) },
    emitState: (state: PlayerPlaybackState) => states.forEach((listener) => listener(state)),
    counts: () => ({ playCount, pauseCount, seekCount }),
    current: () => currentTime,
  }
  return player
}

function login() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

function renderVideo() {
  const player = fixturePlayer()
  const services: ApplicationServices = {
    platform: {
      name: '悬浮交互测试平台',
      openVideo: async (url) => ({ url, title: '悬浮交互视频', platform: '测试平台' }),
    },
    player,
    ai: { name: '测试 AI', analyze: async () => ({ highlights: [], note: '测试笔记' }) },
  }
  render(<EasyNoteApp services={services} />)
  login()
  loadWorkspaceVideo('https://fixture.test/hover')
  return { player }
}

afterEach(() => { vi.useRealTimers(); cleanup(); localStorage.clear() })

describe('播放器悬浮和键盘交互', () => {
  it('播放中播放传输栏保持可见', async () => {
    const { player } = renderVideo()
    await screen.findByRole('heading', { name: '悬浮交互视频' })
    const transport = screen.getByRole('group', { name: '播放控制' })

    expect(screen.queryByRole('button', { name: '静音' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '进入全屏' })).not.toBeInTheDocument()
    expect(transport).toBeVisible()
    player.emitState('playing')
    await waitFor(() => expect(screen.getByText('播放状态：playing')).toBeVisible())
    expect(transport).toBeVisible()
    vi.useFakeTimers()
    vi.advanceTimersByTime(5000)
    expect(transport).toBeVisible()
    vi.useRealTimers()
  })

  it('空格播放暂停、方向键短距离跳转，进度条焦点不触发快捷键', async () => {
    const { player } = renderVideo()
    await screen.findByRole('heading', { name: '悬浮交互视频' })
    const surface = screen.getByLabelText('视频播放画面')
    const progress = screen.getByRole('slider', { name: '播放进度' })

    fireEvent.keyDown(surface, { key: ' ' })
    await waitFor(() => expect(player.counts().playCount).toBe(1))
    fireEvent.keyDown(surface, { key: 'ArrowLeft' })
    await waitFor(() => expect(player.current()).toBe(55))
    fireEvent.keyDown(surface, { key: 'ArrowRight' })
    await waitFor(() => expect(player.current()).toBe(60))

    fireEvent.keyDown(progress, { key: 'ArrowRight' })
    fireEvent.keyDown(progress, { key: ' ' })
    expect(player.current()).toBe(60)
    expect(player.counts().playCount).toBe(1)
    expect(player.counts().seekCount).toBe(2)
  })

  it('双击画面请求进入全屏，控制层点击不触发画面播放', async () => {
    const { player } = renderVideo()
    await screen.findByRole('heading', { name: '悬浮交互视频' })
    const surface = screen.getByLabelText('视频播放画面') as HTMLDivElement & { requestFullscreen: () => Promise<void> }
    surface.requestFullscreen = vi.fn(async () => undefined)

    fireEvent.doubleClick(surface)
    expect(surface.requestFullscreen).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText('播放进度'))
    expect(player.counts().playCount).toBe(0)
    expect(player.counts().pauseCount).toBe(0)
  })
})
