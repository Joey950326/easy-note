import { expect, it, vi } from 'vitest'
import { translateSubtitleBatch } from '@en-app/note-run/subtitle-translation-client'
import { translateTranscript } from '@en-app/subtitle-translation'
import type { SubtitleTranslationInput } from '@en-app/ports'

const config = { apiKey: 'fixture-key', baseUrl: 'https://fixture.test/v1', chatCompletionsUrl: 'https://fixture.test/v1/chat/completions', model: 'fixture-model' }
const source = { language: 'Español', text: 'hola\nadiós', cues: [
  { startTime: 2, endTime: 3, text: 'hola' },
  { startTime: 5, endTime: 7, text: 'adiós' },
] }

it('只向配置的模型发送字幕编号和正文，应用保留条数、顺序及起止时间', async () => {
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body))
    expect(request.model).toBe('fixture-model')
    expect(JSON.parse(request.messages[1].content)).toEqual({ cues: [{ id: 0, text: 'hola' }, { id: 1, text: 'adiós' }] })
    return Response.json({ choices: [{ message: { content: JSON.stringify({ cues: [
      { id: 1, text: '再见' }, { id: 0, text: '你好' },
    ] }) } }] })
  })
  const result = await translateTranscript(source, 'zh-CN', (input) => translateSubtitleBatch(input, config, fetcher), () => true)
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([config.chatCompletionsUrl])
  expect(result).toEqual({ language: '中文（AI 翻译）', text: '你好\n再见', cues: [
    { startTime: 2, endTime: 3, text: '你好' },
    { startTime: 5, endTime: 7, text: '再见' },
  ] })
})

it('不接受漏条、重复编号、额外编号或空正文', async () => {
  for (const lines of [[], [{ id: 0, text: 'a' }, { id: 0, text: 'b' }], [{ id: 0, text: 'a' }, { id: 2, text: 'b' }], [{ id: 0, text: 'a' }, { id: 1, text: ' ' }]]) {
    await expect(translateTranscript(source, 'en', async () => lines, () => true)).rejects.toThrow('AI 字幕翻译结果不完整或格式无效')
  }
})

it('长字幕分批发送，失效的请求不再发送后续批次', async () => {
  const cues = Array.from({ length: 60 }, (_, i) => ({ startTime: i, endTime: i + 1, text: `${i}` }))
  let current = true
  const request = vi.fn(async (input: SubtitleTranslationInput) => {
    current = false
    return input.cues
  })
  await expect(translateTranscript({ ...source, cues }, 'en', request, () => current)).resolves.toBeNull()
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][0].cues).toHaveLength(48)
})
