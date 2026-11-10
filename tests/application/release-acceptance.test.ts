import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterEach } from 'vitest'

const require = createRequire(import.meta.url)
const { loadExternalEnvironment } = require('../../electron/config.cjs') as {
  loadExternalEnvironment(options: { app: { getPath(name: string): string }; cwd: string; dirname: string; execPath: string }): string | null
}

const originalEnvironment = {
  apiKey: process.env.DEEPSEEK_API_KEY,
  endpoint: process.env.DEEPSEEK_API_ENDPOINT,
  model: process.env.DEEPSEEK_MODEL,
  configPath: process.env.EASY_NOTE_CONFIG_PATH,
}

afterEach(() => {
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

  it('前端生产资源不包含 API Key 配置名或示例密钥', () => {
    const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>
      build: { files: string[]; extraResources: Array<{ from: string; to: string }> }
    }
    expect(packageJson.scripts['build:electron']).toContain('--win')
    expect(packageJson.scripts['package:win']).toContain('electron-builder')
    expect(packageJson.build.files).toContain('prisma/**/*')
    expect(packageJson.build.extraResources.some((resource) => resource.to.includes('query_engine-windows.dll.node'))).toBe(true)

    const frontendSource = readFileSync('src/renderer/main.tsx', 'utf8')
    expect(frontendSource).not.toContain('DEEPSEEK_API_KEY')
    expect(frontendSource).not.toContain('external-fixture-key')
  })
})
