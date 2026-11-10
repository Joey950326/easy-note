import type { AiServiceBoundary, AnalysisInput, AnalysisResult, NoteConversationInput } from './ports'

type DeepSeekFetch = (input: string, init?: RequestInit) => Promise<Response>

export interface DeepSeekAiServiceOptions {
  readonly apiKey: string
  readonly endpoint?: string
  readonly model?: string
  readonly fetch?: DeepSeekFetch
}

/** DeepSeek API 的可替换边界；只发送字幕文本，不发送视频文件。 */
export class DeepSeekAiService implements AiServiceBoundary {
  readonly name = 'DeepSeek 视频分析'
  private readonly fetcher: DeepSeekFetch
  private readonly endpoint: string
  private readonly model: string

  constructor(private readonly options: DeepSeekAiServiceOptions) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.endpoint = options.endpoint ?? 'https://api.deepseek.com/chat/completions'
    this.model = options.model ?? 'deepseek-v4-flash'
  }

  async analyze(input: AnalysisInput): Promise<AnalysisResult> {
    if (!this.options.apiKey.trim()) throw new Error('DeepSeek API Key 未配置')
    const response = await this.fetcher(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.options.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: '你是视频笔记助手。请默认使用中文，保留必要原文和专有名词。只返回 JSON。' },
          { role: 'user', content: JSON.stringify({ task: '根据带时间字幕生成约 5–8 条视频看点（最多 10 条）和结构化视频笔记', video: { title: input.video.title, platform: input.video.platform }, transcript: input.transcript, output: { highlights: [{ startTime: 'number', title: 'string', description: 'string' }], note: { overview: 'string', keyPoints: [{ text: 'string', timestamp: 'number，可选' }], actionItems: ['string'], summary: 'string' } } }) },
        ],
      }),
    })
    if (!response.ok) throw new Error(`DeepSeek 服务请求失败（HTTP ${response.status}）`)
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> }
    const content = payload.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw new Error('DeepSeek 返回内容格式无效')
    const json = content.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim()
    let parsed: unknown
    try {
      parsed = JSON.parse(json)
    } catch {
      throw new Error('DeepSeek 返回内容不是有效 JSON')
    }
    return validateResult(parsed)
  }

  async ask(input: NoteConversationInput): Promise<string> {
    if (!this.options.apiKey.trim()) throw new Error('DeepSeek API Key 未配置')
    const response = await this.fetcher(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.options.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: '你是视频笔记助手。请根据视频字幕用中文回答用户问题，不要修改或重写原始视频笔记。' },
          ...input.history.map((message) => ({ role: message.role, content: message.content })),
          { role: 'user', content: JSON.stringify({ task: '回答围绕当前视频的追问', video: { title: input.video.title, platform: input.video.platform }, transcript: input.transcript, question: input.question }) },
        ],
      }),
    })
    if (!response.ok) throw new Error(`DeepSeek 服务请求失败（HTTP ${response.status}）`)
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> }
    const content = payload.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) throw new Error('DeepSeek 返回内容格式无效')
    return content.trim()
  }
}

function validateResult(value: unknown): AnalysisResult {
  if (!value || typeof value !== 'object') throw new Error('DeepSeek 分析结果格式无效')
  const record = value as Record<string, unknown>
  if (!Array.isArray(record.highlights)) throw new Error('DeepSeek 视频看点格式无效')
  const highlights = record.highlights.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('DeepSeek 视频看点格式无效')
    const candidate = item as Record<string, unknown>
    if (typeof candidate.startTime !== 'number' || !Number.isFinite(candidate.startTime) || typeof candidate.title !== 'string' || typeof candidate.description !== 'string') {
      throw new Error('DeepSeek 视频看点格式无效')
    }
    return { startTime: Math.max(0, candidate.startTime), title: candidate.title, description: candidate.description }
  }).slice(0, 10)
  const note = record.note && typeof record.note === 'object' ? record.note as Record<string, unknown> : null
  if (!note || typeof note.overview !== 'string' || typeof note.summary !== 'string') throw new Error('DeepSeek 视频笔记格式无效')
  if (!Array.isArray(note.keyPoints) || !Array.isArray(note.actionItems)) throw new Error('DeepSeek 视频笔记格式无效')
  const keyPoints = note.keyPoints.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('DeepSeek 核心观点格式无效')
    const point = item as Record<string, unknown>
    if (typeof point.text !== 'string' || (point.timestamp !== undefined && (typeof point.timestamp !== 'number' || !Number.isFinite(point.timestamp)))) throw new Error('DeepSeek 核心观点格式无效')
    return { text: point.text, ...(typeof point.timestamp === 'number' ? { timestamp: Math.max(0, point.timestamp) } : {}) }
  })
  const actionItems = note.actionItems.map((item) => {
    if (typeof item !== 'string') throw new Error('DeepSeek 行动清单格式无效')
    return item
  })
  return { highlights, note: { overview: note.overview, keyPoints, actionItems, summary: note.summary } }
}
