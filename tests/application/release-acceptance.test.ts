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

  it('渲染层可见的 preload bridge 不暴露 API Key', () => {
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-release-bridge' })

    expect(fixture.bridge.ai.analyze).toEqual(expect.any(Function))
    expect(fixture.bridge.ai.ask).toEqual(expect.any(Function))
    expect(fixture.bridge).not.toHaveProperty('apiKey')
    expect(fixture.bridge).not.toHaveProperty('DEEPSEEK_API_KEY')
    expect(fixture.bridge.ai).not.toHaveProperty('apiKey')
    expect(fixture.bridge.ai).not.toHaveProperty('DEEPSEEK_API_KEY')
  })
})
