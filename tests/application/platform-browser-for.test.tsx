import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import { WindowPlatformBrowser } from '@en-platform/common/platform-browser'
import type { ApplicationServices } from '@en-app/ports'

function createBareServices(): ApplicationServices {
  return {
    platform: {
      name: 'fixture-platform',
      openVideo: async (url) => ({ url, title: 'fixture', platform: 'Bilibili' }),
    },
    player: {
      name: 'fixture-player',
      load: async () => undefined,
      play: async () => undefined,
      pause: async () => undefined,
      seek: async () => undefined,
      currentTime: async () => 0,
      duration: async () => 0,
    },
    ai: {
      name: 'fixture-ai',
      analyze: async () => ({ highlights: [], note: 'fixture' }),
    },
    platformBrowser: new WindowPlatformBrowser(),
  }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  delete (window as { easyNote?: unknown }).easyNote
})

describe('platformBrowserFor 绑定确认', () => {
  it('services 为 WindowPlatformBrowser 时仍通过 preload bridge 确认绑定', async () => {
    const login = vi.fn(async () => ({
      platform: 'Bilibili' as const,
      session: 'opaque-fixture-session',
      sessionContext: { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' },
    }))
    vi.stubGlobal('easyNote', {
      platformBrowser: {
        open: async () => undefined,
        login,
        selectVideo: async () => ({ url: '', title: '', platform: 'Bilibili' }),
        getSession: async () => null,
        unbind: async () => undefined,
      },
    })

    render(<EasyNoteApp services={createBareServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '平台管理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认 Bilibili 绑定' }))

    await waitFor(() => expect(login).toHaveBeenCalledWith('Bilibili'))
    const panel = within(screen.getByRole('dialog', { name: '设置对话框' }))
    expect(panel.queryByRole('alert')).toBeNull()
    expect(await panel.findByRole('status')).toHaveTextContent('Bilibili 绑定已确认')
  })
})