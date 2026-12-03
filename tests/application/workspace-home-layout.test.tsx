import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import type { AnalysisResult, ApplicationServices } from '@en-app/ports'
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

afterEach(cleanup)

describe('工作区首页布局', () => {
  it('高度链条类名使主舞台可填满工作区', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    const workspace = screen.getByRole('region', { name: '视频工作区' })
    expect(workspace.className).toMatch(/h-full/)
    expect(workspace.className).toMatch(/min-h-0/)
    expect(screen.queryByRole('tablist', { name: '视频内容' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '视频内容' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator', { name: '调整视频内容栏宽度' })).not.toBeInTheDocument()

    const main = screen.getByRole('region', { name: '视频区域' })
    expect(main.className).toContain('workspace-main')

    const home = screen.getByLabelText('开始浏览')
    expect(home.className).toContain('workspace-home-stage')
    for (const platform of ['Bilibili', 'YouTube']) {
      const shortcut = screen.getByRole('button', { name: new RegExp(platform) })
      expect(shortcut.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('视频内容栏仅在播放页显示，往返保留同一视频的笔记和草稿', async () => {
    const services = createJourneyServices()
    services.platform.getTranscript = async () => ({ text: '测试字幕', language: '中文', cues: [{ startTime: 0, endTime: 2, text: '测试字幕' }] })
    let complete!: (result: AnalysisResult) => void
    const pending = new Promise<AnalysisResult>((resolve) => { complete = resolve })
    const analyze = vi.fn(() => pending)
    services.ai.analyze = analyze
    render(<EasyNoteApp services={services} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    loadWorkspaceVideo('https://fixture.test/video-content')
    await screen.findByText('测试字幕')
    expect(screen.getByRole('separator', { name: '调整视频内容栏宽度' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(analyze).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    expect(screen.queryByRole('separator', { name: '调整视频内容栏宽度' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: '视频内容' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '视频内容' })).not.toBeInTheDocument()
    await act(async () => { complete({ highlights: [], note: '后台生成完毕的笔记' }) })

    fireEvent.click(screen.getByRole('button', { name: '返回播放页' }))
    const entry = await screen.findByLabelText('笔记条目')
    fireEvent.click(within(entry).getByRole('button', { expanded: false }))
    const draft = screen.getByRole('textbox', { name: '向 AI 提问' })
    fireEvent.change(draft, { target: { value: '未发送草稿' } })
    fireEvent.click(screen.getByRole('button', { name: '卡片首页' }))
    expect(screen.getByLabelText('开始浏览')).toBeVisible()
    expect(screen.queryByRole('tablist', { name: '视频内容' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '视频播放' }))
    expect(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
    expect(within(screen.getByLabelText('笔记条目')).getByRole('button', { expanded: true })).toBeVisible()
    expect(screen.getByRole('textbox', { name: '向 AI 提问' })).toHaveValue('未发送草稿')
    expect(analyze).toHaveBeenCalledTimes(1)
  })
})