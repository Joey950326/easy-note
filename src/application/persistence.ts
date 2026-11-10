import type { TranscriptText, VideoReference, WorkspacePersistenceBoundary } from './ports'

export const workspaceSnapshotKey = 'easy-note.workspace-snapshot'

export interface WorkspaceSnapshot {
  readonly video: VideoReference
  readonly transcript: TranscriptText
}

/** 将当前视频和字幕写入可替换的本地保存边界，恢复流程留给后续持久化切片。 */
export class LocalStorageWorkspacePersistence implements WorkspacePersistenceBoundary {
  constructor(private readonly storage: Pick<Storage, 'setItem'> = window.localStorage) {}

  async saveWorkspace(video: VideoReference, transcript: TranscriptText): Promise<void> {
    this.storage.setItem(workspaceSnapshotKey, JSON.stringify({ video, transcript } satisfies WorkspaceSnapshot))
  }
}
