export interface VideoReference {
  readonly url: string
  readonly title: string
  readonly platform: string
}

export interface AnalysisInput {
  readonly video: VideoReference
  readonly transcript: string
}

export interface AnalysisResult {
  readonly highlights: readonly unknown[]
  readonly note: string
}

/**
 * 应用层只依赖这些外部边界；具体平台、播放器和 AI 实现由后续切片注入。
 */
export interface PlatformBoundary {
  readonly name: string
  openVideo(url: string): Promise<VideoReference>
}

export interface PlayerBoundary {
  readonly name: string
  load(video: VideoReference): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  seek(seconds: number): Promise<void>
  currentTime(): Promise<number>
  duration(): Promise<number>
}

export interface AiServiceBoundary {
  readonly name: string
  analyze(input: AnalysisInput): Promise<AnalysisResult>
}

export interface ApplicationServices {
  readonly platform: PlatformBoundary
  readonly player: PlayerBoundary
  readonly ai: AiServiceBoundary
}
