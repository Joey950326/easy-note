import { FACTORY_YOUTUBE_PROXY_SETTINGS as factoryYouTubeProxySettings } from './factory-defaults'

export type YouTubeProxyProtocol = 'http' | 'socks5'

export interface YouTubeProxySettings {
  readonly enabled: boolean
  readonly host: string
  readonly port: number
  readonly protocol: YouTubeProxyProtocol
}

export const youtubePlatformPartition = 'persist:easy-note-platform-youtube'

export const defaultYouTubeProxySettings: YouTubeProxySettings = { ...factoryYouTubeProxySettings }

export function normalizeYouTubeProxySettings(value: unknown): YouTubeProxySettings {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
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

export function buildYouTubeProxyRules(settings: YouTubeProxySettings): string | null {
  const normalized = normalizeYouTubeProxySettings(settings)
  if (!normalized.enabled) return null
  if (normalized.protocol === 'socks5') return `socks5://${normalized.host}:${normalized.port}`
  return `http=${normalized.host}:${normalized.port};https=${normalized.host}:${normalized.port}`
}
