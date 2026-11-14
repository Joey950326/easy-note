/// <reference types="vite/client" />

import type { AnalysisInput, AnalysisResult, CompleteNoteWindowInput, NoteConversationInput, NoteConversationMessage, PersistedWorkspace, PlatformSession, PlatformSessionContext, SupportedPlatform, TranscriptText, VideoNote, VideoReference } from './application/ports'
import type { AiConfigPublicView, AiConfigSaveInput } from './application/ai-config'
import type { YouTubeProxySettings } from './application/youtube-proxy-settings'
import type { PlatformSessionSecureBridge, WorkspacePersistenceBridge } from './application/persistence'
import type { BilibiliMediaOpenResult } from './platform/bilibili-session-player'

declare global {
  interface Window {
    readonly easyNote?: {
      readonly ai: {
        analyze(input: AnalysisInput): Promise<AnalysisResult>
        ask(input: NoteConversationInput): Promise<string>
        tidyNote?(input: { readonly video: VideoReference; readonly note: VideoNote }): Promise<VideoNote>
      }
      readonly platformSession?: PlatformSessionSecureBridge
      readonly platformFetch?: (input: string, init: RequestInit | undefined, sessionContext: PlatformSessionContext) => Promise<{ ok: boolean; status: number; url: string; headers: Record<string, string>; body: string }>
      readonly mediaBridge?: {
        open(video: VideoReference, sessionContext: PlatformSessionContext): Promise<BilibiliMediaOpenResult>
        close(handle: string): Promise<void>
      }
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
      readonly completeNote?: {
        read(): Promise<{ video: { title: string }; markdown: string; filename: string }>
        copy(content: string): Promise<void>
        exportMarkdown(filename: string, content: string): Promise<void>
        openLink(url: string): Promise<void>
      }
      readonly completeNoteWindow?: {
        open(input: CompleteNoteWindowInput): Promise<void>
      }
      readonly workspacePersistence?: WorkspacePersistenceBridge
      readonly youtubeProxy?: {
        get(): Promise<YouTubeProxySettings>
        save(settings: YouTubeProxySettings): Promise<YouTubeProxySettings>
      }
      readonly aiConfig?: {
        get(): Promise<AiConfigPublicView>
        save(settings: AiConfigSaveInput): Promise<AiConfigPublicView>
      }
    }
  }
}

export {}
