export type AnalysisOutputLocale = 'en' | 'zh-CN'

export function resolveAnalysisLocale(locale?: AnalysisOutputLocale): AnalysisOutputLocale {
  return locale === 'en' ? 'en' : 'zh-CN'
}

export function analysisSystemPrompt(locale?: AnalysisOutputLocale): string {
  if (resolveAnalysisLocale(locale) === 'en') {
    return '你是视频笔记助手。所有自然语言字段（title、description、overview、keyPoints.text、actionItems、summary）请使用英文；专有名词和必要原文保留原文。只返回 JSON。'
  }
  return '你是视频笔记助手。请默认使用中文，保留必要原文和专有名词。只返回 JSON。'
}