import type { Context } from '@earendil-works/chord/context'
import {
  createRegistry,
  defineDoc,
  defineExtension,
  defineTool,
} from '@earendil-works/pi-durable'
import type { Registry, ToolExecutionApi } from '@earendil-works/pi-durable'
import { obj, opt, str } from '@earendil-works/pi-schema'
import type { ChatCompletionsClient } from './chat-client'
import { ANALYZE_TOOL_ORDER } from './constants'
import { EasyNoteAnalysisDoc, readAnalysisInput, storeJsonArray, storeJsonObject } from './analysis-doc'
import { analysisSystemPrompt, resolveAnalysisLocale } from './analysis-prompt'
import {
  resolveDeepSeekStructuredField,
  validateAnalysisResult,
  validateHighlights,
  validateVideoNote,
} from './validate'
import type { FetchTranscript } from './types'

export const EasyNoteRunDoc = defineDoc<{ busy: string | null }>({
  kind: 'easy-note.run',
  version: 1,
  scope: 'session',
  initial: () => ({ busy: null }),
  checkpointWhen: () => false,
})

export type EasyNoteExtensionDeps = {
  readonly getChatClient: () => ChatCompletionsClient
  readonly fetchTranscript: FetchTranscript
}

function failAnalysis(message: string): never {
  throw new Error(message)
}

async function requireToolTurn(api: ToolExecutionApi, context: Context, name: string): Promise<void> {
  const doc = await api.snapshot(EasyNoteAnalysisDoc, api.conversationId, context)
  if (!doc || doc.status !== 'running') failAnalysis('视频分析未在进行中')
  const expected = ANALYZE_TOOL_ORDER[doc.toolCalls.length]
  if (name !== expected) {
    await api.commit(async (tx) => {
      const current = await tx.doc(EasyNoteAnalysisDoc, api.conversationId)
      current.status = 'failed'
      current.permanentFailure = '视频分析工具调用顺序无效'
    }, context)
    failAnalysis('视频分析工具调用顺序无效')
  }
}

export function createEasyNoteExtension(deps: EasyNoteExtensionDeps) {
  const fetchTranscriptTool = defineTool({
    name: 'fetch_transcript',
    description: '获取当前视频的字幕文本。若工作区已有字幕则直接使用，否则拉取字幕。',
    parameters: obj({ hint: opt(str()) }),
    replay: 'safe',
    execute: async (_args, api, context) => {
      await requireToolTurn(api, context, 'fetch_transcript')
      const doc = await api.snapshot(EasyNoteAnalysisDoc, api.conversationId, context)
      if (!doc?.pendingAnalyze) failAnalysis('视频分析输入无效')
      const pending = readAnalysisInput(doc.pendingAnalyze)
      const provided = pending.transcript.trim()
      const transcript = provided || await deps.fetchTranscript(pending.video)
      if (!transcript?.trim()) {
        await api.commit(async (tx) => {
          const doc = await tx.doc(EasyNoteAnalysisDoc, api.conversationId)
          doc.status = 'failed'
          doc.permanentFailure = '字幕为空，视频分析已终止'
        }, context)
        failAnalysis('字幕为空，视频分析已终止')
      }
      await api.commit(async (tx) => {
        const doc = await tx.doc(EasyNoteAnalysisDoc, api.conversationId)
        doc.transcript = transcript
        if (!doc.toolCalls.includes('fetch_transcript')) doc.toolCalls.push('fetch_transcript')
      }, context)
      return {
        output: [{ type: 'text' as const, text: transcript }],
        structuredOutput: storeJsonObject({ transcript }),
      }
    },
  })

  const generateHighlightsTool = defineTool({
    name: 'generate_highlights',
    description: '根据字幕生成视频看点（最多 10 条）。',
    parameters: obj({ hint: opt(str()) }),
    replay: 'safe',
    execute: async (_args, api, context) => {
      await requireToolTurn(api, context, 'generate_highlights')
      const doc = await api.snapshot(EasyNoteAnalysisDoc, api.conversationId, context)
      if (!doc?.pendingAnalyze || !doc.transcript.trim()) failAnalysis('字幕尚未就绪，无法生成看点')
      const pending = readAnalysisInput(doc.pendingAnalyze)
      const outputLanguage = resolveAnalysisLocale(pending.locale)
      const client = deps.getChatClient()
      const parsed = await client.completeJson([
        { role: 'system', content: analysisSystemPrompt(pending.locale) },
        {
          role: 'user',
          content: JSON.stringify({
            task: '根据带时间字幕生成约 5–8 条视频看点（最多 10 条）',
            video: {
              title: pending.video.title,
              platform: pending.video.platform,
            },
            transcript: doc.transcript,
            outputLanguage,
            output: {
              highlights: [{ startTime: 'number', title: 'string', description: 'string' }],
            },
          }),
        },
      ])
      let highlights
      try {
        highlights = validateHighlights(resolveDeepSeekStructuredField(parsed, 'highlights'))
      } catch (error) {
        const message = error instanceof Error ? error.message : 'DeepSeek 视频看点格式无效'
        await api.commit(async (tx) => {
          const doc = await tx.doc(EasyNoteAnalysisDoc, api.conversationId)
          doc.status = 'failed'
        }, context)
        failAnalysis(message)
      }
      await api.commit(async (tx) => {
        const doc = await tx.doc(EasyNoteAnalysisDoc, api.conversationId)
        doc.highlights = storeJsonArray(highlights)
        if (!doc.toolCalls.includes('generate_highlights')) doc.toolCalls.push('generate_highlights')
      }, context)
      return {
        output: [{ type: 'text' as const, text: JSON.stringify({ highlights }) }],
        structuredOutput: storeJsonObject({ highlights }),
      }
    },
  })

  const generateNoteTool = defineTool({
    name: 'generate_note',
    description: '根据字幕生成结构化视频笔记。',
    parameters: obj({ hint: opt(str()) }),
    replay: 'safe',
    execute: async (_args, api, context) => {
      await requireToolTurn(api, context, 'generate_note')
      const doc = await api.snapshot(EasyNoteAnalysisDoc, api.conversationId, context)
      if (!doc?.pendingAnalyze || !doc.transcript.trim() || !doc.highlights) {
        failAnalysis('看点或字幕尚未就绪，无法生成笔记')
      }
      const pending = readAnalysisInput(doc.pendingAnalyze)
      const outputLanguage = resolveAnalysisLocale(pending.locale)
      const client = deps.getChatClient()
      const parsed = await client.completeJson([
        { role: 'system', content: analysisSystemPrompt(pending.locale) },
        {
          role: 'user',
          content: JSON.stringify({
            task: '根据带时间字幕生成结构化视频笔记',
            video: {
              title: pending.video.title,
              platform: pending.video.platform,
            },
            transcript: doc.transcript,
            highlights: doc.highlights,
            outputLanguage,
            output: {
              note: {
                overview: 'string',
                keyPoints: [{ text: 'string', timestamp: 'number，可选' }],
                actionItems: ['string'],
                summary: 'string',
              },
            },
          }),
        },
      ])
      const note = validateVideoNote(resolveDeepSeekStructuredField(parsed, 'note'))
      const result = validateAnalysisResult({ highlights: doc.highlights, note })
      await api.commit(async (tx) => {
        const doc = await tx.doc(EasyNoteAnalysisDoc, api.conversationId)
        doc.note = storeJsonObject(note)
        doc.result = storeJsonObject(result)
        doc.status = 'completed'
        if (!doc.toolCalls.includes('generate_note')) doc.toolCalls.push('generate_note')
      }, context)
      return {
        output: [{ type: 'text' as const, text: JSON.stringify({ note }) }],
        structuredOutput: storeJsonObject({ note }),
        control: { terminate: true },
      }
    },
  })

  const analyzeTools = [fetchTranscriptTool, generateHighlightsTool, generateNoteTool] as const

  const tools = defineExtension({
    name: 'easy-note.tools',
    tools: [...analyzeTools],
  })

  return { tools, analyzeTools }
}

export function createEasyNoteRegistry(deps: EasyNoteExtensionDeps) {
  const built = createEasyNoteExtension(deps)
  const registry = createRegistry()
  registry.install(built.tools)
  return { registry, analyzeTools: built.analyzeTools }
}
