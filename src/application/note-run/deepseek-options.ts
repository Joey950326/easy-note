import { buildChatCompletionsUrl, DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL, normalizeServiceBaseUrl, resolveModelName } from '../ai-config'
import type { EffectiveAiConfig } from '../ai-config'

export function resolveEffectiveAiConfig(input: {
  readonly apiKey: string
  readonly endpoint?: string
  readonly model?: string
}): EffectiveAiConfig {
  const normalizedEndpoint = input.endpoint ? normalizeServiceBaseUrl(input.endpoint) : null
  const baseUrl = normalizedEndpoint ?? DEFAULT_AI_BASE_URL
  const model = resolveModelName(input.model ?? DEFAULT_AI_MODEL)
  const apiKey = input.apiKey.trim()
  return {
    apiKey,
    baseUrl,
    model,
    chatCompletionsUrl: buildChatCompletionsUrl(baseUrl),
  }
}
