export interface VideoReference {
  readonly url: string
  readonly title: string
  readonly platform: string
  readonly duration?: number
  readonly platformVideoId?: string
  readonly platformContentId?: string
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

export interface AnalysisInput {
  readonly video: VideoReference
  readonly transcript: string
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

/**
 * 应用层只依赖这些外部边界；具体平台、播放器和 AI 实现由后续切片注入。
 */
export interface PlatformBoundary {
  readonly name: string
  openVideo(url: string): Promise<VideoReference>
  getTranscript?(video: VideoReference, languagePreference?: string): Promise<TranscriptText>
}

export interface WorkspacePersistenceBoundary {
  saveWorkspace(video: VideoReference, transcript: TranscriptText): Promise<void>
}

export interface PlayerBoundary {
  readonly name: string
  load(video: VideoReference): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  seek(seconds: number): Promise<void>
  currentTime(): Promise<number>
  duration(): Promise<number>
  mount?(container: HTMLElement): () => void
}

export interface AiServiceBoundary {
  readonly name: string
  analyze(input: AnalysisInput): Promise<AnalysisResult>
}

export interface ApplicationServices {
  readonly platform: PlatformBoundary
  readonly player: PlayerBoundary
  readonly ai: AiServiceBoundary
  persistence?: WorkspacePersistenceBoundary
}
