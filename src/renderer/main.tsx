import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EasyNoteApp } from './App'
import type { ApplicationServices } from '../application/ports'

const unavailableServices: ApplicationServices = {
  platform: {
    name: '未连接',
    openVideo: async () => { throw new Error('平台服务尚未配置') },
  },
  player: {
    name: '未连接',
    load: async () => { throw new Error('播放器服务尚未配置') },
    play: async () => { throw new Error('播放器服务尚未配置') },
    pause: async () => { throw new Error('播放器服务尚未配置') },
    seek: async () => { throw new Error('播放器服务尚未配置') },
    currentTime: async () => { throw new Error('播放器服务尚未配置') },
    duration: async () => { throw new Error('播放器服务尚未配置') },
  },
  ai: {
    name: '未连接',
    analyze: async () => { throw new Error('AI 服务尚未配置') },
  },
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EasyNoteApp services={unavailableServices} />
  </StrictMode>,
)
