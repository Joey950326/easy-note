/// <reference types="vite/client" />

import type { AnalysisInput, AnalysisResult, CompleteNoteWindowInput, NoteConversationInput, NoteConversationMessage, PersistedWorkspace, PlatformSession, SupportedPlatform, TranscriptText, VideoReference } from './application/ports'
import type { PlatformSessionSecureBridge, WorkspacePersistenceBridge } from './application/persistence'

declare global {
  interface Window {
    readonly easyNote?: {
      readonly ai: {
        analyze(input: AnalysisInput): Promise<AnalysisResult>
        ask(input: NoteConversationInput): Promise<string>
      }
      readonly platformSession?: PlatformSessionSecureBridge
      readonly platformBrowser?: {
        open(platform: SupportedPlatform): Promise<void>
        login(platform: SupportedPlatform): Promise<PlatformSession>
        selectVideo(platform: SupportedPlatform): Promise<VideoReference>
        getSession(platform: SupportedPlatform): Promise<PlatformSession | null>
        unbind(platform: SupportedPlatform): Promise<void>
      }
      readonly noteExport?: {
        exportMarkdown(filename: string, content: string): Promise<void>
      }
      readonly completeNoteWindow?: {
        open(input: CompleteNoteWindowInput): Promise<void>
      }
      readonly workspacePersistence?: WorkspacePersistenceBridge
    }
  }
}

export {}
