import type { AiServiceBoundary, AnalysisInput, AnalysisResult, NoteConversationInput } from './ports'
import { resolveEffectiveAiConfig } from './note-run/deepseek-options'
import { createMemoryNoteRunService, type NoteRunService } from './note-run'
import type { TidyNoteInput } from './note-run/types'

type DeepSeekFetch = (input: string, init?: RequestInit) => Promise<Response>

export interface DeepSeekAiServiceOptions {
  readonly apiKey: string
  readonly endpoint?: string
  readonly model?: string
  readonly fetch?: DeepSeekFetch
  readonly fetchTranscript?: (video: import('./ports').VideoReference) => Promise<string>
  readonly noteRun?: NoteRunService
  readonly fauxProvider?: import('@earendil-works/pi-ai/providers/faux').FauxProviderHandle
  readonly orchestrationOnly?: boolean
}

/** DeepSeek API 的可替换边界；模型调用走 pi-durable 可恢复运行。 */
export class DeepSeekAiService implements AiServiceBoundary {
  readonly name = 'DeepSeek 视频分析'
  private readonly noteRun: NoteRunService

  constructor(private readonly options: DeepSeekAiServiceOptions) {
    this.noteRun = options.noteRun ?? createMemoryNoteRunService({
      getEffectiveConfig: () => resolveEffectiveAiConfig({
        apiKey: options.apiKey,
        endpoint: options.endpoint,
        model: options.model,
      }),
      fetch: options.fetch,
      fetchTranscript: options.fetchTranscript,
      fauxProvider: options.fauxProvider,
      orchestrationOnly: options.orchestrationOnly,
    })
  }

  async analyze(input: AnalysisInput): Promise<AnalysisResult> {
    if (!this.options.apiKey.trim()) throw new Error('DeepSeek API Key 未配置')
    return this.noteRun.analyze(input)
  }

  async ask(input: NoteConversationInput): Promise<string> {
    if (!this.options.apiKey.trim()) throw new Error('DeepSeek API Key 未配置')
    return this.noteRun.ask(input)
  }

  async tidyNote(input: TidyNoteInput): Promise<import('./ports').VideoNote> {
    if (!this.options.apiKey.trim()) throw new Error('DeepSeek API Key 未配置')
    return this.noteRun.tidyNote(input)
  }

  async cancel(videoUrl: string): Promise<void> {
    await this.noteRun.cancel(videoUrl)
  }
}
