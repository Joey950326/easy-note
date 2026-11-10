import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const electronModule = require('node:module') as typeof import('node:module') & {
  _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown
}
const originalLoad = electronModule._load

type PersistenceState = {
  user?: { id: string; username: string }
  video?: Record<string, unknown>
  transcript?: Record<string, unknown>
  workspace?: Record<string, unknown>
}

class PersistenceFixturePrismaClient {
  constructor(private readonly state: PersistenceState) {}

  readonly localUser = {
    upsert: async ({ create }: { create: { username: string } }) => {
      this.state.user ??= { id: 'user-1', username: create.username }
      return this.state.user
    },
    findUnique: async () => {
      if (!this.state.user) return null
      const video = this.state.video && this.state.transcript && this.state.workspace
        ? {
            ...this.state.video,
            transcript: this.state.transcript,
            highlights: [],
            note: null,
            conversation: null,
          }
        : null
      return {
        ...this.state.user,
        workspace: this.state.workspace && video ? { ...this.state.workspace, video } : null,
      }
    },
  }

  readonly video = {
    upsert: async ({ where, create, update }: { where: { url: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
      this.state.video = this.state.video?.url === where.url
        ? { ...this.state.video, ...update }
        : { id: 'video-1', ...create }
      return this.state.video
    },
  }

  readonly transcript = {
    upsert: async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
      this.state.transcript = this.state.transcript ? { ...this.state.transcript, ...update } : { id: 'transcript-1', ...create }
      return this.state.transcript
    },
  }

  readonly workspace = {
    upsert: async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
      this.state.workspace = this.state.workspace ? { ...this.state.workspace, ...update } : { id: 'workspace-1', ...create }
      return this.state.workspace
    },
  }

  async $connect() {}
  async $executeRawUnsafe() {}
  async $queryRawUnsafe() { return [] }
}

function loadMainProcess(state: PersistenceState) {
  const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
  class FakeBrowserWindow {}
  const fakeElectron = {
    app: {
      getPath: () => '/tmp/easy-note-author-persistence',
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
    if (request.includes('.prisma') || request === '@prisma/client') {
      return { PrismaClient: class extends PersistenceFixturePrismaClient { constructor() { super(state) } } }
    }
    return originalLoad(request, parent, isMain)
  }

  delete require.cache[require.resolve('../../electron/main.cjs')]
  require('../../electron/main.cjs')
  return handlers
}

afterEach(() => {
  electronModule._load = originalLoad
  delete require.cache[require.resolve('../../electron/main.cjs')]
})

describe('视频作者持久化用户旅程', () => {
  it('作者保存后重启工作区仍可展示', async () => {
    const state: PersistenceState = {}
    const firstProcess = loadMainProcess(state)
    const saveWorkspace = firstProcess.get('easy-note:workspace:save')
    if (!saveWorkspace) throw new Error('工作区保存 IPC 未注册')

    await saveWorkspace(null, {
      video: {
        url: 'https://www.bilibili.com/video/BV1author',
        title: '作者持久化测试视频',
        platform: 'Bilibili',
        author: '测试作者',
        duration: 123,
      },
      transcript: { language: 'zh-CN', text: '测试字幕', cues: [] },
    })

    const restartedProcess = loadMainProcess(state)
    const loadWorkspace = restartedProcess.get('easy-note:workspace:load')
    if (!loadWorkspace) throw new Error('工作区恢复 IPC 未注册')

    await expect(loadWorkspace(null)).resolves.toMatchObject({
      video: {
        title: '作者持久化测试视频',
        platform: 'Bilibili',
        author: '测试作者',
      },
    })
  })
})
