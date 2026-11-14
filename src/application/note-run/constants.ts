export const ANALYZE_TOOL_ORDER = [
  'fetch_transcript',
  'generate_highlights',
  'generate_note',
] as const

export type AnalyzeToolName = typeof ANALYZE_TOOL_ORDER[number]

export const ANALYZE_TOOL_SET = new Set<string>(ANALYZE_TOOL_ORDER)

export const EASY_NOTE_PROVIDER_ID = 'easy-note'
export const EASY_NOTE_CHAT_MODEL_ID = 'chat'
