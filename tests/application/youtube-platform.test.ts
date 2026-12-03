import { describe, expect, it, vi } from 'vitest'
import { YouTubePublicPlatform, YouTubeSubtitleError, extractYouTubeVideoId, isYouTubeVideoUrl } from '@en-platform/youtube/youtube'
import { YouTubePublicPlayer } from '@en-platform/youtube/youtube-player'
import { PublicVideoPlatform } from '@en-platform/common/video-platform'
import { PublicVideoPlayer } from '@en-platform/common/video-player'
import type { PlatformBoundary, PlayerBoundary } from '@en-app/ports'

function response(body: string, ok = true, contentType = 'text/html'): Response {
  return new Response(body, { status: ok ? 200 : 404, headers: { 'content-type': contentType } })
}

describe('YouTube 公共视频平台边界', () => {
  it('识别 watch、短链接和 Shorts 视频链接并拒绝其他平台', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe('dQw4w9WgXcQ')
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(isYouTubeVideoUrl('https://www.bilibili.com/video/BV1fixture')).toBe(false)
    expect(isYouTubeVideoUrl('not a url')).toBe(false)
  })

  it('请求 watch 页时携带浏览器 User-Agent，避免 YouTube 返回无字幕的机器人页面', async () => {
    const calls: RequestInit[] = []
    const platform = new YouTubePublicPlatform({
      fetch: async (input, init) => {
        calls.push(init ?? {})
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'UA Fixture' }), true, 'application/json')
        if (input.includes('/watch')) {
          return response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"UA Fixture","lengthSeconds":"10"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=ua","languageCode":"en","name":{"simpleText":"English"}}]}}};</script>')
        }
        return response('<text start="0" dur="1">ua</text>')
      },
    })
    await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    const watchInit = calls.find((_call, index) => index === 1)
    const userAgent = new Headers(watchInit?.headers).get('User-Agent') ?? ''
    expect(userAgent).toContain('Chrome/')
  })

  it('通过可替换的页面和字幕接口加载元数据与带时间信息字幕', async () => {
    const platform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'YouTube Fixture' }), true, 'application/json')
        if (input.includes('youtube.com/watch')) {
          return response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"YouTube Fixture","author":"Fixture 作者","lengthSeconds":"125"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://fixture.youtube.test/captions","languageCode":"zh-CN","name":{"simpleText":"中文"}}]}}};</script>')
        }
        return response('<text start="0" dur="4">第一句 &amp; 说明</text><text start="4" dur="5">第二句</text>')
      },
    })

    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    const transcript = await platform.getTranscript(video)

    expect(video).toMatchObject({ title: 'YouTube Fixture', author: 'Fixture 作者', platform: 'YouTube', duration: 125, platformVideoId: 'dQw4w9WgXcQ' })
    expect(transcript).toEqual({
      language: '中文',
      text: '第一句 & 说明\n第二句',
      cues: [
        { startTime: 0, endTime: 4, text: '第一句 & 说明' },
        { startTime: 4, endTime: 9, text: '第二句' },
      ],
    })
  })

  it('失效或不支持的链接返回明确错误', async () => {
    const platform = new YouTubePublicPlatform({ fetch: async () => response('', false) })

    await expect(platform.openVideo('https://www.youtube.com/watch?v=bad')).rejects.toThrow('无法识别的 YouTube 视频链接')
    await expect(platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).rejects.toThrow('YouTube 视频不存在、私密或已失效')
  })

  it('绑定会话上下文会传播到元数据和字幕请求，未绑定时保持公共请求', async () => {
    const contexts: unknown[] = []
    const sessionContext = { platform: 'YouTube' as const, partition: 'persist:easy-note-platform-youtube' }
    const platform = new YouTubePublicPlatform({
      fetch: async (input, _init, context) => {
        contexts.push(context)
        if (input.includes('/oembed')) return response(JSON.stringify({ title: '受限视频 Fixture' }), true, 'application/json')
        if (input.includes('youtube.com/watch')) return response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"受限视频 Fixture","lengthSeconds":"60"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://fixture.youtube.test/captions","languageCode":"zh-CN","name":{"simpleText":"中文"}}]}}};</script>')
        return response('<text start="0" dur="1">绑定字幕</text>')
      },
    })

    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ', sessionContext)
    await platform.getTranscript(video, 'zh-CN', sessionContext)
    expect(contexts).toEqual([sessionContext, sessionContext, sessionContext])

    contexts.length = 0
    const publicVideo = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await platform.getTranscript(publicVideo)
    expect(contexts).toEqual([undefined, undefined, undefined])
  })

  it('watch 页缺少内嵌 playerResponse 时回退到 innertube player API 获取字幕轨道', async () => {
    const playerPayload = {
      videoDetails: { title: 'Innertube Fixture', author: '作者', lengthSeconds: '90' },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=fixture&lang=en', languageCode: 'en', name: { simpleText: 'English (auto-generated)' } }],
        },
      },
    }
    const platform = new YouTubePublicPlatform({
      fetch: async (input, init) => {
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'Innertube Fixture' }), true, 'application/json')
        if (input.includes('/watch')) {
          return response('{"config":1}<meta>"INNERTUBE_API_KEY":"fixture-key"</meta>"INNERTUBE_CLIENT_VERSION":"fixture-version"')
        }
        if (input.includes('/youtubei/v1/player')) {
          expect(init?.method).toBe('POST')
          return response(JSON.stringify(playerPayload), true, 'application/json')
        }
        return response(JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: '自动字幕' }] }] }), true, 'application/json')
      },
    })

    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    const transcript = await platform.getTranscript(video, 'en')

    expect(video.title).toBe('Innertube Fixture')
    expect(transcript.text).toBe('自动字幕')
  })

  it('没有 ytInitialPlayerResponse 时不会误解析页面中的其它 JSON', async () => {
    const platform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'Broken Fixture' }), true, 'application/json')
        if (input.includes('/watch')) {
          return response('{"unrelated":true}"INNERTUBE_API_KEY":"k"</meta>')
        }
        return response('', false)
      },
    })
    await expect(platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).rejects.toThrow('YouTube 视频信息不完整')
  })

  it('公共视频没有字幕时返回明确错误', async () => {
    const platform = new YouTubePublicPlatform({
      fetch: async (input) => input.includes('/oembed')
        ? response(JSON.stringify({ title: 'No captions' }), true, 'application/json')
        : response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"No captions","lengthSeconds":"60"}};</script>'),
    })
    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await expect(platform.getTranscript(video)).rejects.toMatchObject({ kind: 'unavailable' } satisfies Pick<YouTubeSubtitleError, 'kind'>)
  })

  it('只请求指定语言，不会因为该轨为空就去下其他语言', async () => {
    const timedtextUrls: string[] = []
    const platform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'Track fallback' }), true, 'application/json')
        if (input.includes('/watch')) {
          return response('"VISITOR_DATA":"fixture-visitor"<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Track fallback","lengthSeconds":"60"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=empty-zh","languageCode":"zh-CN","name":{"simpleText":"中文"}},{"baseUrl":"https://www.youtube.com/api/timedtext?v=en-ok","languageCode":"en","name":{"simpleText":"English"}}]}}};</script>')
        }
        if (input.includes('timedtext')) {
          timedtextUrls.push(input)
          if (input.includes('timedtext?v=empty-zh')) return response('')
          if (input.includes('timedtext?v=en-ok')) return response('<text start="0" dur="2">English fallback works</text>')
        }
        if (input.includes('/youtubei/v1/player')) {
          return response(JSON.stringify({ videoDetails: { title: 'Track fallback', lengthSeconds: '60' } }), true, 'application/json')
        }
        return response('', false)
      },
    })
    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await expect(platform.getTranscript(video, 'zh-CN')).rejects.toMatchObject({ kind: 'empty' } satisfies Pick<YouTubeSubtitleError, 'kind'>)
    expect(timedtextUrls.every((url) => !url.includes('en-ok'))).toBe(true)
  })

  it('timedtext 返回空正文时归类为字幕正文为空', async () => {
    const platform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'Empty caption body' }), true, 'application/json')
        if (input.includes('/watch')) {
          return response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Empty caption body","lengthSeconds":"60"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=empty-web","languageCode":"en","name":{"simpleText":"English"}}]}}};</script>')
        }
        if (input.includes('/youtubei/v1/player')) return response(JSON.stringify({ videoDetails: { title: 'Empty caption body', lengthSeconds: '60' } }), true, 'application/json')
        return response('')
      },
    })
    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await expect(platform.getTranscript(video)).rejects.toMatchObject({ kind: 'empty' } satisfies Pick<YouTubeSubtitleError, 'kind'>)
  })

  it('WEB timedtext 为空时回退到 Android VR Innertube 客户端字幕', async () => {
    const androidVrUserAgent = 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip'
    const playerPayload = {
      videoDetails: { title: 'Fallback captions', lengthSeconds: '60' },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=fallback', languageCode: 'en', name: { simpleText: 'English (VR)' } }],
        },
      },
    }
    const timedtextUrls: string[] = []
    const platform = new YouTubePublicPlatform({
      fetch: async (input, init) => {
        if (input.includes('/oembed')) return response(JSON.stringify({ title: 'Fallback captions' }), true, 'application/json')
        if (input.includes('/watch')) {
          return response('"INNERTUBE_API_KEY":"fixture-key","INNERTUBE_CLIENT_VERSION":"fixture-version","VISITOR_DATA":"fixture-visitor-id"<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Fallback captions","lengthSeconds":"60"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=empty-web","languageCode":"en","name":{"simpleText":"English"}}]}}};</script>')
        }
        if (input.includes('timedtext')) {
          timedtextUrls.push(input)
          if (input.includes('timedtext?v=empty-web')) return response('')
          if (input.includes('timedtext?v=fallback')) {
            return response(JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: 'VR fallback caption' }] }] }), true, 'application/json')
          }
        }
        if (input.includes('/youtubei/v1/player') && init?.method === 'POST') {
          const body = typeof init.body === 'string' ? JSON.parse(init.body) : {}
          const headers = new Headers(init.headers)
          expect(body.context?.client?.clientName).toBe('ANDROID_VR')
          expect(headers.get('User-Agent')).toBe(androidVrUserAgent)
          expect(headers.get('X-YouTube-Client-Name')).toBe('28')
          expect(headers.get('X-YouTube-Client-Version')).toBe('1.65.10')
          expect(headers.get('Origin')).toBe('https://www.youtube.com')
          expect(headers.get('X-Goog-Visitor-Id')).toBe('fixture-visitor-id')
          return response(JSON.stringify(playerPayload), true, 'application/json')
        }
        return response('', false)
      },
    })
    const video = await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    const transcript = await platform.getTranscript(video, 'en')
    expect(transcript.text).toBe('VR fallback caption')
    expect(timedtextUrls).toHaveLength(2)
  })

  it('YouTube 与 Bilibili 共用统一平台和播放器边界', async () => {
    const youtube: PlatformBoundary = {
      name: 'YouTube fixture',
      openVideo: async (url) => ({ url, title: 'YouTube', platform: 'YouTube' }),
      getTranscript: async () => ({ language: '中文', text: '字幕', cues: [{ startTime: 0, endTime: 1, text: '字幕' }] }),
    }
    const bilibili: PlatformBoundary = {
      name: 'Bilibili fixture',
      openVideo: async (url) => ({ url, title: 'Bilibili', platform: 'Bilibili' }),
    }
    const platform = new PublicVideoPlatform(bilibili, youtube)
    expect((await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).platform).toBe('YouTube')
    await expect(platform.getTranscript({ url: '', title: '', platform: 'YouTube' })).resolves.toMatchObject({ text: '字幕' })

    const calls: string[] = []
    const createPlayer = (name: string): PlayerBoundary => ({
      name,
      load: async () => { calls.push(name) },
      play: async () => undefined,
      pause: async () => undefined,
      seek: async () => undefined,
      currentTime: async () => 0,
      duration: async () => 0,
    })
    const player = new PublicVideoPlayer(createPlayer('Bilibili'), createPlayer('YouTube'))
    await player.load({ url: '', title: '', platform: 'YouTube' })
    expect(calls).toEqual(['YouTube'])
  })

  it.each([['null', null], ['http://127.0.0.1:5173', 'http://127.0.0.1:5173']])('YouTube iframe only sends a usable origin (%s)', async (origin, expected) => {
    vi.stubGlobal('location', { origin })
    try {
      const player = new YouTubePublicPlayer({ iframe: { src: '' } })
      await player.load({ url: '', title: '', platform: 'YouTube', platformVideoId: 'FVzHpiMbRFA' })
      expect(new URL(player.element.src).searchParams.get('origin')).toBe(expected)
      await player.close()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('受控播放器读取 YouTube iframe 的实际播放时间事件并通知界面', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const eventTarget = {
      addEventListener: (_type: string, listener: (event: MessageEvent) => void) => { listeners.add(listener) },
      removeEventListener: (_type: string, listener: (event: MessageEvent) => void) => { listeners.delete(listener) },
    }
    const iframeWindow = { postMessage: () => undefined }
    const player = new YouTubePublicPlayer({ eventTarget, iframe: { src: '', contentWindow: iframeWindow } })
    const updates: number[] = []
    player.onTimeUpdate?.((time) => updates.push(time))
    const video = {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'YouTube Fixture',
      platform: 'YouTube',
      duration: 125,
      platformVideoId: 'dQw4w9WgXcQ',
    }

    await player.load(video)
    const event = {
      source: iframeWindow,
      origin: 'https://www.youtube.com',
      data: JSON.stringify({ event: 'infoDelivery', id: 1, channel: 'widget', info: { currentTime: 42, duration: 125 } }),
    } as unknown as MessageEvent
    listeners.forEach((listener) => listener(event))

    expect(await player.currentTime()).toBe(42)
    expect(await player.duration()).toBe(125)
    expect(updates).toEqual([42])
  })

  it('同一 iframe 切换视频时只接受当前加载代次的合法消息', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const messages: string[] = []
    const iframeWindow = { postMessage: (message: string) => messages.push(message) }
    const player = new YouTubePublicPlayer({
      iframe: { src: '', contentWindow: iframeWindow },
      eventTarget: {
        addEventListener: (_type, listener) => { listeners.add(listener) },
        removeEventListener: (_type, listener) => { listeners.delete(listener) },
      },
    })
    const states: string[] = []
    const errors: string[] = []
    player.onStateChange?.((state) => states.push(state))
    player.onError?.((error) => errors.push(error.message))

    await player.load({ url: 'https://www.youtube.com/watch?v=old', title: '旧视频', platform: 'YouTube', platformVideoId: 'old', duration: 125 })
    const oldListening = JSON.parse(messages.filter((message) => JSON.parse(message).event === 'listening').pop()!)
    await player.load({ url: 'https://www.youtube.com/watch?v=new', title: '新视频', platform: 'YouTube', platformVideoId: 'new', duration: 240 })
    const newListening = JSON.parse(messages.filter((message) => JSON.parse(message).event === 'listening').pop()!)
    expect(newListening.id).not.toBe(oldListening.id)
    expect(newListening.channel).toBe('widget')

    const statesAfterCurrentLoad = states.length
    const info = (association: Record<string, unknown>, currentTime: number, duration: number) => ({
      source: iframeWindow,
      origin: 'https://www.youtube.com',
      data: JSON.stringify({ event: 'infoDelivery', id: association.id, channel: association.channel, info: { currentTime, duration } }),
    }) as unknown as MessageEvent
    listeners.forEach((listener) => listener(info(oldListening, 99, 125)))
    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onStateChange', ...oldListening, info: { playerState: 1 } }) } as unknown as MessageEvent))
    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onError', ...oldListening, info: 150 }) } as unknown as MessageEvent))
    listeners.forEach((listener) => listener(info({}, 77, 125)))
    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onStateChange', info: { playerState: 1 } }) } as unknown as MessageEvent))
    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onError', info: 150 }) } as unknown as MessageEvent))

    expect(await player.currentTime()).toBe(0)
    expect(await player.duration()).toBe(240)
    expect(states).toHaveLength(statesAfterCurrentLoad)
    expect(errors).toEqual([])

    listeners.forEach((listener) => listener(info(newListening, 42, 240)))
    expect(await player.currentTime()).toBe(42)
    expect(await player.duration()).toBe(240)
  })

  it('iframe 尚未就绪时保留播放请求，只在当前播放器就绪后发送一次', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const messages: string[] = []
    const iframeWindow = { postMessage: (message: string) => messages.push(message) }
    const player = new YouTubePublicPlayer({ iframe: { src: '', contentWindow: iframeWindow }, eventTarget: {
      addEventListener: (_type, listener) => { listeners.add(listener) },
      removeEventListener: (_type, listener) => { listeners.delete(listener) },
    } })
    const video = { url: 'https://www.youtube.com/watch?v=fixture', title: 'Fixture', platform: 'YouTube', platformVideoId: 'fixture' }
    const playCommands = () => messages.map((message) => JSON.parse(message)).filter((message) => message.func === 'playVideo')
    const ready = (id: number) => listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: { event: 'onReady', id, channel: 'widget' } } as MessageEvent))
    try {
      await player.load(video)
      const canceled = player.play()
      expect(playCommands()).toHaveLength(0)
      await player.pause()
      await canceled
      await player.load(video)
      const queued = player.play()
      ready(1)
      expect(playCommands()).toHaveLength(0)
      ready(2)
      ready(2)
      expect(playCommands()).toEqual([expect.objectContaining({ id: 2, func: 'playVideo' })])
      await queued
    } finally {
      await player.close()
    }
  })

  it('iframe 一直未就绪时结束等待并报告播放失败', async () => {
    vi.useFakeTimers()
    const player = new YouTubePublicPlayer({ iframe: { src: '' } })
    try {
      await player.load({ url: 'https://www.youtube.com/watch?v=fixture', title: 'Fixture', platform: 'YouTube', platformVideoId: 'fixture' })
      const states: string[] = []
      player.onStateChange((state) => states.push(state))
      const result = expect(player.play()).rejects.toThrow('YouTube 视频加载失败')
      expect(states).toEqual(['buffering'])
      await vi.advanceTimersByTimeAsync(10_000)
      await result
    } finally {
      await player.close()
      vi.useRealTimers()
    }
  })

  it('只接受来自 YouTube iframe window 且来源可信的消息', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const iframeWindow = { postMessage: () => undefined }
    const player = new YouTubePublicPlayer({
      iframe: { src: '', contentWindow: iframeWindow },
      eventTarget: {
        addEventListener: (_type, listener) => { listeners.add(listener) },
        removeEventListener: (_type, listener) => { listeners.delete(listener) },
      },
    })
    await player.load({ url: 'https://www.youtube.com/watch?v=fixture', title: 'Fixture', platform: 'YouTube', platformVideoId: 'fixture', duration: 125 })
    const info = JSON.stringify({ event: 'infoDelivery', id: 1, channel: 'widget', info: { currentTime: 42, duration: 125 } })

    listeners.forEach((listener) => listener({ source: {}, origin: 'https://www.youtube.com', data: info } as unknown as MessageEvent))
    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://attacker.example', data: info } as unknown as MessageEvent))
    expect(await player.currentTime()).toBe(0)

    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: info } as unknown as MessageEvent))
    expect(await player.currentTime()).toBe(42)
  })

  it('YouTube 音量、静音和倍速只通过公开 iframe 命令控制', async () => {
    const messages: string[] = []
    const iframe = { src: '', contentWindow: { postMessage: (message: string) => messages.push(message) } }
    const player = new YouTubePublicPlayer({ iframe })
    await player.load({ url: 'https://www.youtube.com/watch?v=fixture', title: 'Fixture', platform: 'YouTube', platformVideoId: 'fixture', duration: 125 })

    expect(player.capabilities).toMatchObject({ volume: true, muted: true, playbackRate: true })
    await player.setVolume(0.4)
    await player.setMuted(true)
    await player.setPlaybackRate(1.5)

    const commands = messages.map((message) => JSON.parse(message)).filter((message) => message.event === 'command')
    expect(commands).toEqual(expect.arrayContaining([
      expect.objectContaining({ func: 'setVolume', args: [40] }),
      expect.objectContaining({ func: 'mute' }),
      expect.objectContaining({ func: 'setPlaybackRate', args: [1.5] }),
    ]))
  })

  it('YouTube iframe 错误会通知工作区且关闭时停止后台轮询', async () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    const timerCallbacks = new Set<() => void>()
    const iframeWindow = { postMessage: () => undefined }
    const player = new YouTubePublicPlayer({
      iframe: { src: '', contentWindow: iframeWindow },
      eventTarget: {
        addEventListener: (_type, listener) => { listeners.add(listener) },
        removeEventListener: (_type, listener) => { listeners.delete(listener) },
      },
      timer: {
        setInterval: (callback: () => void) => { timerCallbacks.add(callback); return callback as unknown as ReturnType<typeof setInterval> },
        clearInterval: (handle: ReturnType<typeof setInterval>) => { timerCallbacks.delete(handle as unknown as () => void) },
      },
    })
    const errors: string[] = []
    player.onError?.((error) => errors.push(error.message))
    await player.load({ url: 'https://www.youtube.com/watch?v=fixture', title: 'Fixture', platform: 'YouTube', platformVideoId: 'fixture', duration: 125 })
    listeners.forEach((listener) => listener({ source: iframeWindow, origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onError', id: 1, channel: 'widget', info: 150 }) } as unknown as MessageEvent))

    expect(errors).toEqual(['YouTube 视频加载失败，请检查视频是否可播放'])
    expect(timerCallbacks.size).toBe(1)
    await player.close?.()
    expect(timerCallbacks.size).toBe(0)
  })

  it('YouTube iframe 通过 listening 订阅和定时查询请求实际播放时间', async () => {
    const messages: string[] = []
    const timerCallbacks = new Set<() => void>()
    const iframe = {
      src: '',
      contentWindow: { postMessage: (message: string) => messages.push(message) },
      load: () => undefined,
    }
    const player = new YouTubePublicPlayer({
      iframe,
      timer: {
        setInterval: (callback: () => void) => {
          timerCallbacks.add(callback)
          return callback as unknown as ReturnType<typeof setInterval>
        },
        clearInterval: (handle: ReturnType<typeof setInterval>) => {
          timerCallbacks.delete(handle as unknown as () => void)
        },
      },
    })

    await player.load({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'YouTube Fixture',
      platform: 'YouTube',
      duration: 125,
      platformVideoId: 'dQw4w9WgXcQ',
    })
    expect(messages.some((message) => JSON.parse(message).event === 'listening')).toBe(true)

    timerCallbacks.forEach((callback) => callback())
    expect(messages.some((message) => JSON.parse(message).func === 'getCurrentTime')).toBe(true)
    expect(messages.some((message) => JSON.parse(message).func === 'getDuration')).toBe(true)
  })

  it('受控播放器加载 YouTube iframe 并复用播放控制边界', async () => {
    const player = new YouTubePublicPlayer()
    const video = {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'YouTube Fixture',
      platform: 'YouTube',
      duration: 125,
      platformVideoId: 'dQw4w9WgXcQ',
    }

    await player.load(video)
    expect(player.element.src).toContain('/embed/dQw4w9WgXcQ')
    await player.seek(42)
    expect(await player.currentTime()).toBe(42)
    expect(await player.duration()).toBe(125)
  })
})
