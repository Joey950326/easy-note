import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  buildAiConfigSaveResult,
  buildChatCompletionsUrl,
  normalizeSavedRecord,
  normalizeServiceBaseUrl,
  resolveEffectiveAiConfig,
  toPublicView,
} from '../../src/application/ai-config'

describe('AI 配置领域规则', () => {
  it('规范化服务根地址并去掉 /chat/completions 后缀', () => {
    expect(normalizeServiceBaseUrl('  https://api.deepseek.com/chat/completions/  ')).toBe('https://api.deepseek.com')
    expect(normalizeServiceBaseUrl('https://api.openai.com/v1')).toBe('https://api.openai.com/v1')
    expect(normalizeServiceBaseUrl('http://127.0.0.1:11434/v1')).toBe('http://127.0.0.1:11434/v1')
  })

  it('拒绝带查询串、片段或用户信息的地址', () => {
    expect(normalizeServiceBaseUrl('https://api.deepseek.com?x=1')).toBeNull()
    expect(normalizeServiceBaseUrl('https://api.deepseek.com#frag')).toBeNull()
    expect(normalizeServiceBaseUrl('https://user:pass@api.deepseek.com')).toBeNull()
    expect(normalizeServiceBaseUrl('ftp://api.deepseek.com')).toBeNull()
  })

  it('未保存时从环境变量解出生效配置，地址和模型缺省用默认值', () => {
    const effective = resolveEffectiveAiConfig(null, {})
    expect(effective.baseUrl).toBe(DEFAULT_AI_BASE_URL)
    expect(effective.model).toBe(DEFAULT_AI_MODEL)
    expect(effective.chatCompletionsUrl).toBe(buildChatCompletionsUrl(DEFAULT_AI_BASE_URL))
    expect(effective.apiKey).toBe('')
  })

  it('未保存时读取环境变量里的完整 chat completions 地址', () => {
    const effective = resolveEffectiveAiConfig(null, {
      apiKey: ' env-key ',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      model: ' fixture-model ',
    })
    expect(effective.apiKey).toBe('env-key')
    expect(effective.baseUrl).toBe('https://fixture.deepseek.test')
    expect(effective.model).toBe('fixture-model')
  })

  it('保存后环境变量不再覆盖，且空密钥不回退到环境变量', () => {
    const saved = { apiKey: '', baseUrl: 'https://saved.example.com', model: '' }
    const effective = resolveEffectiveAiConfig(saved, {
      apiKey: 'env-key',
      endpoint: 'https://env.example.com/v1',
      model: 'env-model',
    })
    expect(effective.apiKey).toBe('')
    expect(effective.baseUrl).toBe('https://saved.example.com')
    expect(effective.model).toBe(DEFAULT_AI_MODEL)
  })

  it('密钥留空保存时沿用当时生效的密钥', () => {
    const saved = buildAiConfigSaveResult(null, { apiKey: 'env-key' }, { apiKey: '', baseUrl: DEFAULT_AI_BASE_URL, model: '' })
    expect(saved.ok).toBe(true)
    if (!saved.ok) return
    expect(saved.record.apiKey).toBe('env-key')
    expect(saved.publicView.saved).toBe(true)
    expect(saved.publicView.hasApiKey).toBe(true)

    const keepSaved = buildAiConfigSaveResult(saved.record, { apiKey: 'new-env' }, {
      apiKey: '',
      baseUrl: 'https://saved.example.com',
      model: 'custom-model',
    })
    expect(keepSaved.ok).toBe(true)
    if (!keepSaved.ok) return
    expect(keepSaved.record.apiKey).toBe('env-key')
    expect(keepSaved.record.model).toBe('custom-model')
  })

  it('非法地址保存失败且不生成记录', () => {
    const result = buildAiConfigSaveResult(null, {}, { apiKey: 'key', baseUrl: 'not-a-url', model: '' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toMatch(/服务根地址无效/)
  })

  it('公开视图只含 saved、hasApiKey、baseUrl、model', () => {
    const effective = resolveEffectiveAiConfig({ apiKey: 'secret', baseUrl: DEFAULT_AI_BASE_URL, model: '' }, {})
    const view = toPublicView({ apiKey: 'secret', baseUrl: DEFAULT_AI_BASE_URL, model: '' }, effective)
    expect(view).toEqual({
      saved: true,
      hasApiKey: true,
      baseUrl: DEFAULT_AI_BASE_URL,
      model: DEFAULT_AI_MODEL,
    })
    expect(view).not.toHaveProperty('apiKey')
  })

  it('normalizeSavedRecord 校验磁盘记录', () => {
    expect(normalizeSavedRecord({ apiKey: 'k', baseUrl: 'https://api.deepseek.com/', model: 'm' })).toEqual({
      apiKey: 'k',
      baseUrl: 'https://api.deepseek.com',
      model: 'm',
    })
    expect(normalizeSavedRecord({ apiKey: 'k', baseUrl: '???', model: 'm' })).toBeNull()
  })
})
