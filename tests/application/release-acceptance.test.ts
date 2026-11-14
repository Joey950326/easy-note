import { createRequire } from 'node:module'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMainWithElectronFixture, type ElectronMainFixture } from '../fixtures/electron-main.fixture'

const require = createRequire(import.meta.url)
const { loadExternalEnvironment } = require('../../electron/config.cjs') as {
  loadExternalEnvironment(options: { app: { getPath(name: string): string }; cwd: string; dirname: string; execPath: string }): string | null
}

let fixture: ElectronMainFixture | undefined

const originalEnvironment = {
  apiKey: process.env.DEEPSEEK_API_KEY,
  endpoint: process.env.DEEPSEEK_API_ENDPOINT,
  model: process.env.DEEPSEEK_MODEL,
  configPath: process.env.EASY_NOTE_CONFIG_PATH,
}

afterEach(() => {
  fixture?.dispose()
  fixture = undefined
  for (const [key, value] of Object.entries({
    DEEPSEEK_API_KEY: originalEnvironment.apiKey,
    DEEPSEEK_API_ENDPOINT: originalEnvironment.endpoint,
    DEEPSEEK_MODEL: originalEnvironment.model,
    EASY_NOTE_CONFIG_PATH: originalEnvironment.configPath,
  })) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe('Windows 发布边界', () => {
  it('媒体 IPC 只返回 opaque 地址并复用平台会话，不把签名地址暴露给 renderer', async () => {
    fixture = loadMainWithElectronFixture({
      appPath: '/tmp/easy-note-media-bridge',
      platformSession: {
        cookies: { get: async () => [] },
        fetch: async (_url: string, init: any) => ({
          status: 200,
          ok: true,
          url: _url,
          headers: new Map([['content-type', 'application/json']]),
          json: async () => ({ code: 0, data: { durl: [{ url: 'https://cdn.hdslb.com/video.mp4?sign=fixture-secret' }] } }),
          text: async () => '',
          body: null,
        }),
      },
    })
    const opened = await fixture.bridge.mediaBridge.open({ platform: 'Bilibili', platformVideoId: 'BV1fixture', platformContentId: '123' }, { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' }) as { source: string }
    expect(opened.source).toMatch(/^easy-note-media:\/\/[A-Za-z0-9_-]+$/)
    expect(opened.source).not.toContain('sign=')
  })

  it('从用户数据目录的外部配置读取 DeepSeek 设置且不覆盖已有环境变量', () => {
    delete process.env.DEEPSEEK_API_KEY
    delete process.env.DEEPSEEK_API_ENDPOINT
    const userData = mkdtempSync(join(tmpdir(), 'easy-note-config-'))
    try {
      writeFileSync(join(userData, 'config.env'), 'DEEPSEEK_API_KEY=external-fixture-key\nDEEPSEEK_API_ENDPOINT=https://fixture.deepseek.test\n')
      const loaded = loadExternalEnvironment({
        app: { getPath: () => userData },
        cwd: userData,
        dirname: userData,
        execPath: join(userData, 'Easy Note.exe'),
      })
      expect(loaded).toBe(join(userData, 'config.env'))
      expect(process.env.DEEPSEEK_API_KEY).toBe('external-fixture-key')
      expect(process.env.DEEPSEEK_API_ENDPOINT).toBe('https://fixture.deepseek.test')

      process.env.DEEPSEEK_API_KEY = 'process-fixture-key'
      loadExternalEnvironment({
        app: { getPath: () => userData },
        cwd: userData,
        dirname: userData,
        execPath: join(userData, 'Easy Note.exe'),
      })
      expect(process.env.DEEPSEEK_API_KEY).toBe('process-fixture-key')
    } finally {
      rmSync(userData, { recursive: true, force: true })
    }
  })

  it('媒体 IPC 错误保留公开 kind，且不把凭证写入错误契约', async () => {
    fixture = loadMainWithElectronFixture({
      appPath: '/tmp/easy-note-media-error',
      platformSession: {
        cookies: { get: async () => [] },
        fetch: async () => ({
          status: 200,
          ok: true,
          url: 'https://api.bilibili.com/x/player/playurl',
          headers: new Map(),
          json: async () => ({ code: -101, message: '账号未登录' }),
          text: async () => '',
          body: null,
        }),
      },
    })
    await expect(fixture.bridge.mediaBridge.open({ platform: 'Bilibili', platformVideoId: 'BV1fixture', platformContentId: '123' }, { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' })).rejects.toMatchObject({ kind: 'login-required' })
  })

  it('渲染层可见的 preload bridge 不暴露 API Key', async () => {
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-release-bridge' })

    expect(fixture.bridge.ai.analyze).toEqual(expect.any(Function))
    expect(fixture.bridge.ai.ask).toEqual(expect.any(Function))
    expect(fixture.bridge).not.toHaveProperty('apiKey')
    expect(fixture.bridge).not.toHaveProperty('DEEPSEEK_API_KEY')
    expect(fixture.bridge.ai).not.toHaveProperty('apiKey')
    expect(fixture.bridge.ai).not.toHaveProperty('DEEPSEEK_API_KEY')
    expect(fixture.bridge.aiConfig.get).toEqual(expect.any(Function))
    expect(fixture.bridge.aiConfig.save).toEqual(expect.any(Function))
    const view = await fixture.bridge.aiConfig.get()
    expect(view).not.toHaveProperty('apiKey')
  })
})
