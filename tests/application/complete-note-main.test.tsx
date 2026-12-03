import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const readMock = vi.fn()

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as { easyNote?: unknown }).easyNote
})

beforeEach(() => {
  document.title = ''
  readMock.mockReset()
})

describe('完整笔记窗口启动', () => {
  it('read 返回 locale en 时页面为英文且 document.title 含视频名', async () => {
    readMock.mockResolvedValue({
      video: { title: 'Demo Video' },
      markdown: '# Demo Video\n\nBody',
      filename: 'demo.md',
      locale: 'en',
    })
    ;(window as Window & { easyNote?: NonNullable<Window['easyNote']> }).easyNote = {
      ai: {
        analyze: async () => ({
          highlights: [],
          note: { overview: '', keyPoints: [], actionItems: [], summary: '' },
        }),
        ask: async () => '',
      },
      completeNote: {
        read: readMock,
        copy: vi.fn(async () => undefined),
        exportMarkdown: vi.fn(async () => undefined),
        openLink: vi.fn(async () => undefined),
      },
    }

    const { mountCompleteNote } = await import('@en-ui/renderer/complete-note-main')

    const root = document.createElement('div')
    root.id = 'root'
    document.body.appendChild(root)

    await mountCompleteNote()

    await waitFor(() => {
      expect(screen.getByText('Full note')).toBeVisible()
    })
    expect(screen.getByRole('button', { name: 'Copy note' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Export Markdown' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible()
    expect(document.title).toBe('Full note - Demo Video')
  })
})