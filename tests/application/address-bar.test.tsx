import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import type { ApplicationServices } from '@en-app/ports'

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
  vi.unstubAllEnvs()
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

  it('回到卡片后再次打开仍在加载的 YouTube 首页时复用同一个 webview', () => {
    const { createdWebviews } = mockWebviewCreateElement()
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    const openYouTube = () => fireEvent.click(screen.getByRole('button', { name: /打开 YouTube 首页/ }))
    openYouTube()
    const home = createdWebviews[0]

    fireEvent.click(screen.getByRole('button', { name: '卡片首页' }))
    expect(home.isConnected).toBe(true)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    openYouTube()
    expect(createdWebviews).toEqual([home])
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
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

  it('从 YouTube 首页点进观看页后可加载正在显示的视频，不重新导航', async () => {
    vi.stubEnv('VITEST', '')
    const watchUrl = 'https://www.youtube.com/watch?v=fixture1234'
    const services = createJourneyServices()
    const openVideo = vi.fn(async (url: string) => ({ url, title: '当前视频', platform: 'YouTube' }))
    services.platform.openVideo = openVideo
    const { createdWebviews } = mockWebviewCreateElement()
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()

    fireEvent.click(screen.getByRole('button', { name: /打开 YouTube 首页/ }))
    const guest = createdWebviews[0]
    const target = guest.getAttribute('src')
    const button = screen.getByRole('button', { name: '加载视频' })
    expect(button).toBeDisabled()

    const reload = vi.fn()
    Object.assign(guest, { getURL: () => watchUrl, reload })
    fireEvent(guest, new Event('did-navigate-in-page'))
    const { field } = browseAddressForm()
    expect(field).toHaveValue(watchUrl)
    expect(button).toBeEnabled()
    expect(createdWebviews).toEqual([guest])
    expect(guest.getAttribute('src')).toBe(target)

    const draftUrl = 'https://www.youtube.com/watch?v=different12'
    fireEvent.change(field, { target: { value: draftUrl } })
    fireEvent.click(screen.getByRole('button', { name: '刷新网页' }))
    expect(field).toHaveValue(watchUrl)
    expect(reload).toHaveBeenCalledTimes(1)

    fireEvent.change(field, { target: { value: draftUrl } })
    fireEvent.click(button)
    await waitFor(() => expect(openVideo.mock.calls.map(([url]) => url)).toEqual([watchUrl]))
  })

  it('加载视频后可用地址栏后退回到来源网页，不重新加载视频', async () => {
    const { createdWebviews } = mockWebviewCreateElement()
    const url = 'https://www.bilibili.com/video/BV1xx411c7mD'
    const services = createJourneyServices()
    const load = vi.fn(services.player.load)
    render(<EasyNoteApp services={{ ...services, player: { ...services.player, load } }} />)
    loginToWorkspace()
    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: url } })
    fireEvent.submit(form)
    const guest = createdWebviews[0] as HTMLElement & { goBack?: () => void }
    guest.goBack = vi.fn()
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '测试视频' })).toBeVisible()

    const back = screen.getByRole('button', { name: '网页后退' })
    expect(back).toBeEnabled()
    fireEvent.click(back)
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    expect(createdWebviews).toEqual([guest])
    expect(field).toHaveValue(url)
    expect(guest.goBack).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '返回播放' })).toBeVisible()
  })

  it('从播放回到站内跳转的来源页后，仍可沿原网页历史后退', async () => {
    const { createdWebviews } = mockWebviewCreateElement()
    const home = 'https://www.bilibili.com/'
    const watch = 'https://www.bilibili.com/video/BV1xx411c7mD'
    const services = createJourneyServices()
    services.platform.openVideo = async () => ({ url: `${watch}?canonical=1`, title: '站内跳转视频', platform: 'Bilibili' })
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.click(screen.getByRole('button', { name: /打开 Bilibili 首页/ }))
    const guest = createdWebviews[0]
    let documentUrl = watch
    const goBack = vi.fn(() => { documentUrl = home })
    const setAudioMuted = vi.fn()
    Object.assign(guest, { getURL: () => documentUrl, canGoBack: () => documentUrl !== home, goBack, setAudioMuted, isAudioMuted: () => false })
    fireEvent(guest, new Event('did-navigate-in-page'))
    const { field } = browseAddressForm()
    expect(field).toHaveValue(watch)
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '站内跳转视频' })).toBeVisible()
    expect(field).toHaveValue(`${watch}?canonical=1`)
    expect(setAudioMuted).toHaveBeenLastCalledWith(true)

    const back = screen.getByRole('button', { name: '网页后退' })
    fireEvent.click(back)
    expect(field).toHaveValue(watch)
    expect(guest.getAttribute('src')).toBe(home)
    expect(goBack).not.toHaveBeenCalled()
    expect(setAudioMuted).toHaveBeenLastCalledWith(false)
    fireEvent.click(back)
    fireEvent(guest, new Event('did-navigate'))
    expect(goBack).toHaveBeenCalledTimes(1)
    expect(field).toHaveValue(home)
    expect(createdWebviews).toEqual([guest])
  })

  it('已加载视频提交浏览地址时调用播放器 suspendForBrowse', async () => {
    const suspendForBrowse = vi.fn(async () => undefined)
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({
      url,
      title: '挂起播放器测试',
      platform: '测试平台',
      duration: 60,
    })
    services.player.suspendForBrowse = suspendForBrowse
    mockWebviewCreateElement()
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()

    const videoUrl = 'https://fixture.test/video/suspend-browse'
    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: videoUrl } })
    fireEvent.submit(form)
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '挂起播放器测试' })).toBeVisible()
    suspendForBrowse.mockClear()

    fireEvent.change(field, { target: { value: 'https://www.youtube.com/' } })
    fireEvent.submit(form)
    await waitFor(() => expect(suspendForBrowse).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
  })

  it('播放进度读取卡住时仍先挂起播放器再打开首页', async () => {
    const suspendForBrowse = vi.fn(async () => undefined)
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({
      url,
      title: '进度卡住仍挂起',
      platform: '测试平台',
      duration: 60,
    })
    let hangCurrentTime = false
    services.player.currentTime = () => hangCurrentTime ? new Promise<number>(() => undefined) : Promise.resolve(12)
    services.player.suspendForBrowse = suspendForBrowse
    mockWebviewCreateElement()
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()

    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: 'https://fixture.test/video/hung-time' } })
    fireEvent.submit(form)
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '进度卡住仍挂起' })).toBeVisible()
    hangCurrentTime = true
    suspendForBrowse.mockClear()

    fireEvent.change(field, { target: { value: 'https://www.youtube.com/' } })
    fireEvent.submit(form)
    await waitFor(() => expect(suspendForBrowse).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
  })

  it('已加载视频点击卡片首页会挂起播放器', async () => {
    const suspendForBrowse = vi.fn(async () => undefined)
    const openVideo = vi.fn(async (url: string) => ({
      url,
      title: '首页挂起播放',
      platform: '测试平台',
      duration: 60,
    }))
    const playerLoad = vi.fn(async () => undefined)
    const services = createJourneyServices()
    services.platform.openVideo = openVideo
    services.player.load = playerLoad
    services.player.suspendForBrowse = suspendForBrowse
    render(<EasyNoteApp services={services} />)
    loginToWorkspace()

    const { field, form } = browseAddressForm()
    fireEvent.change(field, { target: { value: 'https://fixture.test/video/cards-suspend' } })
    fireEvent.submit(form)
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '首页挂起播放' })).toBeVisible()
    suspendForBrowse.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '卡片首页' }))
    await waitFor(() => expect(suspendForBrowse).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('开始浏览')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '网页后退' }))
    expect(await screen.findByRole('heading', { name: '首页挂起播放' })).toBeVisible()
    expect(playerLoad).toHaveBeenCalledTimes(2)
    expect(openVideo).toHaveBeenCalledTimes(1)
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