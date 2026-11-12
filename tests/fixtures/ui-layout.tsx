import { createRoot } from 'react-dom/client'
import { LocalStorageSubtitlePreferences } from '../../src/application/subtitle-preferences'
import { EasyNoteApp } from '../../src/renderer/App'
import type { AnalysisResult, ApplicationServices } from '../../src/application/ports'

// Only injected offline adapters; this page never loads production services or credentials.
let finishAnalysis: (result: AnalysisResult) => void = () => undefined
const services: ApplicationServices = {
  subtitlePreferences: new LocalStorageSubtitlePreferences(),
  platform: {
    name: '离线布局 fixture',
    openVideo: async (url) => ({ url, title: '离线长视频标题 — 布局与滚动检查', platform: 'fixture', duration: 3600 }),
    getTranscript: async () => ({ language: '中文', text: '离线字幕', cues: Array.from({ length: 1000 }, (_, index) => ({ startTime: index * 3, endTime: index * 3 + 3, text: `第 ${index + 1} 条离线字幕，长文本验证只有右侧内容滚动。` })) }),
  },
  player: {
    name: '离线画面', load: async () => undefined, play: async () => undefined, pause: async () => undefined,
    seek: async () => undefined, currentTime: async () => 0, duration: async () => 3600,
    mount: (container) => {
      const video = document.createElement('video')
      video.setAttribute('aria-label', '离线视频占位画面')
      container.appendChild(video)
      return () => video.remove()
    },
  },
  ai: {
    name: '离线分析', analyze: () => new Promise((resolve) => { finishAnalysis = resolve }),
    ask: async () => '离线回答',
  },
}
Object.assign(window, { finishFixtureAnalysis: () => finishAnalysis({
  highlights: Array.from({ length: 10 }, (_, index) => ({ startTime: index * 30, title: `离线看点 ${index + 1}`, description: '离线长说明。'.repeat(20) })),
  note: { overview: '离线长笔记正文。'.repeat(500), keyPoints: [], actionItems: ['回顾字幕'], summary: '离线总结' },
}) })
createRoot(document.getElementById('root')!).render(<EasyNoteApp services={services} />)
