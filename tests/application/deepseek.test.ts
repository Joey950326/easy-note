import { describe, expect, it } from 'vitest'
import { DeepSeekAiService } from '../../src/application/deepseek'

describe('DeepSeek 视频分析服务边界', () => {
  it('只发送字幕和视频元数据并解析看点和视频笔记', async () => {
    let requestBody = ''
    const service = new DeepSeekAiService({
      apiKey: 'fixture-key',
      endpoint: 'https://fixture.deepseek.test/chat/completions',
      fetch: async (_input, init) => {
        requestBody = String(init?.body)
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          highlights: [{ startTime: 12, title: '关键点', description: '说明' }],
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

  it('没有 API Key 时拒绝请求', async () => {
    const service = new DeepSeekAiService({ apiKey: '', fetch: async () => new Response('{}') })
    await expect(service.analyze({ video: { url: 'fixture', title: '视频', platform: 'Bilibili' }, transcript: '字幕' })).rejects.toThrow('API Key 未配置')
  })
})
