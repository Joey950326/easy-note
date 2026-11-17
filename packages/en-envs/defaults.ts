import manifest from './defaults.json'

export const DEFAULT_AI_BASE_URL = manifest.ai.baseUrl
export const DEFAULT_AI_MODEL = manifest.ai.model

export type FactoryYouTubeProxySettings = {
  readonly enabled: boolean
  readonly host: string
  readonly port: number
  readonly protocol: 'http' | 'socks5'
}

export const defaultYouTubeProxySettings: FactoryYouTubeProxySettings = Object.freeze({
  ...manifest.youtubeProxy,
  protocol: manifest.youtubeProxy.protocol === 'socks5' ? 'socks5' : 'http',
})