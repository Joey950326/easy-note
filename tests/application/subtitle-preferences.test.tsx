import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import { BilibiliPublicPlatform } from '@en-platform/bilibili/bilibili'
import { PublicVideoPlatform } from '@en-platform/common/video-platform'
import { YouTubePublicPlatform } from '@en-platform/youtube/youtube'
import { LocalStorageSubtitlePreferences } from '@en-app/subtitle-preferences'
import { LocalStorageWorkspacePersistence } from '@en-ui/persistence'
import type { ApplicationServices, SubtitlePreference, SubtitlePreferences } from '@en-app/ports'
import { loadWorkspaceVideo, waitForVideoLoadIdle } from './workspace-load-helpers'

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
const WBI_NAV = { code: 0, data: { wbi_img: { img_url: 'https://i0.hdslb.com/bfs/wbi/7cd08494.png', sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff.png' } } }
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

function servicesFor(field = 'subtitles'): ApplicationServices {
  const platform = new BilibiliPublicPlatform({ fetch: async (url) => {
    if (url.includes('/x/web-interface/view')) return json({ code: 0, data: { bvid: 'BVfixture', aid: 100, cid: 42, title: 'Offline fixture', duration: 60 } })
    if (url.includes('/x/web-interface/nav')) return json(WBI_NAV)
    if (url.includes('/x/player/wbi/v2')) return json({ code: 0, data: { subtitle: { [field]: [
      { lan: 'en', lan_doc: 'English', subtitle_url: '/bfs/subtitle/en.json' },
      { lan: 'zh-CN', lan_doc: '中文', subtitle_url: '/bfs/subtitle/zh.json' },
    ] } } })
    return json({ body: [{ from: 0, to: 1, content: url.endsWith('/zh.json') ? '中文字幕' : 'English subtitle' }] })
  } })
  return {
    platform,
    player: { name: 'offline', load: async () => {}, play: async () => {}, pause: async () => {}, seek: async () => {}, currentTime: async () => 0, duration: async () => 60 },
    ai: { name: 'prohibited', analyze: vi.fn(async () => { throw new Error('AI prohibited') }) },
  }
}

function login() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

async function load() {
  loadWorkspaceVideo('https://www.bilibili.com/video/BVfixture')
  await waitForVideoLoadIdle()
}

function settings() {
  fireEvent.click(screen.getByRole('button', { name: '设置' }))
  fireEvent.click(screen.getByRole('button', { name: '字幕偏好' }))
}

function logout() {
  fireEvent.click(screen.getByRole('button', { name: '账户：user' }))
  fireEvent.click(screen.getByRole('button', { name: '退出当前账户' }))
}

for (const field of ['list', 'subtitles']) {
  it(`default Chinese through actual App + Bilibili subtitle.${field} even in English browser`, async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
    render(<EasyNoteApp services={servicesFor(field)} />)
    login()
    await load()
    expect(screen.getByText(/字幕语言：/)).toHaveTextContent('字幕语言：中文')
  })
}

it('保存英文偏好仅影响下次加载，重新挂载恢复，不重载当前字幕或请求 AI', async () => {
  let preference: SubtitlePreference = 'zh-CN'
  const services = { ...servicesFor(), subtitlePreferences: {
    load: async () => preference,
    save: async (value: SubtitlePreference) => { preference = value },
  } }
  const first = render(<EasyNoteApp services={services} />)
  login()
  await load()
  expect(screen.getByText('字幕语言：中文')).toBeVisible()
  settings()
  await waitFor(() => expect(screen.getByRole('combobox', { name: '字幕偏好' })).toHaveValue('zh-CN'))
  fireEvent.change(screen.getByRole('combobox', { name: '字幕偏好' }), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: '保存字幕偏好' }))
  expect(await screen.findByRole('status')).toHaveTextContent('已保存')
  expect(screen.getByText(/下次加载视频生效/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
  expect(screen.getByText('字幕语言：中文')).toBeVisible()
  expect(services.ai.analyze).not.toHaveBeenCalled()
  await load()
  expect(screen.getByText('字幕语言：English')).toBeVisible()
  first.unmount()
  render(<EasyNoteApp services={services} />)
  login()
  settings()
  await waitFor(() => expect(screen.getByRole('combobox', { name: '字幕偏好' })).toHaveValue('en'))
  fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
  await load()
  expect(screen.getByText('字幕语言：English')).toBeVisible()
})


it('本机偏好与恢复快照的实际语言独立，退出/清数据均保留偏好', async () => {
  const preferences = new LocalStorageSubtitlePreferences(localStorage)
  await preferences.save('en')
  const persistence = new LocalStorageWorkspacePersistence(localStorage)
  await persistence.saveWorkspace({ url: 'https://www.bilibili.com/video/BVold', platform: 'Bilibili', title: '恢复的视频' }, {
    language: '中文', text: '旧中文字幕', cues: [{ startTime: 0, endTime: 1, text: '旧中文字幕' }],
  })
  const services = { ...servicesFor(), subtitlePreferences: preferences, persistence }
  render(<EasyNoteApp services={services} />)
  login()
  expect(await screen.findByText('字幕语言：中文')).toBeVisible()
  settings()
  await waitFor(() => expect(screen.getByRole('combobox', { name: '字幕偏好' })).toHaveValue('en'))
  logout()
  login()
  expect(await screen.findByText('字幕语言：中文')).toBeVisible()
  expect(await new LocalStorageSubtitlePreferences(localStorage).load()).toBe('en')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: '设置' }))
  fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
  expect(screen.getByText(/字幕偏好保留/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
  await screen.findByRole('button', { name: '登录' })
  expect(await persistence.loadWorkspace()).toBeNull()
  expect(await new LocalStorageSubtitlePreferences(localStorage).load()).toBe('en')
  login()
  expect(screen.queryByText('旧中文字幕')).not.toBeInTheDocument()
  await load()
  expect(screen.getByText('字幕语言：English')).toBeVisible()
  expect(services.ai.analyze).not.toHaveBeenCalled()
})

it.each(['bad-value', 'read-failure'])('坏配置或读取失败 %s 安全回退中文，不阻止播放', async (mode) => {
  const services = { ...servicesFor(), subtitlePreferences: {
    load: async () => { if (mode === 'read-failure') throw new Error('storage offline'); return 'bad-value' },
    save: async () => {},
  } as unknown as SubtitlePreferences }
  render(<EasyNoteApp services={services} />)
  login()
  await load()
  expect(screen.getByText('字幕语言：中文')).toBeVisible()
  expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled()
})

it('保存失败可见，仍按已保存偏好播放和加载字幕', async () => {
  const services: ApplicationServices = { ...servicesFor(), subtitlePreferences: {
    load: async () => 'zh-CN',
    save: async () => { throw new Error('disk full') },
  } }
  render(<EasyNoteApp services={services} />)
  login()
  await load()
  settings()
  await waitFor(() => expect(screen.getByRole('combobox', { name: '字幕偏好' })).toBeEnabled())
  fireEvent.change(screen.getByRole('combobox', { name: '字幕偏好' }), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: '保存字幕偏好' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('字幕偏好保存失败')
  expect(screen.getByRole('slider', { name: '播放进度' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
  await load()
  expect(screen.getByText('字幕语言：中文')).toBeVisible()
})

it('跟随平台目录默认保存后，下次加载使用首个可用轨道', async () => {
  const services = { ...servicesFor(), subtitlePreferences: new LocalStorageSubtitlePreferences(localStorage) }
  render(<EasyNoteApp services={services} />)
  login()
  settings()
  await waitFor(() => expect(screen.getByRole('combobox', { name: '字幕偏好' })).toBeEnabled())
  fireEvent.change(screen.getByRole('combobox', { name: '字幕偏好' }), { target: { value: 'platform-default' } })
  fireEvent.click(screen.getByRole('button', { name: '保存字幕偏好' }))
  await screen.findByRole('status')
  fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
  await load()
  expect(screen.getByText('字幕语言：English')).toBeVisible()
})


it.each([['platform-default', 200], ['zh-CN', 200], ['platform-default', 429]] as const)('YouTube 英文视频字幕偏好 %s，自动翻译接口返回 %i', async (preference, translationStatus) => {
  const preferences = new LocalStorageSubtitlePreferences(localStorage)
  await preferences.save(preference)
  const services = servicesFor()
  let translationRequests = 0
  const youtube = new YouTubePublicPlatform({ fetch: async (input) => {
    const url = new URL(input)
    if (url.pathname === '/oembed') return json({ title: 'YouTube fixture' })
    if (url.pathname === '/watch') return json({
      videoDetails: { title: 'YouTube fixture', lengthSeconds: '60' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{
        baseUrl: 'https://www.youtube.com/api/timedtext?lang=en',
        languageCode: 'en', name: { simpleText: 'English' }, isTranslatable: true,
      }] } },
    })
    if (url.pathname === '/api/timedtext') {
      if (url.searchParams.get('tlang') === 'zh-Hans') {
        translationRequests++
        if (translationStatus === 429) return new Response('Too Many Requests', { status: 429 })
        return new Response('<text start="0" dur="1">自动翻译字幕</text>')
      }
      return new Response('<text start="0" dur="1">English subtitle</text>')
    }
    throw new Error('未预期的 YouTube 请求')
  } })
  render(<EasyNoteApp services={{ ...services, platform: new PublicVideoPlatform(services.platform, youtube), subtitlePreferences: preferences }} />)
  login()
  loadWorkspaceVideo('https://www.youtube.com/watch?v=fixture1234')
  await waitForVideoLoadIdle()
  expect(screen.getByRole('option', { name: 'English' })).toBeVisible()
  if (preference === 'zh-CN') {
    expect(screen.getByRole('alert')).toHaveTextContent('字幕正文为空')
    expect(screen.getByRole('button', { name: '刷新字幕' })).toBeEnabled()
    fireEvent.change(screen.getByRole('combobox', { name: '字幕语言' }), { target: { value: 'en' } })
  }
  expect(await screen.findByText('字幕语言：English')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  const selector = screen.getByRole('combobox', { name: '字幕语言' })
  const translated = screen.getByRole('option', { name: '中文（自动翻译）' }) as HTMLOptionElement
  fireEvent.change(selector, { target: { value: translated.value } })
  if (translationStatus === 429) {
    expect(await screen.findByRole('alert')).toHaveTextContent('YouTube 暂时限制字幕请求')
    expect(selector).toHaveValue(translated.value)
    expect(screen.getByRole('button', { name: '刷新字幕' })).toBeEnabled()
    fireEvent.change(selector, { target: { value: 'en' } })
    expect(await screen.findByText('字幕语言：English')).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  } else {
    expect(await screen.findByText('自动翻译字幕')).toBeVisible()
    expect(selector).toHaveValue(translated.value)
  }
  expect(translationRequests).toBe(1)
})

it('一次视频加载只读取一次选择时的偏好，加载中保存只影响后续加载', async () => {
  const preferences = new LocalStorageSubtitlePreferences(localStorage)
  const services = { ...servicesFor(), subtitlePreferences: preferences }
  let release!: () => void
  services.player.load = async () => { await new Promise<void>((resolve) => { release = resolve }) }
  render(<EasyNoteApp services={services} />)
  login()
  loadWorkspaceVideo('https://www.bilibili.com/video/BVfixture')
  await waitFor(() => expect(release).toBeTypeOf('function'))
  settings()
  await waitFor(() => expect(screen.getByRole('combobox', { name: '字幕偏好' })).toBeEnabled())
  fireEvent.change(screen.getByRole('combobox', { name: '字幕偏好' }), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: '保存字幕偏好' }))
  await screen.findByRole('status')
  fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
  release()
  expect(await screen.findByText('字幕语言：中文')).toBeVisible()
  services.player.load = async () => {}
  await load()
  expect(screen.getByText('字幕语言：English')).toBeVisible()
})


it('旧 mount 的偏好读取迟到，不覆盖新 mount 视频字幕', async () => {
  let finishOld!: (value: SubtitlePreference) => void
  const preferences: SubtitlePreferences = {
    load: vi.fn().mockImplementationOnce(() => new Promise<SubtitlePreference>((resolve) => { finishOld = resolve })).mockResolvedValue('zh-CN'),
    save: async () => {},
  }
  const services = { ...servicesFor(), subtitlePreferences: preferences }
  const first = render(<EasyNoteApp services={services} />)
  login()
  loadWorkspaceVideo('https://www.bilibili.com/video/BVfixture')
  await screen.findByRole('heading', { name: 'Offline fixture' })
  first.unmount()
  render(<EasyNoteApp services={services} />)
  login()
  await load()
  expect(screen.getByText('字幕语言：中文')).toBeVisible()
  finishOld('en')
  await waitFor(() => expect(screen.getByText('字幕语言：中文')).toBeVisible())
  expect(preferences.load).toHaveBeenCalledTimes(2)
})
