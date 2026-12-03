import { describe, expect, it } from 'vitest'
import { BilibiliPublicPlatform } from '@en-platform/bilibili/bilibili'
import { YouTubePublicPlatform } from '@en-platform/youtube/youtube'

type Track = readonly [code: string, name: string]
const json = (value: unknown) => new Response(JSON.stringify(value))
const WBI_NAV = { code: 0, data: { wbi_img: { img_url: 'https://i0.hdslb.com/bfs/wbi/7cd08494.png', sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff.png' } } }

for (const platformName of ['Bilibili', 'YouTube']) {
  describe(`${platformName} 字幕偏好选择`, () => {
    async function select(tracks: readonly Track[], preference?: string, emptyFirst = false) {
      const platform = platformName === 'Bilibili'
        ? new BilibiliPublicPlatform({ fetch: async (url) => {
          if (url.includes('/x/web-interface/nav')) return json(WBI_NAV)
          if (url.includes('/x/player/wbi/v2')) return json({ code: 0, data: { subtitle: { list: tracks.map(([lan, lan_doc], index) => ({ lan, lan_doc, subtitle_url: `/bfs/subtitle/${index}.json` })) } } })
          return json({ body: [{ from: 0, to: 1, content: 'fixture' }] })
        } })
        : new YouTubePublicPlatform({ fetch: async (url) => {
          if (url.includes('/oembed')) return json({ title: 'fixture' })
          if (url.includes('/watch')) return new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify({ videoDetails: { title: 'fixture', lengthSeconds: '60' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks.map(([languageCode, name], index) => ({ languageCode, name: { simpleText: name }, baseUrl: `https://fixture.youtube.test/${index}` })) } } })};</script>`)
          if (emptyFirst && new URL(url).pathname === '/0') return new Response('')
          return new Response('<text start="0" dur="1">fixture</text>')
        } })
      const video = platformName === 'Bilibili'
        ? { url: 'https://www.bilibili.com/video/BVfixture', title: 'fixture', platform: platformName, platformVideoId: 'BVfixture', platformContentId: '42', platformArchiveId: '100' }
        : await platform.openVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
      return (await platform.getTranscript(video, preference)).language
    }

    it.each<Track>([
      ['zh-CN', '简体'], ['zh-Hans', '简体'], ['zh-Hant', '繁体'], ['zh-TW', '繁体'],
      ['中文', '中文'], ['简体中文', '简体中文'], ['繁體中文', '繁體中文'],
      ['ai-zh', '中文（自动生成）'], ['und', '中文'],
    ])('未配置时识别中文族 %s/%s', async (code, name) => {
      expect(await select([['en', 'English'], [code, name]])).toBe(name)
    })

    it('显式英文和日文覆盖中文，平台默认按目录顺序选轨', async () => {
      const tracks: Track[] = [['ja', '日本語'], ['zh-CN', '中文'], ['en', 'English']]
      expect(await select(tracks, 'en')).toBe('English')
      expect(await select(tracks, 'ja-JP')).toBe('日本語')
      expect(await select(tracks, 'platform-default')).toBe('日本語')
    })

    if (platformName === 'YouTube') {
      it('平台默认跳过正文为空的轨道，显式选轨则不跨语言', async () => {
        const tracks: Track[] = [['ja', '日本語'], ['en', 'English']]
        expect(await select(tracks, 'platform-default', true)).toBe('English')
        await expect(select(tracks, 'ja', true)).rejects.toMatchObject({ kind: 'empty' })
      })
    }

    it('未设置偏好时沿用各平台对默认中文的处理', async () => {
      if (platformName === 'Bilibili') {
        expect(await select([['ja', '日本語'], ['en', 'English']])).toBe('English')
        expect(await select([['ja', '日本語'], ['fr', 'Français']])).toBe('日本語')
      } else {
        await expect(select([['ja', '日本語'], ['en', 'English']])).rejects.toMatchObject({ kind: 'empty' })
        await expect(select([['ja', '日本語'], ['fr', 'Français']])).rejects.toMatchObject({ kind: 'empty' })
      }
    })
  })
}
