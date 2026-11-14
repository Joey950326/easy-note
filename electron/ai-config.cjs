const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_AI_BASE_URL = 'https://api.deepseek.com'
const DEFAULT_AI_MODEL = 'deepseek-v4-flash'
const AI_CONFIG_MISSING_MESSAGE = 'DeepSeek 连接未配置完整，请在「设置 → AI 配置」中填写 API Key 与服务根地址。'

function trimOptional(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeServiceBaseUrl(raw) {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let url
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

function buildChatCompletionsUrl(baseUrl) {
  const normalized = normalizeServiceBaseUrl(baseUrl)
  if (!normalized) throw new Error('服务根地址无效')
  return `${normalized}/chat/completions`
}

function resolveModelName(model) {
  const trimmed = typeof model === 'string' ? model.trim() : ''
  return trimmed || DEFAULT_AI_MODEL
}

function readEnvironmentConfig(env = {}) {
  return {
    apiKey: trimOptional(env.apiKey),
    endpoint: trimOptional(env.endpoint),
    model: trimOptional(env.model),
  }
}

function resolveEffectiveAiConfig(saved, env = {}) {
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

function toPublicView(saved, effective) {
  return {
    saved: saved !== null,
    hasApiKey: effective.apiKey.length > 0,
    baseUrl: effective.baseUrl,
    model: effective.model,
  }
}

function buildAiConfigSaveResult(saved, env, input) {
  const effective = resolveEffectiveAiConfig(saved, env)
  const trimmedBaseUrl = trimOptional(input.baseUrl)
  const normalizedBaseUrl = normalizeServiceBaseUrl(trimmedBaseUrl)
  if (!normalizedBaseUrl) {
    return { ok: false, message: '服务根地址无效，请填写以 http:// 或 https:// 开头且不带查询参数或用户信息的地址。' }
  }

  const trimmedApiKey = trimOptional(input.apiKey)
  const resolvedApiKey = trimmedApiKey || effective.apiKey
  const record = {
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

function normalizeSavedRecord(value) {
  if (!value || typeof value !== 'object') return null
  const baseUrl = typeof value.baseUrl === 'string' ? value.baseUrl.trim() : ''
  const normalizedBaseUrl = normalizeServiceBaseUrl(baseUrl)
  if (!normalizedBaseUrl) return null
  return {
    apiKey: typeof value.apiKey === 'string' ? value.apiKey.trim() : '',
    baseUrl: normalizedBaseUrl,
    model: typeof value.model === 'string' ? value.model.trim() : '',
  }
}

function assertEffectiveAiConfigReady(config) {
  if (!config.apiKey.trim() || !config.baseUrl.trim()) {
    throw new Error(AI_CONFIG_MISSING_MESSAGE)
  }
}

function settingsFile(app) {
  return path.join(app.getPath('userData'), 'ai-config.json')
}

function readEnvironmentFromProcess() {
  return {
    apiKey: process.env.DEEPSEEK_API_KEY,
    endpoint: process.env.DEEPSEEK_API_ENDPOINT,
    model: process.env.DEEPSEEK_MODEL,
  }
}

function loadSavedRecord(app) {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(app), 'utf8'))
    return normalizeSavedRecord(raw)
  } catch (cause) {
    if (cause && cause.code === 'ENOENT') return null
    return null
  }
}

function saveSavedRecord(app, record) {
  fs.writeFileSync(settingsFile(app), JSON.stringify(record, null, 2), 'utf8')
}

function createAiConfigController({ app }) {
  function currentEnvironment() {
    return readEnvironmentFromProcess()
  }

  function getSavedRecord() {
    return loadSavedRecord(app)
  }

  function getEffectiveConfig() {
    return resolveEffectiveAiConfig(getSavedRecord(), currentEnvironment())
  }

  return {
    getPublicView() {
      const saved = getSavedRecord()
      return toPublicView(saved, resolveEffectiveAiConfig(saved, currentEnvironment()))
    },
    getEffectiveConfig,
    save(input) {
      const saved = getSavedRecord()
      const result = buildAiConfigSaveResult(saved, currentEnvironment(), input && typeof input === 'object' ? input : {})
      if (!result.ok) throw new Error(result.message)
      saveSavedRecord(app, result.record)
      return result.publicView
    },
    assertReadyForRequest() {
      assertEffectiveAiConfigReady(getEffectiveConfig())
    },
  }
}

module.exports = {
  AI_CONFIG_MISSING_MESSAGE,
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  assertEffectiveAiConfigReady,
  buildAiConfigSaveResult,
  buildChatCompletionsUrl,
  createAiConfigController,
  loadSavedRecord,
  normalizeSavedRecord,
  normalizeServiceBaseUrl,
  resolveEffectiveAiConfig,
  saveSavedRecord,
  settingsFile,
  toPublicView,
}
