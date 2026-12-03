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
  'DeepSeek 视频笔记格式无效': 'errors.deepseekVideoNoteInvalid',
  'DeepSeek 视频看点格式无效': 'errors.deepseekVideoHighlightsInvalid',
  'DeepSeek 核心观点格式无效': 'errors.deepseekKeyPointInvalid',
  'DeepSeek 行动清单格式无效': 'errors.deepseekActionItemInvalid',
  'DeepSeek 分析结果格式无效': 'errors.deepseekAnalysisResultInvalid',
  'DeepSeek 返回内容不是有效 JSON': 'errors.deepseekInvalidJson',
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