import { afterEach, describe, expect, it } from 'vitest'
import { loadMainWithElectronFixture, type ElectronMainFixture } from '../fixtures/electron-main.fixture'

let fixture: ElectronMainFixture | undefined

afterEach(() => {
  fixture?.dispose()
  fixture = undefined
})

describe('主进程平台绑定边界', () => {
  it('通过公开 preload bridge 打开独立完整笔记窗口并保留复制导出操作', async () => {
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-complete-note' })

    await fixture.bridge.completeNoteWindow.open({
      video: { title: '独立窗口测试视频' },
      markdown: '# 独立窗口测试视频\n\n完整内容',
      filename: '独立窗口测试视频.md',
    })
    await fixture.bridge.completeNote.copy('完整内容')
    await fixture.bridge.completeNote.exportMarkdown('独立窗口测试视频.md', '完整内容')

    const window = fixture.lastBrowserWindow()
    expect(window?.options).toMatchObject({ width: 980, height: 760, webPreferences: { contextIsolation: true, nodeIntegration: false } })
    expect(window?.loadedUrl).toContain('data:text/html')
    const html = decodeURIComponent(window?.loadedUrl.replace('data:text/html;charset=utf-8,', '') ?? '')
    expect(html).toContain('复制完整笔记')
    expect(html).toContain('导出 Markdown')
    expect(html).toContain('完整内容')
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

  it('非平台 URL 的 401 不标记平台会话过期', async () => {
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response('登录已失效', { status: 401 }),
    }
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-non-platform-auth', platformSession })

    await expect(fixture.bridge.platformFetch('https://cdn.example.test/video.mp4', undefined, {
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
    fixture.lastBrowserWindow()?.emit('closed')

    await expect(loginResult).resolves.toMatchObject({
      platform,
      sessionContext: { platform, partition },
    })
    const session = await loginResult
    expect(session).toMatchObject({ session: expect.stringMatching(new RegExp(`^electron-platform-cookie:${platform}:[0-9a-f-]{36}$`)) })
  })
})
