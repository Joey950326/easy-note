const manifest = require('./defaults.json')

const DEFAULT_AI_BASE_URL = manifest.ai.baseUrl
const DEFAULT_AI_MODEL = manifest.ai.model
const defaultYouTubeProxySettings = Object.freeze({
  enabled: Boolean(manifest.youtubeProxy.enabled),
  host: String(manifest.youtubeProxy.host),
  port: Number(manifest.youtubeProxy.port),
  protocol: manifest.youtubeProxy.protocol === 'socks5' ? 'socks5' : 'http',
})

module.exports = {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  defaultYouTubeProxySettings,
}