import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EasyNoteApp } from './App'
import type { ApplicationServices } from '../application/ports'
import { LocalStorageWorkspacePersistence } from '../application/persistence'
import { PublicVideoPlatform } from '../platform/video-platform'
import { PublicVideoPlayer } from '../platform/video-player'
import { WindowPlatformBrowser } from '../platform/platform-browser'

const unavailableAi = {
  name: '未连接',
  analyze: async () => { throw new Error('AI 服务尚未配置') },
}

const configuredAi = window.easyNote?.ai
  ? { name: 'DeepSeek 视频分析', analyze: window.easyNote.ai.analyze }
  : unavailableAi

const services: ApplicationServices = {
  platform: new PublicVideoPlatform(),
  player: new PublicVideoPlayer(),
  ai: configuredAi,
  noteExport: window.easyNote?.noteExport,
  persistence: new LocalStorageWorkspacePersistence(),
  platformBrowser: new WindowPlatformBrowser(),
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EasyNoteApp services={services} />
  </StrictMode>,
)
