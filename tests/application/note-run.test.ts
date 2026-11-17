import { describe, expect, it } from 'vitest'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux'
import { DeepSeekAiService } from '@en-app/deepseek'

const video = { url: 'https://bilibili.com/video/BVfixture', title: '测试视频', platform: 'Bilibili' }

function createFixtureService(fetch: NonNullable<ConstructorParameters<typeof DeepSeekAiService>[0]['fetch']>) {
  const faux = fauxProvider()
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall('fetch_transcript', {})]),
    fauxAssistantMessage([fauxToolCall('generate_highlights', {})]),
    fauxAssistantMessage([fauxToolCall('generate_note', {})]),
  ])
  return new DeepSeekAiService({
    apiKey: 'fixture-key',
    endpoint: 'https://fixture.deepseek.test/chat/completions',
    fetch,
    fetchTranscript: async () => '00:00 拉取字幕',
    fauxProvider: faux,
  })
}

describe('可恢复视频笔记运行', () => {
  it('正确顺序才返回看点和笔记', async () => {
    let structuredCalls = 0
    const service = createFixtureService(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> }
      const user = body.messages.at(-1)?.content ?? ''
      structuredCalls += 1
      if (user.includes('视频看点')) {
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          highlights: [{ startTime: 12, title: '关键点', description: '说明' }],
        }) } }] }), { status: 200 })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        note: { overview: '概览', keyPoints: [{ text: '观点', timestamp: 12 }], actionItems: ['行动'], summary: '总结' },
      }) } }] }), { status: 200 })
    })

    const result = await service.analyze({ video, transcript: '00:00 字幕内容' })
    expect(result.highlights[0]).toEqual({ startTime: 12, title: '关键点', description: '说明' })
    expect(result.note).toEqual({
      overview: '概览',
      keyPoints: [{ text: '观点', timestamp: 12 }],
      actionItems: ['行动'],
      summary: '总结',
    })
    expect(structuredCalls).toBe(2)
  })

  it('顺序不对或缺少调用则失败且不产生新结果', async () => {
    const faux = fauxProvider()
    faux.setResponses([fauxAssistantMessage([fauxToolCall('generate_highlights', {})])])
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async () => new Response('{}'),
      fauxProvider: faux,
      orchestrationOnly: true,
    })

    await expect(service.analyze({ video, transcript: '字幕' })).rejects.toThrow('视频分析工具调用不完整或顺序无效')

    const serviceTwo = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async () => new Response('{}'),
      fauxProvider: faux,
      orchestrationOnly: true,
    })
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('fetch_transcript', {})]),
      fauxAssistantMessage([fauxToolCall('fetch_transcript', {})]),
    ])
    await expect(serviceTwo.analyze({ video: { ...video, url: video.url + '-dup' }, transcript: '字幕' }))
      .rejects.toThrow('视频分析工具调用不完整或顺序无效')
  })

  it('看点格式无效后重试可再次分析', async () => {
    let highlightAttempts = 0
    const service = createFixtureService(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> }
      const user = body.messages.at(-1)?.content ?? ''
      if (user.includes('视频看点')) {
        highlightAttempts += 1
        if (highlightAttempts === 1) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
            highlights: [{ startTime: '不是数字', title: '关键点', description: '说明' }],
          }) } }] }), { status: 200 })
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          highlights: [{ startTime: 12, title: '关键点', description: '说明' }],
        }) } }] }), { status: 200 })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' },
      }) } }] }), { status: 200 })
    })

    const input = { video, transcript: '00:00 字幕内容' }
    await expect(service.analyze(input)).rejects.toThrow('DeepSeek 视频看点格式无效')
    const result = await service.analyze(input)
    expect(result.highlights[0]).toEqual({ startTime: 12, title: '关键点', description: '说明' })
    expect(highlightAttempts).toBe(2)
  })

  it('空字幕终止且不调用生成工具', async () => {
    const faux = fauxProvider()
    faux.setResponses([fauxAssistantMessage([fauxToolCall('fetch_transcript', {})])])
    let structuredCalls = 0
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async () => {
        structuredCalls += 1
        return new Response('{}')
      },
      fetchTranscript: async () => '   ',
      fauxProvider: faux,
    })

    await expect(service.analyze({ video, transcript: '' })).rejects.toThrow('字幕为空，视频分析已终止')
    expect(structuredCalls).toBe(0)
  })

  it('tidyNote 只把笔记传给模型并返回合法 VideoNote', async () => {
    let requestBody = ''
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async (_input, init) => {
        requestBody = String(init?.body)
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          overview: '目录概览',
          keyPoints: [{ text: '重点' }],
          actionItems: ['行动'],
          summary: '总结',
        }) } }] }), { status: 200 })
      },
    })

    const note = await service.tidyNote({
      video,
      note: { overview: '旧概览', keyPoints: [{ text: '旧点' }], actionItems: [], summary: '旧总结' },
    })

    expect(note.overview).toBe('目录概览')
    expect(requestBody).toContain('旧概览')
    expect(requestBody).not.toMatch(/"transcript"\s*:/)
  })

  it('ask 不把工具过程放进请求', async () => {
    const faux = fauxProvider()
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('fetch_transcript', {})]),
      fauxAssistantMessage([fauxToolCall('generate_highlights', {})]),
      fauxAssistantMessage([fauxToolCall('generate_note', {})]),
    ])
    let lastBodies: string[] = []
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async (_input, init) => {
        lastBodies.push(String(init?.body))
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> }
        const user = body.messages.at(-1)?.content ?? ''
        if (user.includes('追问')) {
          return new Response(JSON.stringify({ choices: [{ message: { content: '回答内容' } }] }), { status: 200 })
        }
        if (user.includes('视频看点')) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ highlights: [] }) } }] }), { status: 200 })
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          note: { overview: 'o', keyPoints: [], actionItems: [], summary: 's' },
        }) } }] }), { status: 200 })
      },
      fauxProvider: faux,
    })

    await service.analyze({ video, transcript: '字幕' })
    await service.ask({
      video,
      transcript: '字幕',
      note: { overview: '概览', keyPoints: [], actionItems: [], summary: '总结' },
      question: '追问一下',
      history: [],
    })

    const askBody = lastBodies.at(-1) ?? ''
    expect(askBody).toContain('追问一下')
    expect(askBody).not.toContain('fetch_transcript')
    expect(askBody).not.toContain('generate_highlights')
    expect(askBody).not.toContain('tool')
  })
})
