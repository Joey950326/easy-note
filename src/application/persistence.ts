import type { PlatformSession, PlatformSessionStore, SupportedPlatform, TranscriptText, VideoReference, WorkspacePersistenceBoundary } from './ports'

export const workspaceSnapshotKey = 'easy-note.workspace-snapshot'

export interface WorkspaceSnapshot {
  readonly video: VideoReference
  readonly transcript: TranscriptText
}

export const platformSessionStorageKey = 'easy-note.platform-sessions'

export interface PlatformSessionSecureBridge {
  get(platform: SupportedPlatform): Promise<PlatformSession | null>
  save(session: PlatformSession): Promise<void>
  remove(platform: SupportedPlatform): Promise<void>
}

/** 通过 Electron 主进程安全存储保存不透明平台会话；平台密码不经过该边界。 */
export class ElectronPlatformSessionStore implements PlatformSessionStore {
  constructor(private readonly bridge: PlatformSessionSecureBridge) {}

  get(platform: SupportedPlatform) { return this.bridge.get(platform) }
  save(session: PlatformSession) { return this.bridge.save(session) }
  remove(platform: SupportedPlatform) { return this.bridge.remove(platform) }
}

/** 测试和非 Electron 环境使用的可替换会话存储；只保存不透明平台会话。 */
export class LocalStoragePlatformSessionStore implements PlatformSessionStore {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = window.localStorage) {}

  async get(platform: SupportedPlatform): Promise<PlatformSession | null> {
    try {
      const value = this.storage.getItem(platformSessionStorageKey)
      if (!value) return null
      const sessions: unknown = JSON.parse(value)
      if (typeof sessions !== 'object' || sessions === null) return null
      const session = (sessions as Record<string, unknown>)[platform]
      if (typeof session !== 'object' || session === null) return null
      const candidate = session as Partial<PlatformSession>
      return candidate.platform === platform && typeof candidate.session === 'string' ? candidate as PlatformSession : null
    } catch {
      this.storage.removeItem(platformSessionStorageKey)
      return null
    }
  }

  async save(session: PlatformSession): Promise<void> {
    const sessions: Record<string, PlatformSession> = {}
    const existing = this.storage.getItem(platformSessionStorageKey)
    if (existing) {
      try {
        const parsed: unknown = JSON.parse(existing)
        if (typeof parsed === 'object' && parsed !== null) Object.assign(sessions, parsed)
      } catch {
        // 损坏数据会被新的会话覆盖。
      }
    }
    sessions[session.platform] = session
    this.storage.setItem(platformSessionStorageKey, JSON.stringify(sessions))
  }

  async remove(platform: SupportedPlatform): Promise<void> {
    const existing = this.storage.getItem(platformSessionStorageKey)
    if (!existing) return
    try {
      const sessions: Record<string, unknown> = JSON.parse(existing)
      delete sessions[platform]
      this.storage.setItem(platformSessionStorageKey, JSON.stringify(sessions))
    } catch {
      this.storage.removeItem(platformSessionStorageKey)
    }
  }
}

/** 将当前视频和字幕写入可替换的本地保存边界，恢复流程留给后续持久化切片。 */
export class LocalStorageWorkspacePersistence implements WorkspacePersistenceBoundary {
  constructor(private readonly storage: Pick<Storage, 'setItem'> = window.localStorage) {}

  async saveWorkspace(video: VideoReference, transcript: TranscriptText): Promise<void> {
    this.storage.setItem(workspaceSnapshotKey, JSON.stringify({ video, transcript } satisfies WorkspaceSnapshot))
  }
}
