import type { TFunction } from 'i18next'
import { AI_CONFIG_MISSING_MESSAGE } from '@en-app/ai-config'

const AI_CONFIG_INVALID_BASE_URL_MESSAGE =
  '服务根地址无效，请填写以 http:// 或 https:// 开头且不带查询参数或用户信息的地址。'

const KNOWN_MESSAGE_KEYS: Record<string, string> = {
  [AI_CONFIG_MISSING_MESSAGE]: 'errors.aiConfigMissing',
  [AI_CONFIG_INVALID_BASE_URL_MESSAGE]: 'errors.aiConfigInvalidBaseUrl',
  '服务根地址无效': 'errors.aiConfigInvalidBaseUrlShort',
  'AI 配置无效': 'errors.aiConfigInvalid',
  'AI 服务暂时不可用': 'workspace.errors.aiUnavailable',
  'DeepSeek API Key 未配置': 'errors.deepseekApiKeyMissing',
}

export function translateKnownErrorMessage(message: string, t: TFunction): string {
  const trimmed = message.trim()
  const key = KNOWN_MESSAGE_KEYS[trimmed]
  if (key) return t(key)
  return message
}

const IPC_ERROR_PREFIX = /^Error invoking remote method '[^']+': (?:Error: )?/s

export function resolveRendererErrorMessage(cause: unknown, t: TFunction): string {
  if (!(cause instanceof Error) || !cause.message) return t('workspace.errors.aiUnavailable')
  const raw = cause.message.replace(IPC_ERROR_PREFIX, '').trim() || cause.message
  return translateKnownErrorMessage(raw, t)
}