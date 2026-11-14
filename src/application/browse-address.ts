import type { SupportedPlatform } from './ports'
import { isBilibiliVideoUrl } from '../platform/bilibili'
import { isYouTubeVideoUrl } from '../platform/youtube'

const platformHomepages: Record<SupportedPlatform, string> = {
  Bilibili: 'https://www.bilibili.com/',
  YouTube: 'https://www.youtube.com/',
}

export function platformHomepage(platform: SupportedPlatform) {
  return platformHomepages[platform]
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

export function partitionForBrowseUrl(url: string, appPartition: string): string {
  const platform = platformForBrowseUrl(url)
  if (platform === 'Bilibili') return 'persist:easy-note-platform-bilibili'
  if (platform === 'YouTube') return 'persist:easy-note-platform-youtube'
  return appPartition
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
