import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices } from '../../src/application/ports'

function createJourneyServices(): ApplicationServices {
  return {
    platform: {
      name: '测试平台边界',
      openVideo: async (url) => ({ url, title: '测试视频', platform: '测试平台' }),
    },
    player: {
      name: '测试播放器边界',
      load: async () => undefined,
      play: async () => undefined,
      pause: async () => undefined,
      seek: async () => undefined,
      currentTime: async () => 0,
      duration: async () => 0,
    },
    ai: {
      name: '测试 AI 服务边界',
      analyze: async () => ({ highlights: [], note: '测试笔记' }),
    },
  }
}

function loginToWorkspace() {
  if (!vi.isMockFunction(window.confirm)) vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

function browseAddressForm() {
  const field = screen.getByRole('textbox', { name: '浏览地址' })
  const form = field.closest('form')
  if (!form) throw new Error('浏览地址输入框不在 form 内')
  return { field, form }
}

function mockWebviewCreateElement() {
  const createdWebviews: HTMLElement[] = []
  const realCreate = Document.prototype.createElement
  vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (
    this: Document,
    tag: string,
    options?: ElementCreationOptions,
  ) {
    const element = realCreate.call(this, tag, options)
    if (tag !== 'webview') return element
    createdWebviews.push(element)
    let srcValue = ''
    Object.defineProperty(element, 'src', {
      configurable: true,
      get: () => srcValue,
      set: (value: string) => {
        srcValue = value
        element.setAttribute('src', value)
      },
    })
    return element
  })
  return { createdWebviews }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('工作区地址栏', () => {
  it('起始卡片无前往按钮；新占位文案；三个导航图标禁用', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    expect(screen.queryByRole('button', { name: '前往' })).not.toBeInTheDocument()
    expect(screen.queryByText('浏览地址')).not.toBeInTheDocument()
    const { field } = browseAddressForm()
    expect(field).toHaveAttribute('placeholder', '输入网址后按 Enter 浏览')

    const home = screen.getByRole('button', { name: '卡片首页' })
    const back = screen.getByRole('button', { name: '网页后退' })
    expect(home.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(home).toBeEnabled()
    expect(back).toBeDisabled()
    expect(screen.getByRole('button', { name: '网页前进' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '刷新网页' })).toBeDisabled()
  })

  it('未提交浏览地址前加载视频保持禁用；提交浏览 form 后变为可用', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    const videoUrl = 'https://fixture.test/video/address-bar-gate'
    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: videoUrl } })
    expect(screen.getByRole('button', { name: '加载视频' })).toBeDisabled()

    fireEvent.submit(form)
    expect(screen.getByRole('button', { name: '加载视频' })).toBeEnabled()
  })

  it('浏览中相同地址再次提交不导航；不同地址则更新；刷新收回草稿', async () => {
    const { createdWebviews } = mockWebviewCreateElement()
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    const first = 'https://fixture.test/browse/a'
    const second = 'https://fixture.test/browse/b'
    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: first } })
    fireEvent.submit(form)

    await waitFor(() => expect(createdWebviews).toHaveLength(1))
    const webview = createdWebviews[0] as HTMLElement & { reload?: () => void }
    const reload = vi.fn()
    webview.reload = reload
    expect(webview.getAttribute('src')).toBe(first)

    fireEvent.change(field, { target: { value: `  ${first}  ` } })
    fireEvent.submit(form)
    expect(webview.getAttribute('src')).toBe(first)

    fireEvent.change(field, { target: { value: second } })
    fireEvent.submit(form)
    await waitFor(() => expect(webview.getAttribute('src')).toBe(second))

    fireEvent.change(field, { target: { value: '草稿不会保留' } })
    expect(field).toHaveValue('草稿不会保留')
    fireEvent.click(screen.getByRole('button', { name: '刷新网页' }))
    expect(field).toHaveValue(second)
    expect(reload).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '卡片首页' }))
    expect(screen.getByLabelText('开始浏览')).toBeVisible()
    expect(screen.queryByLabelText('网页浏览')).not.toBeInTheDocument()
  })

  it('已加载视频再次浏览时返回播放单独一行，地址栏右侧仍只有加载视频', async () => {
    mockWebviewCreateElement()
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({
      url,
      title: '地址栏回归播放',
      platform: '测试平台',
      duration: 60,
    })

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()

    const videoUrl = 'https://fixture.test/video/return-playback'
    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: videoUrl } })
    fireEvent.submit(form)
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: '地址栏回归播放' })).toBeVisible()

    fireEvent.change(field, { target: { value: 'https://fixture.test/another-page' } })
    fireEvent.submit(form)
    await waitFor(() => expect(screen.getByLabelText('网页浏览')).toBeVisible())

    const videoRegion = screen.getByLabelText('视频区域')
    const region = within(videoRegion)

    expect(region.getByRole('button', { name: '返回播放' })).toBeVisible()
    expect(region.getByRole('button', { name: '加载视频' })).toBeVisible()
    expect(region.getByRole('button', { name: '网页后退' })).toBeVisible()

    const returnRow = region.getByRole('button', { name: '返回播放' }).parentElement
    const loadButton = region.getByRole('button', { name: '加载视频' })
    expect(returnRow?.contains(loadButton)).toBe(false)
  })

  it('卡片首页有当前视频时不显示返回播放；网页后退回到播放器且不重复加载', async () => {
    const openVideo = vi.fn(async (url: string) => ({
      url,
      title: '卡片首页后退回归',
      platform: '测试平台',
      duration: 60,
    }))
    const playerLoad = vi.fn(async () => undefined)
    const services = createJourneyServices()
    services.platform.openVideo = openVideo
    services.player.load = playerLoad

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()

    const videoUrl = 'https://fixture.test/video/cards-home-back'
    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: videoUrl } })
    fireEvent.submit(form)
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: '卡片首页后退回归' })).toBeVisible()
    expect(openVideo).toHaveBeenCalledTimes(1)
    expect(playerLoad).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '卡片首页' }))
    expect(screen.getByLabelText('开始浏览')).toBeVisible()
    expect(screen.queryByRole('button', { name: '返回播放' })).not.toBeInTheDocument()

    const back = screen.getByRole('button', { name: '网页后退' })
    expect(back).toBeEnabled()

    fireEvent.click(back)
    expect(await screen.findByRole('heading', { name: '卡片首页后退回归' })).toBeVisible()
    expect(openVideo).toHaveBeenCalledTimes(1)
    expect(playerLoad).toHaveBeenCalledTimes(1)
  })
})