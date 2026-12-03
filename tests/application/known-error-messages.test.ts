import { describe, expect, it } from 'vitest'
import { AI_CONFIG_MISSING_MESSAGE } from '@en-app/ai-config'
import { changeUiLocale, i18n } from '@en-i18n'
import { translateKnownErrorMessage } from '@en-ui/renderer/known-error-messages'

const DEEPSEEK_FORMAT_ERRORS: Array<{ zh: string; en: RegExp }> = [
  { zh: 'DeepSeek 视频笔记格式无效', en: /DeepSeek video note format is invalid/i },
  { zh: 'DeepSeek 视频看点格式无效', en: /DeepSeek video highlights format is invalid/i },
  { zh: 'DeepSeek 核心观点格式无效', en: /DeepSeek key point format is invalid/i },
  { zh: 'DeepSeek 行动清单格式无效', en: /DeepSeek action item format is invalid/i },
  { zh: 'DeepSeek 分析结果格式无效', en: /DeepSeek analysis result format is invalid/i },
  { zh: 'DeepSeek 返回内容不是有效 JSON', en: /DeepSeek response is not valid JSON/i },
]

describe('renderer 已知错误文案映射', () => {
  it('English 界面语言下将 AI 配置缺失串映射为英文', async () => {
    await changeUiLocale('en')
    const translated = translateKnownErrorMessage(AI_CONFIG_MISSING_MESSAGE, i18n.t)
    expect(translated).toMatch(/DeepSeek connection is not fully configured/i)
    expect(translated).not.toBe(AI_CONFIG_MISSING_MESSAGE)
    await changeUiLocale('zh-CN')
  })

  it('English 界面下将 DeepSeek 格式错误映射为英文，中文界面保留原文', async () => {
    await changeUiLocale('en')
    for (const { zh, en } of DEEPSEEK_FORMAT_ERRORS) {
      const translated = translateKnownErrorMessage(zh, i18n.t)
      expect(translated).toMatch(en)
      expect(translated).not.toBe(zh)
    }
    await changeUiLocale('zh-CN')
    for (const { zh } of DEEPSEEK_FORMAT_ERRORS) {
      expect(translateKnownErrorMessage(zh, i18n.t)).toBe(zh)
    }
    await changeUiLocale('zh-CN')
  })
})