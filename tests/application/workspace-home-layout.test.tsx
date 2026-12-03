import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import type { ApplicationServices } from '@en-app/ports'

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

describe('工作区首页布局', () => {
  it('高度链条类名使主舞台可填满工作区', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    const workspace = screen.getByRole('region', { name: '视频工作区' })
    expect(workspace.className).toMatch(/h-full/)
    expect(workspace.className).toMatch(/min-h-0/)
    expect(screen.getByRole('tab', { name: '字幕' })).toBeVisible()

    const main = screen.getByRole('region', { name: '视频区域' })
    expect(main.className).toContain('workspace-main')

    const home = screen.getByLabelText('开始浏览')
    expect(home.className).toContain('workspace-home-stage')
    for (const platform of ['Bilibili', 'YouTube']) {
      const shortcut = screen.getByRole('button', { name: new RegExp(platform) })
      expect(shortcut.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
  })
})