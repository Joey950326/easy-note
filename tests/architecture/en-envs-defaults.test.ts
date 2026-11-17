import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  defaultYouTubeProxySettings,
} from '@en-envs/defaults'
import { ICON_PATHS, resolveApplicationIconPath } from '@en-envs/icon-paths'

const root = path.resolve(import.meta.dirname, '../..')

describe('en-envs 出厂默认', () => {
  it('defaults.json 不含 API Key 字段', () => {
    const raw = fs.readFileSync(path.join(root, 'packages/en-envs/defaults.json'), 'utf8')
    expect(raw.toLowerCase()).not.toMatch(/api[_-]?key/)
    const parsed = JSON.parse(raw) as Record<string, unknown>
    expect(JSON.stringify(parsed)).not.toMatch(/apiKey/i)
  })

  it('与 ADR 0004 默认服务根地址与模型一致', () => {
    expect(DEFAULT_AI_BASE_URL).toBe('https://api.deepseek.com')
    expect(DEFAULT_AI_MODEL).toBe('deepseek-v4-flash')
  })

  it('YouTube 代理出厂模板为本地 10808 HTTP', () => {
    expect(defaultYouTubeProxySettings).toEqual({
      enabled: true,
      host: '127.0.0.1',
      port: 10808,
      protocol: 'http',
    })
  })

  it('图标路径指向仓库内既有资源', () => {
    expect(fs.existsSync(path.join(root, ICON_PATHS.svgSource))).toBe(true)
    expect(resolveApplicationIconPath(root)).toBe(path.join(root, ICON_PATHS.png))
  })
})