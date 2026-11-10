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
  readonly webContents = new EventEmitter()
  private destroyed = false

  constructor() {
    super()
    FakeBrowserWindow.lastCreated = this
  }

  isDestroyed() {
    return this.destroyed
  }

  show() {}
  focus() {}
  loadURL() { return Promise.resolve() }
}

afterEach(() => {
  electronModule._load = originalLoad
  delete require.cache[require.resolve('../../electron/main.cjs')]
  FakeBrowserWindow.lastCreated = null
})

describe('主进程平台绑定边界', () => {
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
