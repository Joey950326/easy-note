import { afterEach, describe, expect, it } from 'vitest'
import { loadMainWithElectronFixture, type ElectronMainFixture } from '../fixtures/electron-main.fixture'

type PersistenceState = {
  user?: { id: string; username: string }
  video?: Record<string, any>
  transcript?: Record<string, any>
  workspace?: Record<string, any>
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

  readonly videoHighlight = { deleteMany: async () => undefined }
  readonly videoNote = { deleteMany: async () => undefined }
  readonly noteConversation = { deleteMany: async () => undefined }

  async $connect() {}
  async $executeRawUnsafe() {}
  async $queryRawUnsafe() { return [] }
}

let fixture: ElectronMainFixture | undefined

afterEach(() => {
  fixture?.dispose()
  fixture = undefined
})

describe('视频作者持久化用户旅程', () => {
  it('作者保存后重启工作区仍可展示', async () => {
    const state: PersistenceState = {}
    fixture = loadMainWithElectronFixture({
      appPath: '/tmp/easy-note-author-persistence',
      prismaClient: class extends PersistenceFixturePrismaClient {
        constructor() { super(state) }
      },
    })

    await fixture.bridge.workspacePersistence.saveWorkspace({
      url: 'https://www.bilibili.com/video/BV1author',
      title: '作者持久化测试视频',
      platform: 'Bilibili',
      author: '测试作者',
      duration: 123,
    }, { language: 'zh-CN', text: '测试字幕', cues: [] })

    fixture.dispose()
    fixture = loadMainWithElectronFixture({
      appPath: '/tmp/easy-note-author-persistence',
      prismaClient: class extends PersistenceFixturePrismaClient {
        constructor() { super(state) }
      },
    })

    await expect(fixture.bridge.workspacePersistence.loadWorkspace()).resolves.toMatchObject({
      video: {
        title: '作者持久化测试视频',
        platform: 'Bilibili',
        author: '测试作者',
      },
    })
  })
})
