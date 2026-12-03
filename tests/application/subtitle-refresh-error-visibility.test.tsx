import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ApplicationServices, SubtitleTranslationInput } from '@en-app/ports'
import { BilibiliPublicPlatform } from '@en-platform/bilibili/bilibili'
import { EasyNoteApp } from '@en-ui/renderer/App'
import { LocalStorageWorkspacePersistence } from '@en-ui/persistence'
import { loadWorkspaceVideo, waitForVideoLoadIdle } from './workspace-load-helpers'

const videoUrl = 'https://www.bilibili.com/video/BVfixtureA'
type SubtitleResponse = 'success' | 'unavailable' | 'network' | 'login-required' | 'permission-denied' | 'empty'

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
}

async function workspace(includeMultiple = false, translateSubtitles?: ApplicationServices['ai']['translateSubtitles']) {
  let response: SubtitleResponse = 'success'
  let text = '上次加载的 A 字幕'
  const platform = new BilibiliPublicPlatform({ fetch: async (input) => {
    const url = new URL(input)
    if (url.pathname === '/x/web-interface/view') {
      const bvid = url.searchParams.get('bvid')!
      return json({ code: 0, data: { bvid, aid: 100, cid: bvid === 'BVfixtureA' ? 1 : 2, title: bvid, duration: 60 } })
    }
    if (url.pathname === '/x/web-interface/nav') return json({ code: 0, data: { wbi_img: { img_url: 'https://i0.hdslb.com/bfs/wbi/7cd08494.png', sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff.png' } } })
    if (url.pathname === '/x/player/wbi/v2') {
      if (response === 'network') throw new Error('离线网络失败 fixture')
      if (response === 'permission-denied') return json({}, 403)
      if (response === 'login-required') return json({ code: 0, data: { need_login_subtitle: true, subtitle: { subtitles: [] } } })
      return json({ code: 0, data: { subtitle: { subtitles: [
        { lan: 'zh-CN', lan_doc: '中文', ...(response === 'unavailable' ? {} : { subtitle_url: '/bfs/subtitle/fixture.json' }) },
        { lan: 'en', lan_doc: 'English', ...(includeMultiple ? { subtitle_url: '/bfs/subtitle/en.json' } : {}) },
      ] } } })
    }
    if (url.pathname === '/bfs/subtitle/fixture.json') return json({ body: response === 'empty' ? [] : [{ from: 10, to: 12, content: text }] })
    if (url.pathname === '/bfs/subtitle/en.json') return json({ body: [{ from: 10, to: 12, content: 'English subtitle' }] })
    throw new Error('不允许未定义的离线请求')
  } })
  const services: ApplicationServices = {
    platform,
    player: {
      name: '离线播放器', load: async () => undefined, play: async () => undefined, pause: async () => undefined,
      seek: async () => undefined, currentTime: async () => 0, duration: async () => 60,
    },
    ai: { name: '禁止自动分析', analyze: vi.fn(async () => { throw new Error('字幕刷新不应触发 AI') }), translateSubtitles },
  }
  vi.stubGlobal('fetch', async () => { throw new Error('禁止真实网络请求') })
  render(<EasyNoteApp services={services} />)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  load(videoUrl)
  await screen.findByRole('button', { name: /00:10上次加载的 A 字幕/ })
  return {
    services,
    fail: (kind: SubtitleResponse) => { response = kind },
    succeed: () => { response = 'success'; text = '本次成功的新字幕' },
  }
}

function load(url = videoUrl) {
  loadWorkspaceVideo(url)
}

async function loaded() {
  await waitForVideoLoadIdle()
}

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

it('字幕顶部提供刷新按钮，并可从下拉框切换多个字幕', async () => {
  await workspace(true)

  expect(screen.getByRole('button', { name: '刷新字幕' })).toBeVisible()
  const language = screen.getByRole('combobox', { name: '字幕语言' })
  expect(language).toHaveValue('zh-CN')

  fireEvent.change(language, { target: { value: 'en' } })
  await screen.findByRole('button', { name: /00:10English subtitle/ })
  expect(screen.getByRole('combobox', { name: '字幕语言' })).toHaveValue('en')

  fireEvent.click(screen.getByRole('button', { name: '刷新字幕' }))
  await screen.findByRole('button', { name: /00:10English subtitle/ })
})

it('AI 翻译保留时间轴，失败不替换字幕，切换目标语言仍从原字幕翻译', async () => {
  const translate = vi.fn(async (input: SubtitleTranslationInput) => input.cues.map(({ id }) => ({ id, text: input.targetLanguage === 'zh-CN' ? '中文译文' : 'English translation' })))
  translate.mockRejectedValueOnce(new Error('模型请求失败'))
  await workspace(true, translate)
  const panel = within(screen.getByRole('region', { name: '字幕文本' }))
  const select = panel.getByRole('combobox', { name: '字幕语言' })
  function choose(name: string) {
    const option = panel.getByRole<HTMLOptionElement>('option', { name })
    fireEvent.change(select, { target: { value: option.value } })
  }
  expect(translate).not.toHaveBeenCalled()
  choose('中文（AI 翻译）')
  expect(await panel.findByRole('alert')).toHaveTextContent('AI 字幕翻译失败')
  expect(panel.getByRole('button', { name: /00:10上次加载的 A 字幕/ })).toBeVisible()
  expect(select).toHaveValue('zh-CN')
  choose('中文（AI 翻译）')
  expect(await panel.findByRole('button', { name: /00:10中文译文/ })).toBeVisible()
  choose('英文（AI 翻译）')
  expect(await panel.findByRole('button', { name: /00:10English translation/ })).toBeVisible()
  expect(translate).toHaveBeenLastCalledWith({ targetLanguage: 'en', cues: [{ id: 0, text: '上次加载的 A 字幕' }] })
})

it('原字幕和笔记保留到 AI 翻译成功；取消确认不会发送字幕', async () => {
  const persistence = new LocalStorageWorkspacePersistence(localStorage)
  const video = { url: videoUrl, platform: 'Bilibili', title: '已恢复视频', duration: 60 }
  const original = { language: 'Español', text: 'hola', cues: [{ startTime: 10, endTime: 13, text: 'hola' }] }
  const note = { highlights: [], note: '原有笔记' }
  await persistence.saveAnalysis(video, original, note)
  const translate = vi.fn(async (_input: SubtitleTranslationInput) => [{ id: 0, text: 'Hello' }])
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
  const services: ApplicationServices = {
    persistence,
    platform: { name: '原字幕已保存', openVideo: async () => video, getTranscript: vi.fn(async () => original) },
    player: { name: '离线播放器', load: async () => {}, play: async () => {}, pause: async () => {}, seek: async () => {}, currentTime: async () => 0, duration: async () => 60 },
    ai: { name: '翻译', analyze: vi.fn(async () => note), translateSubtitles: translate },
  }
  render(<EasyNoteApp services={services} />)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  const track = await screen.findByRole<HTMLOptionElement>('option', { name: '英文（AI 翻译）' })
  const selector = screen.getByRole('combobox', { name: '字幕语言' })
  await waitFor(() => expect(selector).toBeEnabled())
  const selectTranslation = () => fireEvent.change(selector, { target: { value: track.value } })
  try {
    selectTranslation()
    expect(translate).not.toHaveBeenCalled()
    expect((await persistence.loadWorkspace())?.analysisResult).toEqual(note)
    let finish!: (lines: { id: number; text: string }[]) => void
    const pending = new Promise<{ id: number; text: string }[]>((resolve) => { finish = resolve })
    translate.mockReturnValueOnce(pending)
    selectTranslation()
    expect(screen.getByText('正在翻译字幕…')).toBeVisible()
    expect(screen.getByRole('button', { name: /00:10hola/ })).toBeVisible()
    expect((await persistence.loadWorkspace())?.analysisResult).toEqual(note)
    finish([{ id: 0, text: 'Hello' }])
    expect(await screen.findByRole('button', { name: /00:10Hello/ })).toBeVisible()
    expect((await persistence.loadWorkspace())?.analysisResult).toBeUndefined()
    expect(services.platform.getTranscript).not.toHaveBeenCalled()
  } finally {
    confirm.mockRestore()
  }
})

it('正文为空时仍能重试当前字幕并切换到另一个轨道', async () => {
  const fixture = await workspace(true)
  const subtitles = within(screen.getByRole('region', { name: '字幕文本' }))
  const playerLoad = vi.spyOn(fixture.services.player, 'load')
  const refresh = () => subtitles.getByRole('button', { name: '刷新字幕' })
  const language = () => subtitles.getByRole('combobox', { name: '字幕语言' })
  fixture.fail('empty')
  fireEvent.click(refresh())
  expect(await subtitles.findByRole('alert')).toHaveTextContent('字幕正文为空')
  expect(refresh()).toBeEnabled()
  expect(language()).toHaveValue('zh-CN')
  expect(subtitles.getByRole('option', { name: 'English' })).toBeVisible()

  fireEvent.change(language(), { target: { value: 'en' } })
  expect(await subtitles.findByRole('button', { name: /English subtitle/ })).toBeVisible()
  expect(subtitles.queryByRole('alert')).not.toBeInTheDocument()

  fireEvent.change(language(), { target: { value: 'zh-CN' } })
  expect(await subtitles.findByRole('alert')).toHaveTextContent('字幕正文为空')
  fixture.succeed()
  fireEvent.click(refresh())
  expect(await subtitles.findByRole('button', { name: /本次成功的新字幕/ })).toBeVisible()
  expect(playerLoad).not.toHaveBeenCalled()
})

it.each([
  ['unavailable', '视频没有可用字幕目录'],
  ['network', '字幕加载失败，请检查网络连接'],
  ['login-required', '字幕需要登录或当前会话无权访问'],
  ['permission-denied', '当前账号无权访问字幕'],
  ['empty', '字幕正文为空'],
] as const)('同视频刷新 %s 时清空旧字幕并显示分类；随后成功清除错误', async (kind, message) => {
  const fixture = await workspace()
  fixture.fail(kind)
  load()
  await loaded()
  const subtitles = within(screen.getByRole('region', { name: '字幕文本' }))
  expect(subtitles.queryByRole('button', { name: /00:10上次加载的 A 字幕/ })).not.toBeInTheDocument()
  const alert = subtitles.getByRole('alert')
  expect(alert).toBeVisible()
  expect(alert).toHaveTextContent(message)
  expect(alert).not.toHaveTextContent('以下为上次加载字幕')
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  fixture.succeed()
  load()
  await screen.findByRole('button', { name: /00:10本次成功的新字幕/ })
  await loaded()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText(/以下为上次加载字幕/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /上次加载的 A 字幕/ })).not.toBeInTheDocument()
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  expect(fixture.services.ai.analyze).not.toHaveBeenCalled()
})

it('再次刷新 pending 时清空旧字幕，不把加载状态报告成失败', async () => {
  const fixture = await workspace()
  fixture.fail('network')
  load()
  await loaded()
  expect(screen.getByRole('alert')).toBeVisible()
  fixture.succeed()
  const getTranscript = fixture.services.platform.getTranscript!.bind(fixture.services.platform)
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  fixture.services.platform.getTranscript = async (...args) => { await pending; return getTranscript(...args) }
  load()
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(screen.getByRole('button', { name: '加载中…' })).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByRole('button', { name: /00:10上次加载的 A 字幕/ })).not.toBeInTheDocument()
  release()
  await screen.findByRole('button', { name: /00:10本次成功的新字幕/ })
  await loaded()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(fixture.services.ai.analyze).not.toHaveBeenCalled()
})

it('A 切换 B 播放器失败时继续保留 A 字幕，只显示原加载错误', async () => {
  const fixture = await workspace()
  fixture.services.player.load = async (video) => {
    if (video.platformVideoId === 'BVfixtureB') throw new Error('B 播放器加载失败')
  }
  load('https://www.bilibili.com/video/BVfixtureB')
  await loaded()
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(screen.getByRole('region', { name: '播放小窗' })).toBeVisible()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('B 播放器加载失败')
  fireEvent.click(screen.getByRole('button', { name: '视频播放' }))
  expect(screen.getByRole('button', { name: /00:10上次加载的 A 字幕/ })).toBeVisible()
  expect(within(screen.getByRole('region', { name: '字幕文本' })).queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText(/以下为上次加载字幕/)).not.toBeInTheDocument()
  expect(fixture.services.ai.analyze).not.toHaveBeenCalled()
})

it('B 新视频字幕失败且没有旧字幕时，保留原空字幕错误，不重复提示', async () => {
  const fixture = await workspace()
  fixture.fail('login-required')
  load('https://www.bilibili.com/video/BVfixtureB')
  await loaded()
  const subtitles = within(screen.getByRole('region', { name: '字幕文本' }))
  expect(screen.getByRole('heading', { name: 'BVfixtureB' })).toBeVisible()
  expect(subtitles.getByRole('alert')).toHaveTextContent('字幕需要登录或当前会话无权访问')
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.queryByRole('button', { name: /上次加载的 A 字幕/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/以下为上次加载字幕/)).not.toBeInTheDocument()
  expect(fixture.services.ai.analyze).not.toHaveBeenCalled()
})
