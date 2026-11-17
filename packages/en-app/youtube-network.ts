import type { PlatformSessionContext } from './ports'
import { youtubePlatformPartition } from './youtube-proxy-settings'

export function isYouTubeNetworkRequest(input: string): boolean {
  try {
    const hostname = new URL(input).hostname.toLowerCase()
    return hostname === 'youtube.com'
      || hostname.endsWith('.youtube.com')
      || hostname === 'youtu.be'
      || hostname.endsWith('.googlevideo.com')
      || hostname.endsWith('.youtube-nocookie.com')
  } catch {
    return false
  }
}

export function shouldUseYouTubePlatformFetch(input: string): boolean {
  if (!isYouTubeNetworkRequest(input)) return false
  try {
    const hostname = new URL(input).hostname.toLowerCase()
    return !hostname.endsWith('.googlevideo.com')
  } catch {
    return false
  }
}

export function publicYouTubeSessionContext(
  hasPlatformFetch: boolean,
): PlatformSessionContext | undefined {
  if (!hasPlatformFetch) return undefined
  return { platform: 'YouTube', partition: youtubePlatformPartition }
}
