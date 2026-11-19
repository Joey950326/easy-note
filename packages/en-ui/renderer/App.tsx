import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { AnalysisResult, ApplicationServices, NoteConversationMessage, PlatformSession, PlayerBoundary, PlayerPlaybackState, SubtitleOption, SubtitlePreference, SupportedPlatform, TranscriptText, VideoNote, VideoReference } from '@en-app/ports'
import { formatVideoNoteMarkdown, noteExportFilename } from '@en-app/note-export'
import { ElectronPlatformSessionStore, ElectronWorkspacePersistence, LocalStoragePlatformSessionStore } from '@en-ui/persistence'
import { loadSubtitlePreference } from '@en-app/subtitle-preferences'
import { defaultYouTubeProxySettings, type YouTubeProxySettings, type YouTubeProxyProtocol } from '@en-app/youtube-proxy-settings'
import { canLoadVideoFromBrowseAddress, partitionForBrowseUrl, platformHomepage } from '@en-app/browse-address'
import { BilibiliSubtitleError, isBilibiliVideoUrl } from '@en-platform/bilibili/bilibili'
import { isYouTubeVideoUrl } from '@en-platform/youtube/youtube'
import { useTranslation } from 'react-i18next'
import { subscribeUiLocaleSync } from '@en-i18n'
import { AiConfigSettingsPage } from './ai-config-settings'
import { GeneralSettingsPage } from './general-settings'
import {
  WorkspaceWebBrowse,
  type WorkspaceBrowseControls,
  type WorkspaceBrowseHistory,
} from './workspace-web-browse'
import { platformBrowserFor } from './platform-browser-for'
import './globals.css'
import './player-chrome.css'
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
  AccountNavIcon,
  AppLogoIcon,
  AssistantEmptyIcon,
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
  VideoEmptyIcon,
  WorkspaceNavIcon,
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
type WorkspaceMainView = 'cards' | 'browse' | 'player'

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
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const accepted = onLogin(username, password, remember)
    if (!accepted) setError('用户名或密码错误')
  }

  return (
    <main className="grid h-dvh min-h-0 place-items-center overflow-hidden bg-background p-8">
      <section className="w-full max-w-[400px] rounded-lg border border-border bg-card px-7 pb-7 pt-8" aria-label="本地用户登录">
        <AppLogoIcon />
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">本地视频笔记工作区</p>
        <h1 className="mb-1.5 text-[22px] font-semibold tracking-tight text-foreground">登录 Easy Note</h1>
        <p className="mb-6 text-base leading-relaxed text-muted-foreground">使用本地账号进入视频工作区。</p>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="login-username" className="text-xs text-muted-foreground">用户名</Label>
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
            <Label htmlFor="login-password" className="text-xs text-muted-foreground">密码</Label>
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
            <Label htmlFor="login-remember" className="cursor-pointer text-xs font-normal text-muted-foreground">记住登录状态</Label>
          </div>
          {error && <p className="-mt-1 text-xs text-destructive" role="alert">{error}</p>}
          <Button type="submit">登录</Button>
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
const analysisTabs: readonly { id: AnalysisTab; label: string }[] = [{ id: 'subtitle', label: '字幕' }, { id: 'highlights', label: '视频看点' }, { id: 'note', label: '视频笔记' }]

const confirmRegenerateMessage = '重新生成将替换当前视频看点和视频笔记，并清空笔记对话。正在进行的回答也会取消。是否继续？'
const confirmSubtitleRefreshMessage = '继续将清除当前视频笔记和笔记对话，并重新加载字幕。是否继续？'
const confirmLoadVideoMessage = '继续加载将清除当前字幕、视频看点、视频笔记和笔记对话。正在进行的回答也会取消。是否继续？'

function noteSections(note: AnalysisResult['note']): VideoNote {
  if (typeof note !== 'string') return note
  return { overview: note, keyPoints: [], actionItems: [], summary: note }
}

const tidyNoteSkillCommand = '/整理笔记'

const builtInNoteSkills = [{ id: 'tidy', label: '整理笔记', command: tidyNoteSkillCommand }] as const

type ConversationBusyMode = 'ask' | 'tidy' | null

type TidyNoteHandler = (input: { readonly video: VideoReference; readonly note: VideoNote }) => Promise<VideoNote>

function resolveTidyNote(ai: ApplicationServices['ai']): TidyNoteHandler | undefined {
  if (!('tidyNote' in ai)) return undefined
  const candidate = (ai as ApplicationServices['ai'] & { readonly tidyNote?: unknown }).tidyNote
  return typeof candidate === 'function' ? candidate as TidyNoteHandler : undefined
}

function formatTidyNoteReply(video: VideoReference, note: VideoNote): string {
  const markdown = formatVideoNoteMarkdown(video, note)
  const marker = '## 内容概览'
  const index = markdown.indexOf(marker)
  return index >= 0 ? markdown.slice(index).trimEnd() : markdown.trim()
}

function isTidyNoteSkillInput(value: string): boolean {
  return value.trim() === tidyNoteSkillCommand
}

function showNoteSkillMenu(value: string): boolean {
  return value.trim() === '/'
}

function formatSubtitleError(cause: unknown): string {
  if (!(cause instanceof BilibiliSubtitleError)) return cause instanceof Error && cause.message ? cause.message : '视频没有可用字幕'
  switch (cause.kind) {
    case 'login-required': return '字幕需要登录或当前会话无权访问'
    case 'permission-denied': return '当前账号无权访问字幕'
    case 'unavailable': return '视频没有可用字幕目录'
    case 'empty': return '字幕正文为空'
    case 'network': return '字幕加载失败，请检查网络连接'
  }
}

function WorkspacePage({ services, initialVideo, onVideoLoaded, browseRequest, onConsumeBrowseRequest, onRegisterInvalidate }: {
  readonly services: ApplicationServices
  readonly initialVideo: VideoReference | null
  readonly onVideoLoaded: (video: VideoReference) => void
  readonly browseRequest: WorkspaceBrowseRequest | null
  readonly onConsumeBrowseRequest: () => void
  readonly onRegisterInvalidate: (invalidate: () => void) => void
}) {
  const [mainView, setMainView] = useState<WorkspaceMainView>(initialVideo ? 'player' : 'cards')
  const [browseAddress, setBrowseAddress] = useState(initialVideo?.url ?? '')
  const [committedBrowseAddress, setCommittedBrowseAddress] = useState('')
  const [browseHistory, setBrowseHistory] = useState<WorkspaceBrowseHistory>({ canGoBack: false, canGoForward: false })
  const browseControlsRef = useRef<WorkspaceBrowseControls | null>(null)
  const [video, setVideo] = useState<VideoReference | null>(initialVideo)
  const [transcript, setTranscript] = useState<TranscriptText | null>(null)
  const [subtitleOptions, setSubtitleOptions] = useState<readonly SubtitleOption[]>([])
  const [subtitleSelection, setSubtitleSelection] = useState('')
  const [subtitleRefreshing, setSubtitleRefreshing] = useState(false)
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
      timeoutHandle = setTimeout(() => reject(new Error(`播放器${label}超时`)), SEEK_STEP_TIMEOUT_MS)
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
    playingRef.current = false
    setIsPlaying(false)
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
      setError('平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留')
    })
  }, [services.player])

  useEffect(() => {
    if (!services.player.onError) return
    return services.player.onError((cause) => {
      if (mediaReplacementGeneration.current !== null) return
      const message = cause.message || '播放器加载失败'
      setError(message)
      if (playingRef.current) void recoverPlayback(true, message)
      else setPlaybackState('error')
    })
  }, [services.player])

  async function recoverPlayback(automatic: boolean, failureMessage = '播放器加载失败') {
    if (mediaReplacementGeneration.current !== null || recoveryInFlight.current || !playback.current) return
    if (automatic && recoveryAttempt.current >= 1) {
      setPlaybackState('error')
      setError(`${failureMessage}；自动恢复失败，请重试播放`)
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
      setError(`${message}；自动恢复失败，请重试播放`)
    } finally {
      recoveryInFlight.current = false
    }
  }

  async function fetchTranscript(nextVideo: VideoReference, languagePreference: string, sessionContext?: PlatformSession['sessionContext']): Promise<{ transcript: TranscriptText; options: readonly SubtitleOption[] }> {
    if (!services.platform.getTranscript) throw new Error('视频没有可用字幕')
    let options: readonly SubtitleOption[] = []
    if (services.platform.getSubtitleOptions) {
      try {
        options = await services.platform.getSubtitleOptions(nextVideo, sessionContext)
      } catch {
        // getTranscript below remains the authoritative error classification.
      }
    }
    const nextTranscript = await services.platform.getTranscript(nextVideo, languagePreference, sessionContext)
    if (!nextTranscript || nextTranscript.cues.length === 0 || !nextTranscript.text.trim()) throw new Error('视频没有可用字幕')
    const fallbackOptions = [{ value: nextTranscript.language, label: nextTranscript.language }]
    return { transcript: nextTranscript, options: options.length > 0 ? options : fallbackOptions }
  }

  async function refreshSubtitle(languagePreference = subtitleSelection || transcript?.language || 'zh-CN') {
    if (!video || !services.platform.getTranscript || subtitleRefreshing || replacingMedia || !confirmContentReset(confirmSubtitleRefreshMessage)) return
    const requestGeneration = generation.current
    analysisGeneration.current += 1
    const sessionContext = playback.current?.sessionContext
    setSubtitleRefreshing(true)
    setSubtitleError('')
    setTranscript(null)
    setSubtitleOptions([])
    setSubtitleSelection('')
    clearAnalysisContent()
    try {
      const result = await fetchTranscript(video, languagePreference, sessionContext)
      if (requestGeneration !== generation.current) return
      setTranscript(result.transcript)
      setSubtitleOptions(result.options)
      setSubtitleSelection(result.options.find((option) => option.value === languagePreference || option.label === result.transcript.language)?.value ?? result.transcript.language)
      if (services.persistence) await services.persistence.saveWorkspace(video, result.transcript)
    } catch (cause) {
      if (requestGeneration !== generation.current) return
      setSubtitleError(formatSubtitleError(cause))
    } finally {
      if (requestGeneration === generation.current) setSubtitleRefreshing(false)
    }
  }

  async function loadVideoReference(nextVideo: VideoReference, providedSessionContext?: PlatformSession['sessionContext'], loadGeneration?: number, preferenceRequest?: Promise<SubtitlePreference>, skipResetConfirmation = false) {
    // URL metadata resolution continues the same selection and its explicit tab intent.
    if (loadGeneration === undefined) {
      if (!skipResetConfirmation && !confirmContentReset(confirmLoadVideoMessage)) return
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
        // Cleanup owns the old handle; never run it after loading the replacement.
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
                    message: firstFailure instanceof Error ? firstFailure.message : '视频加载失败',
                  }
                } catch (recoveryCause) {
                  const message = recoveryCause instanceof Error ? recoveryCause.message : '播放器恢复失败'
                  return {
                    kind: 'player-load-failed' as const,
                    message: `${firstFailure instanceof Error ? firstFailure.message : '视频加载失败'}；恢复原视频失败：${message}，请重新加载`,
                  }
                }
              }
              return {
                kind: 'player-load-failed' as const,
                message: firstFailure instanceof Error ? firstFailure.message : '视频加载失败',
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
      setCommittedBrowseAddress(nextVideo.url)
      setMainView('player')
      setDuration(Math.max(0, nextDuration))
      durationReliableRef.current = hasReliableDuration
      setDurationReliable(hasReliableDuration)
      setCurrentTime(hasReliableDuration ? Math.max(0, nextCurrentTime) : 0)
      recoveryAttempt.current = 0
      setPlaybackState(hasReliableDuration ? 'ready' : 'limited')

      let nextTranscript: TranscriptText | null = null
      let nextSubtitleOptions: readonly SubtitleOption[] = []
      try {
        const preference = await selectedPreference
        if (requestGeneration !== generation.current) return
        const result = await fetchTranscript(nextVideo, preference, sessionContext)
        nextTranscript = result.transcript
        nextSubtitleOptions = result.options
      } catch (cause) {
        if (requestGeneration !== generation.current) return
        setSubtitleError(formatSubtitleError(cause))
        return
      }

      if (requestGeneration !== generation.current) return
      setTranscript(nextTranscript)
      setSubtitleOptions(nextSubtitleOptions)
      setSubtitleSelection(nextSubtitleOptions.find((option) => option.label === nextTranscript?.language)?.value ?? nextTranscript?.language ?? '')
      setLoading(false)
      if (waitingForTranscript.current === requestGeneration) {
        waitingForTranscript.current = null
        void analyzeVideo(false, nextVideo, nextTranscript)
      }
      if (services.persistence) await services.persistence.saveWorkspace(nextVideo, nextTranscript)
    } catch (cause) {
      if (requestGeneration !== generation.current) return
      failedVideoLoad.current = { video: nextVideo, sessionContext: providedSessionContext }
      const message = cause instanceof Error && cause.message ? cause.message : '视频 URL 无效或平台不支持'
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
      setMainView('browse')
    }
    onConsumeBrowseRequest()
  }, [browseRequest, onConsumeBrowseRequest])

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
              throw new Error(`${retryCause instanceof Error ? retryCause.message : cause instanceof Error ? cause.message : '播放器加载失败'}；自动恢复失败，请重试播放`)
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
      } catch (cause) {
        if (active && snapshotGeneration === generation.current) {
          failedVideoLoad.current = { video: snapshot.video, sessionContext: restoredSessionContext }
          setPlaybackState('error')
          setError(cause instanceof Error && cause.message ? cause.message : '播放器加载失败')
        }
      } finally {
        if (active && snapshotGeneration === generation.current) {
          finishMediaReplacement(snapshotGeneration)
          setLoading(false)
        }
      }
    }).catch(() => undefined)
    return () => { active = false }
  }, [initialVideo, onVideoLoaded, services.persistence, services.player])

  function openBrowseUrl(url: string) {
    const next = url.trim()
    if (!next) {
      setError('请输入浏览地址')
      return
    }
    setError('')
    setBrowseAddress(next)
    setCommittedBrowseAddress(next)
    setMainView('browse')
  }

  function navigateBrowse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = browseAddress.trim()
    if (!next) {
      setError('请输入浏览地址')
      return
    }
    if (mainView === 'browse' && next === committedBrowseAddress.trim()) return
    setError('')
    setBrowseAddress(next)
    setCommittedBrowseAddress(next)
    setMainView('browse')
  }

  function reloadCommittedBrowse() {
    setBrowseAddress(committedBrowseAddress)
    browseControlsRef.current?.reload()
  }

  async function loadFromBrowseAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const url = committedBrowseAddress.trim()
    if (!url) {
      setError('请先打开网页')
      return
    }
    setBrowseAddress(url)
    if (!canLoadVideoFromBrowseAddress(url)) {
      setError('当前页面不是可加载的内置平台视频')
      return
    }
    if (!confirmContentReset(confirmLoadVideoMessage)) return
    invalidateAnalysis()
    beginMediaReplacement()
    const preferenceRequest = loadSubtitlePreference(services.subtitlePreferences)
    const requestGeneration = generation.current
    if (video) setMainView('player')
    setLoading(true)
    try {
      const sessionContext = await sessionContextForUrl(services, url)
      const nextVideo = await services.platform.openVideo(url, sessionContext)
      if (requestGeneration !== generation.current) return
      await loadVideoReference(nextVideo, sessionContext, requestGeneration, preferenceRequest, true)
      if (requestGeneration !== generation.current) return
      setMainView('player')
    } catch (cause) {
      if (requestGeneration !== generation.current) return
      setError(cause instanceof Error && cause.message ? cause.message : '浏览地址无效或平台不支持')
      if (!video) setMainView('cards')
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
      const message = cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' && cause.message ? cause.message : '播放器操作失败'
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
    if (regenerate && analysisResult && !confirmContentReset(confirmRegenerateMessage)) return
    if (regenerate) {
      analysisGeneration.current += 1
      clearAnalysisContent()
    }
    const requestGeneration = analysisGeneration.current
    setAnalysisError('')
    setAnalysisPhase('analyzing')
    const request = (async () => {
      try {
        const result = await services.ai.analyze({ video: inputVideo, transcript: inputTranscript.text })
        if (requestGeneration !== analysisGeneration.current) return
        setAnalysisResult(result)
        setAnalysisPhase('complete')
        if (services.persistence?.saveAnalysis) await services.persistence.saveAnalysis(inputVideo, inputTranscript, result)
      } catch (cause) {
        if (requestGeneration !== analysisGeneration.current) return
        setAnalysisError(`分析失败：${analysisFailureMessage(cause)}`)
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
      setConversationError('请先做视频分析')
      return
    }
    if (!video) return
    const tidyNote = resolveTidyNote(services.ai)
    if (!tidyNote) {
      setConversationError('暂不能整理笔记')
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
      const reply = formatTidyNoteReply(video, tidiedNote)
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
      const message = cause instanceof Error && cause.message ? cause.message : 'AI 服务暂时不可用'
      setConversationError(`整理失败：${message}`)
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
      setConversationError('请输入问题')
      return
    }
    if (conversationLoading) return
    if (isTidyNoteSkillInput(trimmedQuestion)) {
      await runTidyNote()
      return
    }
    if (!video || !transcript) {
      setConversationError('请先加载带字幕的视频')
      return
    }
    if (!analysisResult) {
      setConversationError('请先生成视频笔记')
      return
    }
    if (!services.ai.ask) {
      setConversationError('AI 对话服务尚未配置')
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
      const message = cause instanceof Error && cause.message ? cause.message : 'AI 服务暂时不可用'
      setConversationError(`对话失败：${message}`)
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
      setAnalysisError('完整笔记窗口尚未配置')
      return
    }
    try {
      setAnalysisError('')
      const markdown = formatVideoNoteMarkdown(video, completeNote)
      await services.completeNoteWindow.open({ video, note: completeNote, markdown, filename: noteExportFilename(video.title) })
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : '无法打开完整笔记窗口'
      setAnalysisError(`完整笔记窗口打开失败：${message}`)
    }
  }

  function renderTranscript() {
    return <section className="grid gap-2.5" aria-label="字幕文本">
      {transcript ? <>
        {subtitleError && <p role="alert">本次字幕刷新失败：{subtitleError}。以下为上次加载字幕。</p>}
        <div className="flex items-center justify-between gap-2.5">
          <h4 className="m-0 text-base font-semibold">字幕文本</h4>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">字幕语言：{transcript.language}</span>
            {subtitleOptions.length > 1 && <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="sr-only">切换字幕</span>
              <select className="rounded-md border border-border bg-input px-1.5 py-1 text-xs text-foreground" aria-label="字幕语言" value={subtitleSelection} disabled={replacingMedia || subtitleRefreshing} onChange={(event) => { setSubtitleSelection(event.target.value); void refreshSubtitle(event.target.value) }}>
                {subtitleOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>}
            <Button type="button" variant="secondary" size="sm" disabled={replacingMedia || subtitleRefreshing} onClick={() => { void refreshSubtitle() }}>刷新字幕</Button>
          </div>
        </div>
        <ol className="transcript-cues m-0 grid list-none gap-0.5 p-0">
          {transcript.cues.map((cue) => <li key={`${cue.startTime}-${cue.endTime}-${cue.text}`}>
            <button type="button" className="transcript-cue" disabled={replacingMedia} onClick={() => { void seekTo(cue.startTime) }}>
              <span>{formatTime(cue.startTime)}</span>
              <span>{cue.text}</span>
            </button>
          </li>)}
        </ol>
      </> : <p role={subtitleError ? 'alert' : undefined}>{loading ? '正在加载字幕…' : subtitleError || (video ? '视频没有可用字幕' : '等待视频')}</p>}
    </section>
  }

  function renderNoteConversationDock() {
    const trimmedQuestion = question.trim()
    const skillMenuVisible = showNoteSkillMenu(question)
    const submitDisabled = isConversationInputLocked() || !trimmedQuestion || trimmedQuestion === '/'
    return <section className="note-conversation note-conversation-docked grid shrink-0 gap-2 border-t border-border bg-card pt-3" aria-label="笔记对话">
      <form className="conversation-form grid gap-2" onSubmit={submitQuestion}>
        {skillMenuVisible ? <ul className="note-skill-menu m-0 grid list-none gap-1 p-0" aria-label="笔记技能">
          {builtInNoteSkills.map((skill) => <li key={skill.id} className="list-none">
            <button type="button" className="note-skill-option" onClick={() => selectNoteSkill(skill.command)}>{skill.label}</button>
          </li>)}
        </ul> : null}
        <Textarea
          id="conversation-question"
          ref={conversationQuestionRef}
          className="note-conversation-input min-h-[2.25rem] max-h-[9rem] resize-none overflow-y-auto"
          aria-label="向 AI 提问"
          rows={1}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={handleConversationQuestionKeyDown}
          placeholder="围绕当前视频继续提问"
          disabled={isConversationInputLocked()}
        />
        <Button type="submit" variant="secondary" size="sm" className="justify-self-end" disabled={submitDisabled} aria-label="发送">发送</Button>
      </form>
      {conversationError ? <div className="flex items-center justify-between gap-2.5 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-xs text-destructive" role="alert">
        {conversationError}
        {lastQuestion && conversationBusyMode !== 'tidy' ? <Button type="button" variant="secondary" size="sm" onClick={() => { void askQuestion(lastQuestion, { retry: true }) }}>重试提问</Button> : null}
      </div> : null}
    </section>
  }

  function renderNoteEntry(note: VideoNote) {
    const summaryText = note.summary.trim()
    return <li className="note-entry list-none">
      <article aria-label="笔记条目" className="rounded-md border border-border bg-card p-3">
        <button type="button" className="note-entry-summary grid w-full cursor-pointer gap-0.5 border-0 bg-transparent p-0 text-left" aria-expanded={noteEntryExpanded} onClick={toggleNoteEntryExpanded} onKeyDown={handleNoteEntrySummaryKeyDown}>
          <span className="text-sm font-semibold text-foreground">{video?.title ?? '视频笔记'}</span>
          {summaryText ? <span className="text-xs leading-relaxed text-muted-foreground">{note.summary}</span> : null}
        </button>
        {noteEntryExpanded ? <div className="note-entry-body mt-3 grid gap-2 border-t border-border pt-3">
          <div>
            <h4 className="my-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">概览</h4>
            <p className="my-1.5 text-xs leading-relaxed text-muted-foreground">{note.overview.trim() ? note.overview : '暂无概览'}</p>
          </div>
          <div>
            <h4 className="my-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">核心观点</h4>
            {note.keyPoints.length ? <ul className="my-1.5 grid list-disc gap-1 pl-[18px] text-xs leading-relaxed text-muted-foreground">{note.keyPoints.map((point, index) => <li key={`${point.timestamp ?? 'point'}-${index}`}>{point.timestamp !== undefined && <button type="button" className="note-timestamp" disabled={replacingMedia} onClick={(event) => { event.stopPropagation(); void seekTo(point.timestamp!) }}>{formatTime(point.timestamp)}</button>} {point.text}</li>)}</ul> : <p className="my-1.5 text-xs text-muted-foreground">暂无核心观点</p>}
          </div>
          <div>
            <h4 className="my-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">行动清单</h4>
            {note.actionItems.length ? <ul className="my-1.5 grid list-disc gap-1 pl-[18px] text-xs leading-relaxed text-muted-foreground">{note.actionItems.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="my-1.5 text-xs text-muted-foreground">暂无行动项</p>}
          </div>
        </div> : null}
        <div className="note-entry-actions mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => { void openCompleteNote() }}>查看完整内容</Button>
          <Button type="button" variant="secondary" size="sm" disabled={analysisPhase === 'analyzing'} onClick={() => { void analyzeVideo(true) }}>重新生成视频笔记</Button>
        </div>
      </article>
    </li>
  }

  function renderAnalysis() {
    if (!transcript) return video
      ? <div className="grid flex-1 place-content-center justify-items-center p-6 text-center"><span className="mb-3.5 grid h-12 w-12 place-items-center rounded-md border border-accent/25 bg-accent/10 text-accent"><AssistantEmptyIcon /></span><h3 className="mb-1.5 text-[15px] font-semibold">{loading ? '等待字幕' : '无法分析此视频'}</h3><p className="m-0 max-w-80 text-xs leading-relaxed text-muted-foreground">{loading ? '正在加载字幕…' : subtitleError || '视频没有可用字幕'}</p><Button type="button" className="mt-3 w-full" disabled>需要字幕才能分析</Button></div>
      : <div className="grid flex-1 place-content-center justify-items-center p-6 text-center"><span className="mb-3.5 grid h-12 w-12 place-items-center rounded-md border border-accent/25 bg-accent/10 text-accent"><AssistantEmptyIcon /></span><h3 className="mb-1.5 text-[15px] font-semibold">等待视频</h3><p className="m-0 max-w-80 text-xs leading-relaxed text-muted-foreground">选择带字幕的视频后，可以生成视频看点和视频笔记。</p></div>
    const note = analysisResult ? noteSections(analysisResult.note) : null
    if (analysisTab === 'highlights') {
      return <div className="grid h-full min-h-0 gap-3" inert={analysisPhase === 'analyzing' ? true : undefined}>
        {analysisError && <div className="flex items-center justify-between gap-2.5 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-xs text-destructive" role="alert">{analysisError}<Button type="button" variant="secondary" size="sm" onClick={() => { void retryAnalysis() }}>重试分析</Button></div>}
        {analysisResult && note ? <section aria-label="视频看点结果" className="rounded-md border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-2.5"><h3 className="mb-2.5 text-sm font-semibold">视频看点</h3><Button type="button" variant="secondary" size="sm" disabled={analysisPhase === 'analyzing'} onClick={() => { void analyzeVideo(true) }}>刷新</Button></div>
          {analysisResult.highlights.length === 0 ? <p className="m-1.5 text-xs leading-relaxed text-muted-foreground">AI 没有生成可用看点。</p> : <ol className="m-0 list-none p-0 pl-2.5">{[...analysisResult.highlights].sort((left, right) => left.startTime - right.startTime).slice(0, 10).map((highlight, index) => <li key={`${highlight.startTime}-${index}`} className="relative border-l border-border pb-3.5 pl-[18px] last:border-l-transparent last:pb-0 before:absolute before:left-[-4px] before:top-3 before:h-[7px] before:w-[7px] before:rounded-full before:border before:border-accent before:bg-card"><button type="button" className="highlight-item" disabled={replacingMedia} onClick={() => { void seekAndPlay(highlight.startTime) }}><span className="highlight-time">{formatTime(clampTime(highlight.startTime))}</span><span><strong className="text-foreground">{highlight.title}</strong><small className="mt-0.5 block leading-snug text-muted-foreground">{highlight.description}</small></span></button></li>)}</ol>}
        </section> : null}
      </div>
    }
    return <div className={cn('note-analysis-panel h-full min-h-0')} inert={analysisPhase === 'analyzing' ? true : undefined}>
      <div className="mb-2 shrink-0 text-xs text-muted-foreground">实际使用字幕：{transcript.language}</div>
      {!analysisResult && analysisPhase === 'failed' && analysisError ? <div className="flex shrink-0 items-center justify-between gap-2.5 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-xs text-destructive" role="alert">{analysisError}<Button type="button" variant="secondary" size="sm" onClick={() => { void retryAnalysis() }}>重试分析</Button></div> : null}
      {analysisResult && analysisError ? <div className="mb-2 shrink-0 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-xs text-destructive" role="alert">{analysisError}</div> : null}
      <ol ref={conversationThreadRef} className="note-thread conversation-messages m-0 grid list-none gap-3 p-0" aria-label="视频笔记线程">
        {analysisResult && note ? renderNoteEntry(note) : null}
        {conversation.map((message, index) => <li key={`${message.role}-${index}`} className={cn('list-none', message.role === 'user' ? 'flex items-start justify-end' : 'flex items-start justify-start')} ref={index === conversation.length - 1 && !pendingUserMessage && !conversationLoading ? scrollConversationEndRef : undefined}>
          {message.role === 'user'
            ? <p className="note-thread-user m-0 w-fit max-w-[min(85%,28rem)] whitespace-pre-wrap rounded-2xl border border-border bg-input px-3 py-2 text-xs leading-relaxed text-foreground">{message.content}</p>
            : <p className="note-thread-assistant m-0 w-fit max-w-[min(85%,28rem)] whitespace-pre-wrap rounded-2xl border border-border bg-input px-3 py-2 text-xs leading-relaxed text-foreground">{message.content}</p>}
        </li>)}
        {pendingUserMessage ? <li className="flex list-none items-start justify-end" ref={conversationLoading ? scrollConversationEndRef : undefined}><p className="note-thread-user m-0 w-fit max-w-[min(85%,28rem)] whitespace-pre-wrap rounded-2xl border border-border bg-input px-3 py-2 text-xs leading-relaxed text-foreground">{pendingUserMessage}</p></li> : null}
        {conversationLoading && conversationBusyMode === 'tidy' ? <li className="flex list-none flex-wrap items-start gap-2" ref={scrollConversationEndRef}>
          <p className="note-thread-assistant m-0 w-fit max-w-[min(85%,28rem)] whitespace-pre-wrap rounded-2xl border border-border bg-input px-3 py-2 text-xs leading-relaxed text-muted-foreground" role="status">整理中…</p>
          <Button type="button" variant="secondary" size="sm" onClick={cancelTidyConversation} aria-label="取消整理">取消</Button>
        </li> : null}
        {conversationLoading && conversationBusyMode !== 'tidy' ? <li className="flex list-none items-start justify-start" ref={scrollConversationEndRef}><p className="note-thread-assistant m-0 w-fit max-w-[min(85%,28rem)] whitespace-pre-wrap rounded-2xl border border-border bg-input px-3 py-2 text-xs leading-relaxed text-muted-foreground" role="status">回答中…</p></li> : null}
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
    if (supportsMuted()) return muted ? '取消静音' : '静音'
    return '音量'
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

  return (
    <section className="flex h-full min-h-0 flex-col gap-0 overflow-hidden" aria-label="视频工作区">
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(360px,30vw,480px)] gap-0 overflow-hidden">
        <section className="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-hidden border-r border-border p-3" aria-label="视频区域">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  aria-label="卡片首页"
                  onClick={() => { setError(''); setMainView('cards') }}
                >
                  <BrowseHomeIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  aria-label="网页后退"
                  disabled={
                    mainView === 'browse'
                      ? !browseHistory.canGoBack
                      : mainView === 'cards'
                        ? !video
                        : true
                  }
                  onClick={() => {
                    if (mainView === 'cards' && video) {
                      setError('')
                      setMainView('player')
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
                  className="h-9 w-9 shrink-0"
                  aria-label="网页前进"
                  disabled={mainView !== 'browse' || !browseHistory.canGoForward}
                  onClick={() => browseControlsRef.current?.goForward()}
                >
                  <BrowseForwardIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  aria-label="刷新网页"
                  disabled={mainView !== 'browse'}
                  onClick={reloadCommittedBrowse}
                >
                  <BrowseReloadIcon />
                </Button>
              </div>
              <form className="m-0 flex min-w-0 flex-[1_1_240px] items-center" onSubmit={navigateBrowse}>
                <Input
                  id="browse-address"
                  className="min-w-0"
                  type="url"
                  aria-label="浏览地址"
                  placeholder="输入网址后按 Enter 浏览"
                  value={browseAddress}
                  onChange={(event) => setBrowseAddress(event.target.value)}
                />
              </form>
              <form className="workspace-load-form m-0 shrink-0" onSubmit={(event) => { void loadFromBrowseAddress(event) }}>
                <Button
                  type="submit"
                  disabled={!canLoadVideoFromBrowseAddress(committedBrowseAddress)}
                  aria-busy={loading}
                >
                  {loading ? '加载中…' : '加载视频'}
                </Button>
              </form>
            </div>
            {video && mainView === 'browse' && (
              <div>
                <Button type="button" variant="secondary" size="sm" onClick={() => { setError(''); setMainView('player') }}>返回播放</Button>
              </div>
            )}
          </div>
          {error && <p className="mt-2.5 text-xs text-destructive" role="alert">{error}{playbackState === 'error' && mainView === 'player' && (playback.current || failedVideoLoad.current) && <Button type="button" variant="secondary" size="sm" className="ml-2" onClick={() => {
            const failedLoad = failedVideoLoad.current
            if (failedLoad) {
              failedVideoLoad.current = null
              void loadVideoReference(failedLoad.video, failedLoad.sessionContext)
              return
            }
            recoveryAttempt.current = 0
            void recoverPlayback(false)
          }}>重试播放</Button>}</p>}
          {mainView === 'cards' && (
            <div className="grid flex-1 place-content-center justify-items-center p-6 text-center" aria-label="开始浏览">
              <span className="mb-3.5 grid h-12 w-12 place-items-center rounded-md border border-border bg-muted text-muted-foreground"><VideoEmptyIcon /></span>
              <h3 className="mb-1.5 text-[15px] font-semibold">网页浏览</h3>
              <p className="m-0 mb-3 max-w-80 text-xs leading-relaxed text-muted-foreground">在工作区主区域打开网页，在视频详情页加载视频。</p>
              <div className="mt-3 grid w-full max-w-md gap-2">
                {supportedPlatforms.map((platform) => (
                  <Card key={platform} className="text-left transition-colors hover:border-accent">
                    <button type="button" className="w-full cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-inherit" onClick={() => { openBrowseUrl(platformHomepage(platform)) }}>
                      <CardHeader className="p-3 pb-1">
                        <CardTitle className="text-base">{platform}</CardTitle>
                        <CardDescription>打开 {platform} 首页</CardDescription>
                      </CardHeader>
                    </button>
                  </Card>
                ))}
              </div>
            </div>
          )}
          {mainView === 'browse' && committedBrowseAddress && (
            <WorkspaceWebBrowse
              url={committedBrowseAddress}
              onNavigate={(nextUrl) => {
                setBrowseAddress(nextUrl)
                setCommittedBrowseAddress(nextUrl)
              }}
              onHistoryChange={setBrowseHistory}
              controlsRef={browseControlsRef}
            />
          )}
          {video ? (
            <section className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2.5 p-0" aria-label="当前视频" hidden={mainView !== 'player'}>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <h3 className="mb-0 line-clamp-2 w-full basis-full text-[15px] font-semibold">{video.title}</h3>
                <p className="my-1 text-xs text-muted-foreground">来源：{video.platform}</p>
                <p className="my-1 text-xs text-muted-foreground">作者：{video.author ?? '未知'}</p>
                <p className="my-1 text-xs text-muted-foreground">时长：{durationReliable ? formatTime(duration) : '不可用'}</p>
              </div>

              <div
                className="controlled-player"
                aria-label="受控播放器"
                aria-busy={playerSeekBusy}
                onKeyDown={handlePlayerKeyDown}
              >
                <div className="player-stage">
                  <div
                    ref={playerMountRef}
                    className="player-video-surface"
                    aria-label="视频播放画面"
                    aria-pressed={isPlaying}
                    role="button"
                    tabIndex={playerSeekBusy ? -1 : 0}
                    onClick={() => { if (!playerSeekBusy) togglePlayback() }}
                    onDoubleClick={() => { void toggleFullscreen() }}
                  />
                </div>
                {playerSeekBusy && (
                  <div
                    className="player-seek-overlay player-seek-overlay--workspace"
                    role="status"
                    aria-live="polite"
                    onPointerDown={(event) => { event.preventDefault(); event.stopPropagation() }}
                    onClick={(event) => { event.preventDefault(); event.stopPropagation() }}
                  >
                    <span className="player-seek-overlay-label">正在跳转…</span>
                  </div>
                )}
                <div className="player-controls player-controls-primary" aria-label="播放器主控制">
                  <div className="player-time">
                    <span>播放状态：{playbackStateLabels[playbackState]}</span>
                    <span>当前时间：{formatTime(progressScrub ?? currentTime)}</span>
                    <span>总时长：{durationReliable ? formatTime(duration) : '不可用'}</span>
                  </div>
                  <label className="progress-field">
                    播放进度
                    <div className="progress-timeline" aria-label="视频看点时间轴">
                    <input
                      type="range"
                      min="0"
                      max={durationReliable ? duration : 0}
                      step="1"
                      value={Math.min(progressSliderValue, duration)}
                      aria-label="播放进度"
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
                      const markerLabel = `视频看点标记：${formatTime(markerTime)} · ${highlight.title}${highlight.description ? ` · ${highlight.description}` : ''}`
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
                    aria-label="播放控制"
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
                            <div className="player-volume-popover" role="group" aria-label="音量调节" onClick={(event) => event.stopPropagation()}>
                              <input
                                type="range"
                                className="player-volume-popover-slider"
                                min="0"
                                max="1"
                                step="0.05"
                                value={volume}
                                aria-label="音量滑块"
                                onChange={(event) => changeVolume(Number(event.target.value))}
                              />
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      <button type="button" className="player-transport-btn" title="倒退 1 分钟" disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label="倒退 1 分钟" onClick={() => { skipPlayback(-60) }}>
                        <PlayerSkipBackIcon steps={2} />
                        <span className="player-transport-caption">1m</span>
                      </button>
                      <button type="button" className="player-transport-btn" title="倒退 10 秒" disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label="倒退 10 秒" onClick={() => { skipPlayback(-10) }}>
                        <PlayerSkipBackIcon />
                        <span className="player-transport-caption">10s</span>
                      </button>
                      <button
                        type="button"
                        className="player-transport-btn player-transport-toggle"
                        title={isPlaying ? '暂停播放' : '开始播放'}
                        disabled={replacingMedia || playerSeekBusy}
                        aria-label={isPlaying ? '暂停播放' : '开始播放'}
                        aria-pressed={isPlaying}
                        onClick={(event) => { event.stopPropagation(); togglePlayback() }}
                      >
                        {isPlaying ? <PlayerPauseIcon /> : <PlayerPlayIcon />}
                      </button>
                      <button type="button" className="player-transport-btn" title="前进 10 秒" disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label="前进 10 秒" onClick={() => { skipPlayback(10) }}>
                        <PlayerSkipForwardIcon />
                        <span className="player-transport-caption">10s</span>
                      </button>
                      <button type="button" className="player-transport-btn" title="前进 1 分钟" disabled={replacingMedia || playerSeekBusy || !durationReliable} aria-label="前进 1 分钟" onClick={() => { skipPlayback(60) }}>
                        <PlayerSkipForwardIcon steps={2} />
                        <span className="player-transport-caption">1m</span>
                      </button>
                      {supportsPlaybackRate() ? (
                        <button
                          type="button"
                          className="player-transport-btn"
                          title="播放速度"
                          disabled={replacingMedia}
                          aria-label="播放速度"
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
                          title={isFullscreen ? '退出全屏' : '进入全屏'}
                          disabled={replacingMedia}
                          aria-label={isFullscreen ? '退出全屏' : '进入全屏'}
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
                  {!durationReliable && <span className="player-limited">视频时长不可用，进度跳转受限</span>}
                </div>
              </div>
            </section>
          ) : null}
        </section>

        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-card p-0" aria-label="AI 助手区域">
          <div className="flex shrink-0 gap-0 border-b border-border bg-card px-2" role="tablist" aria-label="视频内容">
            {analysisTabs.map((tab, index) => <button key={tab.id} id={`tab-${tab.id}`} type="button" role="tab" aria-controls={`panel-${tab.id}`} aria-selected={analysisTab === tab.id} tabIndex={analysisTab === tab.id ? 0 : -1} className={cn('mb-[-1px] cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-3 py-2.5 text-xs text-muted-foreground hover:text-foreground/80', analysisTab === tab.id && 'border-accent font-medium text-foreground')} onClick={() => activateTab(tab.id)} onKeyDown={(event) => {
              const next = event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null
              if (next === null) return
              event.preventDefault()
              document.getElementById(`tab-${analysisTabs[next].id}`)?.focus()
            }}>{tab.label}</button>)}
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            {analysisTabs.map((tab) => <div key={tab.id} id={`panel-${tab.id}`} role="tabpanel" aria-labelledby={`tab-${tab.id}`} aria-busy={tab.id !== 'subtitle' && analysisPhase === 'analyzing'} tabIndex={0} hidden={analysisTab !== tab.id} className={cn('tab-viewport min-h-0 flex-1 overflow-x-hidden overscroll-y-contain p-3 [scrollbar-gutter:stable]', tab.id === 'note' ? 'note-tab-viewport flex flex-col overflow-hidden' : 'overflow-y-auto')}>
              {analysisTab === tab.id && (tab.id === 'subtitle' ? renderTranscript() : renderAnalysis())}
            </div>)}
            {analysisTab !== 'subtitle' && analysisPhase === 'analyzing' && <div className="absolute inset-0 z-[1] grid place-items-center bg-[rgb(24_24_24/88%)] text-xs text-muted-foreground" role="status">正在分析视频…</div>}
          </div>
        </section>
      </div>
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

function statusLabel(status: PlatformStatus) {
  return status === 'bound' ? '已绑定' : status === 'expired' ? '会话已过期' : '未绑定'
}

function analysisFailureMessage(cause: unknown): string {
  if (!(cause instanceof Error) || !cause.message) return 'AI 服务暂时不可用'
  const match = cause.message.match(/^Error invoking remote method '[^']+': (?:Error: )?(.+)$/s)
  return match?.[1]?.trim() || cause.message
}

function PlatformManagementPage({ services, onOpenPlatformBrowse, active }: {
  readonly services: ApplicationServices
  readonly onOpenPlatformBrowse: (platform: SupportedPlatform) => void
  readonly active?: boolean
}) {
  const [statuses, setStatuses] = useState<Record<SupportedPlatform, PlatformStatus>>({ Bilibili: 'unbound', YouTube: 'unbound' })
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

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
    if (!browser) return setError('平台浏览适配器尚未配置')
    try {
      setError('')
      setFeedback('')
      const session = await browser.login(platform)
      await sessionStoreFor(services).save(session)
      await refreshStatuses()
      setFeedback(`${platform} 绑定已确认`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : '平台绑定确认失败') }
  }

  async function unbind(platform: SupportedPlatform) {
    const browser = platformBrowserFor(services)
    try {
      setError('')
      setFeedback('')
      if (browser) await browser.unbind(platform)
      await sessionStoreFor(services).remove(platform)
      await refreshStatuses()
    } catch (cause) { setError(cause instanceof Error ? cause.message : '解除平台绑定失败') }
  }

  return <section className="p-0 px-5 py-4" aria-label="平台管理">
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">应用设置</p>
    <h2 className="m-0 text-lg font-semibold">平台管理</h2>
    <p className="text-xs text-muted-foreground">在工作区网页中登录与这里确认绑定共用同一份平台会话。登录后点「确认绑定」，或在工作区网页登录后返回此处查看状态。</p>
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    {feedback && <p role="status">{feedback}</p>}
    <div className="mt-3 grid gap-2">
      {supportedPlatforms.map((platform) => <Card key={platform}>
        <CardHeader className="p-3 pb-2">
          <CardTitle className="text-base">{platform}</CardTitle>
          <CardDescription>绑定状态：{statusLabel(statuses[platform])}</CardDescription>
        </CardHeader>
        <CardFooter className="flex flex-wrap justify-end gap-2 p-3 pt-0">
          <Button type="button" variant="secondary" size="sm" onClick={() => { onOpenPlatformBrowse(platform) }}>在工作区打开 {platform}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => { void confirmBinding(platform) }}>确认 {platform} 绑定</Button>
          {statuses[platform] !== 'unbound' && <Button type="button" variant="secondary" size="sm" onClick={() => { void unbind(platform) }}>解除 {platform} 绑定</Button>}
        </CardFooter>
      </Card>)}
    </div>
  </section>
}

function YouTubeProxySettingsPage() {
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
      setError('仅桌面应用可配置 YouTube 代理')
      return () => { active = false }
    }
    void bridge.get().then((loaded) => {
      if (!active) return
      setSettings(loaded)
      setReady(true)
    }).catch(() => {
      if (!active) return
      setError('加载 YouTube 代理设置失败')
      setReady(true)
    })
    return () => { active = false }
  }, [bridge])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bridge) return
    setSaving(true)
    setFeedback('')
    setError('')
    try {
      const saved = await bridge.save(settings)
      setSettings(saved)
      setFeedback('YouTube 代理已保存。请重新加载当前 YouTube 视频后生效。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'YouTube 代理保存失败')
    } finally {
      setSaving(false)
    }
  }

  return <section className="px-5 py-4" aria-label="YouTube 网络代理设置">
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">应用设置</p>
    <h2 className="m-0 text-lg font-semibold">YouTube 网络代理</h2>
    <p className="text-xs text-muted-foreground">访问 YouTube 公共视频、嵌入播放器与工作区 YouTube 网页时使用本机代理（例如 v2rayN 的 HTTP 端口 10808）。Bilibili 请求不走此代理。</p>
    <form className="mt-4 grid gap-4" onSubmit={(event) => { void save(event) }}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Checkbox
          id="proxy-enabled"
          checked={settings.enabled}
          disabled={!ready || saving || !bridge}
          onCheckedChange={(checked) => { setSettings((current) => ({ ...current, enabled: checked === true })); setFeedback('') }}
        />
        <Label htmlFor="proxy-enabled" className="cursor-pointer text-xs font-normal">为 YouTube 启用代理</Label>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="proxy-host" className="text-xs text-muted-foreground">代理地址</Label>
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
        <Label htmlFor="proxy-port" className="text-xs text-muted-foreground">端口</Label>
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
        <Label htmlFor="proxy-protocol" className="text-xs text-muted-foreground">协议</Label>
        <select
          id="proxy-protocol"
          className="rounded-md border border-border bg-input px-2.5 py-2 text-sm text-foreground"
          value={settings.protocol}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setSettings((current) => ({ ...current, protocol: event.target.value as YouTubeProxyProtocol })); setFeedback('') }}
        >
          <option value="http">HTTP（v2rayN 混合端口常用）</option>
          <option value="socks5">SOCKS5</option>
        </select>
      </div>
      <Button type="submit" disabled={!ready || saving || !bridge}>保存代理设置</Button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
  </section>
}

function SubtitlePreferencesPage({ preferences }: { readonly preferences: ApplicationServices['subtitlePreferences'] }) {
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
      if (!preferences) throw new Error('字幕偏好存储未配置')
      await preferences.save(preference)
      setFeedback('字幕偏好已保存')
    } catch {
      setError('字幕偏好保存失败，请重试；不影响视频播放')
    } finally {
      setSaving(false)
    }
  }

  return <section className="px-5 py-4" aria-label="字幕偏好设置">
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">应用设置</p>
    <h2 className="m-0 text-lg font-semibold">字幕偏好</h2>
    <p className="text-xs text-muted-foreground">下次加载视频生效，不会重新加载当前字幕或重新分析。</p>
    <p className="text-xs text-muted-foreground">偏好保存在本机，退出账户或清除工作区时保留。</p>
    <form className="mt-4 grid gap-4" onSubmit={(event) => { void save(event) }}>
      <label className="grid gap-1.5 text-xs text-muted-foreground">字幕偏好
        <select className="rounded-md border border-border bg-input px-2.5 py-2 text-sm text-foreground" value={preference} disabled={!ready || saving} onChange={(event) => { setPreference(event.target.value as SubtitlePreference); setFeedback('') }}>
          <option value="zh-CN">中文</option>
          <option value="en">English</option>
          <option value="platform-default">跟随平台默认（首个可用字幕）</option>
        </select>
      </label>
      <Button type="submit" disabled={!ready || saving}>保存字幕偏好</Button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}

function SettingsPage({ username, services, onLogout, section, onBeforeClearData }: { readonly onBeforeClearData: () => void; readonly section: 'account' | 'data'; readonly username: string; readonly services: ApplicationServices; readonly onLogout: () => void }) {
  const [error, setError] = useState('')

  async function clearLocalData() {
    if (!window.confirm('清除本地数据将删除最近工作区、分析结果、笔记对话和平台会话，且无法恢复。是否继续？')) return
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
    } catch (cause) { setError(cause instanceof Error ? cause.message : '清除本地数据失败') }
  }

  return <section className="px-5 py-4" aria-label="设置页面">
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">应用设置</p>
    <h2 className="m-0 text-lg font-semibold">{section === 'account' ? '账户' : '本地数据'}</h2>
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    <div className="mt-3">
      {section === 'account' && <><h3 className="m-0 mb-2 text-sm font-semibold">账户信息</h3>
      <p className="text-xs text-muted-foreground">当前本地用户：{username}</p>
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onLogout}>退出当前账户</Button></>}
      {section === 'data' && <div className="mt-5 border-t border-border pt-4">
        <h3 className="m-0 mb-1.5 text-sm font-semibold">本地数据</h3>
        <p className="max-w-[520px] text-xs text-muted-foreground">清除后，旧工作区、视频分析结果、笔记对话和平台会话都不会恢复。字幕偏好保留。</p>
        <Button type="button" variant="destructive" className="mt-2" onClick={() => { void clearLocalData() }}>清除本地数据</Button>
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

function Sidebar({ workspaceActive, settingsActive, onWorkspace, onOpenSettings, onOpenAccount, username }: {
  readonly workspaceActive: boolean
  readonly settingsActive: boolean
  readonly onWorkspace: () => void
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
  return <aside className="relative z-[2] flex flex-col items-center border-r border-border bg-card px-0 py-2" aria-label="应用导航">
    <AppLogoIcon />
    <nav className="mt-2 flex w-full flex-col items-center" aria-label="应用导航">
      <Button type="button" variant="ghost" size="icon" className={cn('my-0.5 h-[36px] w-[36px] [&_svg]:size-[18px] text-muted-foreground hover:bg-muted hover:text-muted-foreground', workspaceActive && 'bg-muted text-foreground')} aria-label={t('nav.workspace')} title={t('nav.workspace')} onClick={() => { onWorkspace(); setExpanded(false) }}><WorkspaceNavIcon /></Button>
      <div ref={disclosure} className="relative flex w-full justify-center" onKeyDown={(event) => {
        if (event.key === 'Escape') { setExpanded(false); settingsButton.current?.focus() }
      }}>
        <Button ref={settingsButton} type="button" variant="ghost" size="icon" className={cn('my-0.5 h-[36px] w-[36px] [&_svg]:size-[18px] text-muted-foreground hover:bg-muted hover:text-muted-foreground', settingsActive && 'bg-muted text-foreground')} aria-label={t('nav.settings')} title={t('nav.settings')} aria-expanded={expanded} aria-controls="settings-submenu" onClick={(event) => { event.stopPropagation(); setExpanded((open) => !open) }}><SettingsNavIcon /></Button>
        {expanded && <div id="settings-submenu" className="absolute left-11 top-0 z-10 grid w-[148px] gap-0.5 rounded-md border border-border bg-popover p-1 shadow-xl" aria-label={t('settings.submenu')}>
          {settingsSections.map((item) => (
            <Button type="button" variant="ghost" key={item.id} className="h-auto w-full justify-start px-2.5 py-2 text-xs" onClick={() => { onOpenSettings(item.id); setExpanded(false); settingsButton.current?.focus() }}>{item.label}</Button>
          ))}
        </div>}
      </div>
    </nav>
    <Button type="button" variant="ghost" size="icon" className="mt-auto h-[36px] w-[36px] [&_svg]:size-[18px] text-muted-foreground" aria-label={`账户：${username}`} title={`账户：${username}`} onClick={() => { onOpenAccount(); setExpanded(false) }}><AccountNavIcon /></Button>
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

  const workspaceActive = !settingsOpen
  const settingsActive = settingsOpen

  useEffect(() => subscribeUiLocaleSync(), [])

  function openWorkspace() {
    setSettingsOpen(false)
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
    setSession(null)
    setSettingsOpen(false)
    setBrowseRequest(null)
  }

  if (!session) return <LoginPage onLogin={login} />

  return (
    <main className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background p-0">
      <div className="grid min-h-0 flex-1 grid-cols-[48px_minmax(0,1fr)] gap-0">
        <Sidebar
          workspaceActive={workspaceActive}
          settingsActive={settingsActive}
          onWorkspace={openWorkspace}
          onOpenSettings={openSettings}
          onOpenAccount={() => openSettings('account')}
          username={session.username}
        />
        <div className="relative min-h-0 min-w-0 overflow-hidden bg-background">
          <WorkspacePage
            services={resolvedServices}
            initialVideo={workspaceVideo}
            onVideoLoaded={setWorkspaceVideo}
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
