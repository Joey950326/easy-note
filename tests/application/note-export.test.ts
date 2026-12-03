import { describe, expect, it } from 'vitest'
import { formatVideoNoteMarkdown, noteExportFilename } from '@en-app/note-export'
import type { VideoNote, VideoReference } from '@en-app/ports'

const video: VideoReference = {
  title: 'Sample video',
  platform: 'YouTube',
  url: 'https://example.com/watch',
  platformVideoId: 'abc',
}

const noteWithContent: VideoNote = {
  overview: 'Overview body',
  keyPoints: [{ text: 'Point one', timestamp: 65 }],
  actionItems: ['Do something'],
  summary: 'Short summary',
}

const emptySectionsNote: VideoNote = {
  overview: 'Only overview',
  keyPoints: [],
  actionItems: [],
  summary: 'Only summary',
}

const chineseSectionMarkers = [
  '来源',
  '视频链接',
  '内容概览',
  '核心观点',
  '暂无核心观点',
  '行动清单',
  '暂无行动项',
  '一句话总结',
  '视频笔记',
]

describe('formatVideoNoteMarkdown', () => {
  it('不传 locale 时仍输出中文栏目', () => {
    const markdown = formatVideoNoteMarkdown(video, noteWithContent)
    expect(markdown).toContain('## 内容概览')
    expect(markdown).toContain('## 核心观点')
    expect(markdown).toContain('## 行动清单')
    expect(markdown).toContain('## 一句话总结')
    expect(markdown).toContain('- 来源：')
    expect(markdown).toContain('- 视频链接：')
  })

  it('locale 为 en 时输出英文栏目且不含中文栏目标记', () => {
    const markdown = formatVideoNoteMarkdown(video, noteWithContent, 'en')
    expect(markdown).toContain('## Overview')
    expect(markdown).toContain('## Key points')
    expect(markdown).toContain('## Action items')
    expect(markdown).toContain('## Summary')
    expect(markdown).toContain('- Source:')
    expect(markdown).toContain('- Video link:')
    for (const marker of chineseSectionMarkers) {
      expect(markdown).not.toContain(marker)
    }
  })

  it('locale 为 en 且关键点与行动项为空时输出英文空状态', () => {
    const markdown = formatVideoNoteMarkdown(video, emptySectionsNote, 'en')
    expect(markdown).toContain('- No key points.')
    expect(markdown).toContain('- No action items.')
    expect(markdown).not.toContain('暂无核心观点')
    expect(markdown).not.toContain('暂无行动项')
  })

  it('不传 locale 且关键点与行动项为空时仍输出中文空状态', () => {
    const markdown = formatVideoNoteMarkdown(video, emptySectionsNote)
    expect(markdown).toContain('- 暂无核心观点。')
    expect(markdown).toContain('- 暂无行动项。')
  })
})

describe('noteExportFilename', () => {
  it('不传 locale 时空标题仍使用中文兜底名', () => {
    expect(noteExportFilename('   ')).toBe('视频笔记.md')
  })

  it('locale 为 en 时空标题使用 Video note 兜底', () => {
    expect(noteExportFilename('   ', 'en')).toBe('Video note.md')
    expect(noteExportFilename('   ', 'en')).not.toContain('视频笔记')
  })
})