const fs = require('node:fs')
const path = require('node:path')

const {
  AI_CONFIG_MISSING_MESSAGE,
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  assertEffectiveAiConfigReady,
  buildAiConfigSaveResult,
  buildChatCompletionsUrl,
  normalizeSavedRecord,
  normalizeServiceBaseUrl,
  resolveEffectiveAiConfig,
  toPublicView,
} = require('./generated/ai-config-logic.cjs')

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