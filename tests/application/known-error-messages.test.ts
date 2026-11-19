import { describe, expect, it } from 'vitest'
import { AI_CONFIG_MISSING_MESSAGE } from '@en-app/ai-config'
import { changeUiLocale, i18n } from '@en-i18n'
import { translateKnownErrorMessage } from '@en-ui/renderer/known-error-messages'

describe('renderer 已知错误文案映射', () => {
  it('English 界面语言下将 AI 配置缺失串映射为英文', async () => {
    await changeUiLocale('en')
    const translated = translateKnownErrorMessage(AI_CONFIG_MISSING_MESSAGE, i18n.t)
    expect(translated).toMatch(/DeepSeek connection is not fully configured/i)
    expect(translated).not.toBe(AI_CONFIG_MISSING_MESSAGE)
    await changeUiLocale('zh-CN')
  })
})