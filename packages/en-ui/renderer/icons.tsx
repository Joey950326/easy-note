import {
  ArrowLeft,
  ArrowRight,
  ChevronsLeft,
  ChevronsRight,
  Clapperboard,
  Gauge,
  Home,
  Maximize,
  Minimize2,
  MonitorPlay,
  Pause,
  Play,
  RotateCw,
  Settings,
  SkipBack,
  SkipForward,
  Sparkles,
  UserRound,
  Volume2,
  VolumeX,
  LayoutPanelLeft,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import logoMark from '../../../build/logo/logo-mark.svg'

function transportIconClass(...extra: Array<string | false | undefined>) {
  return cn('player-transport-icon block shrink-0', ...extra)
}

export function AppLogoIcon() {
  return (
    <div className="app-rail-brand" aria-hidden>
      <img src={logoMark} alt="" width={28} height={28} />
    </div>
  )
}

export function WorkspaceNavIcon() {
  return <LayoutPanelLeft size={18} strokeWidth={1.75} aria-hidden className="opacity-[0.85]" />
}

export function SettingsNavIcon() {
  return <Settings size={18} strokeWidth={1.75} aria-hidden className="opacity-[0.85]" />
}

export function AccountNavIcon() {
  return <UserRound size={18} strokeWidth={1.75} aria-hidden className="opacity-[0.85]" />
}

export function VideoEmptyIcon() {
  return <MonitorPlay size={24} strokeWidth={1.75} aria-hidden className="empty-state-icon" />
}

export function BilibiliShortcutIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.5 7.5h15A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5Zm3.2-3.2 1.8 1.7H7.2L5.5 4.3l2.2 0Zm8.6 0 2.2 0-1.7 1.7h-2.3l1.8-1.7ZM9 11.2v4.2l3.6-2.1L9 11.2Zm6.5 0v4.2l-3.6-2.1 3.6-2.1Z" /></svg>
}

export function YouTubeShortcutIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22.5 12s0-3.2-.4-4.7a2.9 2.9 0 0 0-2-2C18.6 5 12 5 12 5s-6.6 0-8.1.3a2.9 2.9 0 0 0-2 2C1.5 8.8 1.5 12 1.5 12s0 3.2.4 4.7a2.9 2.9 0 0 0 2 2C5.4 19 12 19 12 19s6.6 0 8.1-.3a2.9 2.9 0 0 0 2-2c.4-1.5.4-4.7.4-4.7ZM10 15.2V8.8l5.5 3.2L10 15.2Z" /></svg>
}

export function BrowseHomeIcon() {
  return <Home size={18} strokeWidth={1.75} aria-hidden />
}

export function BrowseBackIcon() {
  return <ArrowLeft size={18} strokeWidth={1.75} aria-hidden />
}

export function BrowseForwardIcon() {
  return <ArrowRight size={18} strokeWidth={1.75} aria-hidden />
}

export function BrowseReloadIcon() {
  return <RotateCw size={18} strokeWidth={1.75} aria-hidden />
}

export function AssistantEmptyIcon() {
  return <Sparkles size={24} strokeWidth={1.75} aria-hidden className="empty-state-icon" />
}

export function PlayerSkipBackIcon({ steps = 1 }: { readonly steps?: 1 | 2 }) {
  const Icon = steps === 2 ? ChevronsLeft : SkipBack
  return <Icon size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerSkipForwardIcon({ steps = 1 }: { readonly steps?: 1 | 2 }) {
  const Icon = steps === 2 ? ChevronsRight : SkipForward
  return <Icon size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerPlayIcon() {
  return <Play size={20} strokeWidth={1.75} aria-hidden className={transportIconClass('player-transport-icon-play')} />
}

export function PlayerPauseIcon() {
  return <Pause size={20} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerVolumeIcon() {
  return <Volume2 size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerMutedIcon() {
  return <VolumeX size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerPlaybackRateIcon() {
  return <Gauge size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerFullscreenEnterIcon() {
  return <Maximize size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}

export function PlayerFullscreenExitIcon() {
  return <Minimize2 size={18} strokeWidth={1.75} aria-hidden className={transportIconClass()} />
}
