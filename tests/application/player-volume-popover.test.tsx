import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices } from '../../src/application/ports'
import { loadWorkspaceVideo } from './workspace-load-helpers'

const appCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/renderer/player-chrome.css'), 'utf8')

function cssBlock(selector: string) {
  const match = appCss.match(new RegExp(`\\${selector}\\s*\\{[^}]+\\}`, 's'))
  expect(match, `missing ${selector} rule`).toBeTruthy()
  return match![0]
}

function login() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('音量控制弹出层', () => {
  it('音量滑条悬浮覆盖传输栏且不撑高布局', async () => {
    const volumeShellRule = cssBlock('.player-transport-volume')
    const popoverRule = cssBlock('.player-volume-popover')
    expect(volumeShellRule).not.toMatch(/flex-direction:\s*column/)
    expect(volumeShellRule).toMatch(/position:\s*relative/)
    expect(popoverRule).toMatch(/position:\s*absolute/)
    const sliderRule = cssBlock('.player-volume-popover-slider')
    expect(sliderRule).toMatch(/transform:\s*translate\(-50%,\s*-50%\)\s*rotate\(-90deg\)/)

    const services: ApplicationServices = {
      platform: {
        name: '音量布局测试平台',
        openVideo: async (url) => ({ url, title: '音量布局测试', platform: '测试平台' }),
      },
      player: {
        name: '音量布局测试播放器',
        capabilities: { volume: true, muted: true },
        load: async () => undefined,
        play: async () => undefined,
        pause: async () => undefined,
        seek: async () => undefined,
        currentTime: async () => 0,
        duration: async () => 120,
        setVolume: vi.fn(async () => undefined),
        volume: async () => 0.8,
        setMuted: vi.fn(async () => undefined),
        muted: async () => false,
      },
      ai: { name: '测试 AI', analyze: async () => ({ highlights: [], note: '笔记' }) },
    }

    render(<EasyNoteApp services={services} />)
    login()
    loadWorkspaceVideo('https://fixture.test/volume-layout')
    await screen.findByRole('heading', { name: '音量布局测试' })

    const volumeShell = document.querySelector('.player-transport-volume')
    expect(volumeShell).toBeTruthy()

    fireEvent.mouseEnter(volumeShell!)
    const popover = await screen.findByRole('group', { name: '音量调节' })
    expect(volumeShell).toContainElement(popover)
    expect(volumeShell?.querySelector('.player-volume-popover')).toBe(popover)
  })
})
