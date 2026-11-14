import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './globals.css'
import { EasyNoteApp } from './App'
import type { ApplicationServices, PlatformSessionContext } from '../application/ports'
import { ElectronCompleteNoteWindow } from '../platform/complete-note-window'
import { BilibiliPublicPlatform } from '../platform/bilibili'
import { PublicVideoPlatform } from '../platform/video-platform'
import { YouTubePublicPlatform } from '../platform/youtube'
import { LocalStorageSubtitlePreferences } from '../application/subtitle-preferences'
import { publicYouTubeSessionContext, shouldUseYouTubePlatformFetch } from '../application/youtube-network'
import { PublicVideoPlayer } from '../platform/video-player'
import { BilibiliDirectMediaPlayer } from '../platform/bilibili-direct-media-player'
import { BilibiliSessionPlayer } from '../platform/bilibili-session-player'
import { ElectronSessionPlayer } from '../platform/electron-session-player'
import { ElectronPlatformBrowser, WindowPlatformBrowser } from '../platform/platform-browser'

const unavailableAi = {
  name: '未连接',
  analyze: async () => { throw new Error('AI 服务尚未配置') },
}

type RendererAiService = ApplicationServices['ai'] & {
  readonly tidyNote?: NonNullable<NonNullable<Window['easyNote']>['ai']['tidyNote']>
}

const configuredAi: RendererAiService = window.easyNote?.ai
  ? {
      name: 'DeepSeek 视频分析',
      analyze: window.easyNote.ai.analyze,
      ask: window.easyNote.ai.ask,
      tidyNote: window.easyNote.ai.tidyNote,
    }
  : unavailableAi

const sessionFetch = async (input: string, init?: RequestInit, sessionContext?: PlatformSessionContext): Promise<Response> => {
  const resolvedContext = sessionContext ?? (shouldUseYouTubePlatformFetch(input) ? publicYouTubeSessionContext(Boolean(window.easyNote?.platformFetch)) : undefined)
  const bridge = resolvedContext ? window.easyNote?.platformFetch : undefined
  if (!bridge || !resolvedContext) return fetch(input, init)
  let result
  try {
    result = await bridge(input, init, resolvedContext)
  } catch (cause) {
    const kind = cause && typeof cause === 'object' && 'kind' in cause ? cause.kind : undefined
    if (kind === 'login-required') return new Response(null, { status: 401 })
    if (kind === 'permission-denied') return new Response(null, { status: 403 })
    throw cause
  }
  const response = new Response(result.body, { status: result.status, headers: result.headers })
  Object.defineProperty(response, 'url', { value: result.url })
  return response
}

const mediaBridge = window.easyNote?.mediaBridge ?? {
  open: async () => { throw new Error('Bilibili 媒体桥尚未配置') },
  close: async () => undefined,
}

const services: ApplicationServices = {
  subtitlePreferences: new LocalStorageSubtitlePreferences(),
  platform: new PublicVideoPlatform(
    new BilibiliPublicPlatform({ fetch: sessionFetch }),
    new YouTubePublicPlatform({ fetch: sessionFetch }),
  ),
  player: new PublicVideoPlayer(
    new BilibiliDirectMediaPlayer({ bridge: mediaBridge }),
    undefined,
    new BilibiliSessionPlayer({ bridge: mediaBridge }),
    new ElectronSessionPlayer(),
  ),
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
