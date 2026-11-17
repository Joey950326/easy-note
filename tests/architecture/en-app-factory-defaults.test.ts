import fs from 'node:fs'
import path from 'node:path'
import manifest from '../../packages/en-envs/defaults.json'
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  FACTORY_YOUTUBE_PROXY_SETTINGS,
} from '@en-app/factory-defaults'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '../..')

describe('en-app 出厂默认（自 defaults.json 生成）', () => {
  it('factory-defaults.ts 标明为生成文件', () => {
    const source = fs.readFileSync(path.join(root, 'packages/en-app/factory-defaults.ts'), 'utf8')
    expect(source).toMatch(/generate-factory-defaults\.mjs/)
    expect(source).toMatch(/defaults\.json/)
  })
  it('AI 默认与 defaults.json 对齐', () => {
    expect(DEFAULT_AI_BASE_URL).toBe(manifest.ai.baseUrl)
    expect(DEFAULT_AI_MODEL).toBe(manifest.ai.model)
  })

  it('YouTube 代理默认与 defaults.json 对齐', () => {
    expect(FACTORY_YOUTUBE_PROXY_SETTINGS).toMatchObject(manifest.youtubeProxy)
  })
})