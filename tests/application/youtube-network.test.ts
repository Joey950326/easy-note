import { describe, expect, it } from 'vitest'
import { isYouTubeNetworkRequest, shouldUseYouTubePlatformFetch } from '../../src/application/youtube-network'

describe('YouTube 网络请求识别', () => {
  it('识别 oembed 与 watch 页面', () => {
    expect(isYouTubeNetworkRequest('https://www.youtube.com/oembed?url=x')).toBe(true)
    expect(isYouTubeNetworkRequest('https://www.youtube.com/watch?v=abc')).toBe(true)
  })

  it('googlevideo 仅走主会话代理而不经过平台抓取策略', () => {
    expect(isYouTubeNetworkRequest('https://rr1---sn.example.googlevideo.com/videoplayback?id=fixture')).toBe(true)
    expect(shouldUseYouTubePlatformFetch('https://rr1---sn.example.googlevideo.com/videoplayback?id=fixture')).toBe(false)
    expect(shouldUseYouTubePlatformFetch('https://www.youtube.com/watch?v=abc')).toBe(true)
  })
})
