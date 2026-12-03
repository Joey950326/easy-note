import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import type { AnalysisResult, ApplicationServices, NoteConversationMessage, PlatformSession, PlayerBoundary, PlayerPlaybackState, SubtitleOption, SubtitlePreference, SupportedPlatform, TranscriptText, VideoNote, VideoReference } from '@en-app/ports'
import { formatVideoNoteMarkdown, noteExportFilename } from '@en-app/note-export'
import { ElectronPlatformSessionStore, ElectronWorkspacePersistence, LocalStoragePlatformSessionStore } from '@en-ui/persistence'
import { loadSubtitlePreference } from '@en-app/subtitle-preferences'
import { aiSubtitleTracks, translateTranscript } from '@en-app/subtitle-translation'
import { defaultYouTubeProxySettings, type YouTubeProxySettings, type YouTubeProxyProtocol } from '@en-app/youtube-proxy-settings'
import { browseAddressShowsVideo, canLoadVideoFromBrowseAddress, isYouTubeHomepage, partitionForBrowseUrl, platformHomepage } from '@en-app/browse-address'
import { BilibiliSubtitleError, isBilibiliVideoUrl } from '@en-platform/bilibili/bilibili'
import { isYouTubeVideoUrl, youtubeChineseAutoTranslation, YouTubeSubtitleError } from '@en-platform/youtube/youtube'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { subscribeUiLocaleSync } from '@en-i18n'
import { AiConfigSettingsPage } from './ai-config-settings'
import { GeneralSettingsPage } from './general-settings'
import { resolveRendererErrorMessage } from './known-error-messages'
import {
  WorkspaceWebBrowse,
  type WorkspaceBrowseControls,
  type WorkspaceBrowseHistory,
} from './workspace-web-browse'
import { platformBrowserFor } from './platform-browser-for'
import { usePlaybackMiniDrag } from './playback-mini-drag'
import { VideoContentResizeHandle } from './video-content-resize-handle'
import './globals.css'
import './player-chrome.css'
import './workspace-shell.css'
import './workspace-note.css'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import {
  AppLogoIcon,
  AssistantEmptyIcon,
  BilibiliShortcutIcon,
  BrowseBackIcon,
  BrowseForwardIcon,
  BrowseHomeIcon,
  BrowseReloadIcon,
  PlayerFullscreenEnterIcon,
  PlayerFullscreenExitIcon,
  PlayerMutedIcon,
  PlayerPauseIcon,
  PlayerPlaybackRateIcon,
  PlayerPlayIcon,
  PlayerSkipBackIcon,
  PlayerSkipForwardIcon,
  PlayerVolumeIcon,
  SettingsNavIcon,
  WorkspaceNavIcon,
  YouTubeShortcutIcon,
} from './icons'

const rememberedSessionKey = 'easy-note.local-session'
const appPartition = 'persist:easy-note-app'
const defaultUsername = 'user'
const defaultPassword = '123456'

// One Workspace owner per shared player, including across logout/login mounts.
// Late bridge handles are released by the player; only this owner may close it.
const playerOwners = new WeakMap<PlayerBoundary, symbol>()

export interface EasyNoteAppProps {
  readonly services: ApplicationServices
}

interface LocalSession {
  readonly username: string
}

type SettingsSection = 'general' | 'platform' | 'youtube-proxy' | 'subtitles' | 'ai-config' | 'account' | 'data'
type WorkbenchView = 'cards' | 'browse'
type WorkspaceMainView = WorkbenchView | 'player'

export type WorkspaceBrowseRequest = { readonly platform?: SupportedPlatform; readonly url?: string }

function useSettingsSections(): readonly { readonly id: SettingsSection; readonly label: string }[] {
  const { t } = useTranslation()
  return useMemo(
    () => [
      { id: 'general', label: t('settings.sections.general') },
      { id: 'platform', label: t('settings.sections.platform') },
      { id: 'youtube-proxy', label: t('settings.sections.youtube-proxy') },
      { id: 'subtitles', label: t('settings.sections.subtitles') },
      { id: 'ai-config', label: t('settings.sections.ai-config') },
      { id: 'account', label: t('settings.sections.account') },
      { id: 'data', label: t('settings.sections.data') },
    ],
    [t],
  )
}

const supportedPlatforms: readonly SupportedPlatform[] = ['Bilibili', 'YouTube']
type PlatformStatus = 'unbound' | 'bound' | 'expired'

function loadRememberedSession(): LocalSession | null {
  try {
    const value = window.localStorage.getItem(rememberedSessionKey)
    if (!value) return null

    const session: unknown = JSON.parse(value)
    if (
      typeof session === 'object' &&
      session !== null &&
      'username' in session &&
      typeof session.username === 'string' &&
      session.username === defaultUsername
    ) {
      return { username: session.username }
    }
  } catch {
    window.localStorage.removeItem(rememberedSessionKey)
  }

  return null
}

function LoginPage({ onLogin }: { readonly onLogin: (username: string, password: string, remember: boolean) => boolean }) {
  const { t } = useTranslation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const accepted = onLogin(username, password, remember)
    if (!accepted) setError(t('login.invalidCredentials'))
  }

  return (
    <main className="grid h-dvh min-h-0 place-items-center overflow-hidden bg-background p-8">
      <section className="w-full max-w-[400px] rounded-lg border border-border bg-card px-7 pb-7 pt-8" aria-label={t('login.ariaLabel')}>
        <AppLogoIcon />
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{t('login.eyebrow')}</p>
        <h1 className="mb-1.5 text-[22px] font-semibold tracking-tight text-foreground">{t('login.title')}</h1>
        <p className="mb-6 text-base leading-relaxed text-muted-foreground">{t('login.subtitle')}</p>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="login-username" className="text-xs text-muted-foreground">{t('login.usernameLabel')}</Label>
            <Input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="login-password" className="text-xs text-muted-foreground">{t('login.passwordLabel')}</Label>
            <Input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              id="login-remember"
              checked={remember}
              onCheckedChange={(checked) => setRemember(checked === true)}
            />
            <Label htmlFor="login-remember" className="cursor-pointer text-xs font-normal text-muted-foreground">{t('login.rememberLabel')}</Label>
          </div>
          {error && <p className="-mt-1 text-xs text-destructive" role="alert">{error}</p>}
          <Button type="submit">{t('login.submit')}</Button>
        </form>
      </section>
    </main>
  )
}

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safeSeconds / 60)
  const remainder = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

type AnalysisPhase = 'idle' | 'analyzing' | 'complete' | 'failed'

const PLAYBACK_RATE_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

const playbackStateLabels: Record<PlayerPlaybackState, string> = {
  idle: 'idle', loading: 'loading', ready: 'ready', playing: 'playing', paused: 'paused', seeking: 'seeking', ended: 'ended', error: 'error', limited: 'limited', buffering: 'buffering',
}

type AnalysisTab = 'subtitle' | 'highlights' | 'note'

function noteSections(note: AnalysisResult['note']): VideoNote {
  if (typeof note !== 'string') return note
  return { overview: note, keyPoints: [], actionItems: [], summary: note }
}

const tidyNoteSkillCommand = '/整理笔记'

type ConversationBusyMode = 'ask' | 'tidy' | null

type TidyNoteHandler = (input: { readonly video: VideoReference; readonly note: VideoNote }) => Promise<VideoNote>

function resolveTidyNote(ai: ApplicationServices['ai']): TidyNoteHandler | undefined {
  if (!('tidyNote' in ai)) return undefined
  const candidate = (ai as ApplicationServices['ai'] & { readonly tidyNote?: unknown }).tidyNote
  return typeof candidate === 'function' ? candidate as TidyNoteHandler : undefined
}

function formatTidyNoteReply(video: VideoReference, note: VideoNote, locale: 'en' | 'zh-CN'): string {
  const markdown = formatVideoNoteMarkdown(video, note, locale)
  const marker = locale === 'en' ? '## Overview' : '## 内容概览'
  const index = markdown.indexOf(marker)
  return index >= 0 ? markdown.slice(index).trimEnd() : markdown.trim()
}

function isTidyNoteSkillInput(value: string): boolean {
  return value.trim() === tidyNoteSkillCommand
}

function showNoteSkillMenu(value: string): boolean {
  return value.trim() === '/'
}

function formatSubtitleError(cause: unknown, t: TFunction): string {
  if (cause instanceof BilibiliSubtitleError) {
    switch (cause.kind) {
      case 'login-required': return t('workspace.subtitles.errors.login-required')
      case 'permission-denied': return t('workspace.subtitles.errors.permission-denied')
      case 'unavailable': return t('workspace.subtitles.errors.unavailable')
      case 'empty': return t('workspace.subtitles.errors.empty')
      case 'network': return t('workspace.subtitles.errors.network')
    }
  }
  if (cause instanceof YouTubeSubtitleError) {
    switch (cause.kind) {
      case 'rate-limited': return t('workspace.subtitles.errors.rate-limited')
      case 'unavailable': return t('workspace.subtitles.errors.unavailable')
      case 'empty': return t('workspace.subtitles.errors.empty')
      case 'network': return t('workspace.subtitles.errors.network')
    }
  }
  return cause instanceof Error && cause.message ? cause.message : t('workspace.subtitles.errors.default')
}

function analysisFailureMessage(cause: unknown, t: TFunction): string {
  return resolveRendererErrorMessage(cause, t)
}

function WorkspacePage({ services, initialVideo, onVideoLoaded, mainView, setMainView, onResizeVideoContent, browseRequest, onConsumeBrowseRequest, onRegisterInvalidate }: {
  readonly services: ApplicationServices
  readonly initialVideo: VideoReference | null
  readonly onVideoLoaded: (video: VideoReference) => void
  readonly mainView: WorkspaceMainView
  readonly setMainView: (view: WorkspaceMainView) => void
  readonly onResizeVideoContent: (width: number) => void
  readonly browseRequest: WorkspaceBrowseRequest | null
  readonly onConsumeBrowseRequest: () => void
  readonly onRegisterInvalidate: (invalidate: () => void) => void
}) {
  const { t, i18n } = useTranslation()
  const analysisTabs = useMemo(
    () => [
      { id: 'subtitle' as const, label: t('workspace.analysis.tabs.subtitle') },
      { id: 'highlights' as const, label: t('workspace.analysis.tabs.highlights') },
      { id: 'note' as const, label: t('workspace.analysis.tabs.note') },
    ],
    [t],
  )
  const builtInNoteSkills = useMemo(
    () => [{ id: 'tidy' as const, label: t('workspace.skills.tidyNote'), command: tidyNoteSkillCommand }],
    [t],
  )
  const [sidePanelOpen, setSidePanelOpen] = useState(false)
  const [browseAddress, setBrowseAddress] = useState(initialVideo?.url ?? '')
  const [committedBrowseAddress, setCommittedBrowseAddress] = useState('')
  const [browseDocumentAddress, setBrowseDocumentAddress] = useState('')
  const [retainBrowseOnCards, setRetainBrowseOnCards] = useState(false)
  const keepYouTubeHomepage = isYouTubeHomepage(committedBrowseAddress)
    && (!browseDocumentAddress || isYouTubeHomepage(browseDocumentAddress))
  const [browseHistory, setBrowseHistory] = useState<WorkspaceBrowseHistory>({ canGoBack: false, canGoForward: false })
  const browseControlsRef = useRef<WorkspaceBrowseControls | null>(null)
  const [video, setVideo] = useState<VideoReference | null>(initialVideo)
  const [transcript, setTranscript] = useState<TranscriptText | null>(null)
  const [subtitleOptions, setSubtitleOptions] = useState<readonly SubtitleOption[]>([])
  const [subtitleSelection, setSubtitleSelection] = useState('')
  const [subtitleRefreshing, setSubtitleRefreshing] = useState(false)
  const [subtitleTranslating, setSubtitleTranslating] = useState(false)
  const originalSubtitle = useRef<TranscriptText | null>(null)
  const [duration, setDuration] = useState(0)
  const [durationReliable, setDurationReliable] = useState(false)
  const durationReliableRef = useRef(false)
  const currentTimeRef = useRef(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackState, setPlaybackState] = useState<PlayerPlaybackState>('idle')
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [error, setError] = useState('')
  const [subtitleError, setSubtitleError] = useState('')
  const [loading, setLoading] = useState(false)
  const [analysisPhase, setAnalysisPhase] = useState<AnalysisPhase>('idle')
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const [analysisError, setAnalysisError] = useState('')
  const [analysisTab, setAnalysisTab] = useState<AnalysisTab>('subtitle')
  const [conversation, setConversation] = useState<readonly NoteConversationMessage[]>([])
  const [question, setQuestion] = useState('')
  const [lastQuestion, setLastQuestion] = useState('')
  const [conversationError, setConversationError] = useState('')
  const [conversationLoading, setConversationLoading] = useState(false)
  const [conversationBusyMode, setConversationBusyMode] = useState<ConversationBusyMode>(null)
  const [noteEntryExpanded, setNoteEntryExpanded] = useState(false)
  const [pendingUserMessage, setPendingUserMessage] = useState('')
  const conversationThreadRef = useRef<HTMLOListElement | null>(null)
  const conversationQuestionRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollConversationEndRef = useRef<HTMLLIElement | null>(null)
  const generation = useRef(0)
  const analysisGeneration = useRef(0)
  const conversationGeneration = useRef(0)
  const playerAction = useRef(0)
  const playerSeekTail = useRef<Promise<void> | null>(null)
  const pendingSeekTargetRef = useRef<number | null>(null)
  const pendingSeekPlayAfterRef = useRef(false)
  const drainingSeekRef = useRef(false)
  const seekDrainGeneration = useRef(0)
  const seekGateRef = useRef(false)
  const resumeAfterSkipRef = useRef(false)
  const [playerSeekBusy, setPlayerSeekBusy] = useState(false)
  const SEEK_STEP_TIMEOUT_MS = 12_000

  async function withPlaybackTimeout<T>(label: string, work: Promise<T>): Promise<T> {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error(t('workspace.errors.playerTimeout', { label }))), SEEK_STEP_TIMEOUT_MS)
    })
    try {
      return await Promise.race([work, timeout])
    } finally {
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle)
    }
  }
  const playingRef = useRef(false)
  const mediaReplacementGeneration = useRef<number | null>(null)
  const recoveryAttempt = useRef(0)
  const recoveryInFlight = useRef(false)
  const failedVideoLoad = useRef<{ video: VideoReference; sessionContext?: PlatformSession['sessionContext'] } | null>(null)
  const [replacingMedia, setReplacingMedia] = useState(false)
  const analysisRequest = useRef<Promise<void> | null>(null)
  const waitingForTranscript = useRef<number | null>(null)
  useEffect(() => () => { generation.current += 1; analysisGeneration.current += 1; conversationGeneration.current += 1; playerAction.current += 1; mediaReplacementGeneration.current = generation.current; waitingForTranscript.current = null }, [])

  function beginMediaReplacement() {
    mediaReplacementGeneration.current = generation.current
    setReplacingMedia(true)
  }

  function finishMediaReplacement(requestGeneration: number) {
    // Cancellation/completion may release only its own selection's action lock.
    if (mediaReplacementGeneration.current !== requestGeneration) return
    mediaReplacementGeneration.current = null
    setReplacingMedia(false)
  }

  function clearAnalysisContent() {
    analysisRequest.current = null
    conversationGeneration.current += 1
    setAnalysisPhase('idle')
    setAnalysisResult(null)
    setAnalysisError('')
    setConversation([])
    setQuestion('')
    setLastQuestion('')
    setConversationError('')
    setConversationLoading(false)
    setConversationBusyMode(null)
    setNoteEntryExpanded(false)
    setPendingUserMessage('')
  }

  function resetLoadedVideoContent() {
    setTranscript(null)
    setSubtitleOptions([])
    setSubtitleSelection('')
    originalSubtitle.current = null
    setSubtitleTranslating(false)
    setSubtitleRefreshing(false)
    setSubtitleError('')
    clearAnalysisContent()
  }

  function hasNoteWorkspaceContent() {
    return Boolean(analysisResult) || conversation.length > 0 || pendingUserMessage.length > 0 || conversationLoading
  }

  function confirmContentReset(message: string): boolean {
    if (!hasNoteWorkspaceContent()) return true
    return window.confirm(message)
  }

  function clearStuckSeekingState() {
    setPlaybackState((state) => {
      if (state !== 'seeking') return state
      return playingRef.current ? 'playing' : 'paused'
    })
  }

  function isPlayerSeekLocked() {
    return seekGateRef.current || drainingSeekRef.current || playerSeekTail.current !== null
  }

  function syncPlayerSeekBusy() {
    setPlayerSeekBusy(isPlayerSeekLocked())
  }

  function invalidateAnalysis() {
    playerAction.current += 1
    playerSeekTail.current = null
    pendingSeekTargetRef.current = null
    pendingSeekPlayAfterRef.current = false
    seekGateRef.current = false
    resumeAfterSkipRef.current = false
    analysisGeneration.current += 1
    conversationGeneration.current += 1
    finishMediaReplacement(generation.current)
    setSubtitleTranslating(false)
    setSubtitleRefreshing(false)
    generation.current += 1
    analysisRequest.current = null
    waitingForTranscript.current = null
    setAnalysisPhase('idle')
    setAnalysisError('')
    setAnalysisTab('subtitle')
    setConversationLoading(false)
    setConversationBusyMode(null)
    setLoading(false)
  }

  useEffect(() => {
    onRegisterInvalidate(invalidateAnalysis)
  })

  useLayoutEffect(() => {
    if (analysisTab !== 'note') return
    const thread = conversationThreadRef.current
    const anchor = scrollConversationEndRef.current
    if (anchor && typeof anchor.scrollIntoView === 'function') {
      anchor.scrollIntoView({ block: 'nearest' })
      return
    }
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [analysisTab, conversation.length, pendingUserMessage, conversationLoading, conversationBusyMode, analysisResult])

  const playerOwner = useRef(Symbol('Workspace player owner'))
  const ownsPlayer = () => playerOwners.get(services.player) === playerOwner.current
  const playerMountRef = useRef<HTMLDivElement>(null)
  const playerUnmount = useRef<(() => void) | undefined>(undefined)
  const [playerRevision, setPlayerRevision] = useState(0)
  const mediaOperation = useRef<Promise<void>>(Promise.resolve())
  const playback = useRef<{ video: VideoReference; sessionContext?: PlatformSession['sessionContext'] } | null>(null)

  useEffect(() => () => {
    if (ownsPlayer()) {
      playerUnmount.current?.()
      void services.player.close?.()
      playerOwners.delete(services.player)
    }
    playerUnmount.current = undefined
  }, [services.player])

  useLayoutEffect(() => {
    if (!ownsPlayer() || !playerRevision || !playerMountRef.current || !services.player.mount) return
    try {
      playerUnmount.current = services.player.mount(playerMountRef.current)
    } catch {
      // 底层画面挂载失败不应覆盖播放器边界随后报告的公开错误。
      setPlaybackState('error')
    }
  }, [services.player, playerRevision])

  useEffect(() => {
    if (!services.player.onTimeUpdate) return
    return services.player.onTimeUpdate((seconds) => {
      if (durationReliableRef.current) {
        const next = Math.max(0, seconds)
        currentTimeRef.current = next
        setCurrentTime(next)
      }
    })
  }, [services.player])

  useEffect(() => {
    currentTimeRef.current = currentTime
  }, [currentTime])

  useEffect(() => {
    let active = true
    const capabilities = services.player.capabilities
    setVolume(1)
    setMuted(false)
    setPlaybackRate(1)
    if (capabilities?.volume && services.player.volume) void services.player.volume().then((value) => { if (active && Number.isFinite(value)) setVolume(Math.min(1, Math.max(0, value))) }).catch(() => undefined)
    if (capabilities?.muted && services.player.muted) void services.player.muted().then((value) => { if (active) setMuted(value) }).catch(() => undefined)
    if (capabilities?.playbackRate && services.player.playbackRate) void services.player.playbackRate().then((value) => { if (active && Number.isFinite(value) && value > 0) setPlaybackRate(value) }).catch(() => undefined)
    return () => { active = false }
  }, [playerRevision, services.player])

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [])

  useEffect(() => {
    if (!services.player.onStateChange) return
    return services.player.onStateChange((nextState) => {
      setPlaybackState(nextState)
      if (nextState === 'limited') {
        durationReliableRef.current = false
        setDurationReliable(false)
        setCurrentTime(0)
      }
      if (nextState === 'playing') {
        playingRef.current = true
        setIsPlaying(true)
      } else if (nextState === 'paused' || nextState === 'ended' || nextState === 'error') {
        // Keep the last playing intent through an error so the error boundary can
        // distinguish a runtime failure from an idle iframe load failure.
        if (nextState !== 'error') playingRef.current = false
        setIsPlaying(false)
      }
    })
  }, [services.player])

  useEffect(() => {
    if (!services.player.onAuthenticationExpired) return
    return services.player.onAuthenticationExpired(() => {
      setPlaybackState('error')
      setError(t('workspace.errors.sessionExpired'))
    })
  }, [services.player])

  useEffect(() => {
    if (!services.player.onError) return
    return services.player.onError((cause) => {
      if (mediaReplacementGeneration.current !== null) return
      const message = cause.message || t('workspace.errors.playerLoadFailed')
      setError(message)
      if (playingRef.current) void recoverPlayback(true, message)
      else setPlaybackState('error')
    })
  }, [services.player])

  async function recoverPlayback(automatic: boolean, failureMessage = t('workspace.errors.playerLoadFailed')) {
    if (mediaReplacementGeneration.current !== null || recoveryInFlight.current || !playback.current) return
    if (automatic && recoveryAttempt.current >= 1) {
      setPlaybackState('error')
      setError(t('workspace.errors.recoveryFailed', { message: failureMessage }))
      return
    }
    if (automatic) recoveryAttempt.current += 1
    recoveryInFlight.current = true
    const requestGeneration = generation.current
    const requestAction = playerAction.current
    const currentPlayback = playback.current
    const wasPlaying = playingRef.current
    const recoveryTarget = Math.max(0, currentTimeRef.current)
    const isCurrentRecovery = () => requestGeneration === generation.current && requestAction === playerAction.current && mediaReplacementGeneration.current === null
    setPlaybackState('loading')
    if (!automatic) setError('')
    try {
      const wasMounted = Boolean(playerUnmount.current)
      if (ownsPlayer()) playerUnmount.current?.()
      playerUnmount.current = undefined
      await services.player.load(currentPlayback.video, currentPlayback.sessionContext)
      if (!isCurrentRecovery()) return
      const [playerDuration] = await Promise.all([services.player.duration(), services.player.currentTime()])
      if (!isCurrentRecovery()) return
      const hasReliableDuration = (Number.isFinite(playerDuration) && playerDuration > 0) || (Number.isFinite(currentPlayback.video.duration) && (currentPlayback.video.duration ?? 0) > 0)
      const target = hasReliableDuration ? Math.min(recoveryTarget, playerDuration || currentPlayback.video.duration || recoveryTarget) : recoveryTarget
      if (target > 0) await withPlaybackTimeout('恢复跳转', services.player.seek(target))
      if (!isCurrentRecovery()) return
      if (wasPlaying) await withPlaybackTimeout('恢复播放', services.player.play())
      if (!isCurrentRecovery()) return
      setDuration(Math.max(0, hasReliableDuration ? playerDuration || currentPlayback.video.duration || 0 : 0))
      durationReliableRef.current = hasReliableDuration
      setDurationReliable(hasReliableDuration)
      currentTimeRef.current = hasReliableDuration ? target : 0
      setCurrentTime(hasReliableDuration ? target : 0)
      if (wasMounted) setPlayerRevision((revision) => revision + 1)
      setIsPlaying(wasPlaying)
      setPlaybackState(hasReliableDuration ? (wasPlaying ? 'playing' : 'paused') : 'limited')
      setError('')
    } catch (cause) {
      if (!isCurrentRecovery()) return
      const message = cause instanceof Error && cause.message ? cause.message : failureMessage
      setPlaybackState('error')
      setError(t('workspace.errors.recoveryFailed', { message }))
    } finally {
      recoveryInFlight.current = false
    }
  }

  async function readSubtitleOptions(nextVideo: VideoReference, sessionContext?: PlatformSession['sessionContext']) {
    try {
      return await services.platform.getSubtitleOptions?.(nextVideo, sessionContext)
    } catch {
      // A catalog failure should not mask the subtitle request's own error.
      return undefined
    }
  }

  async function fetchTranscript(nextVideo: VideoReference, languagePreference: string, requestGeneration: number, sessionContext?: PlatformSession['sessionContext']): Promise<TranscriptText | null> {
    if (!services.platform.getTranscript) throw new Error(t('workspace.subtitles.errors.default'))
    const options = await readSubtitleOptions(nextVideo, sessionContext)
    if (requestGeneration !== generation.current) return null
    // Keep the track catalog even when the request for subtitle text fails.
    if (options) setSubtitleOptions(options)
    const nextTranscript = await services.platform.getTranscript(nextVideo, languagePreference, sessionContext)
    if (requestGeneration !== generation.current) return null
    if (!nextTranscript || nextTranscript.cues.length === 0 || !nextTranscript.text.trim()) throw new Error(t('workspace.subtitles.errors.default'))
    if (!options?.length) {
      setSubtitleOptions((current) => current.length ? current : [{ value: nextTranscript.language, label: nextTranscript.language }])
    }
    if (languagePreference !== youtubeChineseAutoTranslation.value) originalSubtitle.current = nextTranscript
    return nextTranscript
  }

  async function translateCurrentSubtitle(track: (typeof aiSubtitleTracks)[number]) {
    const translate = services.ai.translateSubtitles
    if (!video || !translate || !services.platform.getTranscript || !confirmContentReset(t('workspace.confirm.aiSubtitleReplace'))) return
    const requestGeneration = generation.current
    const isCurrent = () => requestGeneration === generation.current
    setSubtitleTranslating(true)
    setSubtitleError('')
    try {
      const source = originalSubtitle.current ?? await fetchTranscript(video, 'platform-default', requestGeneration, playback.current?.sessionContext)
      if (!isCurrent() || !source) return
      const result = await translateTranscript(source, track.targetLanguage, (input) => translate.call(services.ai, input), isCurrent)
      if (!isCurrent() || !result) return
      await services.persistence?.saveWorkspace(video, result)
      if (!isCurrent()) return
      analysisGeneration.current += 1
      waitingForTranscript.current = null
      clearAnalysisContent()
      setTranscript(result)
      setSubtitleSelection(track.value)
    } catch (cause) {
      if (isCurrent()) setSubtitleError(originalSubtitle.current ? t('workspace.subtitles.aiTranslationFailed') : formatSubtitleError(cause, t))
    } finally {
      if (isCurrent()) setSubtitleTranslating(false)
    }
  }

  async function refreshSubtitle(languagePreference = subtitleSelection || 'platform-default') {
    if (!video || !services.platform.getTranscript || loading || subtitleRefreshing || subtitleTranslating || replacingMedia) return
    const aiTrack = aiSubtitleTracks.find((track) => track.value === languagePreference)
    if (aiTrack) return translateCurrentSubtitle(aiTrack)
    if (!confirmContentReset(t('workspace.confirm.subtitleRefresh'))) return
    const requestGeneration = generation.current
    analysisGeneration.current += 1
    const sessionContext = playback.current?.sessionContext
    setSubtitleRefreshing(true)
    setSubtitleError('')
    setTranscript(null)
    setSubtitleSelection(languagePreference)
    clearAnalysisContent()
    try {
      const nextTranscript = await fetchTranscript(video, languagePreference, requestGeneration, sessionContext)
      if (requestGeneration !== generation.current || !nextTranscript) return
      setTranscript(nextTranscript)
      if (services.persistence) await services.persistence.saveWorkspace(video, nextTranscript)
    } catch (cause) {
      if (requestGeneration !== generation.current) return
      setSubtitleError(formatSubtitleError(cause, t))
    } finally {
      if (requestGeneration === generation.current) setSubtitleRefreshing(false)
    }
  }

  async function loadVideoReference(nextVideo: VideoReference, providedSessionContext?: PlatformSession['sessionContext'], loadGeneration?: number, preferenceRequest?: Promise<SubtitlePreference>, skipResetConfirmation = false) {
    // URL metadata resolution continues the same selection and its explicit tab intent.
    if (loadGeneration === undefined) {
      if (!skipResetConfirmation && !confirmContentReset(t('workspace.confirm.loadVideo'))) return
      invalidateAnalysis()
    }
    beginMediaReplacement()
    const selectedPreference = preferenceRequest ?? loadSubtitlePreference(services.subtitlePreferences)
    let requestGeneration = loadGeneration ?? generation.current
    setLoading(true)
    setPlaybackState('loading')
    setError('')
    recoveryAttempt.current = 0
    const previousVideo = video
    try {
      const platform = supportedPlatforms.includes(nextVideo.platform as SupportedPlatform) ? nextVideo.platform as SupportedPlatform : null
      const session = platform && !providedSessionContext ? await readPlatformSession(services, platform) : null
      const sessionContext = providedSessionContext ?? session?.sessionContext
      if (requestGeneration !== generation.current) return
      // A superseding selection/clear/logout must not let a late load close a newer handle.
      const operation = mediaOperation.current.then(async () => {
        if (requestGeneration !== generation.current) return null
        const previousPlayback = playback.current
        const previousTime = previousPlayback ? await services.player.currentTime() : 0
        if (requestGeneration !== generation.current) return null
        // Metadata resolution leaves the old playback untouched. Once its media is
        // replaced, cleanup owns the old handle and must not run after the new load.
        playingRef.current = false
        setIsPlaying(false)
        if (ownsPlayer()) playerUnmount.current?.()
        playerUnmount.current = undefined
        playerOwners.set(services.player, playerOwner.current)
        try {
          const loadPlayer = async (): Promise<{ playerDuration: number; nextCurrentTime: number }> => {
            await services.player.load(nextVideo, sessionContext)
            const [playerDuration, nextCurrentTime] = await Promise.all([
              services.player.duration(),
              services.player.currentTime(),
            ])
            return { playerDuration, nextCurrentTime }
          }
          let loadedPlayer: { playerDuration: number; nextCurrentTime: number } | null = null
          let firstFailure: unknown = null
          try {
            loadedPlayer = await loadPlayer()
          } catch (cause) {
            firstFailure = cause
            if (requestGeneration !== generation.current) return null
            // A selection-time player failure gets one bounded retry before the
            // current workspace is restored and the public error is shown.
            if (recoveryAttempt.current < 1) {
              recoveryAttempt.current += 1
              try {
                loadedPlayer = await loadPlayer()
                firstFailure = null
              } catch (retryCause) {
                firstFailure = retryCause
              }
            }
            if (firstFailure !== null) {
              if (previousPlayback) {
                try {
                  await services.player.load(previousPlayback.video, previousPlayback.sessionContext)
                  await services.player.seek(previousTime)
                  if (requestGeneration !== generation.current) return null
                  setCurrentTime(Math.max(0, previousTime))
                  setPlayerRevision((revision) => revision + 1)
                  return {
                    kind: 'player-load-failed' as const,
                    message: firstFailure instanceof Error ? firstFailure.message : t('workspace.errors.videoLoadFailed'),
                  }
                } catch (recoveryCause) {
                  const message = recoveryCause instanceof Error ? recoveryCause.message : t('workspace.errors.playerRestoreFailed')
                  return {
                    kind: 'player-load-failed' as const,
                    message: t('workspace.errors.restorePreviousVideoFailed', {
                      initial: firstFailure instanceof Error ? firstFailure.message : t('workspace.errors.videoLoadFailed'),
                      recovery: message,
                    }),
                  }
                }
              }
              return {
                kind: 'player-load-failed' as const,
                message: firstFailure instanceof Error ? firstFailure.message : t('workspace.errors.videoLoadFailed'),
              }
            }
          }
          return loadedPlayer!
        } finally {
          if (requestGeneration !== generation.current && ownsPlayer()) await services.player.close?.()
        }
      })
      mediaOperation.current = operation.then(() => undefined, () => undefined)
      const loadedPlayback = await operation
      if (loadedPlayback && typeof loadedPlayback === 'object' && 'kind' in loadedPlayback && loadedPlayback.kind === 'player-load-failed') {
        failedVideoLoad.current = { video: nextVideo, sessionContext: providedSessionContext }
        setPlaybackState('error')
        setError(loadedPlayback.message)
        return
      }
      if (requestGeneration !== generation.current) return
      if (!loadedPlayback || !('playerDuration' in loadedPlayback)) return
      const { playerDuration, nextCurrentTime } = loadedPlayback
      const hasReliableDuration = (Number.isFinite(playerDuration) && playerDuration > 0) || (Number.isFinite(nextVideo.duration) && (nextVideo.duration ?? 0) > 0)
      finishMediaReplacement(requestGeneration)
      // Requests about the still-visible old video may have started during load.
      // Commit starts a fresh generation without losing the user's pending tab intent.
      const pendingTabIntent = waitingForTranscript.current === requestGeneration
      requestGeneration = ++generation.current
      analysisGeneration.current += 1
      waitingForTranscript.current = pendingTabIntent ? requestGeneration : null
      analysisRequest.current = null
      setAnalysisPhase('idle')
      setConversationLoading(false)
      playback.current = { video: nextVideo, sessionContext }
      failedVideoLoad.current = null
      setSubtitleError('')
      resetLoadedVideoContent()
      const nextDuration = hasReliableDuration ? playerDuration || nextVideo.duration || 0 : 0
      setPlayerRevision((revision) => revision + 1)
      setVideo(nextVideo)
      onVideoLoaded(nextVideo)
      setBrowseAddress(nextVideo.url)
      setMainView('player')
      setDuration(Math.max(0, nextDuration))
      durationReliableRef.current = hasReliableDuration
      setDurationReliable(hasReliableDuration)
      setCurrentTime(hasReliableDuration ? Math.max(0, nextCurrentTime) : 0)
      recoveryAttempt.current = 0
      setPlaybackState(hasReliableDuration ? 'ready' : 'limited')

      let nextTranscript: TranscriptText | null
      try {
        const preference = await selectedPreference
        if (requestGeneration !== generation.current) return
        setSubtitleSelection(preference)
        nextTranscript = await fetchTranscript(nextVideo, preference, requestGeneration, sessionContext)
      } catch (cause) {
        if (requestGeneration !== generation.current) return
        setSubtitleError(formatSubtitleError(cause, t))
        return
      }

      if (requestGeneration !== generation.current || !nextTranscript) return
      setTranscript(nextTranscript)
      setLoading(false)
      if (waitingForTranscript.current === requestGeneration) {
        waitingForTranscript.current = null
        void analyzeVideo(false, nextVideo, nextTranscript)
      }
      if (services.persistence) await services.persistence.saveWorkspace(nextVideo, nextTranscript)
    } catch (cause) {
      if (requestGeneration !== generation.current) return
      failedVideoLoad.current = { video: nextVideo, sessionContext: providedSessionContext }
      const message = cause instanceof Error && cause.message ? cause.message : t('workspace.errors.invalidVideoUrl')
      setPlaybackState('error')
      setError(message)
    } finally {
      if (requestGeneration === generation.current) {
        waitingForTranscript.current = null
        finishMediaReplacement(requestGeneration)
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    if (!browseRequest) return
    const nextUrl = browseRequest.url ?? (browseRequest.platform ? platformHomepage(browseRequest.platform) : '')
    if (nextUrl) {
      setBrowseAddress(nextUrl)
      setCommittedBrowseAddress(nextUrl)
      setBrowseDocumentAddress('')
      setMainView('browse')
    }
    onConsumeBrowseRequest()
  }, [browseRequest, onConsumeBrowseRequest, setMainView])

  useEffect(() => {
    if (mainView === 'browse' && browseDocumentAddress) setBrowseAddress(browseDocumentAddress)
  }, [mainView, browseDocumentAddress])

  useEffect(() => {
    if (initialVideo || !services.persistence?.loadWorkspace) return
    let active = true
    const snapshotGeneration = generation.current
    void services.persistence.loadWorkspace().then(async (snapshot) => {
      if (!active || !snapshot || snapshotGeneration !== generation.current) return
      setVideo(snapshot.video)
      setBrowseAddress(snapshot.video.url)
      setMainView('player')
      setTranscript(snapshot.transcript)
      const aiTrack = aiSubtitleTracks.find((track) => track.language === snapshot.transcript.language)
      if (aiTrack) {
        setSubtitleSelection(aiTrack.value)
      } else if (snapshot.video.platform === 'YouTube' && snapshot.transcript.language === youtubeChineseAutoTranslation.label) {
        setSubtitleSelection(youtubeChineseAutoTranslation.value)
      } else {
        originalSubtitle.current = snapshot.transcript
      }
      setAnalysisResult(snapshot.analysisResult ?? null)
      setConversation(snapshot.conversation ?? [])
      setAnalysisPhase(snapshot.analysisResult ? 'complete' : 'idle')
      beginMediaReplacement()
      setLoading(true)
      setPlaybackState('loading')
      setError('')
      let restoredSessionContext: PlatformSession['sessionContext'] | undefined
      try {
        const platform = supportedPlatforms.includes(snapshot.video.platform as SupportedPlatform) ? snapshot.video.platform as SupportedPlatform : null
        const session = platform ? await readPlatformSession(services, platform) : null
        restoredSessionContext = session?.sessionContext
        if (!active || snapshotGeneration !== generation.current) return
        const operation = mediaOperation.current.then(async () => {
          if (!active || snapshotGeneration !== generation.current) return null
          playerOwners.set(services.player, playerOwner.current)
          let playerDuration: number
          try {
            await services.player.load(snapshot.video, restoredSessionContext)
            playerDuration = await services.player.duration()
          } catch (cause) {
            if (!active || snapshotGeneration !== generation.current) return null
            // Restoring the persisted workspace follows the same single retry
            // boundary as an explicit video selection.
            recoveryAttempt.current = 1
            try {
              await services.player.load(snapshot.video, restoredSessionContext)
              playerDuration = await services.player.duration()
            } catch (retryCause) {
              throw new Error(t('workspace.errors.recoveryFailed', {
                message: retryCause instanceof Error ? retryCause.message : cause instanceof Error ? cause.message : t('workspace.errors.playerLoadFailed'),
              }))
            }
          }
          if (!active || snapshotGeneration !== generation.current) {
            if (ownsPlayer()) await services.player.close?.()
            return null
          }
          return { playerDuration }
        })
        mediaOperation.current = operation.then(() => undefined, () => undefined)
        const restoredPlayback = await operation
        if (!restoredPlayback || !active || snapshotGeneration !== generation.current) return
        playback.current = { video: snapshot.video, sessionContext: restoredSessionContext }
        setPlayerRevision((revision) => revision + 1)
        const restoredDurationReliable = (Number.isFinite(restoredPlayback.playerDuration) && restoredPlayback.playerDuration > 0) || (Number.isFinite(snapshot.video.duration) && (snapshot.video.duration ?? 0) > 0)
        setDuration(Math.max(0, restoredDurationReliable ? restoredPlayback.playerDuration || snapshot.video.duration || 0 : 0))
        durationReliableRef.current = restoredDurationReliable
        setDurationReliable(restoredDurationReliable)
        // Playback position is runtime state, not part of the persisted workspace.
        setCurrentTime(0)
        recoveryAttempt.current = 0
        setPlaybackState(restoredDurationReliable ? 'ready' : 'limited')
        onVideoLoaded(snapshot.video)
        void readSubtitleOptions(snapshot.video, restoredSessionContext).then((options) => {
          if (!options?.length || !active || snapshotGeneration !== generation.current) return
          setSubtitleOptions((current) => current.length ? current : options)
        })
      } catch (cause) {
        if (active && snapshotGeneration === generation.current) {
          failedVideoLoad.current = { video: snapshot.video, sessionContext: restoredSessionContext }
          setPlaybackState('error')
          setError(cause instanceof Error && cause.message ? cause.message : t('workspace.errors.playerLoadFailed'))
        }
      } finally {
        if (active && snapshotGeneration === generation.current) {
          finishMediaReplacement(snapshotGeneration)
          setLoading(false)
        }
      }
    }).catch(() => undefined)
    return () => { active = false }
  }, [initialVideo, onVideoLoaded, services.persistence, services.player, setMainView, t])

  function returnToPlayback() {
    setError('')
    setMainView('player')
  }

  function openBrowseUrl(url: string) {
    const next = url.trim()
    if (!next) {
      setError(t('workspace.errors.browseAddressRequired'))
      return
    }
    setError('')
    const reuseHomepage = mainView === 'cards' && retainBrowseOnCards && keepYouTubeHomepage && next === committedBrowseAddress
    const reuseDocument = next === browseDocumentAddress && browseControlsRef.current !== null
    setBrowseAddress(reuseHomepage && browseDocumentAddress ? browseDocumentAddress : next)
    if (!reuseDocument && !reuseHomepage) {
      setBrowseDocumentAddress('')
      if (next === committedBrowseAddress) browseControlsRef.current?.navigate(next)
      else setCommittedBrowseAddress(next)
    }
    setMainView('browse')
  }

  function navigateBrowse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = browseAddress.trim()
    if (!next) {
      setError(t('workspace.errors.browseAddressRequired'))
      return
    }
    if (mainView === 'browse' && (next === browseDocumentAddress || next === committedBrowseAddress.trim())) return
    openBrowseUrl(next)
  }

  function reloadBrowsePage() {
    if (browseDocumentAddress) setBrowseAddress(browseDocumentAddress)
    browseControlsRef.current?.reload()
  }

  async function loadFromBrowseAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const url = mainView === 'browse' ? browseDocumentAddress : ''
    if (!url) {
      setError(t('workspace.errors.openBrowseFirst'))
      return
    }
    setBrowseAddress(url)
    if (!canLoadVideoFromBrowseAddress(url)) {
      setError(t('workspace.errors.browsePageNotVideo'))
      return
    }
    if (!confirmContentReset(t('workspace.confirm.loadVideo'))) return
    invalidateAnalysis()
    beginMediaReplacement()
    const preferenceRequest = loadSubtitlePreference(services.subtitlePreferences)
    const requestGeneration = generation.current
    setLoading(true)
    try {
      const sessionContext = await sessionContextForUrl(services, url)
      const nextVideo = await services.platform.openVideo(url, sessionContext)
      if (requestGeneration !== generation.current) return
      await loadVideoReference(nextVideo, sessionContext, requestGeneration, preferenceRequest, true)
    } catch (cause) {
      if (requestGeneration !== generation.current) return
      setError(cause instanceof Error && cause.message ? cause.message : t('workspace.errors.invalidBrowseAddress'))
    } finally {
      if (requestGeneration === generation.current) {
        waitingForTranscript.current = null
        finishMediaReplacement(requestGeneration)
        setLoading(false)
      }
    }
  }

  async function runPlayerAction(
    action: (isCurrent: () => boolean) => Promise<void>,
    options?: { allowConcurrentSeek?: boolean },
  ) {
    if (mediaReplacementGeneration.current !== null) return
    if (!options?.allowConcurrentSeek) {
      const tail = playerSeekTail.current
      if (tail) await tail.catch(() => undefined)
    }
    const token = ++playerAction.current
    const isCurrent = () => token === playerAction.current && mediaReplacementGeneration.current === null
    try {
      setError('')
      await action(isCurrent)
      if (!isCurrent()) return
      const seconds = await services.player.currentTime()
      if (isCurrent()) {
        const next = Math.max(0, seconds)
        currentTimeRef.current = next
        setCurrentTime(next)
      }
    } catch (cause) {
      // A retired action cannot write into another action/media's workspace.
      if (!isCurrent()) return
      const message = cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' && cause.message ? cause.message : t('workspace.errors.playerActionFailed')
      setPlaybackState('error')
      setError(message)
      if (playingRef.current) void recoverPlayback(true, message)
    }
  }

  /** New seek requests supersede in-flight work; the adapter cancels the old media operation. */
  async function runSeekAction(action: (isCurrent: () => boolean) => Promise<void>) {
    if (mediaReplacementGeneration.current !== null) return
    const run = async () => {
      await runPlayerAction(action, { allowConcurrentSeek: true })
      if (mediaReplacementGeneration.current !== null) return
      clearStuckSeekingState()
    }
    let tracked!: Promise<void>
    tracked = run().catch(() => undefined).finally(() => {
      if (playerSeekTail.current === tracked) playerSeekTail.current = null
      syncPlayerSeekBusy()
    })
    playerSeekTail.current = tracked
    syncPlayerSeekBusy()
    await tracked
  }

  function clampTime(seconds: number) {
    const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
    return duration > 0 ? Math.min(safe, duration) : safe
  }

  function queueSeek(seconds: number, playAfter = false) {
    if (mediaReplacementGeneration.current !== null) return
    const target = clampTime(seconds)
    pendingSeekTargetRef.current = target
    if (playAfter) pendingSeekPlayAfterRef.current = true
    currentTimeRef.current = target
    setCurrentTime(target)
    if (drainingSeekRef.current) {
      void drainSeekQueue()
      return
    }
    void drainSeekQueue()
  }

  async function drainSeekQueue() {
    if (drainingSeekRef.current && pendingSeekTargetRef.current === null) return
    drainingSeekRef.current = true
    const drainGeneration = ++seekDrainGeneration.current
    syncPlayerSeekBusy()
    const target = pendingSeekTargetRef.current
    const playAfter = pendingSeekPlayAfterRef.current
    const resume = playAfter || resumeAfterSkipRef.current
    pendingSeekTargetRef.current = null
    pendingSeekPlayAfterRef.current = false
    resumeAfterSkipRef.current = false
    try {
      if (target === null) return
      await runSeekAction(async (isCurrent) => {
        await withPlaybackTimeout('跳转', services.player.seek(target))
        if (!isCurrent()) return
        clearStuckSeekingState()
        if (playAfter) {
          await withPlaybackTimeout('恢复播放', services.player.play())
          if (!isCurrent()) return
          playingRef.current = true
          setIsPlaying(true)
          setPlaybackState('playing')
          clearStuckSeekingState()
          return
        }
        if (!resume) return
        playingRef.current = true
        setIsPlaying(true)
        setPlaybackState('playing')
        clearStuckSeekingState()
      })
    } finally {
      if (drainGeneration === seekDrainGeneration.current) {
        drainingSeekRef.current = false
        if (pendingSeekTargetRef.current === null) {
          seekGateRef.current = false
          resumeAfterSkipRef.current = false
        }
      }
      if (pendingSeekTargetRef.current !== null && drainGeneration === seekDrainGeneration.current) void drainSeekQueue()
      syncPlayerSeekBusy()
    }
  }

  function seekTo(seconds: number) {
    queueSeek(seconds)
  }

  function seekAndPlay(seconds: number) {
    queueSeek(seconds, true)
  }

  function skipPlayback(seconds: number) {
    if (mediaReplacementGeneration.current !== null || seekGateRef.current) return
    seekGateRef.current = true
    resumeAfterSkipRef.current = playingRef.current
    syncPlayerSeekBusy()
    queueSeek(currentTimeRef.current + seconds)
  }

  function togglePlayback() {
    if (mediaReplacementGeneration.current !== null || playerSeekBusy) return
    const nextPlaying = !playingRef.current
    playingRef.current = nextPlaying
    void runPlayerAction(async (isCurrent) => {
      try {
        await (nextPlaying ? services.player.play() : services.player.pause())
      } catch (cause) {
        if (isCurrent()) {
          playingRef.current = !nextPlaying
          setIsPlaying(!nextPlaying)
        }
        throw cause
      }
      if (isCurrent()) {
        setIsPlaying(nextPlaying)
        setPlaybackState(nextPlaying ? 'playing' : 'paused')
        clearStuckSeekingState()
      }
    })
  }

  function retryAnalysis() {
    setAnalysisError('')
    analysisRequest.current = null
    return analyzeVideo(false, video, transcript, true)
  }

  function analyzeVideo(regenerate = false, inputVideo = video, inputTranscript = transcript, retryAfterFailure = false) {
    if (analysisRequest.current) return analysisRequest.current
    if (!inputVideo || !inputTranscript) return
    const currentInput = inputVideo === video && inputTranscript === transcript
    if (!regenerate && !retryAfterFailure && currentInput && (analysisResult || analysisPhase === 'failed')) return
    if (regenerate && analysisResult && !confirmContentReset(t('workspace.confirm.regenerate'))) return
    if (regenerate) {
      analysisGeneration.current += 1
      clearAnalysisContent()
    }
    const requestGeneration = analysisGeneration.current
    setAnalysisError('')
    setAnalysisPhase('analyzing')
    const request = (async () => {
      try {
        const result = await services.ai.analyze({
          video: inputVideo,
          transcript: inputTranscript.text,
          locale: i18n.language === 'en' ? 'en' : 'zh-CN',
        })
        if (requestGeneration !== analysisGeneration.current) return
        setAnalysisResult(result)
        setAnalysisPhase('complete')
        if (services.persistence?.saveAnalysis) await services.persistence.saveAnalysis(inputVideo, inputTranscript, result)
      } catch (cause) {
        if (requestGeneration !== analysisGeneration.current) return
        setAnalysisError(t('workspace.analysis.failed', { message: analysisFailureMessage(cause, t) }))
        setAnalysisPhase('failed')
      } finally {
        if (requestGeneration === analysisGeneration.current) analysisRequest.current = null
      }
    })()
    analysisRequest.current = request
    return request
  }

  function activateTab(tab: AnalysisTab) {
    if (analysisTab === 'note' && tab !== 'note') setNoteEntryExpanded(false)
    setAnalysisTab(tab)
    // Visible A subtitles are not the pending replacement's transcript.
    waitingForTranscript.current = tab !== 'subtitle' && loading ? generation.current : null
    if (tab !== 'subtitle' && !loading) void analyzeVideo()
  }

  function isConversationInputLocked() {
    return conversationLoading || analysisPhase === 'analyzing'
  }

  function cancelTidyConversation() {
    if (!conversationLoading || conversationBusyMode !== 'tidy') return
    conversationGeneration.current += 1
    setConversationLoading(false)
    setConversationBusyMode(null)
    setPendingUserMessage('')
    setConversationError('')
  }

  async function runTidyNote() {
    if (conversationLoading) return
    if (!analysisResult) {
      setConversationError(t('workspace.conversation.errors.needAnalysisFirst'))
      return
    }
    if (!video) return
    const tidyNote = resolveTidyNote(services.ai)
    if (!tidyNote) {
      setConversationError(t('workspace.conversation.errors.tidyUnavailable'))
      return
    }
    const requestGeneration = conversationGeneration.current
    const currentNote = noteSections(analysisResult.note)
    setPendingUserMessage(tidyNoteSkillCommand)
    setQuestion('')
    setConversationError('')
    setConversationLoading(true)
    setConversationBusyMode('tidy')
    setLastQuestion('')
    conversationQuestionRef.current?.focus()
    try {
      const tidiedNote = await tidyNote({ video, note: currentNote })
      if (requestGeneration !== conversationGeneration.current) return
      const nextResult: AnalysisResult = { highlights: analysisResult.highlights, note: tidiedNote }
      setAnalysisResult(nextResult)
      if (services.persistence?.saveAnalysis && transcript) await services.persistence.saveAnalysis(video, transcript, nextResult)
      const uiLocale = i18n.language === 'en' ? 'en' : 'zh-CN'
      const reply = formatTidyNoteReply(video, tidiedNote, uiLocale)
      const nextConversation: readonly NoteConversationMessage[] = [
        ...conversation,
        { role: 'user', content: tidyNoteSkillCommand },
        { role: 'assistant', content: reply },
      ]
      setConversation(nextConversation)
      if (services.persistence?.saveConversation) await services.persistence.saveConversation(video, nextConversation)
      setPendingUserMessage('')
    } catch (cause) {
      if (requestGeneration !== conversationGeneration.current) return
      const message = resolveRendererErrorMessage(cause, t)
      setConversationError(t('workspace.conversation.errors.tidyFailed', { message }))
      setPendingUserMessage('')
    } finally {
      if (requestGeneration === conversationGeneration.current) {
        setConversationLoading(false)
        setConversationBusyMode(null)
      }
    }
  }

  async function askQuestion(questionToAsk: string, options?: { readonly retry?: boolean }) {
    const trimmedQuestion = questionToAsk.trim()
    if (!trimmedQuestion) {
      setConversationError(t('workspace.conversation.errors.emptyQuestion'))
      return
    }
    if (conversationLoading) return
    if (isTidyNoteSkillInput(trimmedQuestion)) {
      await runTidyNote()
      return
    }
    if (!video || !transcript) {
      setConversationError(t('workspace.conversation.errors.needSubtitledVideo'))
      return
    }
    if (!analysisResult) {
      setConversationError(t('workspace.conversation.errors.needGeneratedNote'))
      return
    }
    if (!services.ai.ask) {
      setConversationError(t('workspace.conversation.errors.askServiceMissing'))
      return
    }
    const requestGeneration = conversationGeneration.current
    const isRetry = options?.retry === true
    if (!isRetry) {
      setPendingUserMessage(trimmedQuestion)
      setQuestion('')
      conversationQuestionRef.current?.focus()
    }
    setConversationError('')
    setConversationLoading(true)
    setConversationBusyMode('ask')
    setLastQuestion(trimmedQuestion)
    try {
      const answer = await services.ai.ask({
        video,
        transcript: transcript.text,
        question: trimmedQuestion,
        history: conversation,
        note: noteSections(analysisResult.note),
      })
      if (requestGeneration !== conversationGeneration.current) return
      const nextConversation = [...conversation, { role: 'user' as const, content: trimmedQuestion }, { role: 'assistant' as const, content: answer }]
      setConversation(nextConversation)
      if (services.persistence?.saveConversation) await services.persistence.saveConversation(video, nextConversation)
      setPendingUserMessage('')
      setLastQuestion('')
    } catch (cause) {
      if (requestGeneration !== conversationGeneration.current) return
      const message = resolveRendererErrorMessage(cause, t)
      setConversationError(t('workspace.conversation.errors.askFailed', { message }))
    } finally {
      if (requestGeneration === conversationGeneration.current) {
        setConversationLoading(false)
        setConversationBusyMode(null)
      }
    }
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = question.trim()
    if (isConversationInputLocked() || !trimmed || trimmed === '/') return
    if (isTidyNoteSkillInput(question)) {
      void runTidyNote()
      return
    }
    void askQuestion(question)
  }

  function handleConversationQuestionKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return
    const nativeEvent = event.nativeEvent
    if ('isComposing' in nativeEvent && nativeEvent.isComposing) return
    if ('keyCode' in nativeEvent && nativeEvent.keyCode === 229) return
    event.preventDefault()
    const trimmed = question.trim()
    if (isConversationInputLocked() || !trimmed || trimmed === '/') return
    if (isTidyNoteSkillInput(question)) {
      void runTidyNote()
      return
    }
    void askQuestion(question)
  }

  function selectNoteSkill(command: string) {
    setQuestion(command)
    setConversationError('')
    conversationQuestionRef.current?.focus()
  }

  function toggleNoteEntryExpanded() {
    setNoteEntryExpanded((expanded) => !expanded)
  }

  function handleNoteEntrySummaryKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    toggleNoteEntryExpanded()
  }

  async function openCompleteNote() {
    if (!video || !completeNote) return
    if (!services.completeNoteWindow) {
      setAnalysisError(t('completeNote.bridgeMissing'))
      return
    }
    try {
      setAnalysisError('')
      const uiLocale = i18n.language === 'en' ? 'en' : 'zh-CN'
      const markdown = formatVideoNoteMarkdown(video, completeNote, uiLocale)
      await services.completeNoteWindow.open({
        video,
        note: completeNote,
        markdown,
        filename: noteExportFilename(video.title, uiLocale),
        locale: uiLocale,
      })
    } catch (cause) {
      setAnalysisError(t('completeNote.openFailed', { message: cause instanceof Error && cause.message ? cause.message : t('completeNote.openFailedDefault') }))
    }
  }

  function renderTranscript() {
    const selection = subtitleSelection || 'platform-default'
    const aiSubtitleOptions = services.ai.translateSubtitles ? aiSubtitleTracks : []
    const subtitleBusy = loading || replacingMedia || subtitleRefreshing || subtitleTranslating
    const translatedTrack = aiSubtitleTracks.find((track) => track.language === transcript?.language)
    const trackOptions = subtitleOptions.length ? subtitleOptions : [
      { value: 'zh-CN', label: t('settings.subtitlesPrefs.optionZh') },
      { value: 'en', label: t('settings.subtitlesPrefs.optionEn') },
    ]
    return <section className="workspace-subtitles" aria-label={t('workspace.subtitles.section')}>
      {video && <div className="workspace-subtitle-toolbar">
        <h4>{t('workspace.subtitles.section')}</h4>
        <select className="workspace-subtitle-select" aria-label={t('workspace.subtitles.languageSelect')} value={selection} disabled={subtitleBusy || !services.platform.getTranscript} onChange={(event) => { void refreshSubtitle(event.target.value) }}>
          <option value="platform-default">{t('settings.subtitlesPrefs.optionPlatformDefault')}</option>
          {selection !== 'platform-default' && !trackOptions.some((option) => option.value === selection) && !aiSubtitleOptions.some((option) => option.value === selection) && <option value={selection}>
            {selection === 'zh-CN' ? t('settings.subtitlesPrefs.optionZh') : selection === 'en' ? t('settings.subtitlesPrefs.optionEn') : selection}
          </option>}
          {trackOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          {aiSubtitleOptions.map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}
        </select>
        <Button className="workspace-subtitle-refresh" type="button" variant="secondary" size="sm" disabled={subtitleBusy || !services.platform.getTranscript} onClick={() => { void refreshSubtitle() }}>{t('workspace.subtitles.refresh')}</Button>
        {transcript && <p className="workspace-subtitle-language">{t('workspace.subtitles.language', { language: translatedTrack ? t(translatedTrack.labelKey) : transcript.language })}</p>}
      </div>}
      {subtitleTranslating && <p className="workspace-subtitle-status" role="status">{t('workspace.subtitles.aiTranslating')}</p>}
      {transcript ? <>
        {subtitleError && <p className="workspace-subtitle-status" role="alert">{subtitleError}</p>}
        <ol className="transcript-cues">
          {transcript.cues.map((cue) => <li key={`${cue.startTime}-${cue.endTime}-${cue.text}`}>
            <button type="button" className="transcript-cue" aria-current={currentTime >= cue.startTime && currentTime < cue.endTime ? 'true' : undefined} disabled={replacingMedia} onClick={() => { void seekTo(cue.startTime) }}>
              <span>{formatTime(cue.startTime)}</span>
              <span>{cue.text}</span>
            </button>
          </li>)}
        </ol>
      </> : !subtitleTranslating && <p className="workspace-subtitle-status" role={subtitleError ? 'alert' : undefined}>{loading || subtitleRefreshing ? t('workspace.subtitles.loading') : subtitleError || (video ? t('workspace.subtitles.noTranscript') : t('workspace.subtitles.waitingVideo'))}</p>}
    </section>
  }

  function renderNoteConversationDock() {
    const trimmedQuestion = question.trim()
    const skillMenuVisible = showNoteSkillMenu(question)
    const submitDisabled = isConversationInputLocked() || !trimmedQuestion || trimmedQuestion === '/'
    return <section className="note-conversation note-conversation-docked" aria-label={t('workspace.conversation.dock')}>
      <form className="note-composer" onSubmit={submitQuestion}>
        {skillMenuVisible ? <ul className="note-skill-menu" aria-label={t('workspace.conversation.skills')}>
          {builtInNoteSkills.map((skill) => <li key={skill.id} className="list-none">
            <button type="button" className="note-skill-option" onClick={() => selectNoteSkill(skill.command)}>{skill.label}</button>
          </li>)}
        </ul> : null}
        <Textarea
          id="conversation-question"
          ref={conversationQuestionRef}
          className="note-conversation-input"
          aria-label={t('workspace.conversation.questionLabel')}
          rows={1}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={handleConversationQuestionKeyDown}
          placeholder={t('workspace.conversation.placeholder')}
          disabled={isConversationInputLocked()}
        />
        <Button type="submit" variant="secondary" size="sm" className="note-composer-send" disabled={submitDisabled} aria-label={t('workspace.conversation.send')}>{t('workspace.conversation.send')}</Button>
      </form>
      {conversationError ? <div className="note-panel-error" role="alert">
        {conversationError}
        {lastQuestion && conversationBusyMode !== 'tidy' ? <Button type="button" variant="secondary" size="sm" className="note-action-chip" onClick={() => { void askQuestion(lastQuestion, { retry: true }) }}>{t('workspace.conversation.retryQuestion')}</Button> : null}
      </div> : null}
    </section>
  }

  function renderNoteEntry(note: VideoNote) {
    const summaryText = note.summary.trim()
    return <li className="note-entry list-none">
      <article aria-label={t('workspace.note.entry')} className="note-summary-card">
        <button type="button" className="note-entry-summary" aria-expanded={noteEntryExpanded} onClick={toggleNoteEntryExpanded} onKeyDown={handleNoteEntrySummaryKeyDown}>
          <span className="note-summary-kicker">{t('workspace.note.summaryKicker')}</span>
          <span className="note-summary-title">{video?.title ?? t('workspace.note.fallbackTitle')}</span>
          {summaryText ? <span className="note-summary-preview">{note.summary}</span> : null}
        </button>
        {noteEntryExpanded ? <div className="note-entry-body">
          <div>
            <h4>{t('workspace.note.overviewHeading')}</h4>
            <p>{note.overview.trim() ? note.overview : t('workspace.note.noOverview')}</p>
          </div>
          <div>
            <h4>{t('workspace.note.keyPointsHeading')}</h4>
            {note.keyPoints.length ? <ul>{note.keyPoints.map((point, index) => <li key={`${point.timestamp ?? 'point'}-${index}`}>{point.timestamp !== undefined && <button type="button" className="note-timestamp" disabled={replacingMedia} onClick={(event) => { event.stopPropagation(); void seekTo(point.timestamp!) }}>{formatTime(point.timestamp)}</button>} {point.text}</li>)}</ul> : <p>{t('workspace.note.noKeyPoints')}</p>}
          </div>
          <div>
            <h4>{t('workspace.note.actionItemsHeading')}</h4>
            {note.actionItems.length ? <ul>{note.actionItems.map((item) => <li key={item}>{item}</li>)}</ul> : <p>{t('workspace.note.noActionItems')}</p>}
          </div>
        </div> : null}
        <div className="note-entry-actions">
          <Button type="button" variant="secondary" size="sm" className="note-action-chip" onClick={() => { void openCompleteNote() }}>{t('workspace.note.viewComplete')}</Button>
          <Button type="button" variant="secondary" size="sm" className="note-action-chip" disabled={analysisPhase === 'analyzing'} onClick={() => { void analyzeVideo(true) }}>{t('workspace.analysis.regenerateNote')}</Button>
        </div>
      </article>
    </li>
  }

  function renderNoteBubble(role: NoteConversationMessage['role'], content: string, pending = false) {
    return <div className={cn('note-bubble', role === 'user' && 'note-bubble--user')}>
      <span className="note-bubble-role">{role === 'user' ? t('workspace.conversation.userRole') : 'AI'}</span>
      <p className="note-bubble-text" role={pending ? 'status' : undefined}>{content}</p>
    </div>
  }

  function renderAnalysis() {
    if (!transcript) return video
      ? <div className="grid flex-1 place-content-center justify-items-center p-6 text-center"><span className="mb-3.5 grid h-12 w-12 place-items-center rounded-md border border-accent/25 bg-accent/10 text-accent"><AssistantEmptyIcon /></span><h3 className="mb-1.5 text-[15px] font-semibold">{loading ? t('workspace.analysis.waitingSubtitles') : t('workspace.analysis.cannotAnalyze')}</h3><p className="m-0 max-w-80 text-xs leading-relaxed text-muted-foreground">{loading ? t('workspace.subtitles.loading') : subtitleError || t('workspace.subtitles.noTranscript')}</p><Button type="button" className="mt-3 w-full" disabled>{t('workspace.analysis.subtitlesRequired')}</Button></div>
      : <div className="grid flex-1 place-content-center justify-items-center p-6 text-center"><span className="mb-3.5 grid h-12 w-12 place-items-center rounded-md border border-accent/25 bg-accent/10 text-accent"><AssistantEmptyIcon /></span><h3 className="mb-1.5 text-[15px] font-semibold">{t('workspace.analysis.waitingVideoTitle')}</h3><p className="m-0 max-w-80 text-xs leading-relaxed text-muted-foreground">{t('workspace.analysis.waitingVideoHint')}</p></div>
    const note = analysisResult ? noteSections(analysisResult.note) : null
    if (analysisTab === 'highlights') {
      return <div className="grid h-full min-h-0 gap-3" inert={analysisPhase === 'analyzing' ? true : undefined}>
        {analysisError && <div className="flex items-center justify-between gap-2.5 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-xs text-destructive" role="alert">{analysisError}<Button type="button" variant="secondary" size="sm" onClick={() => { void retryAnalysis() }}>{t('workspace.analysis.retry')}</Button></div>}
        {analysisResult && note ? <section aria-label={t('workspace.analysis.highlightsSection')} className="rounded-md border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-2.5"><h3 className="mb-2.5 text-sm font-semibold">{t('workspace.analysis.highlightsTitle')}</h3><Button type="button" variant="secondary" size="sm" disabled={analysisPhase === 'analyzing'} onClick={() => { void analyzeVideo(true) }}>{t('workspace.analysis.refreshHighlights')}</Button></div>
          {analysisResult.highlights.length === 0 ? <p className="m-1.5 text-xs leading-relaxed text-muted-foreground">{t('workspace.analysis.noHighlightsGenerated')}</p> : <ol className="workspace-highlights">{[...analysisResult.highlights].sort((left, right) => left.startTime - right.startTime).slice(0, 10).map((highlight, index) => <li key={`${highlight.startTime}-${index}`}><button type="button" className="highlight-item" disabled={replacingMedia} onClick={() => { void seekAndPlay(highlight.startTime) }}><span className="highlight-time">{formatTime(clampTime(highlight.startTime))}</span><span><strong>{highlight.title}</strong><small>{highlight.description}</small></span></button></li>)}</ol>}
        </section> : null}
      </div>
    }
    return <div className="note-analysis-panel" inert={analysisPhase === 'analyzing' ? true : undefined}>
      <div className="note-subtitle-source">{t('workspace.analysis.transcriptInUse', { language: transcript.language })}</div>
      {!analysisResult && analysisPhase === 'failed' && analysisError ? <div className="note-panel-error" role="alert">{analysisError}<Button type="button" variant="secondary" size="sm" className="note-action-chip" onClick={() => { void retryAnalysis() }}>{t('workspace.analysis.retry')}</Button></div> : null}
      {analysisResult && analysisError ? <div className="note-panel-error" role="alert">{analysisError}</div> : null}
      <ol ref={conversationThreadRef} className="note-thread conversation-messages" aria-label={t('workspace.analysis.noteThread')}>
        {analysisResult && note ? renderNoteEntry(note) : null}
        {conversation.map((message, index) => <li key={`${message.role}-${index}`} className={cn('note-message-row', message.role === 'user' && 'note-message-row--user')} ref={index === conversation.length - 1 && !pendingUserMessage && !conversationLoading ? scrollConversationEndRef : undefined}>
          {renderNoteBubble(message.role, message.content)}
        </li>)}
        {pendingUserMessage ? <li className="note-message-row note-message-row--user" ref={conversationLoading ? scrollConversationEndRef : undefined}>{renderNoteBubble('user', pendingUserMessage)}</li> : null}
        {conversationLoading && conversationBusyMode === 'tidy' ? <li className="note-message-row" ref={scrollConversationEndRef}>
          {renderNoteBubble('assistant', t('workspace.conversation.tidying'), true)}
          <Button type="button" variant="secondary" size="sm" className="note-action-chip" onClick={cancelTidyConversation} aria-label={t('workspace.conversation.cancelTidy')}>{t('workspace.conversation.cancel')}</Button>
        </li> : null}
        {conversationLoading && conversationBusyMode !== 'tidy' ? <li className="note-message-row" ref={scrollConversationEndRef}>{renderNoteBubble('assistant', t('workspace.conversation.answering'), true)}</li> : null}
        {!conversationLoading && conversation.length > 0 && !pendingUserMessage ? <li ref={scrollConversationEndRef} className="list-none" aria-hidden="true" /> : null}
      </ol>
      {renderNoteConversationDock()}
    </div>
  }

  const completeNote = analysisResult ? noteSections(analysisResult.note) : null
  const timelineHighlights = analysisResult
    ? [...analysisResult.highlights].sort((left, right) => left.startTime - right.startTime).slice(0, 10)
    : []
  const [hoveredHighlight, setHoveredHighlight] = useState<string | null>(null)
  const [progressScrub, setProgressScrub] = useState<number | null>(null)
  const [volumeSliderVisible, setVolumeSliderVisible] = useState(false)
  const progressScrubbing = useRef(false)
  const progressSliderValue = progressScrub ?? currentTime

  function beginProgressScrub() {
    if (playerSeekBusy) return
    progressScrubbing.current = true
  }

  function commitProgressScrub(nextTime?: number) {
    if (!progressScrubbing.current) return
    progressScrubbing.current = false
    const target = clampTime(nextTime ?? progressScrub ?? currentTime)
    setProgressScrub(null)
    if (playerSeekBusy) return
    seekGateRef.current = true
    resumeAfterSkipRef.current = playingRef.current
    syncPlayerSeekBusy()
    seekTo(target)
  }

  function handleProgressInput(nextValue: number) {
    const clamped = clampTime(nextValue)
    if (progressScrubbing.current) {
      setProgressScrub(clamped)
      return
    }
    if (playerSeekBusy) return
    seekTo(clamped)
  }

  useEffect(() => {
    if (!volumeSliderVisible) return
    function handleKeyDown(event: Event) {
      if (event instanceof globalThis.KeyboardEvent && event.key === 'Escape') setVolumeSliderVisible(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [volumeSliderVisible])

  function isPlayerControlTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && target.closest('button, input, textarea, select, video, iframe, webview, [contenteditable="true"]') !== null
  }

  function handlePlayerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isPlayerControlTarget(event.target)) return
    if (playerSeekBusy) return
    const isSpace = event.key === ' ' || event.code === 'Space'
    if (isSpace || event.key === 'Enter') {
      event.preventDefault()
      togglePlayback()
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    void seekTo(currentTime + (event.key === 'ArrowLeft' ? -5 : 5))
  }

  function supportsVolume() { return services.player.capabilities?.volume === true && typeof services.player.setVolume === 'function' }
  function supportsMuted() { return services.player.capabilities?.muted === true && typeof services.player.setMuted === 'function' }
  function supportsVolumeControl() { return supportsVolume() || supportsMuted() }

  function showVolumeSlider() {
    if (!supportsVolume()) return
    setVolumeSliderVisible(true)
  }

  function hideVolumeSlider() {
    setVolumeSliderVisible(false)
  }

  function volumeControlLabel() {
    if (supportsMuted()) return muted ? t('workspace.player.unmute') : t('workspace.player.mute')
    return t('workspace.player.volume')
  }
  function supportsPlaybackRate() { return services.player.capabilities?.playbackRate === true && typeof services.player.setPlaybackRate === 'function' }
  function supportsFullscreen() { return services.player.capabilities?.fullscreen === true && typeof services.player.enterFullscreen === 'function' && typeof services.player.exitFullscreen === 'function' }

  function changeVolume(nextVolume: number) {
    if (!supportsVolume()) return
    void runPlayerAction(async () => {
      await services.player.setVolume!(nextVolume)
      setVolume(nextVolume)
      if (nextVolume > 0 && muted && supportsMuted()) {
        await services.player.setMuted!(false)
        setMuted(false)
      }
    })
  }

  function toggleMuted() {
    if (!supportsMuted()) return
    const nextMuted = !muted
    void runPlayerAction(async () => {
      await services.player.setMuted!(nextMuted)
      setMuted(nextMuted)
    })
  }

  function changePlaybackRate(nextRate: number) {
    if (!supportsPlaybackRate()) return
    void runPlayerAction(async () => {
      await services.player.setPlaybackRate!(nextRate)
      setPlaybackRate(nextRate)
    })
  }

  function cyclePlaybackRate() {
    if (!supportsPlaybackRate()) return
    const index = PLAYBACK_RATE_STEPS.findIndex((rate) => rate === playbackRate)
    const nextIndex = index >= 0 ? (index + 1) % PLAYBACK_RATE_STEPS.length : PLAYBACK_RATE_STEPS.indexOf(1)
    changePlaybackRate(PLAYBACK_RATE_STEPS[nextIndex >= 0 ? nextIndex : 0])
  }

  function formatPlaybackRateCaption(rate: number) {
    return `${Number.isInteger(rate) ? rate : rate.toString()}x`
  }

  async function toggleFullscreen() {
    if (!supportsFullscreen()) {
      // Legacy boundaries may expose a real browser surface without declaring
      // optional capabilities; preserve that compatibility without claiming it
      // for an explicitly limited adapter.
      if (services.player.capabilities?.fullscreen === false) return
      const surface = playerMountRef.current
      if (!surface) return
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await surface.requestFullscreen()
      } catch {
        // Fullscreen is optional; a rejected request must not affect playback.
      }
      return
    }
    try {
      if (document.fullscreenElement) await services.player.exitFullscreen!()
      else await services.player.enterFullscreen!()
    } catch {
      // Fullscreen is optional; a rejected request must not affect playback.
    }
  }

  const miniPlayback = mainView !== 'player'
  const muteSourceVideo = useMemo(() => !!video && browseAddressShowsVideo(browseDocumentAddress, video), [browseDocumentAddress, video])
  const miniDrag = usePlaybackMiniDrag(miniPlayback && !!video)

  return (
    <section className={cn('workspace-shell h-full min-h-0', miniPlayback ? 'workspace-shell--workbench' : sidePanelOpen && 'workspace-shell--side-open')} aria-label={t('workspace.region')}>
      <div className="workspace-main" role="region" aria-label={t('workspace.videoRegion')}>
        <header className="workspace-toolbar">
          <div className="workspace-tool-group" role="group" aria-label={t('workspace.browse.addressLabel')}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="workspace-tool-icon shrink-0"
                  aria-label={t('workspace.browse.cardsHome')}
                  onClick={() => {
                    setError('')
                    if (mainView !== 'cards') {
                      const retain = mainView === 'player' || keepYouTubeHomepage
                      setRetainBrowseOnCards(retain)
                      if (!retain) {
                        setCommittedBrowseAddress('')
                        setBrowseDocumentAddress('')
                      }
                    }
                    setMainView('cards')
                  }}
                >
                  <BrowseHomeIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="workspace-tool-icon shrink-0"
                  aria-label={t('workspace.browse.back')}
                  disabled={
                    mainView === 'browse'
                      ? !browseHistory.canGoBack
                      : mainView === 'cards'
                        ? !video
                        : replacingMedia || !browseDocumentAddress
                  }
                  onClick={() => {
                    if (mainView === 'player' && browseDocumentAddress) {
                      setError('')
                      setBrowseAddress(browseDocumentAddress)
                      setMainView('browse')
                      return
                    }
                    if (mainView === 'cards' && video) {
                      returnToPlayback()
                      return
                    }
                    browseControlsRef.current?.goBack()
                  }}
                >
                  <BrowseBackIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="workspace-tool-icon shrink-0"
                  aria-label={t('workspace.browse.forward')}
                  disabled={mainView !== 'browse' || !browseHistory.canGoForward}
                  onClick={() => browseControlsRef.current?.goForward()}
                >
                  <BrowseForwardIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="workspace-tool-icon shrink-0"
                  aria-label={t('workspace.browse.reload')}
                  disabled={mainView !== 'browse'}
                  onClick={reloadBrowsePage}
                >
                  <BrowseReloadIcon />
                </Button>
              </div>
              <form className="workspace-url-field m-0" onSubmit={navigateBrowse}>
                <Input
                  id="browse-address"
                  className="h-full min-h-0 border-0 bg-transparent shadow-none focus-visible:ring-0"
                  type="url"
                  aria-label={t('workspace.browse.addressLabel')}
                  placeholder={t('workspace.browse.addressPlaceholder')}
                  value={browseAddress}
                  onChange={(event) => setBrowseAddress(event.target.value)}
                />
              </form>
              <form className="workspace-load-form m-0 shrink-0" onSubmit={(event) => { void loadFromBrowseAddress(event) }}>
                <Button
                  type="submit"
                  className="workspace-btn-load"
                  disabled={mainView !== 'browse' || !canLoadVideoFromBrowseAddress(browseDocumentAddress)}
                  aria-busy={loading}
                >
                  {loading ? t('workspace.browse.loading') : t('workspace.browse.loadVideo')}
                </Button>
              </form>
        </header>
          {error && <p className="px-6 text-xs text-destructive" role="alert">{error}{playbackState === 'error' && mainView === 'player' && (playback.current || failedVideoLoad.current) && <Button type="button" variant="secondary" size="sm" className="ml-2" onClick={() => {
            const failedLoad = failedVideoLoad.current
            if (failedLoad) {
              failedVideoLoad.current = null
              void loadVideoReference(failedLoad.video, failedLoad.sessionContext)
              return
            }
            recoveryAttempt.current = 0
            void recoverPlayback(false)
          }}>{t('workspace.browse.retryPlayback')}</Button>}</p>}
          {video && mainView === 'player' && (
            <div className="workspace-title-bar">
              <h3 className="od-truncate">{video.title}</h3>
              <div className="workspace-title-details">
                <p className="workspace-title-meta">{t('workspace.videoMeta.source', { value: video.platform })}</p>
                <p className="workspace-title-meta">{t('workspace.videoMeta.author', { value: video.author ?? t('workspace.videoMeta.unknownAuthor') })}</p>
                <p className="workspace-title-meta">
                  {t('workspace.videoMeta.duration', {
                    value: durationReliable ? formatTime(duration) : t('workspace.videoMeta.unavailableDuration'),
                  })}
                </p>
              </div>
            </div>
          )}
          <div className="workspace-stage min-h-0 flex-1">
          {mainView === 'cards' && (
            <div className="workspace-home-stage" aria-label={t('workspace.startBrowse')}>
              <div className="workspace-home-center">
                <h2 className="sr-only">{t('workspace.browse.title')}</h2>
                <h1 className="workspace-home-brand"><span>Easy Note</span>{t('workspace.browse.homeTitle')}</h1>
                <div className="workspace-shortcuts" role="list">
                {supportedPlatforms.map((platform) => (
                  <button
                    key={platform}
                    type="button"
                    className="workspace-shortcut"
                    aria-label={t('workspace.browse.openPlatformHome', { platform })}
                    title={t('workspace.browse.openPlatformHome', { platform })}
                    onClick={() => { openBrowseUrl(platformHomepage(platform)) }}
                  >
                    <span className={cn('workspace-shortcut-icon', platform === 'Bilibili' ? 'platform-bilibili' : 'platform-youtube')} aria-hidden>
                      {platform === 'Bilibili' ? <BilibiliShortcutIcon /> : <YouTubeShortcutIcon />}
                    </span>
                    <span className="workspace-shortcut-name">{platform}</span>
                  </button>
                ))}
                </div>
                <p className="workspace-home-hint">{t('workspace.browse.hint')}</p>
              </div>
            </div>
          )}
          {/* Keep the source page and its native history while playback is visible. */}
          {committedBrowseAddress && (mainView !== 'cards' || retainBrowseOnCards) && (
            <WorkspaceWebBrowse
              url={committedBrowseAddress}
              hidden={mainView !== 'browse'}
              muteAudio={muteSourceVideo}
              onNavigate={(nextUrl) => {
                setBrowseDocumentAddress(nextUrl)
                if (mainView === 'browse') setBrowseAddress(nextUrl)
              }}
              onHistoryChange={setBrowseHistory}
              controlsRef={browseControlsRef}
            />
          )}
          {video ? (
            <section ref={miniDrag.ref} className={cn('grid min-h-0 h-full flex-1 grid-rows-[minmax(0,1fr)] gap-0 p-0', miniPlayback && 'workspace-mini-player')} aria-label={t(miniPlayback ? 'workspace.player.mini' : 'workspace.currentVideo')}>
              <div
                className="controlled-player"
                aria-label={t('workspace.player.controlled')}
                aria-busy={playerSeekBusy}
                onKeyDown={handlePlayerKeyDown}
              >
                <div className="player-stage">
                  <div
                    ref={playerMountRef}
                    className="player-video-surface"
                    aria-label={t('workspace.player.surface')}
                    aria-pressed={miniPlayback ? undefined : isPlaying}
                    role={miniPlayback ? undefined : 'button'}
                    tabIndex={miniPlayback || playerSeekBusy ? -1 : 0}
                    onClick={() => { if (!miniPlayback && !playerSeekBusy) togglePlayback() }}
                    onDoubleClick={() => { if (!miniPlayback) void toggleFullscreen() }}
                  />
                  {!miniPlayback && !isPlaying && !isFullscreen && !replacingMedia && !playerSeekBusy && (playbackState === 'ready' || playbackState === 'paused' || playbackState === 'ended') && (
                    <span className="player-stage-play" aria-hidden="true"><PlayerPlayIcon /></span>
                  )}
                </div>
                {playerSeekBusy && (
                  <div
                    className="player-seek-overlay player-seek-overlay--workspace"
                    role="status"
                    aria-live="polite"
                    onPointerDown={(event) => { event.preventDefault(); event.stopPropagation() }}
                    onClick={(event) => { event.preventDefault(); event.stopPropagation() }}
                  >
                    <span className="player-seek-overlay-label">{t('workspace.player.seeking')}</span>
                  </div>
                )}
                {miniPlayback && <div className="workspace-mini-drag" aria-hidden="true" {...miniDrag.handle} />}
                {miniPlayback && (
                  <div className="workspace-mini-controls">
                    <button type="button" className="player-transport-btn" disabled={replacingMedia || playerSeekBusy} aria-label={t(isPlaying ? 'workspace.player.pause' : 'workspace.player.play')} onClick={togglePlayback}>
                      {isPlaying ? <PlayerPauseIcon /> : <PlayerPlayIcon />}
                    </button>
                    <button type="button" className="player-transport-btn" aria-label={t('workspace.player.expandMini')} onClick={returnToPlayback}>
                      <PlayerFullscreenEnterIcon />
                    </button>
                  </div>
                )}
                <div className="player-controls player-controls-primary" hidden={miniPlayback} aria-label={t('workspace.player.primaryControls')}>
                  <div className="player-time">
                    <span>{t('workspace.player.playbackState', { state: playbackStateLabels[playbackState] })}</span>
                    <strong>{t('workspace.player.currentTime', { time: formatTime(progressScrub ?? currentTime) })}</strong>
                    <span>{t('workspace.player.totalDuration', { value: durationReliable ? formatTime(duration) : t('workspace.videoMeta.unavailableDuration') })}</span>
                  </div>
                  <label className="progress-field">
                    {t('workspace.player.progressLabel')}
                    <div className="progress-timeline" aria-label={t('workspace.player.highlightTimeline')}>
                    <input
                      type="range"
                      min="0"
                      max={durationReliable ? duration : 0}
                      step="1"
                      value={Math.min(progressSliderValue, duration)}
                      aria-label={t('workspace.player.progressLabel')}
                      disabled={replacingMedia || playerSeekBusy || !durationReliable || playbackState === 'limited'}
                      onPointerDown={beginProgressScrub}
                      onPointerUp={() => commitProgressScrub()}
                      onPointerCancel={() => { progressScrubbing.current = false; setProgressScrub(null) }}
                      onChange={(event) => { handleProgressInput(Number(event.target.value)) }}
                      onKeyUp={(event) => {
                        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                          void seekTo(Number((event.target as HTMLInputElement).value))
                        }
                      }}
                    />
                    {durationReliable && timelineHighlights.map((highlight, index) => {
                      const markerTime = clampTime(highlight.startTime)
                      const markerKey = `${highlight.startTime}-${index}`
                      const markerLabel = `${t('workspace.player.highlightMarkerPrefix', { time: formatTime(markerTime), title: highlight.title })}${highlight.description ? ` · ${highlight.description}` : ''}`
                      return <button
                        key={markerKey}
                        type="button"
                        className="timeline-marker"
                        style={{ left: `${(markerTime / duration) * 100}%` }}
                        aria-label={markerLabel}
                        title={markerLabel}
                        disabled={replacingMedia}
                        onClick={() => { void seekTo(markerTime) }}
                        onMouseEnter={() => setHoveredHighlight(markerKey)}
                        onMouseLeave={() => setHoveredHighlight(null)}
                        onFocus={() => setHoveredHighlight(markerKey)}
                        onBlur={() => setHoveredHighlight(null)}
                      >
                        {hoveredHighlight === markerKey && <span className="timeline-marker-tooltip visible" role="tooltip">
                          <span>{formatTime(markerTime)}</span>
                          <strong>{highlight.title}</strong>
                          {highlight.description && <small>{highlight.description}</small>}
                        </span>}
                      </button>
                    })}
                    </div>
                  </label>
                  <div
                    className="player-transport"
                    role="group"
                    aria-label={t('workspace.player.transport')}
                    aria-busy={playerSeekBusy}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    <div className="player-transport-bar">
                      {supportsVolumeControl() ? (
                        <div
                          className="player-transport-volume"
                          data-slider-visible={supportsVolume() && volumeSliderVisible ? 'true' : 'false'}
                          onMouseEnter={showVolumeSlider}
                          onMouseLeave={(event) => {
                            const next = event.relatedTarget as Node | null
                            if (next && event.currentTarget.contains(next)) return
                            hideVolumeSlider()
                          }}
                          onFocusCapture={showVolumeSlider}
                          onBlurCapture={(event) => {
                            if (event.currentTarget.contains(event.relatedTarget as Node)) return
                            hideVolumeSlider()
                          }}
                        >
                          <button
                            type="button"
                            className="player-transport-btn"
                            title={volumeControlLabel()}
                            disabled={replacingMedia}
                            aria-label={volumeControlLabel()}
                            aria-expanded={supportsVolume() && volumeSliderVisible}
                            aria-pressed={supportsMuted() ? muted : undefined}
                            onClick={(event) => {
                              event.stopPropagation()
                              if (supportsMuted()) toggleMuted()
                            }}
                          >
                            {muted ? <PlayerMutedIcon /> : <PlayerVolumeIcon />}
                          </button>
                          {supportsVolume() && volumeSliderVisible ? (
                            <div className="player-volume-popover" role="group" aria-label={t('workspace.player.volumeAdjust')} onClick={(event) => event.stopPropagation()}>
                              <input
                                type="range"
                                className="player-volume-popover-slider"
                                min="0"
                                max="1"
                                step="0.05"
                                value={volume}
                                aria-label={t('workspace.player.volumeSlider')}
                                onChange={(event) => changeVolume(Number(event.target.value))}
                              />
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      <button type="button" className="player-transport-btn" title={t('workspace.player.skipBack1m')} disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label={t('workspace.player.skipBack1m')} onClick={() => { skipPlayback(-60) }}>
                        <PlayerSkipBackIcon steps={2} />
                        <span className="player-transport-caption">1m</span>
                      </button>
                      <button type="button" className="player-transport-btn" title={t('workspace.player.skipBack10s')} disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label={t('workspace.player.skipBack10s')} onClick={() => { skipPlayback(-10) }}>
                        <PlayerSkipBackIcon />
                        <span className="player-transport-caption">10s</span>
                      </button>
                      <button
                        type="button"
                        className="player-transport-btn player-transport-toggle"
                        title={isPlaying ? t('workspace.player.pause') : t('workspace.player.play')}
                        disabled={replacingMedia || playerSeekBusy}
                        aria-label={isPlaying ? t('workspace.player.pause') : t('workspace.player.play')}
                        aria-pressed={isPlaying}
                        onClick={(event) => { event.stopPropagation(); togglePlayback() }}
                      >
                        {isPlaying ? <PlayerPauseIcon /> : <PlayerPlayIcon />}
                      </button>
                      <button type="button" className="player-transport-btn" title={t('workspace.player.skipForward10s')} disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label={t('workspace.player.skipForward10s')} onClick={() => { skipPlayback(10) }}>
                        <PlayerSkipForwardIcon />
                        <span className="player-transport-caption">10s</span>
                      </button>
                      <button type="button" className="player-transport-btn" title={t('workspace.player.skipForward1m')} disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label={t('workspace.player.skipForward1m')} onClick={() => { skipPlayback(60) }}>
                        <PlayerSkipForwardIcon steps={2} />
                        <span className="player-transport-caption">1m</span>
                      </button>
                      {supportsPlaybackRate() ? (
                        <button
                          type="button"
                          className="player-transport-btn"
                          title={t('workspace.player.playbackRate')}
                          disabled={replacingMedia}
                          aria-label={t('workspace.player.playbackRate')}
                          onClick={(event) => {
                            event.stopPropagation()
                            cyclePlaybackRate()
                          }}
                        >
                          <PlayerPlaybackRateIcon />
                          <span className="player-transport-caption">{formatPlaybackRateCaption(playbackRate)}</span>
                        </button>
                      ) : null}
                      {supportsFullscreen() ? (
                        <button
                          type="button"
                          className="player-transport-btn"
                          title={isFullscreen ? t('workspace.player.exitFullscreen') : t('workspace.player.enterFullscreen')}
                          disabled={replacingMedia}
                          aria-label={isFullscreen ? t('workspace.player.exitFullscreen') : t('workspace.player.enterFullscreen')}
                          onClick={(event) => {
                            event.stopPropagation()
                            void toggleFullscreen()
                          }}
                        >
                          {isFullscreen ? <PlayerFullscreenExitIcon /> : <PlayerFullscreenEnterIcon />}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {!durationReliable && <span className="player-limited">{t('workspace.player.durationLimited')}</span>}
                </div>
              </div>
            </section>
          ) : null}
          </div>
      </div>

        {/* Keep the content mounted so route changes preserve the active tab and its scroll position. */}
        <section className="workspace-side" aria-label={t('workspace.videoContentRegion')} hidden={miniPlayback}>
          {!miniPlayback && <VideoContentResizeHandle label={t('workspace.resizeVideoContent')} onResize={onResizeVideoContent} />}
          <div className="workspace-side-tabs" role="tablist" aria-label={t('workspace.videoContentTabs')}>
            {analysisTabs.map((tab, index) => <button key={tab.id} id={`tab-${tab.id}`} type="button" role="tab" aria-controls={`panel-${tab.id}`} aria-selected={analysisTab === tab.id} tabIndex={analysisTab === tab.id ? 0 : -1} className="workspace-side-tab" onClick={() => activateTab(tab.id)} onKeyDown={(event) => {
              const next = event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null
              if (next === null) return
              event.preventDefault()
              document.getElementById(`tab-${analysisTabs[next].id}`)?.focus()
            }}>{tab.label}</button>)}
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            {analysisTabs.map((tab) => <div key={tab.id} id={`panel-${tab.id}`} role="tabpanel" aria-labelledby={`tab-${tab.id}`} aria-busy={tab.id !== 'subtitle' && analysisPhase === 'analyzing'} tabIndex={0} hidden={analysisTab !== tab.id} className={cn('tab-viewport min-h-0 flex-1 overflow-x-hidden overscroll-y-contain [scrollbar-gutter:stable]', tab.id === 'note' ? 'note-tab-viewport flex flex-col overflow-hidden' : 'overflow-y-auto', tab.id === 'highlights' && 'p-3')}>
              {analysisTab === tab.id && (tab.id === 'subtitle' ? renderTranscript() : renderAnalysis())}
            </div>)}
            {analysisTab !== 'subtitle' && analysisPhase === 'analyzing' && <div className="absolute inset-0 z-[1] grid place-items-center bg-[rgb(0_0_0/88%)] text-xs text-muted-foreground" role="status">{t('workspace.analysis.analyzing')}</div>}
          </div>
        </section>
      {!miniPlayback && (
        <button
          type="button"
          className="workspace-side-toggle"
          aria-expanded={sidePanelOpen}
          onClick={() => setSidePanelOpen((open) => !open)}
        >
          {t('workspace.videoContentTabs')}
        </button>
      )}
    </section>
  )
}

async function sessionContextForUrl(services: ApplicationServices, url: string): Promise<PlatformSession['sessionContext']> {
  const platform = isBilibiliVideoUrl(url) ? 'Bilibili' : isYouTubeVideoUrl(url) ? 'YouTube' : null
  if (!platform) return undefined
  const session = await readPlatformSession(services, platform)
  if (session?.sessionContext) return session.sessionContext
  if (platform !== 'Bilibili') return undefined
  return { platform, partition: partitionForBrowseUrl(url, appPartition) }
}

function sessionStoreFor(services: ApplicationServices) {
  if (services.platformSessionStore) return services.platformSessionStore
  if (window.easyNote?.platformSession) return new ElectronPlatformSessionStore(window.easyNote.platformSession)
  return new LocalStoragePlatformSessionStore()
}

async function readPlatformSession(services: ApplicationServices, platform: SupportedPlatform): Promise<PlatformSession | null> {
  const browser = platformBrowserFor(services)
  const browserSession = browser ? await browser.getSession(platform) : null
  return browserSession ?? await sessionStoreFor(services).get(platform)
}

function platformStatus(session: PlatformSession | null): PlatformStatus {
  if (!session) return 'unbound'
  if (session.expired || (session.expiresAt !== undefined && session.expiresAt <= Date.now())) return 'expired'
  return 'bound'
}

function PlatformManagementPage({ services, onOpenPlatformBrowse, active }: {
  readonly services: ApplicationServices
  readonly onOpenPlatformBrowse: (platform: SupportedPlatform) => void
  readonly active?: boolean
}) {
  const { t } = useTranslation()
  const [statuses, setStatuses] = useState<Record<SupportedPlatform, PlatformStatus>>({ Bilibili: 'unbound', YouTube: 'unbound' })
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  function statusLabel(status: PlatformStatus) {
    return status === 'bound'
      ? t('settings.platform.statusBound')
      : status === 'expired'
        ? t('settings.platform.statusExpired')
        : t('settings.platform.statusUnbound')
  }

  async function refreshStatuses() {
    const next = await Promise.all(supportedPlatforms.map(async (platform) => [platform, platformStatus(await readPlatformSession(services, platform))] as const))
    setStatuses(Object.fromEntries(next) as Record<SupportedPlatform, PlatformStatus>)
  }

  useEffect(() => {
    if (active === false) return
    void refreshStatuses()
  }, [services.platformBrowser, services.platformSessionStore, active])

  async function confirmBinding(platform: SupportedPlatform) {
    const browser = platformBrowserFor(services)
    if (!browser) return setError(t('settings.platform.browserAdapterMissing'))
    try {
      setError('')
      setFeedback('')
      const session = await browser.login(platform)
      await sessionStoreFor(services).save(session)
      await refreshStatuses()
      setFeedback(t('settings.platform.bindingConfirmed', { platform }))
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('settings.platform.bindingConfirmFailed')) }
  }

  async function unbind(platform: SupportedPlatform) {
    const browser = platformBrowserFor(services)
    try {
      setError('')
      setFeedback('')
      if (browser) await browser.unbind(platform)
      await sessionStoreFor(services).remove(platform)
      await refreshStatuses()
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('settings.platform.unbindFailed')) }
  }

  return <section className="p-0 px-5 py-4" aria-label={t('settings.platform.ariaLabel')}>
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{t('settings.common.eyebrow')}</p>
    <h2 className="m-0 text-lg font-semibold">{t('settings.platform.title')}</h2>
    <p className="text-xs text-muted-foreground">{t('settings.platform.description')}</p>
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    {feedback && <p role="status">{feedback}</p>}
    <div className="mt-3 grid gap-2">
      {supportedPlatforms.map((platform) => <Card key={platform}>
        <CardHeader className="p-3 pb-2">
          <CardTitle className="text-base">{platform}</CardTitle>
          <CardDescription>{t('settings.platform.bindingStatus', { status: statusLabel(statuses[platform]) })}</CardDescription>
        </CardHeader>
        <CardFooter className="flex flex-wrap justify-end gap-2 p-3 pt-0">
          <Button type="button" variant="secondary" size="sm" onClick={() => { onOpenPlatformBrowse(platform) }}>{t('settings.platform.openInWorkspace', { platform })}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => { void confirmBinding(platform) }}>{t('settings.platform.confirmBinding', { platform })}</Button>
          {statuses[platform] !== 'unbound' && <Button type="button" variant="secondary" size="sm" onClick={() => { void unbind(platform) }}>{t('settings.platform.unbind', { platform })}</Button>}
        </CardFooter>
      </Card>)}
    </div>
  </section>
}

function YouTubeProxySettingsPage() {
  const { t } = useTranslation()
  const bridge = window.easyNote?.youtubeProxy
  const [settings, setSettings] = useState<YouTubeProxySettings>(defaultYouTubeProxySettings)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!bridge) {
      setReady(true)
      setError(t('settings.youtubeProxy.desktopOnly'))
      return () => { active = false }
    }
    void bridge.get().then((loaded) => {
      if (!active) return
      setSettings(loaded)
      setReady(true)
    }).catch(() => {
      if (!active) return
      setError(t('settings.youtubeProxy.loadFailed'))
      setReady(true)
    })
    return () => { active = false }
  }, [bridge, t])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bridge) return
    setSaving(true)
    setFeedback('')
    setError('')
    try {
      const saved = await bridge.save(settings)
      setSettings(saved)
      setFeedback(t('settings.youtubeProxy.saved'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('settings.youtubeProxy.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return <section className="px-5 py-4" aria-label={t('settings.youtubeProxy.ariaLabel')}>
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{t('settings.common.eyebrow')}</p>
    <h2 className="m-0 text-lg font-semibold">{t('settings.youtubeProxy.title')}</h2>
    <p className="text-xs text-muted-foreground">{t('settings.youtubeProxy.description')}</p>
    <form className="mt-4 grid gap-4" onSubmit={(event) => { void save(event) }}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Checkbox
          id="proxy-enabled"
          checked={settings.enabled}
          disabled={!ready || saving || !bridge}
          onCheckedChange={(checked) => { setSettings((current) => ({ ...current, enabled: checked === true })); setFeedback('') }}
        />
        <Label htmlFor="proxy-enabled" className="cursor-pointer text-xs font-normal">{t('settings.youtubeProxy.enableLabel')}</Label>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="proxy-host" className="text-xs text-muted-foreground">{t('settings.youtubeProxy.hostLabel')}</Label>
        <Input
          id="proxy-host"
          type="text"
          name="proxy-host"
          autoComplete="off"
          value={settings.host}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setSettings((current) => ({ ...current, host: event.target.value })); setFeedback('') }}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="proxy-port" className="text-xs text-muted-foreground">{t('settings.youtubeProxy.portLabel')}</Label>
        <Input
          id="proxy-port"
          type="number"
          name="proxy-port"
          min={1}
          max={65535}
          value={settings.port}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setSettings((current) => ({ ...current, port: Number(event.target.value) })); setFeedback('') }}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="proxy-protocol" className="text-xs text-muted-foreground">{t('settings.youtubeProxy.protocolLabel')}</Label>
        <select
          id="proxy-protocol"
          className="rounded-md border border-border bg-input px-2.5 py-2 text-sm text-foreground"
          value={settings.protocol}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setSettings((current) => ({ ...current, protocol: event.target.value as YouTubeProxyProtocol })); setFeedback('') }}
        >
          <option value="http">{t('settings.youtubeProxy.protocolHttp')}</option>
          <option value="socks5">{t('settings.youtubeProxy.protocolSocks5')}</option>
        </select>
      </div>
      <Button type="submit" disabled={!ready || saving || !bridge}>{t('settings.youtubeProxy.save')}</Button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
  </section>
}

function SubtitlePreferencesPage({ preferences }: { readonly preferences: ApplicationServices['subtitlePreferences'] }) {
  const { t } = useTranslation()
  const [preference, setPreference] = useState<SubtitlePreference>('zh-CN')
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void loadSubtitlePreference(preferences).then((value) => {
      if (active) { setPreference(value); setReady(true) }
    })
    return () => { active = false }
  }, [preferences])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setFeedback('')
    setError('')
    try {
      if (!preferences) throw new Error(t('settings.subtitlesPrefs.storageMissing'))
      await preferences.save(preference)
      setFeedback(t('settings.subtitlesPrefs.saved'))
    } catch {
      setError(t('settings.subtitlesPrefs.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return <section className="px-5 py-4" aria-label={t('settings.subtitlesPrefs.ariaLabel')}>
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{t('settings.common.eyebrow')}</p>
    <h2 className="m-0 text-lg font-semibold">{t('settings.subtitlesPrefs.title')}</h2>
    <p className="text-xs text-muted-foreground">{t('settings.subtitlesPrefs.descriptionRefresh')}</p>
    <p className="text-xs text-muted-foreground">{t('settings.subtitlesPrefs.descriptionPersist')}</p>
    <form className="mt-4 grid gap-4" onSubmit={(event) => { void save(event) }}>
      <label className="grid gap-1.5 text-xs text-muted-foreground">{t('settings.subtitlesPrefs.preferenceLabel')}
        <select className="rounded-md border border-border bg-input px-2.5 py-2 text-sm text-foreground" value={preference} disabled={!ready || saving} onChange={(event) => { setPreference(event.target.value as SubtitlePreference); setFeedback('') }}>
          <option value="zh-CN">{t('settings.subtitlesPrefs.optionZh')}</option>
          <option value="en">{t('settings.subtitlesPrefs.optionEn')}</option>
          <option value="platform-default">{t('settings.subtitlesPrefs.optionPlatformDefault')}</option>
        </select>
      </label>
      <Button type="submit" disabled={!ready || saving}>{t('settings.subtitlesPrefs.save')}</Button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}

function SettingsPage({ username, services, onLogout, section, onBeforeClearData }: { readonly onBeforeClearData: () => void; readonly section: 'account' | 'data'; readonly username: string; readonly services: ApplicationServices; readonly onLogout: () => void }) {
  const { t } = useTranslation()
  const [error, setError] = useState('')

  async function clearLocalData() {
    if (!window.confirm(t('settings.dataSection.confirmClear'))) return
    onBeforeClearData()
    try {
      setError('')
      if (services.persistence?.clearData) await services.persistence.clearData()
      const browser = platformBrowserFor(services)
      await Promise.all(supportedPlatforms.map(async (platform) => {
        if (browser) await browser.unbind(platform).catch(() => undefined)
        await sessionStoreFor(services).remove(platform)
      }))
      onLogout()
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('settings.dataSection.clearFailed')) }
  }

  return <section className="px-5 py-4" aria-label={t('settings.accountSection.pageAriaLabel')}>
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{t('settings.common.eyebrow')}</p>
    <h2 className="m-0 text-lg font-semibold">{section === 'account' ? t('settings.accountSection.title') : t('settings.dataSection.title')}</h2>
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    <div className="mt-3">
      {section === 'account' && <><h3 className="m-0 mb-2 text-sm font-semibold">{t('settings.accountSection.infoHeading')}</h3>
      <p className="text-xs text-muted-foreground">{t('settings.accountSection.currentUser', { username })}</p>
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onLogout}>{t('settings.accountSection.logout')}</Button></>}
      {section === 'data' && <div className="mt-5 border-t border-border pt-4">
        <h3 className="m-0 mb-1.5 text-sm font-semibold">{t('settings.dataSection.sectionHeading')}</h3>
        <p className="max-w-[520px] text-xs text-muted-foreground">{t('settings.dataSection.description')}</p>
        <Button type="button" variant="destructive" className="mt-2" onClick={() => { void clearLocalData() }}>{t('settings.dataSection.clearButton')}</Button>
      </div>}
    </div>
  </section>
}

function SettingsDialog({ section, onSectionChange, onClose, username, services, preferences, onBeforeClearData, onLogout, onOpenPlatformBrowse }: {
  readonly section: SettingsSection
  readonly onSectionChange: (section: SettingsSection) => void
  readonly onClose: () => void
  readonly username: string
  readonly services: ApplicationServices
  readonly preferences: ApplicationServices['subtitlePreferences']
  readonly onBeforeClearData: () => void
  readonly onLogout: () => void
  readonly onOpenPlatformBrowse: (platform: SupportedPlatform) => void
}) {
  const { t } = useTranslation()
  const settingsSections = useSettingsSections()
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [onClose])

  return (
    <Dialog open modal={false} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        className="grid max-h-[min(80vh,640px)] w-full max-w-[560px] grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden border-border bg-popover p-0 sm:max-w-[560px]"
        aria-label={t('settings.dialog')}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="m-0 text-base font-semibold">{t('settings.title')}</h2>
          <Button ref={closeButtonRef} type="button" variant="ghost" size="icon" className="h-8 w-8 text-lg" aria-label={t('settings.close')} onClick={onClose}>×</Button>
        </header>
        <Tabs value={section} onValueChange={(value) => onSectionChange(value as SettingsSection)} className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)]">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-none border-b border-border bg-transparent px-3 py-2" aria-label={t('settings.sectionsLabel')}>
            {settingsSections.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className="text-xs">
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="general" id="settings-panel-general" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <GeneralSettingsPage />
          </TabsContent>
          <TabsContent value="platform" id="settings-panel-platform" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <PlatformManagementPage services={services} onOpenPlatformBrowse={onOpenPlatformBrowse} active={section === 'platform'} />
          </TabsContent>
          <TabsContent value="youtube-proxy" id="settings-panel-youtube-proxy" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <YouTubeProxySettingsPage />
          </TabsContent>
          <TabsContent value="subtitles" id="settings-panel-subtitles" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <SubtitlePreferencesPage preferences={preferences} />
          </TabsContent>
          <TabsContent value="ai-config" id="settings-panel-ai-config" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <AiConfigSettingsPage />
          </TabsContent>
          <TabsContent value="account" id="settings-panel-account" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <SettingsPage onBeforeClearData={onBeforeClearData} section="account" username={username} services={services} onLogout={onLogout} />
          </TabsContent>
          <TabsContent value="data" id="settings-panel-data" className="mt-0 min-h-0 overflow-y-auto focus-visible:outline-none" tabIndex={0}>
            <SettingsPage onBeforeClearData={onBeforeClearData} section="data" username={username} services={services} onLogout={onLogout} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function Sidebar({ workspaceActive, playbackActive, playbackAvailable, settingsActive, onWorkspace, onPlayback, onOpenSettings, onOpenAccount, username }: {
  readonly workspaceActive: boolean
  readonly playbackActive: boolean
  readonly playbackAvailable: boolean
  readonly settingsActive: boolean
  readonly onWorkspace: () => void
  readonly onPlayback: () => void
  readonly onOpenSettings: (section: SettingsSection) => void
  readonly onOpenAccount: () => void
  readonly username: string
}) {
  const { t } = useTranslation()
  const settingsSections = useSettingsSections()
  const [expanded, setExpanded] = useState(false)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const disclosure = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function closeOutside(event: MouseEvent) {
      if (disclosure.current && !disclosure.current.contains(event.target as Node)) setExpanded(false)
    }
    document.addEventListener('click', closeOutside)
    return () => document.removeEventListener('click', closeOutside)
  }, [])
  return <aside className="app-rail relative z-[2]" aria-label="应用导航">
    <AppLogoIcon />
    <nav className="app-rail-nav" aria-label="应用导航">
      <Button type="button" variant="ghost" size="icon" className={cn('app-rail-btn [&_svg]:size-[18px]', workspaceActive && 'is-active')} aria-label={t('nav.workspace')} aria-current={workspaceActive ? 'page' : undefined} title={t('nav.workspace')} onClick={() => { onWorkspace(); setExpanded(false) }}><WorkspaceNavIcon /></Button>
      <Button type="button" variant="ghost" size="icon" className={cn('app-rail-btn [&_svg]:size-[18px]', playbackActive && 'is-active')} aria-label={t('nav.playback')} aria-current={playbackActive ? 'page' : undefined} title={t('nav.playback')} disabled={!playbackAvailable} onClick={() => { onPlayback(); setExpanded(false) }}><PlayerPlayIcon /></Button>
      <div ref={disclosure} className="relative flex w-full justify-center" onKeyDown={(event) => {
        if (event.key === 'Escape') { setExpanded(false); settingsButton.current?.focus() }
      }}>
        <Button ref={settingsButton} type="button" variant="ghost" size="icon" className={cn('app-rail-btn [&_svg]:size-[18px]', settingsActive && 'is-active')} aria-label={t('nav.settings')} title={t('nav.settings')} aria-expanded={expanded} aria-controls="settings-submenu" onClick={(event) => { event.stopPropagation(); setExpanded((open) => !open) }}><SettingsNavIcon /></Button>
        {expanded && <div id="settings-submenu" className="absolute left-11 top-0 z-10 grid w-[148px] gap-0.5 rounded-md border border-border bg-popover p-1 shadow-xl" aria-label={t('settings.submenu')}>
          {settingsSections.map((item) => (
            <Button type="button" variant="ghost" key={item.id} className="h-auto w-full justify-start px-2.5 py-2 text-xs" onClick={() => { onOpenSettings(item.id); setExpanded(false); settingsButton.current?.focus() }}>{item.label}</Button>
          ))}
        </div>}
      </div>
    </nav>
    <div className="app-rail-foot">
      <Button type="button" variant="ghost" size="icon" className="app-rail-btn" aria-label={`账户：${username}`} title={`账户：${username}`} onClick={() => { onOpenAccount(); setExpanded(false) }}>
        <span className="app-rail-avatar" aria-hidden />
      </Button>
    </div>
  </aside>
}

export function EasyNoteApp({ services }: EasyNoteAppProps) {
  const resolvedServices = useMemo<ApplicationServices>(() => {
    if (services.persistence || !window.easyNote?.workspacePersistence) return services
    return { ...services, persistence: new ElectronWorkspacePersistence(window.easyNote.workspacePersistence) }
  }, [services])
  const [session, setSession] = useState<LocalSession | null>(() => loadRememberedSession())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('account')
  const [browseRequest, setBrowseRequest] = useState<WorkspaceBrowseRequest | null>(null)
  const invalidateWorkspaceRef = useRef<() => void>(() => {})
  const [workspaceVideo, setWorkspaceVideo] = useState<VideoReference | null>(null)
  const [videoContentWidth, setVideoContentWidth] = useState<number | null>(null)
  const [{ view: mainView, workbench }, setNavigation] = useState<{ view: WorkspaceMainView; workbench: WorkbenchView }>({ view: 'cards', workbench: 'cards' })
  const setMainView = useCallback((view: WorkspaceMainView) => {
    setNavigation((current) => view === current.view ? current : { view, workbench: view === 'player' ? current.workbench : view })
  }, [])

  useEffect(() => subscribeUiLocaleSync(), [])

  function openWorkspace() {
    setSettingsOpen(false)
    setMainView(workbench)
  }

  function openPlayback() {
    if (!workspaceVideo) return
    setSettingsOpen(false)
    setMainView('player')
  }

  function openSettings(section: SettingsSection) {
    setSettingsSection(section)
    setSettingsOpen(true)
  }

  function openPlatformBrowse(platform: SupportedPlatform) {
    setSettingsOpen(false)
    setBrowseRequest({ platform })
  }

  function login(username: string, password: string, remember: boolean) {
    if (username !== defaultUsername || password !== defaultPassword) return false

    const nextSession = { username: defaultUsername }
    if (remember) {
      window.localStorage.setItem(rememberedSessionKey, JSON.stringify(nextSession))
    } else {
      window.localStorage.removeItem(rememberedSessionKey)
    }
    setSession(nextSession)
    openWorkspace()
    return true
  }

  function logout() {
    window.localStorage.removeItem(rememberedSessionKey)
    setWorkspaceVideo(null)
    setMainView('cards')
    setSession(null)
    setSettingsOpen(false)
    setBrowseRequest(null)
  }

  if (!session) return <LoginPage onLogin={login} />

  return (
    <main className="easy-note-app flex h-dvh min-h-0 flex-col overflow-hidden p-0">
      <div className="app-grid min-h-0 flex-1">
        <Sidebar
          workspaceActive={!settingsOpen && mainView !== 'player'}
          playbackActive={!settingsOpen && mainView === 'player'}
          playbackAvailable={!!workspaceVideo}
          settingsActive={settingsOpen}
          onWorkspace={openWorkspace}
          onPlayback={openPlayback}
          onOpenSettings={openSettings}
          onOpenAccount={() => openSettings('account')}
          username={session.username}
        />
        <div className="app-workspace-host relative bg-background" style={videoContentWidth === null ? undefined : { '--en-side-width': `${videoContentWidth}px` } as CSSProperties}>
          <WorkspacePage
            services={resolvedServices}
            initialVideo={workspaceVideo}
            onVideoLoaded={setWorkspaceVideo}
            mainView={mainView}
            setMainView={setMainView}
            onResizeVideoContent={setVideoContentWidth}
            browseRequest={browseRequest}
            onConsumeBrowseRequest={() => setBrowseRequest(null)}
            onRegisterInvalidate={(invalidate) => { invalidateWorkspaceRef.current = invalidate }}
          />
          {settingsOpen && (
            <SettingsDialog
              section={settingsSection}
              onSectionChange={setSettingsSection}
              onClose={() => setSettingsOpen(false)}
              username={session.username}
              services={resolvedServices}
              preferences={resolvedServices.subtitlePreferences}
              onBeforeClearData={() => invalidateWorkspaceRef.current()}
              onLogout={logout}
              onOpenPlatformBrowse={openPlatformBrowse}
            />
          )}
        </div>
      </div>
    </main>
  )
}
