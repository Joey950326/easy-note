import type { Context } from '@earendil-works/chord/context'
import type { Harness } from '@earendil-works/pi-durable'
import type { AnalysisInput } from '../ports'
import { ANALYZE_TOOL_ORDER } from './constants'
import { EasyNoteAnalysisDoc, readAnalysisInput, storeJsonArray, storeJsonObject } from './analysis-doc'
import type { EasyNoteExtensionDeps } from './extension'
import { analysisSystemPrompt, resolveAnalysisLocale } from './analysis-prompt'
import {
  resolveDeepSeekStructuredField,
  validateAnalysisResult,
  validateHighlights,
  validateVideoNote,
} from './validate'

export async function directAnalyzeSteps(
  deps: EasyNoteExtensionDeps,
  harness: Harness,
  conversationId: import('@earendil-works/pi-durable').ConversationId,
  context: Context,
): Promise<void> {
  const doc = await harness.snapshot(EasyNoteAnalysisDoc, conversationId, context)
  if (!doc?.pendingAnalyze) throw new Error('视频分析输入无效')
  const input = readAnalysisInput(doc.pendingAnalyze)
  const provided = input.transcript.trim()
  const transcript = provided || await deps.fetchTranscript(input.video)
  if (!transcript.trim()) {
    await harness.commit(async (tx) => {
      const current = await tx.doc(EasyNoteAnalysisDoc, conversationId)
      current.status = 'failed'
      current.permanentFailure = '字幕为空，视频分析已终止'
    }, context)
    throw new Error('字幕为空，视频分析已终止')
  }
  await harness.commit(async (tx) => {
    const current = await tx.doc(EasyNoteAnalysisDoc, conversationId)
    current.transcript = transcript
    current.toolCalls = [ANALYZE_TOOL_ORDER[0]]
  }, context)

  const client = deps.getChatClient()
  const outputLanguage = resolveAnalysisLocale(input.locale)
  const highlightsParsed = await client.completeJson([
    { role: 'system', content: analysisSystemPrompt(input.locale) },
    {
      role: 'user',
      content: JSON.stringify({
        task: '根据带时间字幕生成约 5–8 条视频看点（最多 10 条）',
        video: { title: input.video.title, platform: input.video.platform },
        transcript,
        outputLanguage,
        output: { highlights: [{ startTime: 'number', title: 'string', description: 'string' }] },
      }),
    },
  ])
  let highlights
  try {
    highlights = validateHighlights(resolveDeepSeekStructuredField(highlightsParsed, 'highlights'))
  } catch (error) {
    await harness.commit(async (tx) => {
      const current = await tx.doc(EasyNoteAnalysisDoc, conversationId)
      current.status = 'failed'
    }, context)
    throw error
  }
  await harness.commit(async (tx) => {
    const current = await tx.doc(EasyNoteAnalysisDoc, conversationId)
    current.highlights = storeJsonArray(highlights)
    current.toolCalls = ANALYZE_TOOL_ORDER.slice(0, 2)
  }, context)

  const noteParsed = await client.completeJson([
    { role: 'system', content: analysisSystemPrompt(input.locale) },
    {
      role: 'user',
      content: JSON.stringify({
        task: '根据带时间字幕生成结构化视频笔记',
        video: { title: input.video.title, platform: input.video.platform },
        transcript,
        highlights,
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
  const note = validateVideoNote(resolveDeepSeekStructuredField(noteParsed, 'note'))
  const result = validateAnalysisResult({ highlights, note })
  await harness.commit(async (tx) => {
    const current = await tx.doc(EasyNoteAnalysisDoc, conversationId)
    current.note = storeJsonObject(note)
    current.result = storeJsonObject(result)
    current.status = 'completed'
    current.toolCalls = [...ANALYZE_TOOL_ORDER]
  }, context)
}
