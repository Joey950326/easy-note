import type { EffectiveAiConfig } from '../ai-config'
import { parseJsonContent } from './validate'

export type ChatMessage = { readonly role: 'system' | 'user' | 'assistant'; readonly content: string }

export type ChatFetch = (input: string, init?: RequestInit) => Promise<Response>

export class ChatCompletionsClient {
  constructor(
    private readonly config: EffectiveAiConfig,
    private readonly fetcher: ChatFetch,
  ) {}

  async completeText(messages: readonly ChatMessage[]): Promise<string> {
    const response = await this.request(messages, false)
    const content = await this.readAssistantContent(response)
    if (!content.trim()) throw new Error('DeepSeek 返回内容格式无效')
    return content.trim()
  }

  async completeJson(messages: readonly ChatMessage[]): Promise<unknown> {
    const response = await this.request(messages, true)
    const content = await this.readAssistantContent(response)
    return parseJsonContent(content)
  }

  private async request(messages: readonly ChatMessage[], jsonObject: boolean): Promise<unknown> {
    const response = await this.fetcher(this.config.chatCompletionsUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({
        model: this.config.model,
        temperature: jsonObject ? 0.2 : 0.3,
        ...(jsonObject ? { response_format: { type: 'json_object' } } : {}),
        messages,
      }),
    })
    if (!response.ok) throw new Error(`DeepSeek 服务请求失败（HTTP ${response.status}）`)
    try {
      return await response.json()
    } catch {
      throw new Error('DeepSeek 返回内容格式无效')
    }
  }

  private async readAssistantContent(payload: unknown): Promise<string> {
    const record = payload as { choices?: Array<{ message?: { content?: unknown } }> }
    const content = record.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw new Error('DeepSeek 返回内容格式无效')
    return content
  }
}
