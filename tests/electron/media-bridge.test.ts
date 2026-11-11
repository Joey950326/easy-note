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

function response(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    url: 'https://api.bilibili.com/x/player/playurl',
    headers: new Map(Object.entries(headers)),
    json: async () => body,
    body: { fixture: true },
  }
}

describe('Bilibili 主进程媒体桥', () => {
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

  it('校验平台、分区、视频身份和 Range 输入', async () => {
    const bridge = createMediaBridge({ sessionForPartition: () => ({ fetch: async () => response(200, { code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }) }) })
    await expect(bridge.open(video, { platform: 'YouTube', partition: sessionContext.partition })).rejects.toBeInstanceOf(MediaBridgeError)
    await expect(bridge.open(video, { ...sessionContext, partition: 'persist:other' })).rejects.toMatchObject({ kind: 'permission-denied' })
    await expect(bridge.open({ ...video, platformVideoId: undefined }, sessionContext)).rejects.toMatchObject({ kind: 'unavailable' })
    const opened = await bridge.open(video, sessionContext)
    await expect(bridge.request(opened.handle, 'not-a-range')).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
