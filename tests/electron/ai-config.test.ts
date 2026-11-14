import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMainWithElectronFixture, type ElectronMainFixture } from '../fixtures/electron-main.fixture'

const require = createRequire(import.meta.url)
const {
  createAiConfigController,
  loadSavedRecord,
  settingsFile,
} = require('../../electron/ai-config.cjs') as {
  createAiConfigController: (options: { app: { getPath: (name: string) => string } }) => {
    getPublicView: () => { saved: boolean; hasApiKey: boolean; baseUrl: string; model: string }
    save: (input: Record<string, string>) => { saved: boolean; hasApiKey: boolean; baseUrl: string; model: string }
  }
  loadSavedRecord: (app: { getPath: (name: string) => string }) => unknown
  settingsFile: (app: { getPath: (name: string) => string }) => string
}

let fixture: ElectronMainFixture | undefined
const originalEnvironment = {
  apiKey: process.env.DEEPSEEK_API_KEY,
  endpoint: process.env.DEEPSEEK_API_ENDPOINT,
  model: process.env.DEEPSEEK_MODEL,
}

afterEach(() => {
  fixture?.dispose()
  fixture = undefined
  for (const [key, value] of Object.entries({
    DEEPSEEK_API_KEY: originalEnvironment.apiKey,
    DEEPSEEK_API_ENDPOINT: originalEnvironment.endpoint,
    DEEPSEEK_MODEL: originalEnvironment.model,
  })) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe('AI 配置主进程', () => {
  it('未保存时读取环境变量', () => {
    const userData = mkdtempSync(join(tmpdir(), 'easy-note-ai-config-'))
    try {
      process.env.DEEPSEEK_API_KEY = 'env-secret'
      process.env.DEEPSEEK_API_ENDPOINT = 'https://fixture.deepseek.test/chat/completions'
      process.env.DEEPSEEK_MODEL = 'fixture-model'
      const controller = createAiConfigController({ app: { getPath: () => userData } })
      expect(controller.getPublicView()).toEqual({
        saved: false,
        hasApiKey: true,
        baseUrl: 'https://fixture.deepseek.test',
        model: 'fixture-model',
      })
    } finally {
      rmSync(userData, { recursive: true, force: true })
    }
  })

  it('保存后覆盖环境变量', () => {
    const userData = mkdtempSync(join(tmpdir(), 'easy-note-ai-config-save-'))
    try {
      process.env.DEEPSEEK_API_KEY = 'env-secret'
      process.env.DEEPSEEK_API_ENDPOINT = 'https://env.example.com/v1'
      const controller = createAiConfigController({ app: { getPath: () => userData } })
      const saved = controller.save({
        apiKey: 'saved-secret',
        baseUrl: 'https://saved.example.com',
        model: 'saved-model',
      })
      expect(saved).toEqual({
        saved: true,
        hasApiKey: true,
        baseUrl: 'https://saved.example.com',
        model: 'saved-model',
      })
      process.env.DEEPSEEK_API_KEY = 'another-env'
      process.env.DEEPSEEK_MODEL = 'another-model'
      expect(controller.getPublicView()).toEqual(saved)
    } finally {
      rmSync(userData, { recursive: true, force: true })
    }
  })

  it('非法地址不落盘', () => {
    const userData = mkdtempSync(join(tmpdir(), 'easy-note-ai-config-invalid-'))
    try {
      const controller = createAiConfigController({ app: { getPath: () => userData } })
      expect(() => controller.save({ apiKey: 'k', baseUrl: 'bad-url', model: '' })).toThrow(/服务根地址无效/)
      expect(existsSync(settingsFile({ getPath: () => userData }))).toBe(false)
    } finally {
      rmSync(userData, { recursive: true, force: true })
    }
  })

  it('get 结果不含 apiKey 字段', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'easy-note-ai-config-ipc-'))
    try {
      writeFileSync(join(userData, 'ai-config.json'), JSON.stringify({
        apiKey: 'disk-secret',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-v4-flash',
      }, null, 2))
      fixture = loadMainWithElectronFixture({ appPath: userData })
      const view = await fixture.bridge.aiConfig.get()
      expect(view).not.toHaveProperty('apiKey')
      expect(view.saved).toBe(true)
      expect(view.hasApiKey).toBe(true)
      expect(readFileSync(join(userData, 'ai-config.json'), 'utf8')).toContain('disk-secret')
    } finally {
      rmSync(userData, { recursive: true, force: true })
    }
  })
})
