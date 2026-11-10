import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices } from '../../src/application/ports'

function createJourneyServices(): ApplicationServices {
  return {
    platform: {
      name: '测试平台边界',
      openVideo: async (url) => ({ url, title: '测试视频', platform: '测试平台' }),
    },
    player: {
      name: '测试播放器边界',
      play: async () => undefined,
      pause: async () => undefined,
      seek: async () => undefined,
      currentTime: async () => 0,
    },
    ai: {
      name: '测试 AI 服务边界',
      analyze: async () => ({ highlights: [], note: '测试笔记' }),
    },
  }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('本地用户登录用户旅程', () => {
  it('未登录时阻止进入工作区，使用默认凭证登录后进入基础工作区', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
    expect(screen.getByText(/测试平台边界/)).toBeVisible()
  })

  it('错误凭证显示明确提示并保持在登录页', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'wrong' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('alert')).toHaveTextContent('用户名或密码错误')
    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
  })

  it('选择记住登录状态后重新加载可以恢复会话', () => {
    const firstRender = render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByLabelText('记住登录状态'))
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    firstRender.unmount()

    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
  })

  it('可以主动退出登录并再次受到工作区保护', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    fireEvent.click(screen.getByRole('button', { name: '退出登录' }))

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()
  })

  it('登录后展示侧边栏、视频区域和 AI 助手空状态', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('navigation', { name: '应用导航' })).toBeVisible()
    expect(screen.getByRole('button', { name: '工作区' })).toBeVisible()
    expect(screen.getByRole('button', { name: '设置' })).toBeVisible()
    expect(screen.getByText('当前用户')).toBeVisible()
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'AI 助手区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
    const videoUrl = screen.getByRole('textbox', { name: '视频 URL' })
    expect(videoUrl).toBeVisible()
    fireEvent.change(videoUrl, { target: { value: 'https://www.youtube.com/watch?v=test' } })
    expect(videoUrl).toHaveValue('https://www.youtube.com/watch?v=test')
  })

  it('可以在工作区和设置占位页面之间切换', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    fireEvent.click(screen.getByRole('button', { name: '设置' }))

    expect(screen.getByRole('heading', { name: '设置' })).toBeVisible()
    expect(screen.getByText('设置页面暂未提供更多配置。')).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频区域' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '工作区' }))

    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
  })
})
