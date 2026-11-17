import { afterEach, describe, expect, it, vi } from 'vitest'
import { WindowPlatformBrowser } from '@en-platform/common/platform-browser'

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as { easyNote?: unknown }).easyNote
})

describe('WindowPlatformBrowser 运行时委托 preload', () => {
  it('login / getSession 走 easyNote.platformBrowser', async () => {
    const login = vi.fn(async () => ({
      platform: 'Bilibili' as const,
      session: 'opaque',
      sessionContext: { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' },
    }))
    const getSession = vi.fn(async () => null)
    vi.stubGlobal('easyNote', { platformBrowser: { open: async () => undefined, login, selectVideo: async () => ({}) as never, getSession, unbind: async () => undefined } })

    const browser = new WindowPlatformBrowser()
    await browser.login('Bilibili')
    await browser.getSession('Bilibili')
    expect(login).toHaveBeenCalledWith('Bilibili')
    expect(getSession).toHaveBeenCalledWith('Bilibili')
  })

  it('无 preload 时 login 仍抛出桌面 stub', async () => {
    const browser = new WindowPlatformBrowser()
    await expect(browser.login('Bilibili')).rejects.toThrow('请在平台页面完成登录后，由安全会话适配器确认绑定')
  })
})