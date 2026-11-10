import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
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

describe('应用级用户旅程入口', () => {
  it('从应用启动进入基础工作区，并使用可替换的外部边界', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('heading', { name: 'Easy Note' })).toBeVisible()
    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
    expect(screen.getByText(/测试平台边界/)).toBeVisible()
    expect(screen.getByText(/测试播放器边界/)).toBeVisible()
    expect(screen.getByText(/测试 AI 服务边界/)).toBeVisible()
  })
})
