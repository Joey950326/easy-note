import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EasyNoteApp } from './App'
import type { ApplicationServices } from '../application/ports'
import { LocalStorageWorkspacePersistence } from '../application/persistence'
import { BilibiliPublicPlatform } from '../platform/bilibili'
import { BilibiliPublicPlayer } from '../platform/bilibili-player'

const unavailableAi = {
  name: '未连接',
  analyze: async () => { throw new Error('AI 服务尚未配置') },
}

const services: ApplicationServices = {
  platform: new BilibiliPublicPlatform(),
  player: new BilibiliPublicPlayer(),
  ai: unavailableAi,
  persistence: new LocalStorageWorkspacePersistence(),
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EasyNoteApp services={services} />
  </StrictMode>,
)
