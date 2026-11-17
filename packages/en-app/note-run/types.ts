import type { FauxProviderHandle } from '@earendil-works/pi-ai/providers/faux'
import type { Storage } from '@earendil-works/pi-durable'
import type { AnalysisInput, AnalysisResult, NoteConversationInput, VideoNote, VideoReference } from '../ports'
import type { ChatFetch } from './chat-client'
import type { EffectiveAiConfig } from '../ai-config'

export type FetchTranscript = (video: VideoReference) => Promise<string>

export type NoteRunServiceOptions = {
  readonly getEffectiveConfig: () => EffectiveAiConfig
  readonly fetch?: ChatFetch
  readonly fetchTranscript?: FetchTranscript
  readonly storageRoot?: string
  readonly storageForVideo?: (videoUrl: string) => Promise<Storage>
  readonly fauxProvider?: FauxProviderHandle
  /** 测试时仅走外侧模型工具编排，不启用 direct 回落。 */
  readonly orchestrationOnly?: boolean
}

export type TidyNoteInput = {
  readonly video: VideoReference
  readonly note: VideoNote
}

export interface NoteRunBoundary {
  analyze(input: AnalysisInput): Promise<AnalysisResult>
  ask(input: NoteConversationInput): Promise<string>
  tidyNote(input: TidyNoteInput): Promise<VideoNote>
  cancel(videoUrl: string): Promise<void>
  close(): Promise<void>
}
