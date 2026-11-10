import type { AnalysisResult, NoteConversationMessage, PersistedWorkspace, PlatformSession, PlatformSessionStore, SupportedPlatform, TranscriptText, VideoReference, WorkspacePersistenceBoundary } from './ports'

export const workspaceSnapshotKey = 'easy-note.workspace-snapshot'

export interface WorkspaceSnapshot extends PersistedWorkspace {}

export interface WorkspacePersistenceBridge {
  saveWorkspace(video: VideoReference, transcript: TranscriptText): Promise<void>
  loadWorkspace(): Promise<PersistedWorkspace | null>
  saveAnalysis(video: VideoReference, transcript: TranscriptText, analysisResult: AnalysisResult): Promise<void>
  saveConversation(video: VideoReference, conversation: readonly NoteConversationMessage[]): Promise<void>
  clearData(): Promise<void>
}

export const platformSessionStorageKey = 'easy-note.platform-sessions'

export interface PlatformSessionSecureBridge {
  get(platform: SupportedPlatform): Promise<PlatformSession | null>
  save(session: PlatformSession): Promise<void>
  remove(platform: SupportedPlatform): Promise<void>
  onExpired?(listener: (platform: SupportedPlatform) => void): () => void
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

/** Electron 渲染层只通过 IPC 使用主进程中的 SQLite/Prisma 持久化。 */
export class ElectronWorkspacePersistence implements WorkspacePersistenceBoundary {
  constructor(private readonly bridge: WorkspacePersistenceBridge) {}

  saveWorkspace(video: VideoReference, transcript: TranscriptText) { return this.bridge.saveWorkspace(video, transcript) }
  loadWorkspace() { return this.bridge.loadWorkspace() }
  saveAnalysis(video: VideoReference, transcript: TranscriptText, analysisResult: AnalysisResult) { return this.bridge.saveAnalysis(video, transcript, analysisResult) }
  saveConversation(video: VideoReference, conversation: readonly NoteConversationMessage[]) { return this.bridge.saveConversation(video, conversation) }
  clearData() { return this.bridge.clearData() }
}

/** 测试和非 Electron 环境使用的可替换持久化边界。 */
export class LocalStorageWorkspacePersistence implements WorkspacePersistenceBoundary {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = window.localStorage) {}

  async saveWorkspace(video: VideoReference, transcript: TranscriptText): Promise<void> {
    const existing = await this.loadWorkspace()
    this.storage.setItem(workspaceSnapshotKey, JSON.stringify({ ...existing, video, transcript } satisfies WorkspaceSnapshot))
  }

  async loadWorkspace(): Promise<PersistedWorkspace | null> {
    try {
      const value = this.storage.getItem(workspaceSnapshotKey)
      if (!value) return null
      const snapshot: unknown = JSON.parse(value)
      if (typeof snapshot !== 'object' || snapshot === null || !('video' in snapshot) || !('transcript' in snapshot)) return null
      return snapshot as PersistedWorkspace
    } catch {
      this.storage.removeItem(workspaceSnapshotKey)
      return null
    }
  }

  async saveAnalysis(video: VideoReference, transcript: TranscriptText, analysisResult: AnalysisResult): Promise<void> {
    this.storage.setItem(workspaceSnapshotKey, JSON.stringify({ video, transcript, analysisResult, conversation: (await this.loadWorkspace())?.conversation } satisfies WorkspaceSnapshot))
  }

  async saveConversation(video: VideoReference, conversation: readonly NoteConversationMessage[]): Promise<void> {
    const existing = await this.loadWorkspace()
    if (!existing || existing.video.url !== video.url) return
    this.storage.setItem(workspaceSnapshotKey, JSON.stringify({ ...existing, conversation } satisfies WorkspaceSnapshot))
  }

  async clearData(): Promise<void> {
    this.storage.removeItem(workspaceSnapshotKey)
  }
}
