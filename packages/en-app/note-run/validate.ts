import type { AnalysisResult, VideoHighlight, VideoNote } from '../ports'

export function resolveDeepSeekStructuredField(
  parsed: unknown,
  field: 'highlights' | 'note',
): unknown {
  if (!parsed || typeof parsed !== 'object') return undefined
  const record = parsed as Record<string, unknown>
  if (record[field] !== undefined) return record[field]
  const output = record.output
  if (output && typeof output === 'object') {
    const nested = (output as Record<string, unknown>)[field]
    if (nested !== undefined) return nested
  }
  return undefined
}

export function validateHighlights(value: unknown): readonly VideoHighlight[] {
  if (!Array.isArray(value)) throw new Error('DeepSeek 视频看点格式无效')
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('DeepSeek 视频看点格式无效')
    const candidate = item as Record<string, unknown>
    let startTime: unknown = candidate.startTime
    if (typeof startTime === 'string' && startTime.trim() !== '') {
      const parsed = Number(startTime)
      if (Number.isFinite(parsed)) startTime = parsed
    }
    if (
      typeof startTime !== 'number'
      || !Number.isFinite(startTime)
      || typeof candidate.title !== 'string'
      || typeof candidate.description !== 'string'
    ) throw new Error('DeepSeek 视频看点格式无效')
    return {
      startTime: Math.max(0, startTime),
      title: candidate.title,
      description: candidate.description,
    }
  }).slice(0, 10)
}

export function validateVideoNote(value: unknown): VideoNote {
  const note = value && typeof value === 'object' ? value as Record<string, unknown> : null
  if (!note || typeof note.overview !== 'string' || typeof note.summary !== 'string') {
    throw new Error('DeepSeek 视频笔记格式无效')
  }
  if (!Array.isArray(note.keyPoints) || !Array.isArray(note.actionItems)) {
    throw new Error('DeepSeek 视频笔记格式无效')
  }
  const keyPoints = note.keyPoints.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('DeepSeek 核心观点格式无效')
    const point = item as Record<string, unknown>
    if (
      typeof point.text !== 'string'
      || (point.timestamp !== undefined && (typeof point.timestamp !== 'number' || !Number.isFinite(point.timestamp)))
    ) throw new Error('DeepSeek 核心观点格式无效')
    return {
      text: point.text,
      ...(typeof point.timestamp === 'number' ? { timestamp: Math.max(0, point.timestamp) } : {}),
    }
  })
  const actionItems = note.actionItems.map((item) => {
    if (typeof item !== 'string') throw new Error('DeepSeek 行动清单格式无效')
    return item
  })
  return { overview: note.overview, keyPoints, actionItems, summary: note.summary }
}

export function validateAnalysisResult(value: unknown): AnalysisResult {
  if (!value || typeof value !== 'object') throw new Error('DeepSeek 分析结果格式无效')
  const record = value as Record<string, unknown>
  const highlights = validateHighlights(record.highlights)
  const note = validateVideoNote(record.note)
  return { highlights, note }
}

export function parseJsonContent(content: string): unknown {
  const json = content.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    return JSON.parse(json)
  } catch {
    throw new Error('DeepSeek 返回内容不是有效 JSON')
  }
}
