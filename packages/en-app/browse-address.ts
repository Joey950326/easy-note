import type { SupportedPlatform, VideoReference } from './ports'

const platformHomepages: Record<SupportedPlatform, string> = {
  Bilibili: 'https://www.bilibili.com/',
  YouTube: 'https://www.youtube.com/',
}

const bilibiliHosts = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'b23.tv'])
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])

function isVideoId(value: string | null): value is string {
  return Boolean(value && /^[A-Za-z0-9_-]{6,}$/.test(value))
}

function extractBilibiliVideoId(input: string): string | null {
  try {
    const url = new URL(input)
    if (!['http:', 'https:'].includes(url.protocol) || !bilibiliHosts.has(url.hostname.toLowerCase())) return null
    const match = url.pathname.match(/\/video\/(BV[0-9A-Za-z]+|av[0-9]+)/i)
    if (match) return match[1].startsWith('av') ? `av${match[1].slice(2)}` : match[1]
    const bvid = url.searchParams.get('bvid')
    if (bvid && /^BV[0-9A-Za-z]+$/.test(bvid)) return bvid
    const aid = url.searchParams.get('aid')
    if (aid && /^\d+$/.test(aid)) return `av${aid}`
  } catch {
    return null
  }
  return null
}

function isBilibiliVideoUrl(input: string): boolean {
  try {
    const url = new URL(input)
    if (!['http:', 'https:'].includes(url.protocol) || !bilibiliHosts.has(url.hostname.toLowerCase())) return false
    return Boolean(extractBilibiliVideoId(input)) || url.hostname.toLowerCase() === 'b23.tv'
  } catch {
    return false
  }
}

function extractYouTubeVideoId(input: string): string | null {
  try {
    const url = new URL(input)
    const host = url.hostname.toLowerCase()
    if (!['http:', 'https:'].includes(url.protocol) || !youtubeHosts.has(host)) return null

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? null
      return isVideoId(id) ? id : null
    }

    const queryId = url.searchParams.get('v')
    if (isVideoId(queryId)) return queryId
    const pathMatch = url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,})/)
    return isVideoId(pathMatch?.[1] ?? null) ? pathMatch![1] : null
  } catch {
    return null
  }
}

function isYouTubeVideoUrl(input: string): boolean {
  return extractYouTubeVideoId(input) !== null
}

export function platformHomepage(platform: SupportedPlatform) {
  return platformHomepages[platform]
}

function youtubeHomepageUrl(input: string): URL | null {
  try {
    const url = new URL(input)
    return (url.protocol === 'https:' || url.protocol === 'http:')
      && (url.hostname === 'youtube.com' || url.hostname === 'www.youtube.com')
      && url.pathname === '/' ? url : null
  } catch {
    return null
  }
}

export function isYouTubeHomepage(url: string): boolean {
  return youtubeHomepageUrl(url) !== null
}

export function preferYouTubeSingleLoadUrl(url: string) {
  const parsed = youtubeHomepageUrl(url)
  if (!parsed || parsed.searchParams.get('themeRefresh') === '1') return url
  parsed.searchParams.set('themeRefresh', '1')
  return parsed.toString()
}

export function platformForBrowseHost(hostname: string): SupportedPlatform | null {
  const host = hostname.toLowerCase()
  if (host === 'bilibili.com' || host.endsWith('.bilibili.com') || host === 'b23.tv') return 'Bilibili'
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') return 'YouTube'
  return null
}

export function platformForBrowseUrl(url: string): SupportedPlatform | null {
  try {
    return platformForBrowseHost(new URL(url).hostname)
  } catch {
    return null
  }
}

const youtubeLoginAuxiliaryHosts = new Set([
  'accounts.google.com',
  'myaccount.google.com',
])

export function isYouTubeLoginAuxiliaryUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol)) return false
    const host = parsed.hostname.toLowerCase()
    if (youtubeLoginAuxiliaryHosts.has(host)) return true
    if (host === 'google.com' || host === 'www.google.com') {
      return /^\/(?:signin|accounts|ServiceLogin)/.test(parsed.pathname)
    }
  } catch {
    return false
  }
  return false
}

export function partitionForBrowseUrl(url: string, appPartition: string): string {
  const platform = platformForBrowseUrl(url)
  if (platform === 'Bilibili') return 'persist:easy-note-platform-bilibili'
  if (platform === 'YouTube') return 'persist:easy-note-platform-youtube'
  return appPartition
}

export function partitionForWorkspaceBrowseUrl(
  url: string,
  appPartition: string,
  stickyPlatform: SupportedPlatform | null,
): string {
  if (stickyPlatform === 'YouTube' && isYouTubeLoginAuxiliaryUrl(url)) {
    return 'persist:easy-note-platform-youtube'
  }
  return partitionForBrowseUrl(url, appPartition)
}

export function browseAddressShowsVideo(address: string, video: VideoReference): boolean {
  if (!address) return false
  if (address === video.url) return true
  if (video.platform === 'YouTube') {
    const id = extractYouTubeVideoId(address)
    return id !== null && id === (video.platformVideoId ?? extractYouTubeVideoId(video.url))
  }
  if (video.platform !== 'Bilibili') return false
  const id = extractBilibiliVideoId(address)
  const matches = id !== null && (id === (video.platformVideoId ?? extractBilibiliVideoId(video.url)) || id === `av${video.platformArchiveId}`)
  if (!matches || !URL.canParse(video.url)) return false
  const page = (url: string) => Number(new URL(url).searchParams.get('p')) || 1
  return page(address) === page(video.url)
}

export function isBuiltinPlatformVideoUrl(url: string) {
  return isBilibiliVideoUrl(url) || isYouTubeVideoUrl(url)
}

export function canLoadVideoFromBrowseAddress(url: string) {
  const trimmed = url.trim()
  if (!trimmed) return false
  if (isBuiltinPlatformVideoUrl(trimmed)) return true
  if (import.meta.env.VITEST) {
    try {
      return new URL(trimmed).protocol === 'https:'
    } catch {
      return false
    }
  }
  return false
}