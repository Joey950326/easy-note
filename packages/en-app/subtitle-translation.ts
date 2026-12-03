import type { SubtitleTranslationInput, SubtitleTranslationLanguage, SubtitleTranslationLine, TranscriptText } from './ports'

export const aiSubtitleTracks = [
  { value: 'ai-translate-zh-CN', targetLanguage: 'zh-CN', language: '中文（AI 翻译）', labelKey: 'workspace.subtitles.aiChinese' },
  { value: 'ai-translate-en', targetLanguage: 'en', language: '英文（AI 翻译）', labelKey: 'workspace.subtitles.aiEnglish' },
] as const

export const subtitleBatchMaxLines = 48
export const subtitleBatchMaxChars = 6000

export function validateTranslatedLines(input: SubtitleTranslationInput, result: unknown): readonly SubtitleTranslationLine[] {
  const invalid = () => new Error('AI 字幕翻译结果不完整或格式无效')
  if (!Array.isArray(result) || result.length !== input.cues.length) throw invalid()
  const missing = new Set(input.cues.map(({ id }) => id))
  const translations = new Map<number, string>()
  for (const line of result) {
    if (!line || !missing.delete(line.id) || typeof line.text !== 'string' || !line.text.trim()) throw invalid()
    translations.set(line.id, line.text.trim())
  }
  return input.cues.map(({ id }) => ({ id, text: translations.get(id)! }))
}

export async function translateTranscript(
  source: TranscriptText,
  targetLanguage: SubtitleTranslationLanguage,
  translate: (input: SubtitleTranslationInput) => Promise<readonly SubtitleTranslationLine[]>,
  isCurrent: () => boolean,
): Promise<TranscriptText | null> {
  const track = aiSubtitleTracks.find((option) => option.targetLanguage === targetLanguage)!
  const translated: string[] = []
  for (let start = 0; start < source.cues.length;) {
    if (!isCurrent()) return null
    const cues: SubtitleTranslationLine[] = []
    let chars = 0
    for (let id = start; id < source.cues.length && cues.length < subtitleBatchMaxLines; id++) {
      const { text } = source.cues[id]
      if (cues.length && chars + text.length > subtitleBatchMaxChars) break
      cues.push({ id, text })
      chars += text.length
    }
    const input = { targetLanguage, cues }
    const result = await translate(input)
    if (!isCurrent()) return null
    translated.push(...validateTranslatedLines(input, result).map(({ text }) => text))
    start += cues.length
  }
  return { language: track.language, text: translated.join('\n'), cues: source.cues.map((cue, id) => ({ ...cue, text: translated[id] })) }
}
