import { describe, expect, it, vi } from 'vitest'
import {
  YOUTUBE_BROWSER_USER_AGENT,
  configureYouTubePlatformSession,
} from '../../packages/en-core/youtube-platform-session.cjs'

describe('YouTube 平台会话 WebView 配置', () => {
  it('为 YouTube persist 分区设置 Chrome User-Agent', () => {
    const setUserAgent = vi.fn()
    configureYouTubePlatformSession({ setUserAgent })
    expect(setUserAgent).toHaveBeenCalledWith(YOUTUBE_BROWSER_USER_AGENT)
    expect(YOUTUBE_BROWSER_USER_AGENT).toContain('Chrome/')
  })
})