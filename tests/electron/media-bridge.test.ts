import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createMediaBridge, MediaBridgeError } = require('../../electron/media-bridge.cjs') as {
  createMediaBridge: (options: Record<string, unknown>) => any
  MediaBridgeError: new (...args: any[]) => Error
}

const sessionContext = {
  platform: 'Bilibili',
  partition: 'persist:easy-note-platform-bilibili',
}
const video = {
  platform: 'Bilibili',
  platformVideoId: 'BV1fixture',
  platformContentId: '9876',
}

function response(status: number, body: unknown, headers: Record<string, string> = {}, responseBody: unknown = { fixture: true }) {
  return {
    status,
    ok: status >= 200 && status < 300,
    url: 'https://api.bilibili.com/x/player/playurl',
    headers: new Map(Object.entries(headers)),
    json: async () => body,
    body: responseBody,
  }
}

const rejectedMediaUrls = [
  'https://solseed.cn/fixture.mp4',
  'https://other.solseed.cn/fixture.mp4',
  'https://child.upos-lcdn-cqgl01.solseed.cn/fixture.mp4',
  'https://upos-lcdn-cqgl01.solseed.cn.attacker.example/fixture.mp4',
  'https://upos-lcdn-cqgl01.solseed.cn.cdn.chinamobile.com/fixture.mp4',
  'http://upos-lcdn-cqgl01.solseed.cn/fixture.mp4',
  'https://upos-lcdn-cqgl01.solseed.cn:8443/fixture.mp4',
  'https://user:password@upos-lcdn-cqgl01.solseed.cn/fixture.mp4',
  'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4#fragment',
  'https://127.0.0.1/fixture.mp4',
  'https://10.0.0.1/fixture.mp4',
  'https://[::1]/fixture.mp4',
  'https://xy123.hdslb.com:8443/fixture.mp4',
]

describe('Bilibili 主进程媒体桥', () => {
  it.each(rejectedMediaUrls)('拒绝越界媒体来源且不向其请求：%s', async (url) => {
    const requested: string[] = []
    const bridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async (input: string) => {
      requested.push(input)
      return response(200, { code: 0, data: { durl: [{ url }] } })
    } }) })
    await expect(bridge.open(video, sessionContext)).rejects.toMatchObject({ kind: 'permission-denied' })
    expect(requested).toHaveLength(1)
    expect(requested[0]).toMatch(/^https:\/\/api\.bilibili\.com\/x\/player\/playurl\?/)
  })

  it.each(rejectedMediaUrls)('逐跳拒绝越界媒体重定向且不发送下一跳：%s', async (location) => {
    const requested: string[] = []
    const bridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async (url: string, init: any) => {
      requested.push(url)
      return init.headers.Range
        ? response(302, {}, { location })
        : response(200, { code: 0, data: { durl: [{ url: 'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4' }] } })
    } }) })
    const opened = await bridge.open(video, sessionContext)
    await expect(bridge.request(opened.handle, 'bytes=0-9')).rejects.toMatchObject({ kind: 'permission-denied' })
    expect(requested).toHaveLength(2)
    expect(requested[1]).toBe('https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4')
  })

  it('在同一 persist 分区解析 muxed 媒体，并只用 opaque handle 对外提供应用地址', async () => {
    const requests: Array<{ url: string; init: any }> = []
    const session = {
      fetch: async (url: string, init: any) => {
        requests.push({ url, init })
        return response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.m4s?sign=fixture', size: 20 }] } })
      },
    }
    const bridge = createMediaBridge({
      sessionForPartition: (partition: string) => {
        expect(partition).toBe(sessionContext.partition)
        return session
      },
      playUrlEndpoint: 'https://api.bilibili.com/x/player/playurl',
    })

    const opened = await bridge.open(video, sessionContext)
    expect(opened.sourceKind).toBe('muxed')
    expect(opened.source).toMatch(/^easy-note-media:\/\//)
    expect(opened.source).not.toContain('cdn.example.invalid')
    expect(opened.source).not.toContain('sign=')
    expect(requests[0].init.headers).not.toHaveProperty('Cookie')
    expect(requests[0].init.headers).toMatchObject({ Referer: 'https://www.bilibili.com/' })

    const served = await bridge.request(opened.handle, 'bytes=0-9')
    expect(served.status).toBe(200)
    expect(requests[1].init.headers).toMatchObject({ Range: 'bytes=0-9', Referer: 'https://www.bilibili.com/' })
    expect(served.headers).toMatchObject({ 'content-type': 'video/mp4' })
    expect(JSON.stringify(opened)).not.toMatch(/Cookie|Token|sign=/i)
  })

  it('接收 Bilibili 成功 playurl 的精确 CDN 来源，流式转发 Range 且不公开媒体 URL', async () => {
    const requests: Array<{ url: string; init: any }> = []
    const stream = { fixtureStream: true }
    const session = {
      fetch: async (url: string, init: any) => {
        requests.push({ url, init })
        if (!init.headers.Range) return response(200, { code: 0, data: { durl: [{ url: 'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4' }] } })
        if (requests.length === 2) return response(302, {}, { location: '/next-fixture.mp4' })
        return { ...response(206, {}, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-9/100' }), body: stream }
      },
    }
    const bridge = createMediaBridge({ sessionForPartition: (partition: string) => {
      expect(partition).toBe('persist:easy-note-platform-bilibili')
      return session
    } })
    const opened = await bridge.open(video, sessionContext)
    expect(opened).toMatchObject({ sourceKind: 'muxed', source: expect.stringMatching(/^easy-note-media:\/\/[a-f0-9]+$/) })
    expect(JSON.stringify(opened)).not.toMatch(/solseed|fixture\.mp4|Cookie|Authorization/i)
    const served = await bridge.request(opened.handle, 'bytes=0-9')
    expect(served).toMatchObject({ status: 206, headers: { 'content-range': 'bytes 0-9/100' } })
    expect(served.body).toBe(stream)
    expect(requests.map(({ url }) => url)).toEqual([
      'https://api.bilibili.com/x/player/playurl?bvid=BV1fixture&cid=9876&fnval=1&fnver=0&fourk=1',
      'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4',
      'https://upos-lcdn-cqgl01.solseed.cn/next-fixture.mp4',
    ])
    for (const { init } of requests) {
      expect(init.redirect).toBe('manual')
      expect(init.headers).not.toHaveProperty('Cookie')
      expect(init.headers).not.toHaveProperty('Authorization')
      expect(init.headers.Referer).toBe('https://www.bilibili.com/')
    }
  })

  it('接受 Bilibili 当前使用的 edge CDN 域名', async () => {
    const bridge = createMediaBridge({ sessionForPartition: () => ({
      fetch: async () => response(200, { code: 0, data: { durl: [{ url: 'https://b-baaai49df92fej1bd75ienuahi8c.edge.mountaintoys.cn:4483/upgcxcode/fixture.mp4?deadline=fixture' }] } }),
    }) })
    const opened = await bridge.open(video, sessionContext)
    expect(opened.sourceKind).toBe('muxed')
    expect(opened.source).toMatch(/^easy-note-media:\/\//)
  })

  it('保留 206/416 及必要媒体响应头，关闭或过期句柄后停止服务', async () => {
    let rangeRequests = 0
    const session = {
      fetch: async (_url: string, init: any) => {
        if (init.headers.Range) rangeRequests += 1
        const status = !init.headers.Range ? 200 : rangeRequests === 1 ? 206 : 416
        return response(status, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }, !init.headers.Range
          ? {}
          : rangeRequests === 1
            ? { 'content-type': 'video/mp4', 'content-length': '10', 'accept-ranges': 'bytes', 'content-range': 'bytes 0-9/100' }
            : { 'content-type': 'video/mp4', 'content-range': 'bytes */100' })
      },
    }
    const bridge = createMediaBridge({ sessionForPartition: () => session })
    const opened = await bridge.open(video, sessionContext)
    const served = await bridge.request(opened.handle, 'bytes=0-9')
    expect(served.status).toBe(206)
    expect(served.headers).toEqual({
      'content-type': 'video/mp4',
      'content-length': '10',
      'accept-ranges': 'bytes',
      'content-range': 'bytes 0-9/100',
    })
    const rejectedRange = await bridge.request(opened.handle, 'bytes=100-110')
    expect(rejectedRange.status).toBe(416)
    expect(rejectedRange.headers).toMatchObject({ 'content-range': 'bytes */100' })
    await bridge.close(opened.handle)
    await expect(bridge.request(opened.handle, 'bytes=10-19')).rejects.toMatchObject({ kind: 'expired-url' })
  })

  it.each([
    ['login-required', { code: -101, message: '账号未登录' }],
    ['permission-denied', { code: -403, message: '无权访问' }],
    ['unavailable', { code: -404, message: '视频不存在' }],
  ])('将 playurl 的 %s 失败分类', async (kind, body) => {
    const bridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => response(200, body) }) })
    await expect(bridge.open(video, sessionContext)).rejects.toMatchObject({ kind })
  })

  it('将网络、过期地址、权限拒绝、分离 DASH 和 DRM 分别分类', async () => {
    const networkBridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => { throw new Error('offline') } }) })
    await expect(networkBridge.open(video, sessionContext)).rejects.toMatchObject({ kind: 'network' })

    const expiredBridge = createMediaBridge({
      sessionForPartition: () => ({
        fetch: async (_url: string, init: any) => init.headers.Range ? response(403, { code: -998, message: 'signature expired' }) : response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }),
      }),
    })
    const expired = await expiredBridge.open(video, sessionContext)
    await expect(expiredBridge.request(expired.handle, 'bytes=0-1')).rejects.toMatchObject({ kind: 'expired-url' })

    const permissionBridge = createMediaBridge({
      sessionForPartition: () => ({
        fetch: async (_url: string, init: any) => init.headers.Range ? response(403, { code: -403, message: '无权访问该视频' }) : response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }),
      }),
    })
    const permission = await permissionBridge.open(video, sessionContext)
    await expect(permissionBridge.request(permission.handle, 'bytes=0-1')).rejects.toMatchObject({ kind: 'permission-denied' })

    const dashBridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => response(200, { code: 0, data: { dash: { video: [{ baseUrl: 'https://xy123.hdslb.com/video' }], audio: [{ baseUrl: 'https://xy123.hdslb.com/audio' }] } } }) }) })
    await expect(dashBridge.open(video, sessionContext)).rejects.toMatchObject({ kind: 'unsupported-media' })

    const drmBridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => response(200, { code: 0, data: { drm: true } }) }) })
    await expect(drmBridge.open(video, sessionContext)).rejects.toMatchObject({ kind: 'drm-unavailable' })
  })

  it('对没有明确过期信号的 CDN 403 保守归类为权限拒绝', async () => {
    const bridge = createMediaBridge({
      sessionForPartition: () => ({
        fetch: async (_url: string, init: any) => init.headers.Range ? response(403, {}) : response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }),
      }),
    })
    const opened = await bridge.open(video, sessionContext)
    await expect(bridge.request(opened.handle, 'bytes=0-1')).rejects.toMatchObject({ kind: 'permission-denied' })
  })

  it.each([
    'https://upos-lcdn-cqgl01.solseed.cn/x/player/playurl',
    'https://www.bilibili.com/x/player/playurl',
    'https://api.bilibili.com/other',
  ])('媒体来源只能由可信 Bilibili 解析端点提供：%s', async (playUrlEndpoint) => {
    const requests: string[] = []
    const bridge = createMediaBridge({ playUrlEndpoint, sessionForPartition: () => ({ fetch: async (url: string) => {
      requests.push(url)
      return response(200, { code: 0, data: { durl: [{ url: 'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4' }] } })
    } }) })
    await expect(bridge.open(video, sessionContext)).rejects.toBeInstanceOf(MediaBridgeError)
    expect(requests).toEqual([])
  })

  it.each([
    { status: 302, payload: { code: 0, data: { durl: [{ url: 'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4' }] } } },
    { status: 200, payload: { data: { durl: [{ url: 'https://upos-lcdn-cqgl01.solseed.cn/fixture.mp4' }] } } },
  ])('不把非成功 Bilibili API 响应当作合法媒体来源：$status', async ({ status, payload }) => {
    const bridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => response(status, payload) }) })
    await expect(bridge.open(video, sessionContext)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('透传播放器的开放 Range，不把响应改写成固定大小的首段', async () => {
    const requests: Array<{ url: string; init: any }> = []
    const bridge = createMediaBridge({ sessionForPartition: () => ({
      fetch: async (url: string, init: any) => {
        requests.push({ url, init })
        if (!init.headers?.Range) return response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } })
        return response(206, {}, { 'content-type': 'video/mp4', 'content-range': 'bytes 1000-4195303/9000000' })
      },
    }) })
    const opened = await bridge.open(video, sessionContext)
    await bridge.request(opened.handle, 'bytes=1000-')
    expect(requests.at(-1)?.init.headers.Range).toBe('bytes=1000-')
  })

  it('下游取消响应流时中止上游 HTTP，并释放媒体请求记录', async () => {
    let mediaFetch: { signal?: AbortSignal } | undefined
    let upstreamCancelled = false
    const bridge = createMediaBridge({ sessionForPartition: () => ({
      fetch: async (_url: string, init: any) => {
        if (!init.headers?.Range) return response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } })
        mediaFetch = init
        const body = new ReadableStream({
          pull: () => new Promise<void>(() => {}),
          cancel: () => { upstreamCancelled = true },
        })
        return response(206, {}, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-9/100', 'content-length': '10' }, body)
      },
    }) })
    const opened = await bridge.open(video, sessionContext)
    const served = await bridge.request(opened.handle, 'bytes=0-')
    const reader = served.body.getReader()
    await reader.cancel('superseded')
    expect(mediaFetch?.signal?.aborted).toBe(true)
    expect(upstreamCancelled).toBe(true)
    await bridge.close(opened.handle)
  })

  it('关闭媒体桥时中止仍在解析的 open，且不登记迟到句柄', async () => {
    let playUrlFetch: { signal?: AbortSignal } | undefined
    const bridge = createMediaBridge({ sessionForPartition: () => ({
      fetch: async (_url: string, init: any) => {
        playUrlFetch = init
        return new Promise((_resolve, reject) => {
          const abort = () => {
            const error = new Error('The operation was aborted')
            error.name = 'AbortError'
            reject(error)
          }
          init.signal?.addEventListener('abort', abort, { once: true })
        })
      },
    }) })
    const opening = bridge.open(video, sessionContext)
    await bridge.closeAll()
    await expect(opening).rejects.toMatchObject({ name: 'AbortError' })
    expect(playUrlFetch?.signal?.aborted).toBe(true)
  })

  it('关闭媒体句柄时中止仍在读取的响应流', async () => {
    let mediaFetch: { signal?: AbortSignal } | undefined
    const bridge = createMediaBridge({ sessionForPartition: () => ({
      fetch: async (_url: string, init: any) => {
        if (!init.headers?.Range) return response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } })
        mediaFetch = init
        return response(206, {}, { 'content-type': 'video/mp4' }, new ReadableStream({ pull: () => new Promise<void>(() => {}) }))
      },
    }) })
    const opened = await bridge.open(video, sessionContext)
    const served = await bridge.request(opened.handle, 'bytes=0-')
    served.body.getReader()
    await bridge.close(opened.handle)
    expect(mediaFetch?.signal?.aborted).toBe(true)
  })

  it('播放器取消 Range 时中止上游请求，且不把它记成媒体失败', async () => {
    const controller = new AbortController()
    let mediaFetch: { signal?: AbortSignal } | undefined
    const bridge = createMediaBridge({ sessionForPartition: () => ({
      fetch: async (_url: string, init: any) => {
        if (!init.headers?.Range) return response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } })
        mediaFetch = init
        return new Promise((_resolve, reject) => {
          const abort = () => {
            const error = new Error('The operation was aborted')
            error.name = 'AbortError'
            reject(error)
          }
          if (init.signal?.aborted) abort()
          else init.signal?.addEventListener('abort', abort)
        })
      },
    }) })
    const opened = await bridge.open(video, sessionContext)
    const pending = bridge.request(opened.handle, 'bytes=1000-', controller.signal)
    controller.abort()
    const outcome = await Promise.race([
      pending.then(() => 'resolved', (error: unknown) => error),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 50)),
    ])
    expect(outcome).toMatchObject({ name: 'AbortError' })
    expect(mediaFetch?.signal?.aborted).toBe(true)
  })

  it('校验平台、分区、视频身份和 Range 输入', async () => {
    const bridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }) }) })
    await expect(bridge.open(video, { platform: 'YouTube', partition: sessionContext.partition })).rejects.toBeInstanceOf(MediaBridgeError)
    await expect(bridge.open(video, { ...sessionContext, partition: 'persist:other' })).rejects.toMatchObject({ kind: 'permission-denied' })
    await expect(bridge.open({ ...video, platformVideoId: undefined }, sessionContext)).rejects.toMatchObject({ kind: 'unavailable' })
    const opened = await bridge.open(video, sessionContext)
    await expect(bridge.request(opened.handle, 'not-a-range')).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
