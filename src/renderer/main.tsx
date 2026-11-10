import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EasyNoteApp } from './App'
import type { ApplicationServices, PlatformSessionContext } from '../application/ports'
import { ElectronCompleteNoteWindow } from '../platform/complete-note-window'
import { BilibiliPublicPlatform } from '../platform/bilibili'
import { PublicVideoPlatform } from '../platform/video-platform'
import { YouTubePublicPlatform } from '../platform/youtube'
import { PublicVideoPlayer } from '../platform/video-player'
import { ElectronPlatformBrowser, WindowPlatformBrowser } from '../platform/platform-browser'

const unavailableAi = {
  name: '未连接',
  analyze: async () => { throw new Error('AI 服务尚未配置') },
}

const configuredAi = window.easyNote?.ai
  ? { name: 'DeepSeek 视频分析', analyze: window.easyNote.ai.analyze, ask: window.easyNote.ai.ask }
  : unavailableAi

const sessionFetch = async (input: string, init?: RequestInit, sessionContext?: PlatformSessionContext): Promise<Response> => {
  const bridge = sessionContext ? window.easyNote?.platformFetch : undefined
  if (!bridge || !sessionContext) return fetch(input, init)
  const result = await bridge(input, init, sessionContext)
  if (result.status === 401 || result.status === 403) throw new Error('平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留')
  const response = new Response(result.body, { status: result.status, headers: result.headers })
  Object.defineProperty(response, 'url', { value: result.url })
  return response
}

const services: ApplicationServices = {
  platform: new PublicVideoPlatform(
    new BilibiliPublicPlatform({ fetch: sessionFetch }),
    new YouTubePublicPlatform({ fetch: sessionFetch }),
  ),
  player: new PublicVideoPlayer(),
  ai: configuredAi,
  noteExport: window.easyNote?.noteExport,
  completeNoteWindow: window.easyNote?.completeNoteWindow
    ? new ElectronCompleteNoteWindow(window.easyNote.completeNoteWindow)
    : undefined,
  platformBrowser: window.easyNote?.platformBrowser
    ? new ElectronPlatformBrowser(window.easyNote.platformBrowser)
    : new WindowPlatformBrowser(),
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EasyNoteApp services={services} />
  </StrictMode>,
)
