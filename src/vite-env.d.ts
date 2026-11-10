/// <reference types="vite/client" />

import type { AnalysisInput, AnalysisResult, NoteConversationMessage, PersistedWorkspace, TranscriptText, VideoReference } from './application/ports'
import type { PlatformSessionSecureBridge, WorkspacePersistenceBridge } from './application/persistence'

declare global {
  interface Window {
    readonly easyNote?: {
      readonly ai: {
        analyze(input: AnalysisInput): Promise<AnalysisResult>
      }
      readonly platformSession?: PlatformSessionSecureBridge
      readonly noteExport?: {
        exportMarkdown(filename: string, content: string): Promise<void>
      }
      readonly workspacePersistence?: WorkspacePersistenceBridge
    }
  }
}

export {}
