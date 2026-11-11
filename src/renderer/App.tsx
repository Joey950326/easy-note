import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { AnalysisResult, ApplicationServices, NoteConversationMessage, PlatformSession, SupportedPlatform, TranscriptText, VideoNote, VideoReference } from '../application/ports'
import { formatNoteTimestamp, formatVideoNoteMarkdown, noteExportFilename } from '../application/note-export'
import { ElectronPlatformSessionStore, ElectronWorkspacePersistence, LocalStoragePlatformSessionStore } from '../application/persistence'
import { BilibiliSubtitleError, isBilibiliVideoUrl } from '../platform/bilibili'
import { isYouTubeVideoUrl } from '../platform/youtube'
import './app.css'

const rememberedSessionKey = 'easy-note.local-session'
const defaultUsername = 'user'
const defaultPassword = '123456'

export interface EasyNoteAppProps {
  readonly services: ApplicationServices
}

interface LocalSession {
  readonly username: string
}

type AppPage = 'workspace' | 'browse' | 'settings'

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

type AnalysisPhase = 'idle' | 'reading' | 'analyzing' | 'highlights' | 'note' | 'complete' | 'failed'

const analysisPhaseLabels: ReadonlyArray<{ phase: Exclude<AnalysisPhase, 'idle' | 'failed'>; label: string }> = [
  { phase: 'reading', label: '读取字幕' },
  { phase: 'analyzing', label: '分析内容' },
  { phase: 'highlights', label: '生成看点' },
  { phase: 'note', label: '生成笔记' },
]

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

function WorkspacePage({ services, selectedVideo, selectedSessionContext, initialVideo, onVideoLoaded }: { readonly services: ApplicationServices; readonly selectedVideo: VideoReference | null; readonly selectedSessionContext?: PlatformSession['sessionContext']; readonly initialVideo: VideoReference | null; readonly onVideoLoaded: (video: VideoReference) => void }) {
  const [videoUrl, setVideoUrl] = useState(initialVideo?.url ?? '')
  const [video, setVideo] = useState<VideoReference | null>(initialVideo)
  const [transcript, setTranscript] = useState<TranscriptText | null>(null)
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [jumpTime, setJumpTime] = useState('')
  const [error, setError] = useState('')
  const [subtitleError, setSubtitleError] = useState('')
  const [loading, setLoading] = useState(false)
  const [analysisPhase, setAnalysisPhase] = useState<AnalysisPhase>('idle')
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const [analysisError, setAnalysisError] = useState('')
  const [analysisTab, setAnalysisTab] = useState<'highlights' | 'note'>('highlights')
  const [conversation, setConversation] = useState<readonly NoteConversationMessage[]>([])
  const [question, setQuestion] = useState('')
  const [lastQuestion, setLastQuestion] = useState('')
  const [conversationError, setConversationError] = useState('')
  const [conversationLoading, setConversationLoading] = useState(false)
  const playerMountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!playerMountRef.current || !services.player.mount) return
    return services.player.mount(playerMountRef.current)
  }, [services.player, video])

  useEffect(() => {
    if (!services.player.onTimeUpdate) return
    return services.player.onTimeUpdate((seconds) => setCurrentTime(Math.max(0, seconds)))
  }, [services.player])

  useEffect(() => {
    if (!services.player.onAuthenticationExpired) return
    return services.player.onAuthenticationExpired(() => setError('平台会话已过期，请重新登录；本地视频笔记和工作区数据仍保留'))
  }, [services.player])

  async function loadVideoReference(nextVideo: VideoReference, providedSessionContext?: PlatformSession['sessionContext']) {
    setLoading(true)
    setError('')
    setSubtitleError('')
    const previousVideo = video
    const sameVideo = Boolean(previousVideo && (previousVideo.url === nextVideo.url || (previousVideo.platformVideoId && previousVideo.platformVideoId === nextVideo.platformVideoId)))
    try {
      const platform = supportedPlatforms.includes(nextVideo.platform as SupportedPlatform) ? nextVideo.platform as SupportedPlatform : null
      const session = platform && !providedSessionContext ? await readPlatformSession(services, platform) : null
      const sessionContext = providedSessionContext ?? session?.sessionContext
      await services.player.load(nextVideo, sessionContext)
      const [playerDuration, nextCurrentTime] = await Promise.all([
        services.player.duration(),
        services.player.currentTime(),
      ])
      const nextDuration = playerDuration > 0 ? playerDuration : (nextVideo.duration ?? 0)
      setVideo(nextVideo)
      onVideoLoaded(nextVideo)
      setVideoUrl(nextVideo.url)
      setDuration(Math.max(0, nextDuration))
      setCurrentTime(Math.max(0, nextCurrentTime))
      if (!sameVideo) {
        setTranscript(null)
        setAnalysisResult(null)
        setAnalysisPhase('idle')
        setAnalysisError('')
        setConversation([])
        setQuestion('')
        setLastQuestion('')
        setConversationError('')
      }

      let nextTranscript: TranscriptText | null = null
      try {
        nextTranscript = services.platform.getTranscript
          ? await services.platform.getTranscript(nextVideo, typeof navigator !== 'undefined' ? navigator.language : 'zh-CN', sessionContext)
          : null
        if (!nextTranscript || nextTranscript.cues.length === 0 || !nextTranscript.text.trim()) throw new Error('视频没有可用字幕')
      } catch (cause) {
        setSubtitleError(formatSubtitleError(cause))
        return
      }

      setTranscript(nextTranscript)
      if (services.persistence) await services.persistence.saveWorkspace(nextVideo, nextTranscript)
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : '视频 URL 无效或平台不支持'
      setError(message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (selectedVideo) void loadVideoReference(selectedVideo, selectedSessionContext)
  }, [selectedSessionContext, selectedVideo])

  useEffect(() => {
    if (selectedVideo || initialVideo || !services.persistence?.loadWorkspace) return
    let active = true
    void services.persistence.loadWorkspace().then(async (snapshot) => {
      if (!active || !snapshot) return
      setVideo(snapshot.video)
      setVideoUrl(snapshot.video.url)
      setTranscript(snapshot.transcript)
      setAnalysisResult(snapshot.analysisResult ?? null)
      setConversation(snapshot.conversation ?? [])
      setAnalysisPhase(snapshot.analysisResult ? 'complete' : 'idle')
      onVideoLoaded(snapshot.video)
      // 恢复仅展示已保存的工作区；失效资源必须由用户主动重新加载后才连接播放器。
      setDuration(Math.max(0, snapshot.video.duration || 0))
      setCurrentTime(0)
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
    try {
      const sessionContext = await sessionContextForUrl(services, url)
      const nextVideo = await services.platform.openVideo(url, sessionContext)
      await loadVideoReference(nextVideo, sessionContext)
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : '视频 URL 无效或平台不支持')
    }
  }

  async function runPlayerAction(action: () => Promise<void>) {
    try {
      setError('')
      await action()
      setCurrentTime(Math.max(0, await services.player.currentTime()))
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : '播放器操作失败'
      setError(message)
    }
  }

  async function seekTo(seconds: number) {
    const target = duration > 0 ? Math.min(Math.max(0, seconds), duration) : Math.max(0, seconds)
    await runPlayerAction(async () => services.player.seek(target))
    setJumpTime(String(target))
  }

  async function seekAndPlay(seconds: number) {
    const target = duration > 0 ? Math.min(Math.max(0, seconds), duration) : Math.max(0, seconds)
    await runPlayerAction(async () => {
      await services.player.seek(target)
      await services.player.play()
    })
    setJumpTime(String(target))
  }

  async function jumpToTime(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = Number(jumpTime)
    if (!Number.isFinite(target)) {
      setError('请输入有效的跳转时间')
      return
    }
    await seekTo(target)
  }

  async function analyzeVideo() {
    if (!video || !transcript || analysisPhase === 'reading' || analysisPhase === 'analyzing' || analysisPhase === 'highlights' || analysisPhase === 'note') return
    if (analysisResult && !window.confirm('当前视频已有笔记，重新生成将覆盖当前笔记。是否继续？')) return
    setAnalysisError('')
    setAnalysisPhase('reading')
    await Promise.resolve()
    try {
      setAnalysisPhase('analyzing')
      const result = await services.ai.analyze({ video, transcript: transcript.text })
      setAnalysisPhase('highlights')
      await Promise.resolve()
      setAnalysisPhase('note')
      await Promise.resolve()
      setAnalysisResult(result)
      setAnalysisTab('highlights')
      setAnalysisPhase('complete')
      if (services.persistence?.saveAnalysis) await services.persistence.saveAnalysis(video, transcript, result)
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : 'AI 服务暂时不可用'
      setAnalysisError(`分析失败：${message}`)
      setAnalysisPhase('failed')
    }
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
    setConversationError('')
    setConversationLoading(true)
    try {
      const answer = await services.ai.ask({ video, transcript: transcript.text, question: trimmedQuestion, history: conversation })
      const nextConversation = [...conversation, { role: 'user' as const, content: trimmedQuestion }, { role: 'assistant' as const, content: answer }]
      setConversation(nextConversation)
      if (services.persistence?.saveConversation) await services.persistence.saveConversation(video, nextConversation)
      setQuestion('')
      setLastQuestion('')
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : 'AI 服务暂时不可用'
      setLastQuestion(trimmedQuestion)
      setConversationError(`对话失败：${message}`)
    } finally {
      setConversationLoading(false)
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

  function analysisInProgress() {
    return analysisPhase === 'reading' || analysisPhase === 'analyzing' || analysisPhase === 'highlights' || analysisPhase === 'note'
  }

  function renderAnalysis() {
    if (!transcript) return video
      ? <div className="assistant-empty-state"><span className="assistant-icon" aria-hidden="true">✦</span><h3>无法分析此视频</h3><p>{subtitleError || '视频没有可用字幕'}</p><button type="button" className="primary-button analysis-button" disabled>需要字幕才能分析</button></div>
      : <div className="assistant-empty-state"><span className="assistant-icon" aria-hidden="true">✦</span><h3>等待视频</h3><p>选择带字幕的视频后，可以生成视频看点和视频笔记。</p></div>
    const note = analysisResult ? noteSections(analysisResult.note) : null
    return <div className="analysis-panel">
      <div className="subtitle-language">实际使用字幕：{transcript.language}</div>
      <button type="button" className="primary-button analysis-button" disabled={analysisInProgress()} onClick={() => { void analyzeVideo() }}>{analysisInProgress() ? '分析中…' : analysisResult ? '重新生成视频笔记' : '生成视频笔记'}</button>
      <ol className="analysis-stages" aria-label="分析阶段状态">
        {analysisPhaseLabels.map(({ phase, label }) => {
          const phaseIndex = analysisPhaseLabels.findIndex((item) => item.phase === phase)
          const currentIndex = analysisPhaseLabels.findIndex((item) => item.phase === analysisPhase)
          const complete = analysisPhase === 'complete' || (currentIndex >= 0 && phaseIndex < currentIndex)
          const active = phase === analysisPhase
          return <li key={phase} className={complete ? 'complete' : active ? 'active' : ''}>{complete ? '✓' : active ? '…' : '○'} {label}</li>
        })}
      </ol>
      {analysisError && <div className="analysis-error" role="alert">{analysisError}<button type="button" className="player-button" onClick={() => { void analyzeVideo() }}>重试分析</button></div>}
      {analysisResult && note && <>
        <div className="analysis-tabs" role="tablist" aria-label="视频分析结果">
          <button type="button" role="tab" aria-selected={analysisTab === 'highlights'} className={analysisTab === 'highlights' ? 'analysis-tab active' : 'analysis-tab'} onClick={() => setAnalysisTab('highlights')}>视频看点</button>
          <button type="button" role="tab" aria-selected={analysisTab === 'note'} className={analysisTab === 'note' ? 'analysis-tab active' : 'analysis-tab'} onClick={() => setAnalysisTab('note')}>视频笔记</button>
        </div>
        {analysisTab === 'highlights' ? <section aria-label="视频看点结果" className="analysis-result">
          <h3>视频看点</h3>
          {analysisResult.highlights.length === 0 ? <p>AI 没有生成可用看点。</p> : <ol className="highlight-list">{analysisResult.highlights.slice(0, 10).map((highlight) => <li key={`${highlight.startTime}-${highlight.title}`}><button type="button" className="highlight-item" onClick={() => { void seekAndPlay(highlight.startTime) }}><span className="highlight-time">{formatTime(highlight.startTime)}</span><span><strong>{highlight.title}</strong><small>{highlight.description}</small></span></button></li>)}</ol>}
        </section> : <section aria-label="视频笔记结果" className="analysis-result note-result">
          <h3>原始视频笔记</h3><h4>视频概览</h4><p>{note.overview}</p><h4>核心观点</h4>{note.keyPoints.length ? <ul>{note.keyPoints.map((point, index) => <li key={`${point.timestamp ?? 'point'}-${index}`}>{point.timestamp !== undefined && <button type="button" className="note-timestamp" onClick={() => { void seekTo(point.timestamp!) }}>{formatTime(point.timestamp)}</button>} {point.text}</li>)}</ul> : <p>暂无核心观点。</p>}<h4>行动清单</h4>{note.actionItems.length ? <ul>{note.actionItems.map((item) => <li key={item}>{item}</li>)}</ul> : <p>暂无行动项。</p>}<h4>一句话总结</h4><p>{note.summary}</p>
        </section>}
        <button type="button" className="primary-button complete-note-button" onClick={() => { void openCompleteNote() }}>查看完整内容</button>
      </>}
      {analysisResult && <section className="note-conversation" aria-label="笔记对话">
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

  return (
    <section className="workspace" aria-label="视频工作区">
      <div className="workspace-grid">
        <section className="video-area" aria-label="视频区域">
          <div className="section-heading">
            <div>
              <p className="section-kicker">当前工作区</p>
              <h2>视频区域</h2>
            </div>
            <span className="empty-state-badge">{video ? '当前视频' : '空工作区'}</span>
          </div>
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
          {error && <p className="video-error" role="alert">{error}</p>}
          {video ? (
            <section className="current-video" aria-label="当前视频">
              <div className="video-metadata">
                <h3>{video.title}</h3>
                <p>来源：{video.platform}</p>
                <p>作者：{video.author ?? '未知'}</p>
                <p>时长：{formatTime(duration)}</p>
              </div>
              {subtitleError && <p className="video-error" role="alert">{subtitleError}</p>}
              {transcript && (
                <section className="transcript-panel" aria-label="字幕文本">
                  <div className="transcript-heading">
                    <h4>字幕文本</h4>
                    <span>字幕语言：{transcript.language}</span>
                  </div>
                  <ol className="transcript-cues">
                    {transcript.cues.map((cue) => (
                      <li key={`${cue.startTime}-${cue.endTime}-${cue.text}`}>
                        <button
                          type="button"
                          className="transcript-cue"
                          onClick={() => { void seekTo(cue.startTime) }}
                        >
                          <span>{formatTime(cue.startTime)}</span>
                          <span>{cue.text}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              <div className="controlled-player" aria-label="受控播放器">
                <div ref={playerMountRef} className="player-video-surface" aria-label="视频播放画面" />
                <div className="player-time">
                  <span>当前时间：{formatTime(currentTime)}</span>
                  <span>总时长：{formatTime(duration)}</span>
                </div>
                <label className="progress-field">
                  播放进度
                  <input
                    type="range"
                    min="0"
                    max={duration}
                    step="1"
                    value={Math.min(currentTime, duration)}
                    aria-label="播放进度"
                    onChange={(event) => { void seekTo(Number(event.target.value)) }}
                  />
                </label>
                <div className="player-controls">
                  <button type="button" className="player-button" onClick={() => { void runPlayerAction(() => services.player.play()) }}>播放</button>
                  <button type="button" className="player-button" onClick={() => { void runPlayerAction(() => services.player.pause()) }}>暂停</button>
                </div>
                <form className="jump-form" onSubmit={jumpToTime}>
                  <label>
                    跳转时间（秒）
                    <input
                      type="number"
                      min="0"
                      max={duration}
                      step="1"
                      value={jumpTime}
                      onChange={(event) => setJumpTime(event.target.value)}
                    />
                  </label>
                  <button type="submit" className="player-button">跳转</button>
                </form>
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
          <div className="section-heading">
            <div>
              <p className="section-kicker">辅助记录</p>
              <h2>AI 助手</h2>
            </div>
          </div>
          {renderAnalysis()}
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
        </div>
      </article>)}
    </div>
  </section>
}

function SettingsPage({ username, services, onLogout }: { readonly username: string; readonly services: ApplicationServices; readonly onLogout: () => void }) {
  const browser = services.platformBrowser
  const [statuses, setStatuses] = useState<Record<SupportedPlatform, PlatformStatus>>({ Bilibili: 'unbound', YouTube: 'unbound' })
  const [error, setError] = useState('')

  async function refreshStatuses() {
    const next = await Promise.all(supportedPlatforms.map(async (platform) => [platform, platformStatus(await readPlatformSession(services, platform))] as const))
    setStatuses(Object.fromEntries(next) as Record<SupportedPlatform, PlatformStatus>)
  }

  useEffect(() => { void refreshStatuses() }, [services.platformBrowser, services.platformSessionStore])

  async function unbind(platform: SupportedPlatform) {
    try {
      setError('')
      if (browser) await browser.unbind(platform)
      await sessionStoreFor(services).remove(platform)
      await refreshStatuses()
    } catch (cause) { setError(cause instanceof Error ? cause.message : '解除平台绑定失败') }
  }

  async function clearLocalData() {
    if (!window.confirm('清除本地数据将删除最近工作区、分析结果、笔记对话和平台会话，且无法恢复。是否继续？')) return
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
    <h2>设置</h2>
    {error && <p className="video-error" role="alert">{error}</p>}
    <div className="settings-placeholder">
      <h3>账户信息</h3>
      <p>当前本地用户：{username}</p>
      <p>设置页面暂未提供更多配置。</p>
      <button type="button" className="logout-button settings-logout" onClick={onLogout}>退出登录</button>
      <h3>平台绑定</h3>
      <div className="settings-platform-list">
        {supportedPlatforms.map((platform) => <div className="settings-platform-row" key={platform}>
          <span>{platform}</span><span>{statusLabel(statuses[platform])}</span>
          {statuses[platform] !== 'unbound' && <button type="button" className="player-button" onClick={() => { void unbind(platform) }}>解除 {platform} 绑定</button>}
        </div>)}
      </div>
      <div className="settings-danger-zone">
        <h3>本地数据</h3>
        <p>清除后，旧工作区、视频分析结果、笔记对话和平台会话都不会恢复。</p>
        <button type="button" className="danger-button" onClick={() => { void clearLocalData() }}>清除本地数据</button>
      </div>
    </div>
  </section>
}

function Sidebar({ page, onPageChange, username }: {
  readonly page: AppPage
  readonly onPageChange: (nextPage: AppPage) => void
  readonly username: string
}) {
  return (
    <aside className="sidebar" aria-label="应用导航">
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true">E</span>
        <span>Easy Note</span>
      </div>
      <p className="sidebar-label">导航</p>
      <nav aria-label="应用导航">
        <button
          type="button"
          className={`nav-item ${page === 'workspace' ? 'active' : ''}`}
          aria-current={page === 'workspace' ? 'page' : undefined}
          onClick={() => onPageChange('workspace')}
        >
          <span aria-hidden="true">▦</span>
          工作区
        </button>
        <button
          type="button"
          className={`nav-item ${page === 'browse' ? 'active' : ''}`}
          aria-current={page === 'browse' ? 'page' : undefined}
          onClick={() => onPageChange('browse')}
        >
          <span aria-hidden="true">◉</span>
          平台浏览
        </button>
        <button
          type="button"
          className={`nav-item ${page === 'settings' ? 'active' : ''}`}
          aria-current={page === 'settings' ? 'page' : undefined}
          onClick={() => onPageChange('settings')}
        >
          <span aria-hidden="true">⚙</span>
          设置
        </button>
      </nav>
      <div className="sidebar-user">
        <p className="sidebar-label">当前用户</p>
        <strong>{username}</strong>
      </div>
    </aside>
  )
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
          <p className="eyebrow">本地视频笔记工作区</p>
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
          {page === 'workspace' ? <WorkspacePage services={resolvedServices} selectedVideo={selectedVideo} selectedSessionContext={selectedSessionContext} initialVideo={workspaceVideo} onVideoLoaded={setWorkspaceVideo} /> : page === 'browse' ? <PlatformBrowsePage services={resolvedServices} onSelectedVideo={(video, sessionContext) => { setSelectedVideo(video); setSelectedSessionContext(sessionContext); setPage('workspace') }} /> : <SettingsPage username={session.username} services={resolvedServices} onLogout={logout} />}
        </div>
      </div>
    </main>
  )
}
