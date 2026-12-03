import type { VideoNote, VideoReference } from './ports'

export type NoteExportLocale = 'en' | 'zh-CN'

function isEnglishNoteExport(locale?: NoteExportLocale) {
  return locale === 'en'
}

export function formatNoteTimestamp(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safeSeconds / 60)
  const remainder = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

/** 将视频笔记转换为可独立保存的 Markdown，完整保留来源和核心观点时间戳。 */
export function formatVideoNoteMarkdown(video: VideoReference, note: VideoNote, locale?: NoteExportLocale): string {
  const en = isEnglishNoteExport(locale)
  const keyPoints = note.keyPoints.length
    ? note.keyPoints.map((point) => `- ${point.timestamp === undefined ? '' : `[${formatNoteTimestamp(point.timestamp)}] `}${point.text}`).join('\n')
    : en ? '- No key points.' : '- 暂无核心观点。'
  const actionItems = note.actionItems.length
    ? note.actionItems.map((item) => `- ${item}`).join('\n')
    : en ? '- No action items.' : '- 暂无行动项。'

  if (en) {
    return `# ${video.title}

- Source: ${video.platform}
- Video link: ${video.url}

## Overview

${note.overview}

## Key points

${keyPoints}

## Action items

${actionItems}

## Summary

${note.summary}
`
  }

  return `# ${video.title}

- 来源：${video.platform}
- 视频链接：${video.url}

## 内容概览

${note.overview}

## 核心观点

${keyPoints}

## 行动清单

${actionItems}

## 一句话总结

${note.summary}
`
}

export function noteExportFilename(title: string, locale?: NoteExportLocale) {
  const safeTitle = title.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ')
  const fallback = isEnglishNoteExport(locale) ? 'Video note' : '视频笔记'
  return `${safeTitle || fallback}.md`
}
