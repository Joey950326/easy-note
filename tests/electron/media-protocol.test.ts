import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createMediaProtocolHandler } = require('../../electron/media-protocol.cjs') as {
  createMediaProtocolHandler: (options: Record<string, unknown>) => (request: Request | Record<string, unknown>) => Promise<Response>
}

const handle = 'handle-1234567890'

describe('easy-note-media 协议访问边界', () => {
  it('保留原生 Request/Headers 的非零 Range，跨未缓冲区跳转不退回文件开头', async () => {
    const request = vi.fn(async (_handle: string, range: string) => ({
      status: 206,
      headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 1605632-2056644/2056645' },
      body: `range:${range}`,
    }))
    const handler = createMediaProtocolHandler({
      bridge: { request },
      owners: new Map([[handle, { origin: 'file://' }]]),
      isAuthorizedRequest: () => true,
    })
    const response = await handler(new Request(`easy-note-media://${handle}/`, {
      headers: new Headers({ rAnGe: 'bytes=1605632-' }),
    }))

    expect(request).toHaveBeenCalledWith(handle, 'bytes=1605632-', expect.any(AbortSignal))
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 1605632-2056644/2056645')
    expect(await response.text()).toBe('range:bytes=1605632-')
  })

  it.each([
    [{ rAnGe: 'bytes=42-99' }, 'bytes=42-99'],
    [{}, 'bytes=0-'],
    [new Headers(), 'bytes=0-'],
  ])('兼容普通对象大小写与缺失 Range 默认值：%j', async (headers, expectedRange) => {
    const request = vi.fn(async () => ({ status: 206, headers: {}, body: 'media' }))
    const handler = createMediaProtocolHandler({ bridge: { request }, owners: new Map([[handle, {}]]), isAuthorizedRequest: () => true })
    await handler({ url: `easy-note-media://${handle}/`, method: 'GET', headers })
    expect(request).toHaveBeenCalledWith(handle, expectedRange, undefined)
  })

  it('原生 Headers 的后续 Range 和 416 响应原样传递', async () => {
    const request = vi.fn(async () => ({ status: 416, headers: { 'content-range': 'bytes */100' }, body: null }))
    const handler = createMediaProtocolHandler({ bridge: { request }, owners: new Map([[handle, {}]]), isAuthorizedRequest: () => true })
    for (const range of ['bytes=100-', 'bytes=200-']) {
      const response = await handler(new Request(`easy-note-media://${handle}/`, { headers: { Range: range } }))
      expect(request).toHaveBeenLastCalledWith(handle, range, expect.any(AbortSignal))
      expect(response.status).toBe(416)
      expect(response.headers.get('content-range')).toBe('bytes */100')
      expect(await response.text()).toBe('')
    }
  })

  it('原生 Request 无权或句柄释放后仍不可读取媒体', async () => {
    const request = vi.fn()
    const owners = new Map([[handle, {}]])
    const handler = createMediaProtocolHandler({ bridge: { request }, owners, isAuthorizedRequest: () => false })
    const incoming = new Request(`easy-note-media://${handle}/`, { headers: { Range: 'bytes=42-' } })
    expect((await handler(incoming)).status).toBe(403)
    owners.clear()
    expect((await handler(incoming)).status).toBe(410)
    expect(request).not.toHaveBeenCalled()
  })

  it('拒绝非主应用 renderer 或错误 origin，即使持有有效 source 也不读取媒体', async () => {
    const request = vi.fn(async () => ({ status: 206, headers: { 'content-type': 'video/mp4' }, body: 'media' }))
    const handler = createMediaProtocolHandler({
      bridge: { request },
      owners: new Map([[handle, { sender: 'main-renderer', origin: 'file://' }]]),
      isAuthorizedRequest: (incoming: any, owner: any) => incoming.initiatorOrigin === owner.origin && incoming.sender === owner.sender,
    })

    for (const incoming of [
      { initiatorOrigin: 'file://', sender: 'other-renderer' },
      { initiatorOrigin: 'https://untrusted.invalid', sender: 'main-renderer' },
    ]) {
      const response = await handler({
        url: `easy-note-media://${handle}/`,
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
        ...incoming,
      })
      expect(response.status).toBe(403)
    }
    expect(request).not.toHaveBeenCalled()
  })

  it('允许登记的主应用 renderer 使用同 origin 请求并转发 Range', async () => {
    const request = vi.fn(async (_handle: string, range: string) => ({ status: 206, headers: { 'content-type': 'video/mp4' }, body: `range:${range}` }))
    const handler = createMediaProtocolHandler({
      bridge: { request },
      owners: new Map([[handle, { sender: 'main-renderer', origin: 'file://' }]]),
      isAuthorizedRequest: (incoming: any, owner: any) => incoming.initiatorOrigin === owner.origin && incoming.sender === owner.sender,
    })

    const response = await handler({
      url: `easy-note-media://${handle}/`,
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      initiatorOrigin: 'file://',
      sender: 'main-renderer',
    })

    expect(response.status).toBe(206)
    expect(await response.text()).toBe('range:bytes=0-1')
    expect(request).toHaveBeenCalledWith(handle, 'bytes=0-1', undefined)
  })

  it('播放器取消 Range 时把 abort 交给媒体桥，并且不返回可播放正文', async () => {
    const controller = new AbortController()
    const request = vi.fn((_handle: string, _range: string, signal: AbortSignal) => new Promise((_resolve, reject) => {
      const abort = () => {
        const error = new Error('aborted')
        error.name = 'AbortError'
        reject(error)
      }
      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort)
    }))
    const handler = createMediaProtocolHandler({
      bridge: { request },
      owners: new Map([[handle, {}]]),
      isAuthorizedRequest: () => true,
    })
    const pending = handler({
      url: `easy-note-media://${handle}/`,
      method: 'GET',
      headers: { Range: 'bytes=1000-' },
      signal: controller.signal,
    })
    controller.abort()
    const outcome = await Promise.race([
      pending.then((response) => response.status, () => 'threw'),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 50)),
    ])
    expect(outcome).not.toBe('hung')
    expect(outcome).not.toBe(206)
    expect(request.mock.calls[0]?.[2]).toBe(controller.signal)
    expect(controller.signal.aborted).toBe(true)
  })
})
