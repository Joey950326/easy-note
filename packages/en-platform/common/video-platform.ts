import type { PlatformBoundary, PlatformSessionContext, SubtitleOption, TranscriptText, VideoReference } from '@en-app/ports'
import { BilibiliPublicPlatform } from '../bilibili/bilibili'
import { YouTubePublicPlatform, isYouTubeVideoUrl } from '../youtube/youtube'

/** 将平台识别与字幕获取统一到工作区使用的公共视频边界。 */
export class PublicVideoPlatform implements PlatformBoundary {
  readonly name = 'Bilibili 与 YouTube 公共视频'

  constructor(
    private readonly bilibili: PlatformBoundary = new BilibiliPublicPlatform(),
    private readonly youtube: PlatformBoundary = new YouTubePublicPlatform(),
  ) {}

  async openVideo(url: string, sessionContext?: PlatformSessionContext): Promise<VideoReference> {
    if (isYouTubeVideoUrl(url)) return this.youtube.openVideo(url, sessionContext)
    if (url.toLowerCase().includes('bilibili.com') || url.toLowerCase().includes('b23.tv')) return this.bilibili.openVideo(url, sessionContext)
    throw new Error('不支持的视频 URL，请使用 Bilibili 或 YouTube 公共视频链接')
  }

  private adapterFor(video: VideoReference): PlatformBoundary {
    return video.platform.toLowerCase().includes('youtube') ? this.youtube : this.bilibili
  }

  async getSubtitleOptions(video: VideoReference, sessionContext?: PlatformSessionContext): Promise<readonly SubtitleOption[]> {
    return await this.adapterFor(video).getSubtitleOptions?.(video, sessionContext) ?? []
  }

  async getTranscript(video: VideoReference, languagePreference?: string, sessionContext?: PlatformSessionContext): Promise<TranscriptText> {
    const platform = this.adapterFor(video)
    if (!platform.getTranscript) throw new Error('当前平台暂不支持字幕')
    return platform.getTranscript(video, languagePreference, sessionContext)
  }
}
