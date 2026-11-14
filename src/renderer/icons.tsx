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

function transportIconClass(...extra: Array<string | false | undefined>) {
  return cn('player-transport-icon block shrink-0', ...extra)
}

export function AppLogoIcon() {
  return (
    <div
      className="brand-logo grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-gradient-to-br from-[#3d3d3d] to-[#565656] text-white shadow-sm"
      aria-hidden
    >
      <Clapperboard className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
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
