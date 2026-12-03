import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@en-i18n'
import {
  CompleteNotePage,
  type CompleteNoteDocument,
} from '@en-ui/renderer/complete-note-page'

const sampleMarkdown = `# 视频标题

- 列表项一
- 列表项二

| 列 A | 列 B |
| --- | --- |
| 单元格 1 | 单元格 2 |

段落里的 <script>alert(1)</script> 危险片段。

![示意图](https://example.com/a.png)

[示例](https://example.com/watch)

[坏](javascript:alert(1))
`

const document: CompleteNoteDocument = {
  title: '我的视频笔记',
  markdown: sampleMarkdown,
  filename: 'my-video-note.md',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderPage(overrides: {
  onCopy?: (markdown: string) => Promise<void> | void
  onExport?: (filename: string, markdown: string) => Promise<void> | void
  onOpenLink?: (url: string) => Promise<void> | void
  onClose?: () => void
} = {}) {
  const onCopy = overrides.onCopy ?? vi.fn(async () => undefined)
  const onExport = overrides.onExport ?? vi.fn(async () => undefined)
  const onOpenLink = overrides.onOpenLink ?? vi.fn(async () => undefined)
  const onClose = overrides.onClose ?? vi.fn()
  render(
    <CompleteNotePage
      document={document}
      onCopy={onCopy}
      onExport={onExport}
      onOpenLink={onOpenLink}
      onClose={onClose}
    />,
  )
  return { onCopy, onExport, onOpenLink, onClose }
}

describe('完整笔记阅读页', () => {
  it('以标题、列表与 GFM 表格呈现正文', () => {
    renderPage()
    expect(screen.getByText('完整笔记')).toBeVisible()
    expect(screen.getByRole('heading', { name: '我的视频笔记', level: 1 })).toBeVisible()
    expect(screen.getByRole('heading', { name: '视频标题', level: 1 })).toBeVisible()
    expect(screen.getByText('列表项一')).toBeVisible()
    expect(screen.getByRole('cell', { name: '单元格 1' })).toBeVisible()
  })

  it('内联 HTML 以文本出现且不会执行', () => {
    const { container } = render(
      <CompleteNotePage
        document={document}
        onCopy={vi.fn()}
        onExport={vi.fn()}
        onOpenLink={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(container.textContent).toContain('<script>alert(1)</script>')
    expect(container.querySelector('script')).toBeNull()
  })

  it('远程 Markdown 图片只显示替代文字', () => {
    const { container } = render(
      <CompleteNotePage
        document={document}
        onCopy={vi.fn()}
        onExport={vi.fn()}
        onOpenLink={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('示意图')).toBeVisible()
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).not.toContain('https://example.com/a.png')
  })

  it('仅 http/https 链接触发 onOpenLink', async () => {
    const onOpenLink = vi.fn(async () => undefined)
    renderPage({ onOpenLink })
    fireEvent.click(screen.getByRole('link', { name: '示例' }))
    await waitFor(() =>
      expect(onOpenLink).toHaveBeenCalledWith('https://example.com/watch'),
    )
    expect(onOpenLink).toHaveBeenCalledTimes(1)
    expect(screen.getByText('坏')).toBeVisible()
    fireEvent.click(screen.getByText('坏'))
    expect(onOpenLink).toHaveBeenCalledTimes(1)
  })

  it('复制完整笔记传递 Markdown 原文', async () => {
    const onCopy = vi.fn(async () => undefined)
    renderPage({ onCopy })
    fireEvent.click(screen.getByRole('button', { name: '复制完整笔记' }))
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(sampleMarkdown))
    expect(screen.getByRole('alert')).toHaveTextContent('已复制')
  })

  it('导出 Markdown 传递文件名与原文', async () => {
    const onExport = vi.fn(async () => undefined)
    renderPage({ onExport })
    fireEvent.click(screen.getByRole('button', { name: '导出 Markdown' }))
    await waitFor(() =>
      expect(onExport).toHaveBeenCalledWith('my-video-note.md', sampleMarkdown),
    )
    expect(screen.getByRole('alert')).toHaveTextContent('已导出')
  })
})

describe('完整笔记阅读页（英文界面）', () => {
  beforeAll(async () => {
    await initI18n({ lng: 'en' })
  })

  it('眉标与按钮为英文文案', () => {
    renderPage()
    expect(screen.getByText('Full note')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copy note' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Export Markdown' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible()
  })
})