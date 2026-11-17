import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL } from './factory-defaults'

export { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL }

export type AiConfigSavedRecord = {
  readonly apiKey: string
  readonly baseUrl: string
  readonly model: string
}

export type AiConfigEnvironment = {
  readonly apiKey?: string
  readonly endpoint?: string
  readonly model?: string
}

export type AiConfigSaveInput = {
  readonly apiKey?: string
  readonly baseUrl?: string
  readonly model?: string
}

export type EffectiveAiConfig = {
  readonly apiKey: string
  readonly baseUrl: string
  readonly model: string
  readonly chatCompletionsUrl: string
}

export type AiConfigPublicView = {
  readonly saved: boolean
  readonly hasApiKey: boolean
  readonly baseUrl: string
  readonly model: string
}

export type AiConfigSaveResult =
  | { readonly ok: true; readonly record: AiConfigSavedRecord; readonly publicView: AiConfigPublicView }
  | { readonly ok: false; readonly message: string }

function trimOptional(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function normalizeServiceBaseUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!url.hostname) return null
  if (url.username || url.password) return null
  if (url.search || url.hash) return null

  let pathname = url.pathname
  while (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1)
  if (pathname.endsWith('/chat/completions')) {
    pathname = pathname.slice(0, -'/chat/completions'.length) || '/'
  }
  while (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1)
  if (pathname === '/') pathname = ''

  return `${url.protocol}//${url.host}${pathname}`
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = normalizeServiceBaseUrl(baseUrl)
  if (!normalized) throw new Error('服务根地址无效')
  return `${normalized}/chat/completions`
}

export function resolveModelName(model: string | undefined): string {
  const trimmed = typeof model === 'string' ? model.trim() : ''
  return trimmed || DEFAULT_AI_MODEL
}

export function readEnvironmentConfig(env: AiConfigEnvironment = {}): AiConfigEnvironment {
  return {
    apiKey: trimOptional(env.apiKey),
    endpoint: trimOptional(env.endpoint),
    model: trimOptional(env.model),
  }
}

export function resolveEffectiveAiConfig(
  saved: AiConfigSavedRecord | null,
  env: AiConfigEnvironment = {},
): EffectiveAiConfig {
  const external = readEnvironmentConfig(env)
  if (saved) {
    const baseUrl = normalizeServiceBaseUrl(saved.baseUrl) ?? DEFAULT_AI_BASE_URL
    const model = resolveModelName(saved.model)
    const apiKey = saved.apiKey.trim()
    return {
      apiKey,
      baseUrl,
      model,
      chatCompletionsUrl: buildChatCompletionsUrl(baseUrl),
    }
  }

  const normalizedEndpoint = external.endpoint ? normalizeServiceBaseUrl(external.endpoint) : null
  const baseUrl = normalizedEndpoint ?? DEFAULT_AI_BASE_URL
  const model = resolveModelName(external.model)
  const apiKey = external.apiKey ?? ''
  return {
    apiKey,
    baseUrl,
    model,
    chatCompletionsUrl: buildChatCompletionsUrl(baseUrl),
  }
}

export function toPublicView(saved: AiConfigSavedRecord | null, effective: EffectiveAiConfig): AiConfigPublicView {
  return {
    saved: saved !== null,
    hasApiKey: effective.apiKey.length > 0,
    baseUrl: effective.baseUrl,
    model: effective.model,
  }
}

export function buildAiConfigSaveResult(
  saved: AiConfigSavedRecord | null,
  env: AiConfigEnvironment,
  input: AiConfigSaveInput,
): AiConfigSaveResult {
  const effective = resolveEffectiveAiConfig(saved, env)
  const trimmedBaseUrl = trimOptional(input.baseUrl)
  const normalizedBaseUrl = normalizeServiceBaseUrl(trimmedBaseUrl)
  if (!normalizedBaseUrl) {
    return { ok: false, message: '服务根地址无效，请填写以 http:// 或 https:// 开头且不带查询参数或用户信息的地址。' }
  }

  const trimmedApiKey = trimOptional(input.apiKey)
  const resolvedApiKey = trimmedApiKey || effective.apiKey
  const record: AiConfigSavedRecord = {
    apiKey: resolvedApiKey,
    baseUrl: normalizedBaseUrl,
    model: trimOptional(input.model),
  }
  const nextEffective = resolveEffectiveAiConfig(record, env)
  return {
    ok: true,
    record,
    publicView: toPublicView(record, nextEffective),
  }
}

export function normalizeSavedRecord(value: unknown): AiConfigSavedRecord | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  const baseUrl = typeof source.baseUrl === 'string' ? source.baseUrl.trim() : ''
  const normalizedBaseUrl = normalizeServiceBaseUrl(baseUrl)
  if (!normalizedBaseUrl) return null
  return {
    apiKey: typeof source.apiKey === 'string' ? source.apiKey.trim() : '',
    baseUrl: normalizedBaseUrl,
    model: typeof source.model === 'string' ? source.model.trim() : '',
  }
}

export const AI_CONFIG_MISSING_MESSAGE = 'DeepSeek 连接未配置完整，请在「设置 → AI 配置」中填写 API Key 与服务根地址。'

export function assertEffectiveAiConfigReady(config: EffectiveAiConfig): void {
  if (!config.apiKey.trim() || !config.baseUrl.trim()) {
    throw new Error(AI_CONFIG_MISSING_MESSAGE)
  }
}
