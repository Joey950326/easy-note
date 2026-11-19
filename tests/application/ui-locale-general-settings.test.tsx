import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import { BilibiliPublicPlatform } from '@en-platform/bilibili/bilibili'
import type { ApplicationServices } from '@en-app/ports'
import { UI_LOCALE_STORAGE_KEY, initI18n } from '@en-i18n'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

beforeAll(async () => {
  await initI18n({ lng: 'zh-CN' })
})

function minimalServices(): ApplicationServices {
  return {
    platform: new BilibiliPublicPlatform({
      fetch: async () => new Response(JSON.stringify({ code: 0, data: {} }), { headers: { 'content-type': 'application/json' } }),
    }),
    player: {
      name: 'offline',
      load: async () => {},
      play: async () => {},
      pause: async () => {},
      seek: async () => {},
      currentTime: async () => 0,
      duration: async () => 0,
    },
    ai: { name: 'offline', analyze: async () => ({ highlights: [], note: '' }) },
  }
}

function login() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

function openSettingsSubmenu() {
  fireEvent.click(screen.getByRole('button', { name: /^(设置|Settings)$/ }))
}

it('通用设置切换 English 后设置子菜单分区名为英文', async () => {
  render(<EasyNoteApp services={minimalServices()} />)
  login()
  openSettingsSubmenu()
  fireEvent.click(screen.getByRole('button', { name: /^(通用设置|General)$/ }))

  fireEvent.change(screen.getByLabelText(/^(界面语言|Display language)$/), { target: { value: 'en' } })

  await waitFor(() => {
    expect(localStorage.getItem(UI_LOCALE_STORAGE_KEY)).toBe('en')
  })

  openSettingsSubmenu()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'General' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Platform' })).toBeVisible()
  })
})