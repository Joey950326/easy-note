import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ApplicationServices } from '../../src/application/ports'
import { BilibiliPublicPlatform } from '../../src/platform/bilibili'
import { EasyNoteApp } from '../../src/renderer/App'
import { loadWorkspaceVideo, waitForVideoLoadIdle } from './workspace-load-helpers'

const videoUrl = 'https://www.bilibili.com/video/BVfixtureA'
type SubtitleResponse = 'success' | 'unavailable' | 'network' | 'login-required' | 'permission-denied' | 'empty'

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
}

async function workspace(includeMultiple = false) {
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
    ai: { name: '禁止自动分析', analyze: vi.fn(async () => { throw new Error('字幕刷新不应触发 AI') }) },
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
  expect(screen.getByRole('heading', { name: 'BVfixtureA' })).toBeVisible()
  expect(screen.getByRole('button', { name: /00:10上次加载的 A 字幕/ })).toBeVisible()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('B 播放器加载失败')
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
