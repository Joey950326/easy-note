import type { JsonValue } from '@earendil-works/chord/json'
import { defineDoc, type JsonObject } from '@earendil-works/pi-durable'
import type { AnalysisInput, VideoReference } from '../ports'

export type AnalysisRunStatus =
  | 'idle'
  | 'running'
  | 'completed'
  | 'failed'

export type AnalysisDocState = {
  [key: string]: JsonValue
  status: AnalysisRunStatus
  toolCalls: string[]
  permanentFailure: string | null
  pendingAnalyze: JsonObject | null
  transcript: string
  highlights: JsonValue[] | null
  note: JsonObject | null
  result: JsonObject | null
}

export function storeJsonObject(value: object): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

export function storeJsonArray(value: readonly object[]): JsonValue[] {
  return JSON.parse(JSON.stringify(value)) as JsonValue[]
}

export function readAnalysisInput(value: JsonObject): AnalysisInput {
  const transcript = value.transcript
  const videoValue = value.video
  if (typeof transcript !== 'string' || !videoValue || typeof videoValue !== 'object' || Array.isArray(videoValue)) {
    throw new Error('视频分析输入无效')
  }
  const video = videoValue as JsonObject
  if (typeof video.url !== 'string' || typeof video.title !== 'string' || typeof video.platform !== 'string') {
    throw new Error('视频分析输入无效')
  }
  const stored: VideoReference = {
    url: video.url,
    title: video.title,
    platform: video.platform,
    ...(typeof video.author === 'string' ? { author: video.author } : {}),
    ...(typeof video.duration === 'number' ? { duration: video.duration } : {}),
    ...(typeof video.platformVideoId === 'string' ? { platformVideoId: video.platformVideoId } : {}),
    ...(typeof video.platformContentId === 'string' ? { platformContentId: video.platformContentId } : {}),
    ...(typeof video.platformArchiveId === 'string' ? { platformArchiveId: video.platformArchiveId } : {}),
  }
  const localeValue = value.locale
  const locale = localeValue === 'en' || localeValue === 'zh-CN' ? localeValue : undefined
  return {
    video: stored,
    transcript,
    ...(locale ? { locale } : {}),
  }
}

export const EasyNoteAnalysisDoc = defineDoc<AnalysisDocState>({
  kind: 'easy-note.analysis',
  version: 1,
  scope: 'conversation',
  history: 'latest',
  fork: 'initial',
  initial: () => ({
    status: 'idle',
    toolCalls: [],
    permanentFailure: null,
    pendingAnalyze: null,
    transcript: '',
    highlights: null,
    note: null,
    result: null,
  }),
  checkpointWhen: () => true,
})
