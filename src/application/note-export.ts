import type { VideoNote, VideoReference } from './ports'

export function formatNoteTimestamp(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safeSeconds / 60)
  const remainder = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

/** 将视频笔记转换为可独立保存的 Markdown，完整保留来源和核心观点时间戳。 */
export function formatVideoNoteMarkdown(video: VideoReference, note: VideoNote): string {
  const keyPoints = note.keyPoints.length
    ? note.keyPoints.map((point) => `- ${point.timestamp === undefined ? '' : `[${formatNoteTimestamp(point.timestamp)}] `}${point.text}`).join('\n')
    : '- 暂无核心观点。'
  const actionItems = note.actionItems.length
    ? note.actionItems.map((item) => `- ${item}`).join('\n')
    : '- 暂无行动项。'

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

export function noteExportFilename(title: string) {
  const safeTitle = title.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ')
  return `${safeTitle || '视频笔记'}.md`
}
