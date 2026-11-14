const fs = require('node:fs')
const path = require('node:path')

const defaultYouTubeProxySettings = Object.freeze({
  enabled: true,
  host: '127.0.0.1',
  port: 10808,
  protocol: 'http',
})

function normalizeYouTubeProxySettings(value) {
  const source = value && typeof value === 'object' ? value : {}
  const protocol = source.protocol === 'socks5' ? 'socks5' : 'http'
  const port = Number(source.port)
  const host = typeof source.host === 'string' ? source.host.trim() : defaultYouTubeProxySettings.host
  const enabled = source.enabled === undefined ? defaultYouTubeProxySettings.enabled : Boolean(source.enabled)
  if (!host || !/^[a-zA-Z0-9.-]+$/.test(host)) {
    return { ...defaultYouTubeProxySettings, enabled, protocol }
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ...defaultYouTubeProxySettings, enabled, host, protocol }
  }
  return { enabled, host, port, protocol }
}

function buildYouTubeProxyRules(settings) {
  const normalized = normalizeYouTubeProxySettings(settings)
  if (!normalized.enabled) return null
  if (normalized.protocol === 'socks5') return `socks5://${normalized.host}:${normalized.port}`
  return `http=${normalized.host}:${normalized.port};https=${normalized.host}:${normalized.port}`
}

function settingsFile(app) {
  return path.join(app.getPath('userData'), 'youtube-proxy.json')
}

function loadYouTubeProxySettings(app) {
  try {
    const raw = fs.readFileSync(settingsFile(app), 'utf8')
    return normalizeYouTubeProxySettings(JSON.parse(raw))
  } catch {
    return { ...defaultYouTubeProxySettings }
  }
}

function saveYouTubeProxySettings(app, value) {
  const normalized = normalizeYouTubeProxySettings(value)
  fs.writeFileSync(settingsFile(app), JSON.stringify(normalized, null, 2), 'utf8')
  return normalized
}

async function applyProxyToSession(electronSession, settings) {
  if (!electronSession || typeof electronSession.setProxy !== 'function') return
  const rules = buildYouTubeProxyRules(settings)
  if (!rules) {
    await electronSession.setProxy({ mode: 'direct' })
    return
  }
  await electronSession.setProxy({
    mode: 'fixed_servers',
    proxyRules: rules,
    proxyBypassRules: 'localhost,127.0.0.1,<local>',
  })
}

function createYouTubeProxyController({ app, session, appRendererPartition, platformPartition }) {
  async function applyToYouTubeSessions(settings = loadYouTubeProxySettings(app)) {
    const normalized = normalizeYouTubeProxySettings(settings)
    const targets = [
      session.fromPartition(appRendererPartition),
      session.fromPartition(platformPartition('YouTube')),
    ]
    for (const electronSession of targets) {
      await applyProxyToSession(electronSession, normalized)
    }
    return normalized
  }

  return {
    load: () => loadYouTubeProxySettings(app),
    save: async (value) => {
      const normalized = saveYouTubeProxySettings(app, value)
      await applyToYouTubeSessions(normalized)
      return normalized
    },
    applyToYouTubeSessions,
  }
}

module.exports = {
  applyProxyToSession,
  buildYouTubeProxyRules,
  createYouTubeProxyController,
  defaultYouTubeProxySettings,
  loadYouTubeProxySettings,
  normalizeYouTubeProxySettings,
  saveYouTubeProxySettings,
}
