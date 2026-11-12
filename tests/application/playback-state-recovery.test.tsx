import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices, PlayerPlaybackState } from '../../src/application/ports'

function fixturePlayer() {
  const states = new Set<(state: PlayerPlaybackState) => void>()
  const errors = new Set<(error: Error) => void>()
  let loads = 0
  let failRecovery = false
  let failNextLoad = false
  const player = {
    name: '可控播放边界',
    load: async () => {
      loads += 1
      if (failNextLoad) {
        failNextLoad = false
        throw new Error('首次播放器加载失败')
      }
      if (failRecovery && loads > 1) throw new Error('媒体恢复失败')
    },
    play: async () => undefined,
    pause: async () => undefined,
    seek: async () => undefined,
    currentTime: async () => 12,
    duration: async () => 120,
    onStateChange: (listener: (state: PlayerPlaybackState) => void) => { states.add(listener); return () => states.delete(listener) },
    onError: (listener: (error: Error) => void) => { errors.add(listener); return () => errors.delete(listener) },
    emitState: (state: PlayerPlaybackState) => states.forEach((listener) => listener(state)),
    emitError: (error: Error) => errors.forEach((listener) => listener(error)),
    setFailRecovery: (value: boolean) => { failRecovery = value },
    failNext: () => { failNextLoad = true },
    loads: () => loads,
  }
  return player
}

function login() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

beforeEach(() => { vi.stubGlobal('confirm', vi.fn(() => true)) })
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

describe('统一播放状态与失败恢复 seam', () => {
  it('初始视频播放器加载失败后只自动恢复一次并进入工作区', async () => {
    const player = fixturePlayer()
    player.failNext()
    const services: ApplicationServices = {
      platform: {
        name: '初始恢复测试平台',
        openVideo: async (url) => ({ url, title: '自动恢复视频', platform: 'Bilibili', duration: 120 }),
        getTranscript: async () => ({ language: '中文', text: '恢复字幕', cues: [{ startTime: 0, endTime: 3, text: '恢复字幕' }] }),
      },
      player,
      ai: { name: '测试 AI', analyze: async () => ({ highlights: [], note: '恢复笔记' }) },
    }

    render(<EasyNoteApp services={services} />)
    login()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/recovery' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    await waitFor(() => expect(player.loads()).toBe(2))
    expect(await screen.findByRole('heading', { name: '自动恢复视频' })).toBeVisible()
    expect(screen.getByText('恢复字幕')).toBeVisible()
    expect(screen.getByText('播放状态：ready')).toBeVisible()
    expect(screen.queryByText('首次播放器加载失败')).not.toBeInTheDocument()
  })

  it('映射可控播放器状态并在播放失败后只自动恢复一次', async () => {
    const player = fixturePlayer()
    const services: ApplicationServices = {
      platform: {
        name: '状态测试平台',
        openVideo: async (url) => ({ url, title: '状态测试视频', platform: 'Bilibili', duration: 120 }),
        getTranscript: async () => ({ language: '中文', text: '保留字幕', cues: [{ startTime: 0, endTime: 3, text: '保留字幕' }] }),
      },
      player,
      ai: { name: '测试 AI', analyze: async () => ({ highlights: [], note: '保留笔记' }) },
    }

    render(<EasyNoteApp services={services} />)
    login()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/state' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '状态测试视频' })
    expect(screen.getByText('播放状态：ready')).toBeVisible()

    player.emitState('playing')
    await waitFor(() => expect(screen.getByText('播放状态：playing')).toBeVisible())
    player.emitError(new Error('短暂媒体错误'))
    await waitFor(() => expect(player.loads()).toBe(2))
    expect(screen.getByText('播放状态：paused')).toBeVisible()
    expect(screen.queryByText('短暂媒体错误')).not.toBeInTheDocument()

    player.setFailRecovery(true)
    player.emitState('playing')
    await waitFor(() => expect(screen.getByText('播放状态：playing')).toBeVisible())
    player.emitError(new Error('第二次媒体错误'))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('第二次媒体错误'))
    expect(player.loads()).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: '重试播放' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('媒体恢复失败'))
    expect(player.loads()).toBe(3)
    expect(screen.getByText('保留字幕')).toBeVisible()
  })

  it('切换视频加载恢复失败时保留字幕、看点、笔记和对话', async () => {
    let failNewVideo = false
    const loadedTitles: string[] = []
    const player = {
      name: '切换恢复播放边界',
      load: async (nextVideo: { title: string }) => {
        loadedTitles.push(nextVideo.title)
        if (failNewVideo && nextVideo.title === '新视频') throw new Error('新视频播放器失败')
      },
      play: async () => undefined,
      pause: async () => undefined,
      seek: async () => undefined,
      currentTime: async () => 0,
      duration: async () => 120,
    }
    const services: ApplicationServices = {
      platform: {
        name: '切换恢复测试平台',
        openVideo: async (url) => ({ url, title: url.endsWith('/new') ? '新视频' : '旧视频', platform: 'Bilibili', duration: 120 }),
        getTranscript: async (video) => ({ language: '中文', text: `${video.title}字幕`, cues: [{ startTime: 0, endTime: 3, text: `${video.title}字幕` }] }),
      },
      player,
      ai: {
        name: '测试 AI',
        analyze: async () => ({ highlights: [{ startTime: 10, title: '旧看点', description: '旧说明' }], note: { overview: '旧笔记', keyPoints: [], actionItems: [], summary: '旧总结' } }),
        ask: async () => '旧对话回答',
      },
    }

    render(<EasyNoteApp services={services} />)
    login()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/old' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '旧视频' })
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    await screen.findByText('旧看点')
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    await screen.findByText('旧笔记')
    fireEvent.change(screen.getByRole('textbox', { name: '向 AI 提问' }), { target: { value: '旧问题' } })
    fireEvent.click(screen.getByRole('button', { name: '发送问题' }))
    await screen.findByText('旧对话回答')

    failNewVideo = true
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/new' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('新视频播放器失败'))
    expect(loadedTitles.filter((title) => title === '新视频')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: '旧视频' })).toBeVisible()
    expect(screen.getByText('旧视频字幕')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByText('旧看点')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('旧笔记')).toBeVisible()
    expect(screen.getByText('旧对话回答')).toBeVisible()
  })

  it('时间或时长不可用时进入 limited，进度条不执行 seek', async () => {
    const player = fixturePlayer()
    player.duration = async () => 0
    let seeks = 0
    player.seek = async () => { seeks += 1 }
    const services: ApplicationServices = {
      platform: { name: '受限测试平台', openVideo: async (url) => ({ url, title: '受限视频', platform: 'Bilibili' }) },
      player,
      ai: { name: '测试 AI', analyze: async () => ({ highlights: [], note: '无时长笔记' }) },
    }
    render(<EasyNoteApp services={services} />)
    login()
    fireEvent.change(screen.getByLabelText('视频 URL'), { target: { value: 'https://fixture.test/limited' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await screen.findByRole('heading', { name: '受限视频' })
    expect(screen.getByText('播放状态：limited')).toBeVisible()
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeDisabled()
    expect(seeks).toBe(0)
  })
})
