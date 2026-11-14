import { defineTask } from '@earendil-works/pi-durable'
import type { NoteConversationInput, VideoNote } from '../ports'
import type { ChatCompletionsClient } from './chat-client'
import type { TidyNoteInput } from './types'
import { validateVideoNote } from './validate'

export type AskTaskInput = NoteConversationInput & { readonly requestId: string }
export type TidyTaskInput = TidyNoteInput & { readonly requestId: string }

export function createAskTask(getChatClient: () => ChatCompletionsClient) {
  return defineTask<AskTaskInput, { phase: 'request' }, string>({
    name: 'easy-note.ask',
    version: 1,
    initial: () => ({ phase: 'request' }),
    phases: {
      request: async (task, runtime, context) => {
        const client = getChatClient()
        let answer: string
        try {
          answer = await client.completeText([
          {
            role: 'system',
            content: '你是视频笔记助手。请根据视频字幕用中文回答用户问题，不要修改或重写原始视频笔记。回答时可以依据请求中的视频笔记。',
          },
          ...task.input.history.map((message) => ({ role: message.role, content: message.content })),
          {
            role: 'user',
            content: JSON.stringify({
              task: '回答围绕当前视频的追问',
              video: { title: task.input.video.title, platform: task.input.video.platform },
              transcript: task.input.transcript,
              note: task.input.note,
              question: task.input.question,
            }),
          },
        ])
        } catch (error) {
          const message = error instanceof Error ? error.message : '追问未完成'
          await runtime.commit(() => ({
            status: 'terminal',
            outcome: { status: 'failed', error: { message } },
          }), context)
          return
        }
        await runtime.commit(() => ({
          status: 'terminal',
          outcome: { status: 'completed', result: answer },
        }), context)
      },
    },
    abort: (_task, runtime, context) => runtime.commit(() => ({
      status: 'terminal',
      outcome: { status: 'aborted' },
    }), context),
  })
}

export function createTidyTask(getChatClient: () => ChatCompletionsClient) {
  return defineTask<TidyTaskInput, { phase: 'request' }, VideoNote>({
    name: 'easy-note.tidy',
    version: 1,
    initial: () => ({ phase: 'request' }),
    phases: {
      request: async (task, runtime, context) => {
        const client = getChatClient()
        let note: VideoNote
        try {
        const parsed = await client.completeJson([
          {
            role: 'system',
            content: '你是视频笔记整理助手。只根据给出的笔记正文重写，不引用视频 transcript，不改看点。只返回 JSON。',
          },
          {
            role: 'user',
            content: JSON.stringify({
              task: '整理视频笔记：overview 用小标题作为笔记目录，keyPoints 重要的在前，保留 actionItems 与 summary。',
              video: { title: task.input.video.title, platform: task.input.video.platform },
              note: task.input.note,
              output: {
                overview: 'string',
                keyPoints: [{ text: 'string', timestamp: 'number，可选' }],
                actionItems: ['string'],
                summary: 'string',
              },
            }),
          },
        ])
        const record = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null
        note = validateVideoNote(record?.note ?? record)
        } catch (error) {
          const message = error instanceof Error ? error.message : '整理笔记未完成'
          await runtime.commit(() => ({
            status: 'terminal',
            outcome: { status: 'failed', error: { message } },
          }), context)
          return
        }
        await runtime.commit(() => ({
          status: 'terminal',
          outcome: { status: 'completed', result: note },
        }), context)
      },
    },
    abort: (_task, runtime, context) => runtime.commit(() => ({
      status: 'terminal',
      outcome: { status: 'aborted' },
    }), context),
  })
}
