import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createPlatformRequestPolicy, PlatformRequestPolicyError } = require('../../electron/platform-request-policy.cjs') as {
  createPlatformRequestPolicy: (options?: Record<string, unknown>) => {
    validate: (platform: string, kind: string, input: string) => URL
    fetch: (platform: string, kind: string, session: { fetch: (input: string, init?: Record<string, unknown>) => Promise<any> }, input: string, init?: Record<string, unknown>) => Promise<any>
  }
  PlatformRequestPolicyError: new (...args: any[]) => Error
}

function response(status: number, headers: Record<string, string> = {}) {
  return { status, headers: new Map(Object.entries(headers)) }
}

const rejectedAiSubtitleUrls = [
  'https://aisubtitle.hdslb.com/bfs/ai_subtitle',
  'https://aisubtitle.hdslb.com/bfs/ai_subtitle-evil/fixture.json',
  'https://aisubtitle.hdslb.com/bfs/ai_subtitle%2ffixture.json',
  'https://aisubtitle.hdslb.com/bfs/ai_subtitle/../fixture.json',
  'https://aisubtitle.hdslb.com/other/fixture.json',
  'https://api.bilibili.com/bfs/ai_subtitle/fixture.json',
  'https://i0.hdslb.com/bfs/ai_subtitle/fixture.json',
  'https://aisubtitle.hdslb.com.attacker.example/bfs/ai_subtitle/fixture.json',
  'http://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json',
  'https://aisubtitle.hdslb.com:8443/bfs/ai_subtitle/fixture.json',
  'https://user:password@aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json',
  'https://127.0.0.1/bfs/ai_subtitle/fixture.json',
]

describe('平台会话请求安全策略', () => {
  it.each(rejectedAiSubtitleUrls)('AI 字幕来源不放宽其它 host/path/协议：%s', async (input) => {
    const requests: string[] = []
    const session = { fetch: async (url: string) => { requests.push(url); return response(200) } }
    await expect(createPlatformRequestPolicy().fetch('Bilibili', 'subtitle', session, input)).rejects.toMatchObject({ kind: 'blocked-request' })
    expect(requests).toEqual([])
  })

  it.each(rejectedAiSubtitleUrls)('AI 字幕重定向也不能越过来源边界：%s', async (location) => {
    const requests: string[] = []
    const session = { fetch: async (url: string) => { requests.push(url); return response(302, { location }) } }
    await expect(createPlatformRequestPolicy().fetch('Bilibili', 'subtitle', session, 'https://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json')).rejects.toMatchObject({ kind: 'blocked-redirect' })
    expect(requests).toEqual(['https://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json'])
  })

  it('Bilibili AI 字幕来源不能用于其它平台或请求类型', () => {
    const policy = createPlatformRequestPolicy()
    const input = 'https://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json'
    expect(() => policy.validate('YouTube', 'subtitle', input)).toThrow(PlatformRequestPolicyError)
    expect(() => policy.validate('Bilibili', 'api', input)).toThrow(PlatformRequestPolicyError)
    expect(() => policy.validate('Bilibili', 'page', input)).toThrow(PlatformRequestPolicyError)
  })

  it('公开 API 暴露明确的 Bilibili/YouTube host 与 path 集合', () => {
    const policy = createPlatformRequestPolicy()

    expect(policy.validate('Bilibili', 'api', 'https://api.bilibili.com/x/player/v2?bvid=BVfixture')).toBeInstanceOf(URL)
    expect(policy.validate('Bilibili', 'api', 'https://api.bilibili.com/x/player/wbi/v2?aid=1&cid=2')).toBeInstanceOf(URL)
    expect(policy.validate('Bilibili', 'subtitle', 'https://aisubtitle.hdslb.com/bfs/subtitle/fixture.json')).toBeInstanceOf(URL)
    expect(policy.validate('Bilibili', 'subtitle', 'https://api.bilibili.com/subtitle/fixture.json')).toBeInstanceOf(URL)
    expect(policy.validate('YouTube', 'api', 'https://www.youtube.com/oembed?format=json')).toBeInstanceOf(URL)
    expect(policy.validate('YouTube', 'subtitle', 'https://www.youtube.com/api/timedtext?v=fixture')).toBeInstanceOf(URL)

    expect(() => policy.validate('Bilibili', 'api', 'https://api.bilibili.com.attacker.example/x/player/v2')).toThrow(PlatformRequestPolicyError)
    expect(() => policy.validate('Bilibili', 'subtitle', 'https://bilibili.com.attacker.example/bfs/subtitle/fixture.json')).toThrow(PlatformRequestPolicyError)
    expect(() => policy.validate('YouTube', 'page', 'https://www.youtube.com.evil.example/watch?v=fixture')).toThrow(PlatformRequestPolicyError)
  })

  it('在同一 Bilibili 会话读取实际 AI 字幕路径，并逐跳校验同路径重定向', async () => {
    const policy = createPlatformRequestPolicy()
    const requests: string[] = []
    const session = {
      fetch: async (input: string, init?: Record<string, unknown>) => {
        expect(init?.redirect).toBe('manual')
        requests.push(input)
        return requests.length === 1
          ? response(302, { location: '/bfs/ai_subtitle/next.json' })
          : response(200)
      },
    }
    const served = await policy.fetch('Bilibili', 'subtitle', session, 'https://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json')
    expect(served.status).toBe(200)
    expect(requests).toEqual([
      'https://aisubtitle.hdslb.com/bfs/ai_subtitle/fixture.json',
      'https://aisubtitle.hdslb.com/bfs/ai_subtitle/next.json',
    ])
  })

  it('拒绝 HTTP、userinfo、IP 和伪装后缀，且不触发 session fetch', async () => {
    const policy = createPlatformRequestPolicy()
    const requests: string[] = []
    const session = { fetch: async (input: string) => { requests.push(input); return response(200) } }

    for (const input of [
      'http://aisubtitle.hdslb.com/bfs/subtitle/fixture.json',
      'https://user:password@aisubtitle.hdslb.com/bfs/subtitle/fixture.json',
      'https://127.0.0.1/bfs/subtitle/fixture.json',
      'https://aisubtitle.hdslb.com.attacker.example/bfs/subtitle/fixture.json',
      'https://aisubtitle.hdslb.com/subtitle/fixture.json',
    ]) {
      await expect(policy.fetch('Bilibili', 'subtitle', session, input)).rejects.toBeInstanceOf(PlatformRequestPolicyError)
    }

    expect(requests).toEqual([])
  })

  it('逐跳校验重定向，跨出允许集合前不发起下一次 session fetch，并限制跳数', async () => {
    const policy = createPlatformRequestPolicy({ maxRedirects: 2 })
    const requests: string[] = []
    const session = {
      fetch: async (input: string) => {
        requests.push(input)
        if (requests.length === 1) return response(302, { location: 'https://aisubtitle.hdslb.com/bfs/subtitle/next.json' })
        return response(302, { location: 'https://attacker.example/collect' })
      },
    }

    await expect(policy.fetch('Bilibili', 'subtitle', session, 'https://aisubtitle.hdslb.com/bfs/subtitle/fixture.json')).rejects.toMatchObject({ kind: 'blocked-redirect' })
    expect(requests).toEqual([
      'https://aisubtitle.hdslb.com/bfs/subtitle/fixture.json',
      'https://aisubtitle.hdslb.com/bfs/subtitle/next.json',
    ])
  })

  it('允许正常页面/字幕重定向但不超过公开跳数', async () => {
    const policy = createPlatformRequestPolicy({ maxRedirects: 2 })
    const requests: string[] = []
    const session = {
      fetch: async (input: string) => {
        requests.push(input)
        if (requests.length <= 3) return response(302, { location: `https://aisubtitle.hdslb.com/bfs/subtitle/${requests.length + 1}.json` })
        return response(200)
      },
    }

    await expect(policy.fetch('Bilibili', 'subtitle', session, 'https://aisubtitle.hdslb.com/bfs/subtitle/1.json')).rejects.toMatchObject({ kind: 'redirect-limit' })
    expect(requests).toHaveLength(3)
  })
})
