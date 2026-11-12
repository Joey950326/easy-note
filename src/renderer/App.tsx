import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type FormEvent, type KeyboardEvent } from 'react'
import type { AnalysisResult, ApplicationServices, NoteConversationMessage, PlatformSession, PlayerBoundary, PlayerPlaybackState, SubtitleOption, SubtitlePreference, SupportedPlatform, TranscriptText, VideoNote, VideoReference } from '../application/ports'
import { formatVideoNoteMarkdown, noteExportFilename } from '../application/note-export'
import { ElectronPlatformSessionStore, ElectronWorkspacePersistence, LocalStoragePlatformSessionStore } from '../application/persistence'
import { loadSubtitlePreference } from '../application/subtitle-preferences'
import { BilibiliSubtitleError, isBilibiliVideoUrl } from '../platform/bilibili'
import { isYouTubeVideoUrl } from '../platform/youtube'
import './app.css'

const rememberedSessionKey = 'easy-note.local-session'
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

type AppPage = 'workspace' | 'browse' | 'account' | 'data' | 'subtitles'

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
    <main className="app-shell auth-shell">
      <section className="login-panel" aria-label="本地用户登录">
        <p className="eyebrow">本地视频笔记工作区</p>
        <h1>登录 Easy Note</h1>
        <p className="login-intro">使用本地账号进入视频工作区。</p>
        <form className="login-form" onSubmit={submit}>
          <label>
            用户名
            <input
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label>
            密码
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <label className="remember-option">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            记住登录状态
          </label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" className="primary-button">登录</button>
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

const playbackStateLabels: Record<PlayerPlaybackState, string> = {
  idle: 'idle', loading: 'loading', ready: 'ready', playing: 'playing', paused: 'paused', seeking: 'seeking', ended: 'ended', error: 'error', limited: 'limited', buffering: 'buffering',
}

type AnalysisTab = 'subtitle' | 'highlights' | 'note'
const analysisTabs: readonly { id: AnalysisTab; label: string }[] = [{ id: 'subtitle', label: '字幕' }, { id: 'highlights', label: '视频看点' }, { id: 'note', label: '视频笔记' }]

function noteSections(note: AnalysisResult['note']): VideoNote {
  if (typeof note !== 'string') return note
  return { overview: note, keyPoints: [], actionItems: [], summary: note }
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

function WorkspacePage({ services, selectedVideo, selectedSessionContext, initialVideo, onVideoLoaded, settingsContent }: { readonly settingsContent?: (invalidate: () => void) => ReactNode; readonly services: ApplicationServices; readonly selectedVideo: VideoReference | null; readonly selectedSessionContext?: PlatformSession['sessionContext']; readonly initialVideo: VideoReference | null; readonly onVideoLoaded: (video: VideoReference) => void }) {
  const [videoUrl, setVideoUrl] = useState(initialVideo?.url ?? '')
  const [video, setVideo] = useState<VideoReference | null>(initialVideo)
  const [transcript, setTranscript] = useState<TranscriptText | null>(null)
  const [subtitleOptions, setSubtitleOptions] = useState<readonly SubtitleOption[]>([])
  const [subtitleSelection, setSubtitleSelection] = useState('')
  const [subtitleRefreshing, setSubtitleRefreshing] = useState(false)
  const [duration, setDuration] = useState(0)
  const [durationReliable, setDurationReliable] = useState(false)
  const durationReliableRef = useRef(false)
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
  const generation = useRef(0)
  const analysisGeneration = useRef(0)
  const conversationGeneration = useRef(0)
  const playerAction = useRef(0)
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
  }

  function resetLoadedVideoContent() {
    setTranscript(null)
    setSubtitleOptions([])
    setSubtitleSelection('')
    setSubtitleError('')
    clearAnalysisContent()
  }

  function confirmContentReset(message = '当前视频已有笔记，继续加载或刷新将清除当前字幕、视频看点和视频笔记。是否继续？'): boolean {
    if (!analysisResult) return true
    return window.confirm(message)
  }

  function invalidateAnalysis() {
    playerAction.current += 1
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
    setLoading(false)
  }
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
      if (durationReliableRef.current) setCurrentTime(Math.max(0, seconds))
    })
  }, [services.player])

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
    const currentPlayback = playback.current
    setPlaybackState('loading')
    if (!automatic) setError('')
    try {
      const wasMounted = Boolean(playerUnmount.current)
      if (ownsPlayer()) playerUnmount.current?.()
      playerUnmount.current = undefined
      await services.player.load(currentPlayback.video, currentPlayback.sessionContext)
      const [playerDuration, nextCurrentTime] = await Promise.all([services.player.duration(), services.player.currentTime()])
      if (requestGeneration !== generation.current) return
      const hasReliableDuration = (Number.isFinite(playerDuration) && playerDuration > 0) || (Number.isFinite(currentPlayback.video.duration) && (currentPlayback.video.duration ?? 0) > 0)
      setDuration(Math.max(0, hasReliableDuration ? playerDuration || currentPlayback.video.duration || 0 : 0))
      durationReliableRef.current = hasReliableDuration
      setDurationReliable(hasReliableDuration)
      setCurrentTime(hasReliableDuration ? Math.max(0, nextCurrentTime) : 0)
      if (wasMounted) setPlayerRevision((revision) => revision + 1)
      setPlaybackState(hasReliableDuration ? 'paused' : 'limited')
      setError('')
    } catch (cause) {
      if (requestGeneration !== generation.current) return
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
    if (!video || !services.platform.getTranscript || subtitleRefreshing || replacingMedia || !confirmContentReset()) return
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
      if (!skipResetConfirmation && !confirmContentReset()) return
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
                } catch (recoveryCause) {
                  const message = recoveryCause instanceof Error ? recoveryCause.message : '播放器恢复失败'
                  throw new Error(`${firstFailure instanceof Error ? firstFailure.message : '视频加载失败'}；恢复原视频失败：${message}，请重新加载`)
                }
              }
              throw new Error(`${firstFailure instanceof Error ? firstFailure.message : '视频加载失败'}；自动恢复失败，请重试播放`)
            }
          }
          return loadedPlayer!
        } finally {
          if (requestGeneration !== generation.current && ownsPlayer()) await services.player.close?.()
        }
      })
      mediaOperation.current = operation.then(() => undefined, () => undefined)
      const loadedPlayback = await operation
      if (!loadedPlayback || requestGeneration !== generation.current) return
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
      setVideoUrl(nextVideo.url)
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
    if (selectedVideo) void loadVideoReference(selectedVideo, selectedSessionContext)
  }, [selectedSessionContext, selectedVideo])

  useEffect(() => {
    if (selectedVideo || initialVideo || !services.persistence?.loadWorkspace) return
    let active = true
    const snapshotGeneration = generation.current
    void services.persistence.loadWorkspace().then(async (snapshot) => {
      if (!active || !snapshot || snapshotGeneration !== generation.current) return
      setVideo(snapshot.video)
      setVideoUrl(snapshot.video.url)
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
  }, [initialVideo, onVideoLoaded, selectedVideo, services.persistence, services.player])

  async function loadVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const url = videoUrl.trim()
    if (!url) {
      setError('请输入视频 URL')
      return
    }
    if (!confirmContentReset()) return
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
      setError(cause instanceof Error && cause.message ? cause.message : '视频 URL 无效或平台不支持')
    } finally {
      if (requestGeneration === generation.current) {
        waitingForTranscript.current = null
        finishMediaReplacement(requestGeneration)
        setLoading(false)
      }
    }
  }

  async function runPlayerAction(action: (isCurrent: () => boolean) => Promise<void>) {
    if (mediaReplacementGeneration.current !== null) return
    const token = ++playerAction.current
    const isCurrent = () => token === playerAction.current && mediaReplacementGeneration.current === null
    try {
      setError('')
      await action(isCurrent)
      if (!isCurrent()) return
      const seconds = await services.player.currentTime()
      if (isCurrent()) setCurrentTime(Math.max(0, seconds))
    } catch (cause) {
      // A retired action cannot write into another action/media's workspace.
      if (!isCurrent()) return
      const message = cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' && cause.message ? cause.message : '播放器操作失败'
      setPlaybackState('error')
      setError(message)
      if (playingRef.current) void recoverPlayback(true, message)
    }
  }

  function clampTime(seconds: number) {
    const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
    return duration > 0 ? Math.min(safe, duration) : safe
  }

  async function seekTo(seconds: number) {
    const target = clampTime(seconds)
    await runPlayerAction(async (isCurrent) => {
      await services.player.seek(target)
    })
  }

  async function seekAndPlay(seconds: number) {
    const target = clampTime(seconds)
    await runPlayerAction(async (isCurrent) => {
      await services.player.seek(target)
      if (!isCurrent()) return
      await services.player.play()
      if (isCurrent()) {
        playingRef.current = true
        setIsPlaying(true)
        setControlsVisible(true)
        scheduleControlsHide()
      }
    })
  }

  function togglePlayback() {
    if (mediaReplacementGeneration.current !== null) return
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
        if (nextPlaying) {
          setControlsVisible(true)
          scheduleControlsHide()
        } else {
          clearControlsHideTimer()
          setControlsVisible(true)
        }
      }
    })
  }

  function analyzeVideo(regenerate = false, inputVideo = video, inputTranscript = transcript) {
    if (analysisRequest.current) return analysisRequest.current
    if (!inputVideo || !inputTranscript) return
    const currentInput = inputVideo === video && inputTranscript === transcript
    if (!regenerate && currentInput && (analysisResult || analysisPhase === 'failed')) return
    if (regenerate && analysisResult && !confirmContentReset('当前视频已有笔记，重新生成将覆盖当前笔记。是否继续？')) return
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
        const message = cause instanceof Error && cause.message ? cause.message : 'AI 服务暂时不可用'
        setAnalysisError(`分析失败：${message}`)
        setAnalysisPhase('failed')
      } finally {
        if (requestGeneration === analysisGeneration.current) analysisRequest.current = null
      }
    })()
    analysisRequest.current = request
    return request
  }

  function activateTab(tab: AnalysisTab) {
    setAnalysisTab(tab)
    // Visible A subtitles are not the pending replacement's transcript.
    waitingForTranscript.current = tab !== 'subtitle' && loading ? generation.current : null
    if (tab !== 'subtitle' && !loading) void analyzeVideo()
  }

  async function askQuestion(questionToAsk: string) {
    const trimmedQuestion = questionToAsk.trim()
    if (!trimmedQuestion) {
      setConversationError('请输入问题')
      return
    }
    if (!video || !transcript) {
      setConversationError('请先加载带字幕的视频')
      return
    }
    if (!services.ai.ask) {
      setConversationError('AI 对话服务尚未配置')
      return
    }
    const requestGeneration = conversationGeneration.current
    setConversationError('')
    setConversationLoading(true)
    try {
      const answer = await services.ai.ask({ video, transcript: transcript.text, question: trimmedQuestion, history: conversation })
      if (requestGeneration !== conversationGeneration.current) return
      const nextConversation = [...conversation, { role: 'user' as const, content: trimmedQuestion }, { role: 'assistant' as const, content: answer }]
      setConversation(nextConversation)
      if (services.persistence?.saveConversation) await services.persistence.saveConversation(video, nextConversation)
      setQuestion('')
      setLastQuestion('')
    } catch (cause) {
      if (requestGeneration !== conversationGeneration.current) return
      const message = cause instanceof Error && cause.message ? cause.message : 'AI 服务暂时不可用'
      setLastQuestion(trimmedQuestion)
      setConversationError(`对话失败：${message}`)
    } finally {
      if (requestGeneration === conversationGeneration.current) setConversationLoading(false)
    }
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void askQuestion(question)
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
    return <section className="transcript-panel" aria-label="字幕文本">
      {transcript ? <>
        {subtitleError && <p role="alert">本次字幕刷新失败：{subtitleError}。以下为上次加载字幕。</p>}
        <div className="transcript-heading">
          <h4>字幕文本</h4>
          <div className="transcript-actions">
            <span>字幕语言：{transcript.language}</span>
            {subtitleOptions.length > 1 && <label className="subtitle-selector">
              <span className="visually-hidden">切换字幕</span>
              <select aria-label="字幕语言" value={subtitleSelection} disabled={replacingMedia || subtitleRefreshing} onChange={(event) => { setSubtitleSelection(event.target.value); void refreshSubtitle(event.target.value) }}>
                {subtitleOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>}
            <button type="button" className="player-button" disabled={replacingMedia || subtitleRefreshing} onClick={() => { void refreshSubtitle() }}>刷新字幕</button>
          </div>
        </div>
        <ol className="transcript-cues">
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

  function renderAnalysis() {
    if (!transcript) return video
      ? <div className="assistant-empty-state"><span className="assistant-icon" aria-hidden="true">✦</span><h3>{loading ? '等待字幕' : '无法分析此视频'}</h3><p>{loading ? '正在加载字幕…' : subtitleError || '视频没有可用字幕'}</p><button type="button" className="primary-button analysis-button" disabled>需要字幕才能分析</button></div>
      : <div className="assistant-empty-state"><span className="assistant-icon" aria-hidden="true">✦</span><h3>等待视频</h3><p>选择带字幕的视频后，可以生成视频看点和视频笔记。</p></div>
    const note = analysisResult ? noteSections(analysisResult.note) : null
    return <div className={`analysis-panel ${analysisTab === 'note' ? 'note-analysis-panel' : ''}`} inert={analysisPhase === 'analyzing' ? true : undefined}>
      {analysisTab === 'note' && <div className="subtitle-language">实际使用字幕：{transcript.language}</div>}
      {analysisTab === 'note' && analysisResult && <button type="button" className="primary-button analysis-button" onClick={() => { void analyzeVideo(true) }}>重新生成视频笔记</button>}
      {analysisError && <div className="analysis-error" role="alert">{analysisError}<button type="button" className="player-button" onClick={() => { void analyzeVideo(true) }}>重试分析</button></div>}
      {analysisResult && note && <>
        {analysisTab === 'highlights' ? <section aria-label="视频看点结果" className="analysis-result">
          <div className="analysis-result-heading"><h3>视频看点</h3><button type="button" className="player-button" disabled={analysisPhase === 'analyzing'} onClick={() => { void analyzeVideo(true) }}>刷新</button></div>
          {analysisResult.highlights.length === 0 ? <p>AI 没有生成可用看点。</p> : <ol className="highlight-list">{[...analysisResult.highlights].sort((left, right) => left.startTime - right.startTime).slice(0, 10).map((highlight, index) => <li key={`${highlight.startTime}-${index}`}><button type="button" className="highlight-item" disabled={replacingMedia} onClick={() => { void seekAndPlay(highlight.startTime) }}><span className="highlight-time">{formatTime(clampTime(highlight.startTime))}</span><span><strong>{highlight.title}</strong><small>{highlight.description}</small></span></button></li>)}</ol>}
        </section> : <section aria-label="视频笔记结果" className="analysis-result note-result">
          <h3>原始视频笔记</h3><h4>视频概览</h4><p>{note.overview}</p><h4>核心观点</h4>{note.keyPoints.length ? <ul>{note.keyPoints.map((point, index) => <li key={`${point.timestamp ?? 'point'}-${index}`}>{point.timestamp !== undefined && <button type="button" className="note-timestamp" disabled={replacingMedia} onClick={() => { void seekTo(point.timestamp!) }}>{formatTime(point.timestamp)}</button>} {point.text}</li>)}</ul> : <p>暂无核心观点。</p>}<h4>行动清单</h4>{note.actionItems.length ? <ul>{note.actionItems.map((item) => <li key={item}>{item}</li>)}</ul> : <p>暂无行动项。</p>}<h4>一句话总结</h4><p>{note.summary}</p>
        </section>}
        {analysisTab === 'note' && <button type="button" className="primary-button complete-note-button" onClick={() => { void openCompleteNote() }}>查看完整内容</button>}
      </>}
      {analysisTab === 'note' && analysisResult && <section className="note-conversation note-conversation-docked" aria-label="笔记对话">
        <div className="conversation-heading">
          <div><h3>笔记对话</h3><p>追问只会生成独立回答，不会修改原始视频笔记。</p></div>
        </div>
        {conversation.length > 0 && <ol className="conversation-messages">
          {conversation.map((message, index) => <li key={`${message.role}-${index}`} className={`conversation-message ${message.role}`}><strong>{message.role === 'user' ? '你的问题' : 'AI 回答'}</strong><p>{message.content}</p></li>)}
        </ol>}
        <form className="conversation-form" onSubmit={submitQuestion}>
          <label>
            向 AI 提问
            <textarea aria-label="向 AI 提问" rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="围绕当前视频继续提问" />
          </label>
          <button type="submit" className="primary-button" disabled={conversationLoading}>{conversationLoading ? '回答中…' : '发送问题'}</button>
        </form>
        {conversationError && <div className="conversation-error" role="alert">{conversationError}{lastQuestion && <button type="button" className="player-button" onClick={() => { void askQuestion(lastQuestion) }}>重试提问</button>}</div>}
      </section>}
    </div>
  }

  const completeNote = analysisResult ? noteSections(analysisResult.note) : null
  const timelineHighlights = analysisResult
    ? [...analysisResult.highlights].sort((left, right) => left.startTime - right.startTime).slice(0, 10)
    : []
  const [hoveredHighlight, setHoveredHighlight] = useState<string | null>(null)
  const [controlsVisible, setControlsVisible] = useState(true)
  const controlsHideTimer = useRef<number | null>(null)

  function clearControlsHideTimer() {
    if (controlsHideTimer.current === null) return
    window.clearTimeout(controlsHideTimer.current)
    controlsHideTimer.current = null
  }

  function scheduleControlsHide() {
    clearControlsHideTimer()
    if (!playingRef.current) return
    controlsHideTimer.current = window.setTimeout(() => {
      controlsHideTimer.current = null
      setControlsVisible(false)
    }, 2500)
  }

  function revealControls() {
    setControlsVisible(true)
    scheduleControlsHide()
  }

  useEffect(() => {
    clearControlsHideTimer()
    if (playbackState === 'playing') scheduleControlsHide()
    else setControlsVisible(true)
    return clearControlsHideTimer
  }, [playbackState])

  useEffect(() => clearControlsHideTimer, [])

  function isPlayerControlTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && target.closest('button, input, textarea, select, video, iframe, webview, [contenteditable="true"]') !== null
  }

  function handlePlayerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isPlayerControlTarget(event.target)) return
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
    <section className="workspace" aria-label="视频工作区">
      <div className="workspace-grid">
        <section className="video-area" aria-label="视频区域">
          <form className="video-load-form" onSubmit={loadVideo}>
            <label className="video-url-field">
              视频 URL
              <input
                type="url"
                placeholder="粘贴 Bilibili 或 YouTube 视频链接"
                value={videoUrl}
                onChange={(event) => setVideoUrl(event.target.value)}
              />
            </label>
            <button type="submit" className="primary-button" disabled={loading}>
              {loading ? '加载中…' : '加载视频'}
            </button>
          </form>
          {error && <p className="video-error" role="alert">{error}{playbackState === 'error' && (playback.current || failedVideoLoad.current) && <button type="button" className="player-button" onClick={() => {
            const failedLoad = failedVideoLoad.current
            if (failedLoad) {
              failedVideoLoad.current = null
              void loadVideoReference(failedLoad.video, failedLoad.sessionContext)
              return
            }
            recoveryAttempt.current = 0
            void recoverPlayback(false)
          }}>重试播放</button>}</p>}
          {video ? (
            <section className="current-video" aria-label="当前视频">
              <div className="video-metadata">
                <h3>{video.title}</h3>
                <p>来源：{video.platform}</p>
                <p>作者：{video.author ?? '未知'}</p>
                <p>时长：{durationReliable ? formatTime(duration) : '不可用'}</p>
              </div>

              <div
                className="controlled-player"
                aria-label="受控播放器"
                onMouseEnter={revealControls}
                onMouseMove={revealControls}
                onKeyDown={handlePlayerKeyDown}
              >
                <div
                  ref={playerMountRef}
                  className="player-video-surface"
                  aria-label="视频播放画面"
                  aria-pressed={isPlaying}
                  role="button"
                  tabIndex={0}
                  onClick={togglePlayback}
                  onDoubleClick={() => { void toggleFullscreen() }}
                />
                <div className="player-controls" aria-label="播放器控制层" aria-hidden={!controlsVisible} data-visible={controlsVisible ? 'true' : 'false'}>
                  <div className="player-time">
                    <span>播放状态：{playbackStateLabels[playbackState]}</span>
                    <span>当前时间：{formatTime(currentTime)}</span>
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
                      value={Math.min(currentTime, duration)}
                      aria-label="播放进度"
                      disabled={replacingMedia || !durationReliable || playbackState === 'limited'}
                      onChange={(event) => { void seekTo(Number(event.target.value)) }}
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
                  {!durationReliable && <span className="player-limited">视频时长不可用，进度跳转受限</span>}
                  <div className="player-extra-controls" onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
                    <label className="volume-control">
                      音量
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={volume}
                        aria-label="音量"
                        disabled={replacingMedia || !supportsVolume()}
                        onChange={(event) => changeVolume(Number(event.target.value))}
                      />
                    </label>
                    <button type="button" className="player-button" aria-label={muted ? '取消静音' : '静音'} disabled={replacingMedia || !supportsMuted()} onClick={toggleMuted}>{muted ? '取消静音' : '静音'}</button>
                    <label className="rate-control">
                      倍速
                      <select aria-label="播放速度" value={String(playbackRate)} disabled={replacingMedia || !supportsPlaybackRate()} onChange={(event) => changePlaybackRate(Number(event.target.value))}>
                        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => <option key={rate} value={rate}>{rate}x</option>)}
                      </select>
                    </label>
                    <button type="button" className="player-button" aria-label={isFullscreen ? '退出全屏' : '进入全屏'} disabled={replacingMedia || !supportsFullscreen()} onClick={() => { void toggleFullscreen() }}>{isFullscreen ? '退出全屏' : '全屏'}</button>
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <div className="video-empty-state">
              <span className="placeholder-icon" aria-hidden="true">▶</span>
              <h3>准备开始</h3>
              <p>粘贴视频链接，开始创建你的学习工作区。</p>
            </div>
          )}
        </section>

        <section className="assistant-area" aria-label="AI 助手区域">
          {settingsContent ? <div className="tab-body"><div className="tab-viewport" tabIndex={0}>{settingsContent(invalidateAnalysis)}</div></div> : <>
          <div className="analysis-tabs" role="tablist" aria-label="视频内容">
            {analysisTabs.map((tab, index) => <button key={tab.id} id={`tab-${tab.id}`} type="button" role="tab" aria-controls={`panel-${tab.id}`} aria-selected={analysisTab === tab.id} tabIndex={analysisTab === tab.id ? 0 : -1} className={`analysis-tab ${analysisTab === tab.id ? 'active' : ''}`} onClick={() => activateTab(tab.id)} onKeyDown={(event) => {
              const next = event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null
              if (next === null) return
              event.preventDefault()
              document.getElementById(`tab-${analysisTabs[next].id}`)?.focus()
            }}>{tab.label}</button>)}
          </div>
          <div className="tab-body">
            {analysisTabs.map((tab) => <div key={tab.id} id={`panel-${tab.id}`} role="tabpanel" aria-labelledby={`tab-${tab.id}`} aria-busy={tab.id !== 'subtitle' && analysisPhase === 'analyzing'} tabIndex={0} hidden={analysisTab !== tab.id} className={`tab-viewport ${tab.id === 'note' ? 'note-tab-viewport' : ''}`}>
              {analysisTab === tab.id && (tab.id === 'subtitle' ? renderTranscript() : renderAnalysis())}
            </div>)}
            {analysisTab !== 'subtitle' && analysisPhase === 'analyzing' && <div className="tab-loading" role="status">正在分析视频…</div>}
          </div>
          </>}
        </section>
      </div>
      <div className="boundary-list" aria-label="可替换服务边界">
        <span>平台：{services.platform.name}</span>
        <span>播放器：{services.player.name}</span>
        <span>AI：{services.ai.name}</span>
      </div>
    </section>
  )
}

async function sessionContextForUrl(services: ApplicationServices, url: string): Promise<PlatformSession['sessionContext']> {
  const platform = isBilibiliVideoUrl(url) ? 'Bilibili' : isYouTubeVideoUrl(url) ? 'YouTube' : null
  if (!platform) return undefined
  const session = await readPlatformSession(services, platform)
  return session?.sessionContext
}

function sessionStoreFor(services: ApplicationServices) {
  if (services.platformSessionStore) return services.platformSessionStore
  if (window.easyNote?.platformSession) return new ElectronPlatformSessionStore(window.easyNote.platformSession)
  return new LocalStoragePlatformSessionStore()
}

async function readPlatformSession(services: ApplicationServices, platform: SupportedPlatform): Promise<PlatformSession | null> {
  const browserSession = services.platformBrowser ? await services.platformBrowser.getSession(platform) : null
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

function PlatformBrowsePage({ services, onSelectedVideo }: {
  readonly services: ApplicationServices
  readonly onSelectedVideo: (video: VideoReference, sessionContext?: PlatformSession['sessionContext']) => void
}) {
  const browser = services.platformBrowser
  const [statuses, setStatuses] = useState<Record<SupportedPlatform, PlatformStatus>>({ Bilibili: 'unbound', YouTube: 'unbound' })
  const [error, setError] = useState('')

  async function refreshStatuses() {
    const next = await Promise.all(supportedPlatforms.map(async (platform) => [platform, platformStatus(await readPlatformSession(services, platform))] as const))
    setStatuses(Object.fromEntries(next) as Record<SupportedPlatform, PlatformStatus>)
  }

  useEffect(() => { void refreshStatuses() }, [services.platformBrowser, services.platformSessionStore])

  async function open(platform: SupportedPlatform) {
    if (!browser) return setError('平台浏览适配器尚未配置')
    try { setError(''); await browser.open(platform) } catch (cause) { setError(cause instanceof Error ? cause.message : '平台页面打开失败') }
  }

  async function login(platform: SupportedPlatform) {
    if (!browser) return setError('平台浏览适配器尚未配置')
    try {
      setError('')
      const session = await browser.login(platform)
      await sessionStoreFor(services).save(session)
      await refreshStatuses()
    } catch (cause) { setError(cause instanceof Error ? cause.message : '平台登录失败') }
  }

  async function unbind(platform: SupportedPlatform) {
    try {
      setError('')
      if (browser) await browser.unbind(platform)
      await sessionStoreFor(services).remove(platform)
      await refreshStatuses()
    } catch (cause) { setError(cause instanceof Error ? cause.message : '解除平台绑定失败') }
  }

  async function select(platform: SupportedPlatform) {
    if (!browser) return setError('平台浏览适配器尚未配置')
    try {
      setError('')
      const session = await readPlatformSession(services, platform)
      if (session?.expired || (session?.expiresAt !== undefined && session.expiresAt <= Date.now())) {
        setStatuses((current) => ({ ...current, [platform]: 'expired' }))
      }
      const selectedVideo = await browser.selectVideo(platform)
      // 平台浏览只保证返回页面身份；再通过平台边界解析元数据，补齐 Bilibili cid 等字幕所需字段。
      const video = await services.platform.openVideo(selectedVideo.url, session?.sessionContext)
      onSelectedVideo({ ...selectedVideo, ...video }, session?.sessionContext)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '平台视频选择失败')
      await refreshStatuses()
    }
  }

  return <section className="settings-page platform-browser-page" aria-label="平台浏览页面">
    <p className="section-kicker">应用内视频浏览</p>
    <h2>平台浏览</h2>
    <p className="browser-intro">平台浏览窗口会复用本机登录会话。在窗口内完成网页登录或打开视频详情页后，关闭窗口即确认；关闭非视频页面会显示明确提示。</p>
    {error && <p className="video-error" role="alert">{error}</p>}
    <div className="platform-card-list">
      {supportedPlatforms.map((platform) => <article className="platform-card" key={platform}>
        <div><h3>{platform}</h3><p>绑定状态：{statusLabel(statuses[platform])}</p></div>
        <div className="platform-actions">
          <button type="button" className="player-button" onClick={() => { void open(platform) }}>打开 {platform}</button>
          <button type="button" className="player-button" onClick={() => { void login(platform) }}>登录 {platform}</button>
          <button type="button" className="primary-button" onClick={() => { void select(platform) }}>选择 {platform} 视频</button>
          {statuses[platform] !== 'unbound' && <button type="button" className="player-button" onClick={() => { void unbind(platform) }}>解除 {platform} 绑定</button>}
        </div>
      </article>)}
    </div>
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

  return <section className="settings-page" aria-label="字幕偏好设置">
    <p className="section-kicker">应用设置</p>
    <h2>字幕偏好</h2>
    <p>下次加载视频生效，不会重新加载当前字幕或重新分析。</p>
    <p>偏好保存在本机，退出账户或清除工作区时保留。</p>
    <form className="login-form" onSubmit={(event) => { void save(event) }}>
      <label>字幕偏好
        <select value={preference} disabled={!ready || saving} onChange={(event) => { setPreference(event.target.value as SubtitlePreference); setFeedback('') }}>
          <option value="zh-CN">中文</option>
          <option value="en">English</option>
          <option value="platform-default">跟随平台默认（首个可用字幕）</option>
        </select>
      </label>
      <button type="submit" className="primary-button" disabled={!ready || saving}>保存字幕偏好</button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}

function SettingsPage({ username, services, onLogout, section, onBeforeClearData }: { readonly onBeforeClearData: () => void; readonly section: 'account' | 'data'; readonly username: string; readonly services: ApplicationServices; readonly onLogout: () => void }) {
  const browser = services.platformBrowser
  const [error, setError] = useState('')

  async function clearLocalData() {
    if (!window.confirm('清除本地数据将删除最近工作区、分析结果、笔记对话和平台会话，且无法恢复。是否继续？')) return
    onBeforeClearData()
    try {
      setError('')
      if (services.persistence?.clearData) await services.persistence.clearData()
      await Promise.all(supportedPlatforms.map(async (platform) => {
        if (browser) await browser.unbind(platform).catch(() => undefined)
        await sessionStoreFor(services).remove(platform)
      }))
      onLogout()
    } catch (cause) { setError(cause instanceof Error ? cause.message : '清除本地数据失败') }
  }

  return <section className="settings-page" aria-label="设置页面">
    <p className="section-kicker">应用设置</p>
    <h2>{section === 'account' ? '账户' : '本地数据'}</h2>
    {error && <p className="video-error" role="alert">{error}</p>}
    <div className="settings-placeholder">
      {section === 'account' && <><h3>账户信息</h3>
      <p>当前本地用户：{username}</p>
      <button type="button" className="logout-button settings-logout" onClick={onLogout}>退出当前账户</button></>}
      {section === 'data' && <div className="settings-danger-zone">
        <h3>本地数据</h3>
        <p>清除后，旧工作区、视频分析结果、笔记对话和平台会话都不会恢复。字幕偏好保留。</p>
        <button type="button" className="danger-button" onClick={() => { void clearLocalData() }}>清除本地数据</button>
      </div>}
    </div>
  </section>
}

function Sidebar({ page, onPageChange, username }: {
  readonly page: AppPage
  readonly onPageChange: (nextPage: AppPage) => void
  readonly username: string
}) {
  const [expanded, setExpanded] = useState(false)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const disclosure = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (disclosure.current && !disclosure.current.contains(event.target as Node)) setExpanded(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])
  return <aside className="sidebar" aria-label="应用导航">
    <span className="brand-mark" aria-hidden="true">E</span>
    <nav aria-label="应用导航">
      <button type="button" className={`nav-item ${page === 'workspace' ? 'active' : ''}`} aria-label="视频助手" title="视频助手" onClick={() => { onPageChange('workspace'); setExpanded(false) }}><span aria-hidden="true">▶</span></button>
      <div ref={disclosure} className="settings-disclosure" onKeyDown={(event) => {
        if (event.key === 'Escape') { setExpanded(false); settingsButton.current?.focus() }
      }}>
        <button ref={settingsButton} type="button" className={`nav-item ${page !== 'workspace' ? 'active' : ''}`} aria-label="设置" title="设置" aria-expanded={expanded} aria-controls="settings-submenu" onClick={() => setExpanded(!expanded)}><span aria-hidden="true">⚙</span></button>
        {expanded && <div id="settings-submenu" className="settings-submenu" aria-label="设置子菜单">
          {([{ page: 'browse', label: '平台浏览' }, { page: 'account', label: '账户' }, { page: 'data', label: '本地数据' }, { page: 'subtitles', label: '字幕偏好' }] as const).map((item) => <button type="button" key={item.page} onClick={() => { onPageChange(item.page); setExpanded(false); settingsButton.current?.focus() }}>{item.label}</button>)}
        </div>}
      </div>
    </nav>
    <button type="button" className="nav-item sidebar-user" aria-label={`账户：${username}`} title={`账户：${username}`} onClick={() => onPageChange('account')}><span aria-hidden="true">◎</span></button>
  </aside>
}

export function EasyNoteApp({ services }: EasyNoteAppProps) {
  const resolvedServices = useMemo<ApplicationServices>(() => {
    if (services.persistence || !window.easyNote?.workspacePersistence) return services
    return { ...services, persistence: new ElectronWorkspacePersistence(window.easyNote.workspacePersistence) }
  }, [services])
  const [session, setSession] = useState<LocalSession | null>(() => loadRememberedSession())
  const [page, setPage] = useState<AppPage>('workspace')
  const [selectedVideo, setSelectedVideo] = useState<VideoReference | null>(null)
  const [selectedSessionContext, setSelectedSessionContext] = useState<PlatformSession['sessionContext']>()
  const [workspaceVideo, setWorkspaceVideo] = useState<VideoReference | null>(null)

  function login(username: string, password: string, remember: boolean) {
    if (username !== defaultUsername || password !== defaultPassword) return false

    const nextSession = { username: defaultUsername }
    if (remember) {
      window.localStorage.setItem(rememberedSessionKey, JSON.stringify(nextSession))
    } else {
      window.localStorage.removeItem(rememberedSessionKey)
    }
    setSession(nextSession)
    setPage('workspace')
    return true
  }

  function logout() {
    window.localStorage.removeItem(rememberedSessionKey)
    setWorkspaceVideo(null)
    setSelectedVideo(null)
    setSelectedSessionContext(undefined)
    setSession(null)
    setPage('workspace')
  }

  if (!session) return <LoginPage onLogin={login} />

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <h1>Easy Note</h1>
        </div>
        <div className="session-actions">
          <span className="user-badge">本地用户：{session.username}</span>
          <button type="button" className="logout-button" onClick={logout}>退出登录</button>
        </div>
      </header>

      <div className="workspace-layout">
        <Sidebar page={page} onPageChange={setPage} username={session.username} />
        <div className="page-content">
          <WorkspacePage services={resolvedServices} selectedVideo={selectedVideo} selectedSessionContext={selectedSessionContext} initialVideo={workspaceVideo} onVideoLoaded={setWorkspaceVideo} settingsContent={page === 'workspace' ? undefined : (invalidate) => <>
            {page === 'browse' && <PlatformBrowsePage services={resolvedServices} onSelectedVideo={(video, sessionContext) => {
              // Acceptance abandons the old load before React can defer the new selection's effect.
              invalidate()
              setSelectedVideo(video); setSelectedSessionContext(sessionContext); setPage('workspace')
            }} />}
            {page === 'subtitles' && <SubtitlePreferencesPage preferences={resolvedServices.subtitlePreferences} />}
            {(page === 'account' || page === 'data') && <SettingsPage onBeforeClearData={invalidate} key={page} section={page} username={session.username} services={resolvedServices} onLogout={logout} />}
          </>} />
        </div>
      </div>
    </main>
  )
}
