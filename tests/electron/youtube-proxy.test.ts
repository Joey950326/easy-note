import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const {
  applyProxyToSession,
  buildYouTubeProxyRules,
  normalizeYouTubeProxySettings,
} = require('../../electron/youtube-proxy.cjs') as {
  applyProxyToSession: (session: { setProxy: (config: unknown) => Promise<void> }, settings: unknown) => Promise<void>
  buildYouTubeProxyRules: (settings: unknown) => string | null
  normalizeYouTubeProxySettings: (value: unknown) => { enabled: boolean; host: string; port: number; protocol: string }
}

describe('YouTube 代理设置', () => {
  it('默认使用 v2rayN 常见 HTTP 端口 10808', () => {
    expect(normalizeYouTubeProxySettings(undefined)).toMatchObject({
      enabled: true,
      host: '127.0.0.1',
      port: 10808,
      protocol: 'http',
    })
  })

  it('为 HTTP 代理生成 Electron proxyRules', () => {
    expect(buildYouTubeProxyRules({ enabled: true, host: '127.0.0.1', port: 10808, protocol: 'http' }))
      .toBe('http=127.0.0.1:10808;https=127.0.0.1:10808')
  })

  it('禁用时返回 direct 模式', async () => {
    const setProxy = vi.fn(async () => undefined)
    await applyProxyToSession({ setProxy }, { enabled: false, host: '127.0.0.1', port: 10808, protocol: 'http' })
    expect(setProxy).toHaveBeenCalledWith({ mode: 'direct' })
  })

  it('启用时为会话设置固定代理', async () => {
    const setProxy = vi.fn(async () => undefined)
    await applyProxyToSession({ setProxy }, { enabled: true, host: '127.0.0.1', port: 10808, protocol: 'http' })
    expect(setProxy).toHaveBeenCalledWith({
      mode: 'fixed_servers',
      proxyRules: 'http=127.0.0.1:10808;https=127.0.0.1:10808',
      proxyBypassRules: 'localhost,127.0.0.1,<local>',
    })
  })
})
