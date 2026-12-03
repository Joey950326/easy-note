import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createModels, createProvider } from '@earendil-works/pi-ai/models'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { MemoryStorage, Harness, defineExtension } from '@earendil-works/pi-durable'
import type { Storage } from '@earendil-works/pi-durable'
import md5 from 'md5'
import { assertEffectiveAiConfigReady } from '../ai-config'
import type { AnalysisInput, AnalysisResult, NoteConversationInput, VideoNote } from '../ports'
import { ChatCompletionsClient, type ChatFetch } from './chat-client'
import { EASY_NOTE_CHAT_MODEL_ID, EASY_NOTE_PROVIDER_ID } from './constants'
import { EasyNoteAnalysisDoc, readAnalysisInput, storeJsonObject } from './analysis-doc'
import { createAskTask, createTidyTask } from './tasks'
import { createEasyNoteRegistry, EasyNoteRunDoc, type EasyNoteExtensionDeps } from './extension'
import { directAnalyzeSteps } from './direct-analyze'
import type { NoteRunBoundary, NoteRunServiceOptions, TidyNoteInput } from './types'
import { resolveAnalysisLocale } from './analysis-prompt'
import { validateAnalysisResult } from './validate'

export { translateSubtitleBatch } from './subtitle-translation-client'

const context = BACKGROUND_CONTEXT

const NON_RETRIABLE_ANALYSIS_FAILURES = new Set([
  '字幕为空，视频分析已终止',
])

function isNonRetriableAnalysisFailure(message: string): boolean {
  return NON_RETRIABLE_ANALYSIS_FAILURES.has(message)
}

function defaultFetch(): ChatFetch {
  return globalThis.fetch.bind(globalThis)
}

function sanitizeVideoUrl(videoUrl: string): string {
  return md5(videoUrl)
}

export class NoteRunService implements NoteRunBoundary {
  private readonly fetcher: ChatFetch
  private readonly fetchTranscript: NonNullable<NoteRunServiceOptions['fetchTranscript']>
  private readonly storageForVideo: (videoUrl: string) => Promise<Storage>
  private readonly sessions = new Map<string, VideoNoteRunSession>()

  constructor(private readonly options: NoteRunServiceOptions) {
    this.fetcher = options.fetch ?? defaultFetch()
    this.fetchTranscript = options.fetchTranscript ?? (async () => '')
    this.storageForVideo = options.storageForVideo ?? (async () => new MemoryStorage())
  }

  private createChatClient(): ChatCompletionsClient {
    const config = this.options.getEffectiveConfig()
    assertEffectiveAiConfigReady(config)
    return new ChatCompletionsClient(config, this.fetcher)
  }

  private createModels() {
    const config = this.options.getEffectiveConfig()
    assertEffectiveAiConfigReady(config)
    const models = createModels()
    if (this.options.fauxProvider) {
      models.setProvider(this.options.fauxProvider.provider)
      return models
    }
    const baseUrl = config.baseUrl
    const apiKey = config.apiKey
    const provider = createProvider({
      id: EASY_NOTE_PROVIDER_ID,
      name: 'Easy Note AI',
      baseUrl,
      auth: {
        apiKey: {
          name: 'Easy Note API key',
          resolve: async () => ({ auth: { apiKey }, source: 'configured' }),
        },
      },
      models: [{
        id: EASY_NOTE_CHAT_MODEL_ID,
        name: config.model,
        api: 'openai-completions',
        provider: EASY_NOTE_PROVIDER_ID,
        baseUrl,
        reasoning: false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128_000,
        maxTokens: 8_192,
      }],
      api: openAICompletionsApi(),
    })
    models.setProvider(provider)
    return models
  }

  private async getSession(videoUrl: string): Promise<VideoNoteRunSession> {
    const key = sanitizeVideoUrl(videoUrl)
    let session = this.sessions.get(key)
    if (!session) {
      const storage = await this.storageForVideo(videoUrl)
      const getChatClient = () => this.createChatClient()
      const AskTask = createAskTask(getChatClient)
      const TidyTask = createTidyTask(getChatClient)
      const taskExtension = defineExtension({
        name: 'easy-note.tasks',
        tasks: [AskTask, TidyTask],
      })
      const { registry } = createEasyNoteRegistry({
        getChatClient,
        fetchTranscript: this.fetchTranscript,
      })
      registry.install(taskExtension)
      const models = this.createModels()
      const harness = await Harness.open(storage, {
        models,
        registry,
        settings: {
          retry: { maxRetries: 2 },
          restartLimit: 5,
        },
      }, context)
      harness.resume()
      const outerModel = this.options.fauxProvider
        ? { provider: this.options.fauxProvider.provider.id, modelId: this.options.fauxProvider.getModel().id }
        : { provider: EASY_NOTE_PROVIDER_ID, modelId: EASY_NOTE_CHAT_MODEL_ID }
      const root = await harness.root(context, {
        agent: {
          model: outerModel,
          maxTurns: 6,
          instructions: '依次且各调用一次 fetch_transcript、generate_highlights、generate_note，不要调用其他工具。',
        },
      })
      const extensionDeps: EasyNoteExtensionDeps = {
        getChatClient,
        fetchTranscript: this.fetchTranscript,
      }
      session = new VideoNoteRunSession({
        harness,
        root,
        getChatClient,
        AskTask,
        TidyTask,
        extensionDeps,
        orchestrationOnly: this.options.orchestrationOnly === true,
      })
      this.sessions.set(key, session)
    }
    return session
  }

  async analyze(input: AnalysisInput): Promise<AnalysisResult> {
    const session = await this.getSession(input.video.url)
    return session.analyze(input)
  }

  async ask(input: NoteConversationInput): Promise<string> {
    const session = await this.getSession(input.video.url)
    return session.ask(input)
  }

  async tidyNote(input: TidyNoteInput): Promise<VideoNote> {
    const session = await this.getSession(input.video.url)
    return session.tidyNote(input)
  }

  async cancel(videoUrl: string): Promise<void> {
    const key = sanitizeVideoUrl(videoUrl)
    const session = this.sessions.get(key)
    if (session) await session.cancel()
  }

  async close(): Promise<void> {
    for (const session of this.sessions.values()) await session.close()
    this.sessions.clear()
  }
}

type VideoNoteRunSessionOptions = {
  harness: Harness
  root: Awaited<ReturnType<Harness['root']>>
  getChatClient: () => ChatCompletionsClient
  AskTask: ReturnType<typeof createAskTask>
  TidyTask: ReturnType<typeof createTidyTask>
  extensionDeps: EasyNoteExtensionDeps
  orchestrationOnly: boolean
}

class VideoNoteRunSession {
  constructor(private readonly deps: VideoNoteRunSessionOptions) {}

  private async assertIdle(operation: string): Promise<void> {
    const runDoc = await this.deps.harness.snapshot(EasyNoteRunDoc, context)
    if (runDoc?.busy && runDoc.busy !== operation) {
      throw new Error('当前视频的运行尚未结束，请稍后再试')
    }
  }

  private async setBusy(operation: string | null): Promise<void> {
    await this.deps.harness.commit(async (tx) => {
      const doc = await tx.doc(EasyNoteRunDoc)
      doc.busy = operation
    }, context)
  }

  async analyze(input: AnalysisInput): Promise<AnalysisResult> {
    await this.assertIdle('analyze')
    const existing = await this.deps.harness.snapshot(EasyNoteAnalysisDoc, this.deps.root.id, context) as import('./analysis-doc').AnalysisDocState | undefined
    if (existing?.permanentFailure && isNonRetriableAnalysisFailure(existing.permanentFailure)) {
      throw new Error(existing.permanentFailure)
    }
    const pending = existing?.pendingAnalyze ? readAnalysisInput(existing.pendingAnalyze) : null
    if (existing?.status === 'completed' && existing.result && pending?.video.url === input.video.url
      && pending.transcript === input.transcript
      && resolveAnalysisLocale(pending.locale) === resolveAnalysisLocale(input.locale)) {
      return validateAnalysisResult(existing.result)
    }
    await this.setBusy('analyze')
    try {
      await this.deps.harness.commit(async (tx) => {
        const doc = await tx.doc(EasyNoteAnalysisDoc, this.deps.root.id)
        doc.status = 'running'
        doc.toolCalls = []
        doc.permanentFailure = null
        doc.pendingAnalyze = storeJsonObject(input)
        doc.transcript = input.transcript.trim()
        doc.highlights = null
        doc.note = null
        doc.result = null
      }, context)

      const requestId = `analyze:${input.video.url}:${Date.now()}`
      const submission = await this.deps.root.submit({
        type: 'input',
        content: '开始视频分析：请依次调用获取字幕、生成看点、生成笔记三个工具。',
        requestId,
      }, context)
      const settled = await submission.wait(context)
      await this.deps.harness.waitForIdle(context)
      let doc = await this.deps.harness.snapshot(EasyNoteAnalysisDoc, this.deps.root.id, context) as import('./analysis-doc').AnalysisDocState | undefined
      if (!this.deps.orchestrationOnly && doc && doc.toolCalls.length === 0 && !doc.permanentFailure) {
        await directAnalyzeSteps(this.deps.extensionDeps, this.deps.harness, this.deps.root.id, context)
        doc = await this.deps.harness.snapshot(EasyNoteAnalysisDoc, this.deps.root.id, context) as import('./analysis-doc').AnalysisDocState | undefined
      }
      if (doc?.permanentFailure) throw new Error(doc.permanentFailure)
      if (doc?.status === 'completed' && doc.result) return validateAnalysisResult(doc.result)
      if (settled.status === 'unanswered') throw new Error('视频分析未完成')
      throw new Error(doc?.permanentFailure ?? '视频分析工具调用不完整或顺序无效')
    } finally {
      await this.setBusy(null)
    }
  }

  async ask(input: NoteConversationInput): Promise<string> {
    await this.assertIdle('ask')
    await this.setBusy('ask')
    try {
      const requestId = `ask:${input.question}:${input.history.length}`
      const taskId = await this.deps.harness.commit(async (tx) => tx.createTask(this.deps.AskTask, { ...input, requestId }, {
        conversationId: this.deps.root.id,
        ownership: { kind: 'conversation' },
      }), context)
      const settled = await this.deps.harness.waitForTask(taskId, context)
      const outcome = settled.state.outcome
      if (outcome.status === 'completed' && typeof outcome.result === 'string') return outcome.result
      if (outcome.status === 'aborted') throw new Error('追问已取消')
      if (outcome.status === 'failed' && outcome.error && typeof outcome.error.message === 'string') {
        throw new Error(outcome.error.message)
      }
      throw new Error('追问未完成')
    } finally {
      await this.setBusy(null)
    }
  }

  async tidyNote(input: TidyNoteInput): Promise<import('../ports').VideoNote> {
    await this.assertIdle('tidy')
    await this.setBusy('tidy')
    try {
      const requestId = `tidy:${input.video.url}`
      const taskId = await this.deps.harness.commit(async (tx) => tx.createTask(this.deps.TidyTask, { ...input, requestId }, {
        conversationId: this.deps.root.id,
        ownership: { kind: 'conversation' },
      }), context)
      const settled = await this.deps.harness.waitForTask(taskId, context)
      const outcome = settled.state.outcome
      if (outcome.status === 'completed' && outcome.result) return outcome.result
      if (outcome.status === 'aborted') throw new Error('整理笔记已取消')
      if (outcome.status === 'failed' && outcome.error && typeof outcome.error.message === 'string') {
        throw new Error(outcome.error.message)
      }
      throw new Error('整理笔记未完成')
    } finally {
      await this.setBusy(null)
    }
  }

  async cancel(): Promise<void> {
    await this.deps.root.abort(context)
    await this.setBusy(null)
    const doc = await this.deps.harness.snapshot(EasyNoteAnalysisDoc, this.deps.root.id, context)
    if (doc?.status === 'running') {
      await this.deps.harness.commit(async (tx) => {
        const doc = await tx.doc(EasyNoteAnalysisDoc, this.deps.root.id)
        doc.status = 'idle'
        doc.pendingAnalyze = null
      }, context)
    }
  }

  async close(): Promise<void> {
    await this.deps.harness.close(context)
  }
}

export function createMemoryNoteRunService(options: Omit<NoteRunServiceOptions, 'storageForVideo'>): NoteRunService {
  return new NoteRunService({ ...options, storageForVideo: async () => new MemoryStorage() })
}
