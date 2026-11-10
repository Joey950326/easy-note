import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EasyNoteApp } from './App'
import type { ApplicationServices } from '../application/ports'
import { LocalStorageWorkspacePersistence } from '../application/persistence'
import { PublicVideoPlatform } from '../platform/video-platform'
import { PublicVideoPlayer } from '../platform/video-player'

const unavailableAi = {
  name: '未连接',
  analyze: async () => { throw new Error('AI 服务尚未配置') },
}

const services: ApplicationServices = {
  platform: new PublicVideoPlatform(),
  player: new PublicVideoPlayer(),
  ai: unavailableAi,
  persistence: new LocalStorageWorkspacePersistence(),
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EasyNoteApp services={services} />
  </StrictMode>,
)
