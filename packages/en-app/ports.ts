export interface VideoReference {
  readonly url: string
  readonly title: string
  readonly platform: string
  readonly author?: string
  readonly duration?: number
  readonly platformVideoId?: string
  readonly platformContentId?: string
  readonly platformArchiveId?: string
}

export interface SubtitleCue {
  readonly startTime: number
  readonly endTime: number
  readonly text: string
}

export interface TranscriptText {
  readonly language: string
  readonly text: string
  readonly cues: readonly SubtitleCue[]
}

export interface SubtitleOption {
  readonly value: string
  readonly label: string
}

export type SubtitleTranslationLanguage = 'zh-CN' | 'en'

export interface SubtitleTranslationLine {
  readonly id: number
  readonly text: string
}

export interface SubtitleTranslationInput {
  readonly targetLanguage: SubtitleTranslationLanguage
  readonly cues: readonly SubtitleTranslationLine[]
}

export interface AnalysisInput {
  readonly video: VideoReference
  readonly transcript: string
  readonly locale?: 'en' | 'zh-CN'
}

export interface VideoHighlight {
  readonly startTime: number
  readonly title: string
  readonly description: string
}

export interface VideoNoteKeyPoint {
  readonly text: string
  readonly timestamp?: number
}

export interface VideoNote {
  readonly overview: string
  readonly keyPoints: readonly VideoNoteKeyPoint[]
  readonly actionItems: readonly string[]
  readonly summary: string
}

export interface AnalysisResult {
  readonly highlights: readonly VideoHighlight[]
  /** string 保留早期 AI 替身兼容性，生产服务返回结构化视频笔记。 */
  readonly note: VideoNote | string
}

export interface NoteConversationMessage {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

export interface NoteConversationInput {
  readonly video: VideoReference
  readonly transcript: string
  readonly note: VideoNote
  readonly question: string
  readonly history: readonly NoteConversationMessage[]
}

/**
 * 应用层只依赖这些外部边界；具体平台、播放器和 AI 实现由后续切片注入。
 */
export interface PlatformBoundary {
  readonly name: string
  openVideo(url: string, sessionContext?: PlatformSessionContext): Promise<VideoReference>
  getTranscript?(video: VideoReference, languagePreference?: string, sessionContext?: PlatformSessionContext): Promise<TranscriptText>
  getSubtitleOptions?(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<readonly SubtitleOption[]>
}

export type SupportedPlatform = 'Bilibili' | 'YouTube'

/** 平台会话只携带适配器产生的 opaque 状态，不接收或保存平台明文密码。 */
export interface PlatformSessionContext {
  /** Electron persist partition used by both platform browsing and controlled playback. */
  readonly platform: SupportedPlatform
  readonly partition: string
}

export interface PlatformSession {
  readonly platform: SupportedPlatform
  readonly session: string
  readonly sessionContext?: PlatformSessionContext
  readonly expiresAt?: number
  readonly expired?: boolean
}

export interface PlatformBrowserBoundary {
  readonly platforms: readonly SupportedPlatform[]
  open(platform: SupportedPlatform): Promise<void>
  login(platform: SupportedPlatform): Promise<PlatformSession>
  selectVideo(platform: SupportedPlatform): Promise<VideoReference>
  getSession(platform: SupportedPlatform): Promise<PlatformSession | null>
  unbind(platform: SupportedPlatform): Promise<void>
}

export interface PlatformSessionStore {
  get(platform: SupportedPlatform): Promise<PlatformSession | null>
  save(session: PlatformSession): Promise<void>
  remove(platform: SupportedPlatform): Promise<void>
}

export interface PersistedWorkspace {
  readonly video: VideoReference
  readonly transcript: TranscriptText
  readonly analysisResult?: AnalysisResult
  readonly conversation?: readonly NoteConversationMessage[]
}

export interface WorkspacePersistenceBoundary {
  saveWorkspace(video: VideoReference, transcript: TranscriptText): Promise<void>
  loadWorkspace?(): Promise<PersistedWorkspace | null>
  saveAnalysis?(video: VideoReference, transcript: TranscriptText, analysisResult: AnalysisResult): Promise<void>
  saveConversation?(video: VideoReference, conversation: readonly NoteConversationMessage[]): Promise<void>
  clearData?(): Promise<void>
}

export type PlayerPlaybackState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'seeking' | 'ended' | 'error' | 'limited' | 'buffering'

/** 播放器通过实际适配器能力声明控制层可用的可选操作。 */
export interface PlayerCapabilities {
  readonly volume?: boolean
  readonly muted?: boolean
  readonly playbackRate?: boolean
  readonly fullscreen?: boolean
}

export interface PlayerBoundary {
  readonly name: string
  /** 仅声明底层确实能够执行的可选控制；未声明的控制必须保持受限。 */
  readonly capabilities?: PlayerCapabilities
  /** Bound videos receive the platform's Electron partition; public videos omit it. */
  load(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  seek(seconds: number): Promise<void>
  currentTime(): Promise<number>
  duration(): Promise<number>
  setVolume?(volume: number): Promise<void>
  volume?(): Promise<number>
  setMuted?(muted: boolean): Promise<void>
  muted?(): Promise<boolean>
  setPlaybackRate?(rate: number): Promise<void>
  playbackRate?(): Promise<number>
  enterFullscreen?(): Promise<void>
  exitFullscreen?(): Promise<void>
  /** 释放当前媒体句柄和播放器资源；切换视频或卸载工作区时调用。 */
  close?(): Promise<void>
  /** 工作区切到网页浏览时挂起播放器加载，避免与同分区浏览页争用网络。 */
  suspendForBrowse?(): Promise<void>
  /** 播放器从实际媒体/iframe 收到当前位置事件时通知工作区。 */
  onTimeUpdate?(listener: (seconds: number) => void): () => void
  /** 将底层事件映射为统一的用户可见播放状态。 */
  onStateChange?(listener: (state: PlayerPlaybackState) => void): () => void
  /** 受控平台播放器收到明确的认证失效信号时通知工作区提示重新登录。 */
  onAuthenticationExpired?(listener: (platform: SupportedPlatform) => void): () => void
  /** 播放器底层报告不可恢复错误时通知工作区显示公开错误。 */
  onError?(listener: (error: Error) => void): () => void
  mount?(container: HTMLElement): () => void
}

export interface AiServiceBoundary {
  readonly name: string
  analyze(input: AnalysisInput): Promise<AnalysisResult>
  ask?(input: NoteConversationInput): Promise<string>
  translateSubtitles?(input: SubtitleTranslationInput): Promise<readonly SubtitleTranslationLine[]>
}

export interface ClipboardBoundary {
  writeText(text: string): Promise<void>
}

export type CompleteNoteWindowLocale = 'en' | 'zh-CN'

export interface CompleteNoteWindowInput {
  readonly video: VideoReference
  readonly note: VideoNote
  readonly markdown: string
  readonly filename: string
  readonly locale: CompleteNoteWindowLocale
}

/** 完整笔记必须在独立窗口边界中展示，而不是当前页面的 modal。 */
export interface CompleteNoteWindowBoundary {
  open(input: CompleteNoteWindowInput): Promise<void>
}

export interface NoteExportBoundary {
  exportMarkdown(filename: string, content: string): Promise<void>
}

export type SubtitlePreference = 'zh-CN' | 'en' | 'platform-default'

/** Non-sensitive, installation-local subtitle setting, independent of workspace and login. */
export interface SubtitlePreferences {
  load(): Promise<SubtitlePreference>
  save(preference: SubtitlePreference): Promise<void>
}

export interface ApplicationServices {
  subtitlePreferences?: SubtitlePreferences
  readonly platform: PlatformBoundary
  readonly player: PlayerBoundary
  readonly ai: AiServiceBoundary
  clipboard?: ClipboardBoundary
  noteExport?: NoteExportBoundary
  completeNoteWindow?: CompleteNoteWindowBoundary
  persistence?: WorkspacePersistenceBoundary
  platformBrowser?: PlatformBrowserBoundary
  platformSessionStore?: PlatformSessionStore
}
