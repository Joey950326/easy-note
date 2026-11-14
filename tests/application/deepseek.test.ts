import { describe, expect, it } from 'vitest'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux'
import { DeepSeekAiService } from '../../src/application/deepseek'

function analyzeFaux() {
  const faux = fauxProvider()
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall('fetch_transcript', {})]),
    fauxAssistantMessage([fauxToolCall('generate_highlights', {})]),
    fauxAssistantMessage([fauxToolCall('generate_note', {})]),
  ])
  return faux
}

describe('DeepSeek 视频分析服务边界', () => {
  it('只发送字幕和视频元数据并解析看点和视频笔记', async () => {
    let requestBody = ''
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fauxProvider: analyzeFaux(),
      fetch: async (_input, init) => {
        requestBody = String(init?.body)
        const body = JSON.parse(requestBody) as { messages: Array<{ role: string; content: string }> }
        const user = body.messages.at(-1)?.content ?? ''
        if (user.includes('视频看点')) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
            highlights: [{ startTime: 12, title: '关键点', description: '说明' }],
          }) } }] }), { status: 200 })
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          note: { overview: '概览', keyPoints: [{ text: '观点', timestamp: 12 }], actionItems: ['行动'], summary: '总结' },
        }) } }] }), { status: 200 })
      },
    })

    const result = await service.analyze({
      video: { url: 'https://bilibili.com/video/BVfixture', title: '测试视频', platform: 'Bilibili' },
      transcript: '00:00 字幕内容',
    })

    expect(result.highlights[0]).toEqual({ startTime: 12, title: '关键点', description: '说明' })
    expect(result.note).toEqual({ overview: '概览', keyPoints: [{ text: '观点', timestamp: 12 }], actionItems: ['行动'], summary: '总结' })
    expect(requestBody).toContain('字幕内容')
    expect(requestBody).not.toContain('videoFile')
  })

  it('使用字幕和对话历史回答追问而不上传视频文件', async () => {
    let requestBody = ''
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async (_input, init) => {
        requestBody = String(init?.body)
        return new Response(JSON.stringify({ choices: [{ message: { content: '可以先从第一个步骤开始实践。' } }] }), { status: 200 })
      },
    })

    const note = {
      overview: '视频概览正文',
      keyPoints: [{ text: '核心观点一', timestamp: 30 }],
      actionItems: ['先完成第一步'],
      summary: '总结性结论',
    }
    const answer = await service.ask({
      video: { url: 'https://youtube.com/watch?v=fixture', title: '追问视频', platform: 'YouTube' },
      transcript: '字幕里的方法步骤',
      note,
      question: '应该如何实践？',
      history: [{ role: 'user', content: '先总结一下' }, { role: 'assistant', content: '这是一个分步骤的方法。' }],
    })

    const parsed = JSON.parse(requestBody) as {
      messages: Array<{ role: string; content: string }>
    }
    const historyMessages = parsed.messages.slice(1, -1)

    expect(answer).toBe('可以先从第一个步骤开始实践。')
    expect(requestBody).toContain('应该如何实践？')
    expect(requestBody).toContain('字幕里的方法步骤')
    expect(requestBody).toContain('总结性结论')
    expect(requestBody).toContain('视频概览正文')
    expect(requestBody).toContain('依据请求中的视频笔记')
    expect(requestBody).not.toContain('videoFile')
    expect(historyMessages).toEqual([
      { role: 'user', content: '先总结一下' },
      { role: 'assistant', content: '这是一个分步骤的方法。' },
    ])
    for (const message of historyMessages) {
      expect(message.content).not.toContain('总结性结论')
      expect(message.content).not.toContain('视频概览正文')
    }
  })

  it('畸形分析响应明确拒绝而不是把缺失字段交给渲染层', async () => {
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      fauxProvider: analyzeFaux(),
      fetch: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> }
        const user = body.messages.at(-1)?.content ?? ''
        if (user.includes('视频看点')) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
            highlights: [{ startTime: '不是数字', title: '关键点', description: '说明' }],
          }) } }] }), { status: 200 })
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), { status: 200 })
      },
    })

    await expect(service.analyze({ video: { url: 'fixture', title: '视频', platform: 'Bilibili' }, transcript: '字幕' }))
      .rejects.toThrow('DeepSeek 视频看点格式无效')
  })

  it('畸形追问响应明确拒绝而不是返回非字符串内容', async () => {
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: { answer: '不应渲染' } } }] }), { status: 200 }),
    })

    await expect(service.ask({
      video: { url: 'fixture', title: '视频', platform: 'Bilibili' },
      transcript: '字幕',
      note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' },
      question: '问题',
      history: [],
    })).rejects.toThrow('DeepSeek 返回内容格式无效')
  })

  it('没有 API Key 时拒绝请求', async () => {
    const service = new DeepSeekAiService({ apiKey: '', fetch: async () => new Response('{}') })
    await expect(service.analyze({ video: { url: 'fixture', title: '视频', platform: 'Bilibili' }, transcript: '字幕' })).rejects.toThrow('API Key 未配置')
  })
})
