import { describe, expect, it } from 'vitest'
import { BilibiliPublicPlatform, BilibiliSubtitleError, extractBilibiliVideoId, isBilibiliVideoUrl } from '@en-platform/bilibili/bilibili'
import { BilibiliPublicPlayer } from '@en-platform/bilibili/bilibili-player'

function jsonResponse(value: unknown, ok = true): Response {
  return new Response(JSON.stringify(value), { status: ok ? 200 : 502, headers: { 'content-type': 'application/json' } })
}

const WBI_NAV_FIXTURE = {
  code: 0,
  data: {
    wbi_img: {
      img_url: 'https://i0.hdslb.com/bfs/wbi/7cd08494.png',
      sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff.png',
    },
  },
}

function viewData(extra: Record<string, unknown> = {}) {
  return { code: 0, data: { bvid: 'BV1fixture', aid: 100, cid: 42, title: 'Fixture', duration: 60, ...extra } }
}

function isSubtitleCatalogRequest(input: string): boolean {
  return input.includes('/x/player/wbi/v2')
}

function isUnsignedPlayerV2(input: string): boolean {
  return input.includes('/x/player/v2') && !input.includes('/x/player/wbi/v2')
}

describe('Bilibili 公共视频平台边界', () => {
  it('字幕目录使用带 WBI 签名的 player/wbi/v2，不调用未签名 player/v2', async () => {
    const requested: string[] = []
    const platform = new BilibiliPublicPlatform({
      fetch: async (input) => {
        requested.push(input)
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: 'WBI 目录 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isUnsignedPlayerV2(input)) {
          return jsonResponse({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', subtitle_url: '/bfs/subtitle/wrong.json' }] } } })
        }
        if (isSubtitleCatalogRequest(input)) {
          return jsonResponse({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', lan_doc: '中文', subtitle_url: '/bfs/subtitle/right.json' }] } } })
        }
        return jsonResponse({ body: [{ from: 0, to: 1, content: '对应当前视频的 fixture' }] })
      },
    })
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')
    await expect(platform.getTranscript(video)).resolves.toMatchObject({ text: '对应当前视频的 fixture' })
    expect(requested.some(isUnsignedPlayerV2)).toBe(false)
    expect(requested.some((url) => url.includes('/x/player/wbi/v2') && url.includes('w_rid=') && url.includes('wts='))).toBe(true)
  })

  it.each([
    ['ai-zh', '中文（自动生成）'],
    ['und', '中文'],
  ])('英文竞争时按中文显示名识别 %s/%s', async (lan, name) => {
    const platform = new BilibiliPublicPlatform({ fetch: async (input) => {
      if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
      if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { subtitles: [
        { lan: 'en', lan_doc: 'English', subtitle_url: '/bfs/subtitle/en.json' },
        { lan, lan_doc: name, subtitle_url: '/bfs/subtitle/zh.json' },
      ] } } })
      return jsonResponse({ body: [{ from: 0, to: 1, content: input.endsWith('/zh.json') ? '中文字幕' : 'English' }] })
    } })
    const video = { url: 'https://www.bilibili.com/video/BVfixture', title: 'fixture', platform: 'Bilibili', platformVideoId: 'BVfixture', platformContentId: '42', platformArchiveId: '100' }
    await expect(platform.getTranscript(video)).resolves.toMatchObject({ language: name, text: '中文字幕' })
  })

  it('识别 BV、av 视频链接并拒绝其他平台', () => {
    expect(extractBilibiliVideoId('https://www.bilibili.com/video/BV1fixture')).toBe('BV1fixture')
    expect(extractBilibiliVideoId('https://www.bilibili.com/video/av12345')).toBe('av12345')
    expect(isBilibiliVideoUrl('https://b23.tv/abc123')).toBe(true)
    expect(extractBilibiliVideoId('https://www.youtube.com/watch?v=abc')).toBeNull()
    expect(isBilibiliVideoUrl('not a url')).toBe(false)
  })

  it('通过公共接口加载元数据和带时间信息的字幕 fixture', async () => {
    const platform = new BilibiliPublicPlatform({
      apiBaseUrl: 'https://api.bilibili.com',
      fetch: async (input) => {
        if (input.includes('/x/web-interface/view')) {
          return jsonResponse(viewData({ title: '公共视频 Fixture', owner: { name: 'Bilibili Fixture 作者' }, duration: 125 }))
        }
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) {
          return jsonResponse({ code: 0, data: { subtitle: { list: [{ lan: 'zh-CN', lan_doc: '中文', subtitle_url: '/bfs/subtitle/subtitle.json' }] } } })
        }
        return jsonResponse({ body: [
          { from: 0, to: 4, content: '第一句' },
          { from: 4, to: 9, content: '第二句' },
        ] })
      },
    })

    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')
    const transcript = await platform.getTranscript(video)

    expect(video).toMatchObject({ title: '公共视频 Fixture', author: 'Bilibili Fixture 作者', platform: 'Bilibili', duration: 125, platformVideoId: 'BV1fixture', platformContentId: '42', platformArchiveId: '100' })
    expect(transcript).toEqual({
      language: '中文',
      text: '第一句\n第二句',
      cues: [
        { startTime: 0, endTime: 4, text: '第一句' },
        { startTime: 4, endTime: 9, text: '第二句' },
      ],
    })
  })

  it('兼容线上 subtitle.subtitles 字段并返回实际语言', async () => {
    const platform = new BilibiliPublicPlatform({
      fetch: async (input) => {
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '线上字段 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: {
          subtitles: [{ lan: 'zh-CN', lan_doc: '中文（简体）', subtitle_url: '/bfs/subtitle/online.json' }],
        } } })
        return jsonResponse({ body: [{ from: 0, to: 2, content: '线上字段字幕' }] })
      },
    })

    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')
    await expect(platform.getTranscript(video)).resolves.toMatchObject({ language: '中文（简体）', text: '线上字段字幕' })
  })

  it('读取已登录目录的中文 AI 字幕正文，保留同一平台会话', async () => {
    const sessionContext = { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' }
    const platform = new BilibiliPublicPlatform({
      fetch: async (input, _init, context) => {
        expect(context).toEqual(sessionContext)
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: 'AI 字幕来源 Fixture', duration: 626 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { need_login_subtitle: false, subtitle: {
          subtitles: [{ lan: 'ai-zh', lan_doc: '中文（自动生成）', subtitle_url: '//aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json' }],
        } } })
        expect(input).toBe('https://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json')
        return jsonResponse({ body: [{ from: 0.5, to: 2.5, content: '平台 AI 字幕 fixture' }] })
      },
    })
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture', sessionContext)
    await expect(platform.getTranscript(video, 'zh-CN', sessionContext)).resolves.toEqual({
      language: '中文（自动生成）', text: '平台 AI 字幕 fixture',
      cues: [{ startTime: 0.5, endTime: 2.5, text: '平台 AI 字幕 fixture' }],
    })
  })

  it('字幕按语言偏好、中文、英文顺序选择并返回实际语言', async () => {
    const platform = new BilibiliPublicPlatform({
      fetch: async (input) => {
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '多语言 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { list: [
          { lan: 'en', lan_doc: 'English', subtitle_url: '/bfs/subtitle/en.json' },
          { lan: 'ja', lan_doc: '日本語', subtitle_url: '/bfs/subtitle/ja.json' },
          { lan: 'zh-CN', lan_doc: '中文', subtitle_url: '/bfs/subtitle/zh.json' },
        ] } } })
        if (input.includes('/ja.json')) return jsonResponse({ body: [{ from: 0, to: 1, content: '日本語字幕' }] })
        return jsonResponse({ body: [{ from: 0, to: 1, content: input.includes('/en.json') ? 'English subtitle' : '中文字幕' }] })
      },
    })
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')
    await expect(platform.getTranscript(video, 'ja-JP')).resolves.toMatchObject({ language: '日本語', text: '日本語字幕' })
    await expect(platform.getTranscript(video, 'fr-FR')).resolves.toMatchObject({ language: '中文', text: '中文字幕' })
  })

  it('need_login_subtitle 明确分类为需要登录，而不是无字幕', async () => {
    const platform = new BilibiliPublicPlatform({
      fetch: async (input) => {
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '需登录字幕 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { need_login_subtitle: true, subtitle: { subtitles: [] } } })
        throw new Error(`unexpected request ${input}`)
      },
    })
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')

    const error = await platform.getTranscript(video).catch((cause) => cause)
    expect(error).toBeInstanceOf(BilibiliSubtitleError)
    expect(error).toMatchObject({ kind: 'login-required' })
    expect(error).toHaveProperty('message', 'Bilibili 字幕需要登录或当前会话无权访问')
  })

  it('字幕权限拒绝、目录为空和正文为空分别分类', async () => {
    const cases = [
      { name: '权限拒绝', response: jsonResponse({ code: -403, message: '无权访问' }), kind: 'permission-denied', message: 'Bilibili 字幕访问被拒绝' },
      { name: '目录为空', response: jsonResponse({ code: 0, data: { subtitle: { subtitles: [] } } }), kind: 'unavailable', message: '视频没有可用字幕目录' },
      { name: '正文为空', response: jsonResponse({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', lan_doc: '中文', subtitle_url: '/bfs/subtitle/empty.json' }] } } }), kind: 'empty', message: 'Bilibili 字幕正文为空' },
    ] as const

    for (const testCase of cases) {
      const platform = new BilibiliPublicPlatform({
        fetch: async (input) => {
          if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: testCase.name, duration: 60 }))
          if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
          if (isSubtitleCatalogRequest(input)) return testCase.response
          return jsonResponse({ body: [] })
        },
      })
      const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')
      const error = await platform.getTranscript(video).catch((cause) => cause)
      expect(error).toMatchObject({ kind: testCase.kind, message: testCase.message })
    }
  })

  it('字幕目录和正文的网络或不可解析响应分类为 network', async () => {
    const directoryNetwork = new BilibiliPublicPlatform({ fetch: async (input) => {
      if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '网络 Fixture', duration: 60 }))
      if (input.includes('/x/web-interface/nav')) throw new TypeError('network unavailable')
      throw new TypeError('network unavailable')
    } })
    const video = await directoryNetwork.openVideo('https://www.bilibili.com/video/BV1fixture')
    await expect(directoryNetwork.getTranscript(video)).rejects.toMatchObject({ kind: 'network' })

    const invalidBody = new BilibiliPublicPlatform({ fetch: async (input) => {
      if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '解析 Fixture', duration: 60 }))
      if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
      if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', subtitle_url: '/bfs/subtitle/invalid.json' }] } } })
      return new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    } })
    const invalidVideo = await invalidBody.openVideo('https://www.bilibili.com/video/BV1fixture')
    await expect(invalidBody.getTranscript(invalidVideo)).rejects.toMatchObject({ kind: 'network' })
  })

  it('失效或私密视频返回明确错误', async () => {
    const platform = new BilibiliPublicPlatform({
      fetch: async () => jsonResponse({ code: -403, message: '无权访问' }),
    })

    await expect(platform.openVideo('https://www.bilibili.com/video/BVprivate')).rejects.toThrow('Bilibili 视频不存在或已失效：无权访问')
  })

  it('绑定会话上下文会传播到元数据和字幕请求，未绑定时保持公共请求', async () => {
    const contexts: unknown[] = []
    const sessionContext = { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' }
    const platform = new BilibiliPublicPlatform({
      fetch: async (input, _init, context) => {
        contexts.push(context)
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '受限视频 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { list: [{ lan: 'zh-CN', subtitle_url: '/bfs/subtitle/subtitle.json' }] } } })
        return jsonResponse({ body: [{ from: 0, to: 1, content: '绑定字幕' }] })
      },
    })

    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture', sessionContext)
    await platform.getTranscript(video, 'zh-CN', sessionContext)
    expect(contexts).toEqual([sessionContext, sessionContext, sessionContext, sessionContext])

    contexts.length = 0
    const publicVideo = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')
    await platform.getTranscript(publicVideo)
    expect(contexts).toEqual([undefined, undefined, undefined, undefined])
  })

  it('公共视频没有字幕时返回明确错误', async () => {
    const platform = new BilibiliPublicPlatform({
      fetch: async (input) => {
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '无字幕 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { list: [] } } })
        throw new Error(`unexpected request ${input}`)
      },
    })
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')

    await expect(platform.getTranscript(video)).rejects.toThrow('视频没有可用字幕')
  })

  it.each([
    'https://attacker.example/collect',
    'https://api.bilibili.com.attacker.example/bfs/subtitle/collect.json',
    'http://aisubtitle.hdslb.com/bfs/subtitle/collect.json',
    'https://user:password@aisubtitle.hdslb.com/bfs/subtitle/collect.json',
    'https://127.0.0.1/bfs/subtitle/collect.json',
    '/subtitle.json',
    'https://aisubtitle.hdslb.com/bfs/ai_subtitle',
    'https://aisubtitle.hdslb.com/bfs/ai_subtitle-evil/collect.json',
    'https://aisubtitle.hdslb.com/bfs/ai_subtitle%2fcollect.json',
    'https://aisubtitle.hdslb.com/bfs/ai_subtitle/../collect.json',
    'https://api.bilibili.com/bfs/ai_subtitle/collect.json',
    'https://i0.hdslb.com/bfs/ai_subtitle/collect.json',
    'https://aisubtitle.hdslb.com.attacker.example/bfs/ai_subtitle/collect.json',
    'http://aisubtitle.hdslb.com/bfs/ai_subtitle/collect.json',
    'https://aisubtitle.hdslb.com:8443/bfs/ai_subtitle/collect.json',
    'https://user:password@aisubtitle.hdslb.com/bfs/ai_subtitle/collect.json',
    'https://127.0.0.1/bfs/ai_subtitle/collect.json',
  ])('在请求前拒绝不受认可的字幕正文 URL：%s', async (maliciousUrl) => {
    const requested: string[] = []
    const platform = new BilibiliPublicPlatform({
      fetch: async (input) => {
        requested.push(input)
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '安全 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', subtitle_url: maliciousUrl }] } } })
        return jsonResponse({ body: [{ from: 0, to: 1, content: '不应读取' }] })
      },
    })
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture')

    const error = await platform.getTranscript(video).catch((cause) => cause)
    expect(error).toMatchObject({ kind: 'network', message: 'Bilibili 字幕网络请求失败' })
    expect(requested).toHaveLength(3)
    expect(requested.some((input) => input.includes('collect'))).toBe(false)
    expect(String(error.message)).not.toContain(maliciousUrl)
  })

  it('接受认可的 HTTPS 字幕 CDN 和协议相对 URL，并保持会话上下文', async () => {
    const contexts: unknown[] = []
    const platform = new BilibiliPublicPlatform({
      fetch: async (input, _init, context) => {
        contexts.push(context)
        if (input.includes('/x/web-interface/view')) return jsonResponse(viewData({ title: '安全 Fixture', duration: 60 }))
        if (input.includes('/x/web-interface/nav')) return jsonResponse(WBI_NAV_FIXTURE)
        if (isSubtitleCatalogRequest(input)) return jsonResponse({ code: 0, data: { subtitle: { subtitles: [{ lan: 'zh-CN', subtitle_url: '//aisubtitle.hdslb.com/bfs/subtitle/fixture.json' }] } } })
        return jsonResponse({ body: [{ from: 0, to: 1, content: '安全字幕' }] })
      },
    })
    const sessionContext = { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' }
    const video = await platform.openVideo('https://www.bilibili.com/video/BV1fixture', sessionContext)

    await expect(platform.getTranscript(video, 'zh-CN', sessionContext)).resolves.toMatchObject({ text: '安全字幕' })
    expect(contexts).toEqual([sessionContext, sessionContext, sessionContext, sessionContext])
  })

  it('公共 HTML video 的实际 timeupdate 事件持续更新工作区当前位置', async () => {
    const listeners = new Map<string, (event: Event) => void>()
    const media = {
      src: '', currentTime: 0, duration: 125,
      load: () => undefined,
      play: async () => undefined,
      pause: () => undefined,
      addEventListener: (type: string, listener: (event: Event) => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    }
    const player = new BilibiliPublicPlayer({ mediaElement: media, fetch: async () => jsonResponse({ code: 0, data: { durl: [{ url: 'https://video.example/stream.m4s' }] } }) })
    const updates: number[] = []
    player.onTimeUpdate?.((seconds) => updates.push(seconds))

    await player.load({ url: 'https://www.bilibili.com/video/BV1fixture', title: '视频', platform: 'Bilibili', platformVideoId: 'BV1fixture', platformContentId: '42' })
    media.currentTime = 18
    listeners.get('timeupdate')?.(new Event('timeupdate'))
    media.currentTime = 19
    listeners.get('timeupdate')?.(new Event('timeupdate'))

    expect(updates).toEqual([18, 19])
  })

  it('受控播放器通过公共播放地址驱动媒体元素', async () => {
    const media = {
      src: '', currentTime: 0, duration: 125,
      load: () => undefined,
      play: async () => undefined,
      pause: () => undefined,
    }
    let requestedUrl = ''
    const player = new BilibiliPublicPlayer({
      mediaElement: media,
      fetch: async (input) => {
        requestedUrl = input
        return jsonResponse({ code: 0, data: { durl: [{ url: 'https://video.example/stream.m4s' }] } })
      },
    })
    await player.load({ url: 'https://www.bilibili.com/video/BV1fixture', title: '视频', platform: 'Bilibili', platformVideoId: 'BV1fixture', platformContentId: '42' })

    expect(requestedUrl).toContain('/x/player/playurl')
    expect(media.src).toBe('https://video.example/stream.m4s')
    expect(await player.duration()).toBe(125)
  })
})
