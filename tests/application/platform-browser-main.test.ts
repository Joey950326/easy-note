import { afterEach, describe, expect, it } from 'vitest'
import { loadMainWithElectronFixture, type ElectronMainFixture } from '../fixtures/electron-main.fixture'

let fixture: ElectronMainFixture | undefined

afterEach(() => {
  fixture?.dispose()
  fixture = undefined
})

describe('主进程平台绑定边界', () => {
  it('通过公开 platformBrowser bridge 打开平台页面并选择视频', async () => {
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-platform-selection' })

    await expect(fixture.bridge.platformBrowser.open('Bilibili')).resolves.toBeUndefined()
    const selection = fixture.bridge.platformBrowser.selectVideo('Bilibili')
    fixture.simulatePlatformBrowserPage('https://www.bilibili.com/video/BV1selected', '浏览页面标题')
    fixture.closePlatformBrowser()

    await expect(selection).resolves.toMatchObject({
      url: 'https://www.bilibili.com/video/BV1selected',
      title: '浏览页面标题',
      platform: 'Bilibili',
      platformVideoId: 'BV1selected',
    })
  })

  it('选择非视频页面时通过公开 bridge 返回明确错误', async () => {
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-platform-selection-error' })

    const selection = fixture.bridge.platformBrowser.selectVideo('Bilibili')
    fixture.simulatePlatformBrowserPage('https://www.bilibili.com/', 'Bilibili 首页')
    fixture.closePlatformBrowser()

    await expect(selection).rejects.toThrow('当前页面不是可选择的 Bilibili 视频，请打开视频详情页后关闭浏览窗口确认')
  })

  it('平台响应中的明确认证失效信号标记会话过期并保留本地工作区数据', async () => {
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response(JSON.stringify({ code: -101, message: '账号未登录' }), { status: 200 }),
    }
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-platform-expired', platformSession })

    await expect(fixture.bridge.platformFetch('https://api.bilibili.com/x/web-interface/view?bvid=BVfixture', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).rejects.toThrow('平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留')
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.toMatchObject({ platform: 'Bilibili', expired: true })
  })

  it('普通平台资源 403 不标记会话过期', async () => {
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response(JSON.stringify({ code: -403, message: '无权访问' }), { status: 403 }),
    }
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-platform-permission-denied', platformSession })

    await expect(fixture.bridge.platformFetch('https://api.bilibili.com/x/web-interface/view?bvid=BVfixture', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).resolves.toMatchObject({ status: 403, body: expect.stringContaining('无权访问') })
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.toMatchObject({ platform: 'Bilibili' })
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.not.toMatchObject({ expired: true })
  })

  it('不支持的平台资源在 session fetch 前返回公开安全分类', async () => {
    let fetchCount = 0
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => { fetchCount += 1; return new Response('登录已失效', { status: 401 }) },
    }
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-blocked-platform-resource', platformSession })

    await expect(fixture.bridge.platformFetch('https://cdn.example.test/video.mp4', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).rejects.toMatchObject({ kind: 'blocked-request', message: '平台请求地址不受支持' })
    expect(fetchCount).toBe(0)
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.toMatchObject({ platform: 'Bilibili' })
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.not.toMatchObject({ expired: true })
  })

  it('认可页面的 401 不标记平台会话过期', async () => {
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response(null, { status: 401 }),
    }
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-platform-page-auth', platformSession })

    await expect(fixture.bridge.platformFetch('https://www.bilibili.com/video/BVfixture', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).resolves.toMatchObject({ status: 401 })
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.toMatchObject({ platform: 'Bilibili' })
    await expect(fixture.bridge.platformBrowser.getSession('Bilibili')).resolves.not.toMatchObject({ expired: true })
  })

  it.each([
    ['Bilibili', 'SESSDATA', 'persist:easy-note-platform-bilibili'],
    ['YouTube', 'SID', 'persist:easy-note-platform-youtube'],
  ] as const)('%s 有效登录会话完成绑定并返回不透明会话标识', async (platform, cookieName, partition) => {
    const platformSession = { cookies: { get: async () => [{ name: cookieName }] } }
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-platform-binding', platformSession })

    const loginResult = fixture.bridge.platformBrowser.login(platform)
    fixture.closePlatformBrowser()

    await expect(loginResult).resolves.toMatchObject({
      platform,
      sessionContext: { platform, partition },
    })
    const session = await loginResult
    expect(session).toMatchObject({ session: expect.stringMatching(new RegExp(`^electron-platform-cookie:${platform}:[0-9a-f-]{36}$`)) })
  })
})
