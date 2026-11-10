import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const electronModule = require('node:module') as typeof import('node:module') & {
  _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown
}
const originalLoad = electronModule._load

class FakeBrowserWindow extends EventEmitter {
  static lastCreated: FakeBrowserWindow | null = null
  static lastOptions: Record<string, unknown> | null = null
  readonly webContents = new EventEmitter()
  private destroyed = false
  loadedUrl = ''

  constructor(options: Record<string, unknown> = {}) {
    super()
    FakeBrowserWindow.lastCreated = this
    FakeBrowserWindow.lastOptions = options
  }

  isDestroyed() {
    return this.destroyed
  }

  show() {}
  focus() {}
  loadURL(url: string) { this.loadedUrl = url; return Promise.resolve() }
}

afterEach(() => {
  electronModule._load = originalLoad
  delete require.cache[require.resolve('../../electron/main.cjs')]
  FakeBrowserWindow.lastCreated = null
  FakeBrowserWindow.lastOptions = null
})

describe('主进程平台绑定边界', () => {
  it('通过可替换 BrowserWindow 边界打开独立完整笔记窗口并保留复制导出操作', async () => {
    const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
    const fakeElectron = {
      app: {
        getPath: () => '/tmp/easy-note-complete-note',
        whenReady: () => new Promise<void>(() => undefined),
        on: () => undefined,
        quit: () => undefined,
      },
      BrowserWindow: FakeBrowserWindow,
      clipboard: { writeText: () => undefined },
      dialog: { showSaveDialog: async () => ({ canceled: true }) },
      ipcMain: { handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) },
      safeStorage: { isEncryptionAvailable: () => false },
      session: { fromPartition: () => ({ cookies: { get: async () => [] } }) },
    }

    electronModule._load = (request, parent, isMain) => {
      if (request === 'electron') return fakeElectron
      if (request.includes('.prisma') || request === '@prisma/client') return { PrismaClient: class {} }
      return originalLoad(request, parent, isMain)
    }

    require('../../electron/main.cjs')
    const open = handlers.get('easy-note:complete-note:open')
    if (!open) throw new Error('完整笔记窗口 IPC 未注册')
    await open(null, { video: { title: '独立窗口测试视频' }, markdown: '# 独立窗口测试视频\n\n完整内容', filename: '独立窗口测试视频.md' })

    expect(FakeBrowserWindow.lastOptions).toMatchObject({ width: 980, height: 760, webPreferences: { contextIsolation: true, nodeIntegration: false } })
    expect(FakeBrowserWindow.lastCreated?.loadedUrl).toContain('data:text/html')
    const html = decodeURIComponent(FakeBrowserWindow.lastCreated?.loadedUrl.replace('data:text/html;charset=utf-8,', '') ?? '')
    expect(html).toContain('复制完整笔记')
    expect(html).toContain('导出 Markdown')
    expect(html).toContain('完整内容')
    expect(handlers.has('easy-note:complete-note:copy')).toBe(true)
    expect(handlers.has('easy-note:complete-note:export')).toBe(true)
  })

  it('平台响应中的明确认证失效信号标记会话过期并保留本地工作区数据', async () => {
    const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response(JSON.stringify({ code: -101, message: '账号未登录' }), { status: 200 }),
    }
    const fakeElectron = {
      app: {
        getPath: () => '/tmp/easy-note-platform-expired',
        whenReady: () => new Promise<void>(() => undefined),
        on: () => undefined,
        quit: () => undefined,
      },
      BrowserWindow: FakeBrowserWindow,
      dialog: {},
      ipcMain: { handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) },
      safeStorage: { isEncryptionAvailable: () => false },
      session: { fromPartition: () => platformSession },
    }

    electronModule._load = (request, parent, isMain) => {
      if (request === 'electron') return fakeElectron
      if (request.includes('.prisma') || request === '@prisma/client') return { PrismaClient: class {} }
      return originalLoad(request, parent, isMain)
    }

    require('../../electron/main.cjs')
    const platformFetch = handlers.get('easy-note:platform-fetch')
    const getSession = handlers.get('easy-note:platform-browser:get-session')
    if (!platformFetch || !getSession) throw new Error('平台会话 IPC 未注册')

    await expect(platformFetch(null, 'https://api.bilibili.com/x/web-interface/view?bvid=BVfixture', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).rejects.toThrow('平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留')
    await expect(getSession(null, 'Bilibili')).resolves.toMatchObject({ platform: 'Bilibili', expired: true })
  })

  it('普通平台资源 403 不标记会话过期', async () => {
    const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response(JSON.stringify({ code: -403, message: '无权访问' }), { status: 403 }),
    }
    const fakeElectron = {
      app: {
        getPath: () => '/tmp/easy-note-platform-permission-denied',
        whenReady: () => new Promise<void>(() => undefined),
        on: () => undefined,
        quit: () => undefined,
      },
      BrowserWindow: FakeBrowserWindow,
      dialog: {},
      ipcMain: { handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) },
      safeStorage: { isEncryptionAvailable: () => false },
      session: { fromPartition: () => platformSession },
    }

    electronModule._load = (request, parent, isMain) => {
      if (request === 'electron') return fakeElectron
      if (request.includes('.prisma') || request === '@prisma/client') return { PrismaClient: class {} }
      return originalLoad(request, parent, isMain)
    }

    require('../../electron/main.cjs')
    const platformFetch = handlers.get('easy-note:platform-fetch')
    const getSession = handlers.get('easy-note:platform-browser:get-session')
    if (!platformFetch || !getSession) throw new Error('平台会话 IPC 未注册')

    await expect(platformFetch(null, 'https://api.bilibili.com/x/web-interface/view?bvid=BVfixture', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).resolves.toMatchObject({ status: 403, body: expect.stringContaining('无权访问') })
    await expect(getSession(null, 'Bilibili')).resolves.toMatchObject({ platform: 'Bilibili' })
    await expect(getSession(null, 'Bilibili')).resolves.not.toMatchObject({ expired: true })
  })

  it('非平台 URL 的 401 不标记平台会话过期', async () => {
    const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
    const platformSession = {
      cookies: { get: async () => [{ name: 'SESSDATA' }] },
      fetch: async () => new Response('登录已失效', { status: 401 }),
    }
    const fakeElectron = {
      app: {
        getPath: () => '/tmp/easy-note-non-platform-auth',
        whenReady: () => new Promise<void>(() => undefined),
        on: () => undefined,
        quit: () => undefined,
      },
      BrowserWindow: FakeBrowserWindow,
      dialog: {},
      ipcMain: { handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) },
      safeStorage: { isEncryptionAvailable: () => false },
      session: { fromPartition: () => platformSession },
    }

    electronModule._load = (request, parent, isMain) => {
      if (request === 'electron') return fakeElectron
      if (request.includes('.prisma') || request === '@prisma/client') return { PrismaClient: class {} }
      return originalLoad(request, parent, isMain)
    }

    require('../../electron/main.cjs')
    const platformFetch = handlers.get('easy-note:platform-fetch')
    const getSession = handlers.get('easy-note:platform-browser:get-session')
    if (!platformFetch || !getSession) throw new Error('平台会话 IPC 未注册')

    await expect(platformFetch(null, 'https://cdn.example.test/video.mp4', undefined, {
      platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili',
    })).resolves.toMatchObject({ status: 401 })
    await expect(getSession(null, 'Bilibili')).resolves.toMatchObject({ platform: 'Bilibili' })
    await expect(getSession(null, 'Bilibili')).resolves.not.toMatchObject({ expired: true })
  })

  it.each([
    ['Bilibili', 'SESSDATA', 'persist:easy-note-platform-bilibili'],
    ['YouTube', 'SID', 'persist:easy-note-platform-youtube'],
  ] as const)('%s 有效登录会话完成绑定并返回不透明会话标识', async (platform, cookieName, partition) => {
    const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
    const platformSession = { cookies: { get: async () => [{ name: cookieName }] } }
    const fakeElectron = {
      app: {
        getPath: () => '/tmp/easy-note-platform-binding',
        whenReady: () => new Promise<void>(() => undefined),
        on: () => undefined,
        quit: () => undefined,
      },
      BrowserWindow: FakeBrowserWindow,
      dialog: {},
      ipcMain: { handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) },
      safeStorage: { isEncryptionAvailable: () => false },
      session: { fromPartition: () => platformSession },
    }

    electronModule._load = (request, parent, isMain) => {
      if (request === 'electron') return fakeElectron
      if (request.includes('.prisma') || request === '@prisma/client') return { PrismaClient: class {} }
      return originalLoad(request, parent, isMain)
    }

    require('../../electron/main.cjs')
    const login = handlers.get('easy-note:platform-browser:login')
    if (!login) throw new Error('平台登录 IPC 未注册')

    const loginResult = login(null, platform)
    FakeBrowserWindow.lastCreated?.emit('closed')

    await expect(loginResult).resolves.toMatchObject({
      platform,
      sessionContext: { platform, partition },
    })
    const session = await loginResult
    expect(session).toMatchObject({ session: expect.stringMatching(new RegExp(`^electron-platform-cookie:${platform}:[0-9a-f-]{36}$`)) })
  })
})
