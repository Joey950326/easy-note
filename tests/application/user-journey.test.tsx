import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { EasyNoteApp } from '../../src/renderer/App'
import type { ApplicationServices } from '../../src/application/ports'
import { YouTubePublicPlatform } from '../../src/platform/youtube'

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

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function loginToWorkspace() {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
}

describe('本地用户登录用户旅程', () => {
  it('未登录时阻止进入工作区，使用默认凭证登录后进入基础工作区', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
    expect(screen.getByText(/测试平台边界/)).toBeVisible()
  })

  it('错误凭证显示明确提示并保持在登录页', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'wrong' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('alert')).toHaveTextContent('用户名或密码错误')
    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
  })

  it('选择记住登录状态后重新加载可以恢复会话', () => {
    const firstRender = render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByLabelText('记住登录状态'))
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    firstRender.unmount()

    render(<EasyNoteApp services={createJourneyServices()} />)

    expect(screen.getByRole('region', { name: '视频工作区' })).toBeVisible()
  })

  it('可以主动退出登录并再次受到工作区保护', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    fireEvent.click(screen.getByRole('button', { name: '退出登录' }))

    expect(screen.getByRole('heading', { name: '登录 Easy Note' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频工作区' })).not.toBeInTheDocument()
  })

  it('登录后展示侧边栏、视频区域和 AI 助手空状态', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('navigation', { name: '应用导航' })).toBeVisible()
    expect(screen.getByRole('button', { name: '工作区' })).toBeVisible()
    expect(screen.getByRole('button', { name: '设置' })).toBeVisible()
    expect(screen.getByText('当前用户')).toBeVisible()
    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'AI 助手区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
    const videoUrl = screen.getByRole('textbox', { name: '视频 URL' })
    expect(videoUrl).toBeVisible()
    fireEvent.change(videoUrl, { target: { value: 'https://www.youtube.com/watch?v=test' } })
    expect(videoUrl).toHaveValue('https://www.youtube.com/watch?v=test')
  })

  it('可以在工作区和设置占位页面之间切换', () => {
    render(<EasyNoteApp services={createJourneyServices()} />)
    loginToWorkspace()

    fireEvent.click(screen.getByRole('button', { name: '设置' }))

    expect(screen.getByRole('heading', { name: '设置' })).toBeVisible()
    expect(screen.getByText('设置页面暂未提供更多配置。')).toBeVisible()
    expect(screen.queryByRole('region', { name: '视频区域' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '工作区' }))

    expect(screen.getByRole('region', { name: '视频区域' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
  })

  it('输入测试视频 URL 后加载当前视频及其标题、来源和时长', async () => {
    let openedUrl = ''
    let loadedTitle = ''
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => {
      openedUrl = url
      return { url, title: '测试视频', platform: '测试平台' }
    }
    services.player.load = async (video) => {
      loadedTitle = video.title
    }
    services.player.duration = async () => 125

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/video/controlled-player' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    await waitFor(() => expect(screen.getByRole('heading', { name: '测试视频' })).toBeVisible())
    expect(openedUrl).toBe('https://fixture.test/video/controlled-player')
    expect(loadedTitle).toBe('测试视频')
    expect(screen.getByText('来源：测试平台')).toBeVisible()
    expect(screen.getByText('时长：02:05')).toBeVisible()
    expect(screen.getByRole('region', { name: '当前视频' })).toBeVisible()
  })

  it('通过受控播放器边界播放、暂停、调整进度并跳转到指定时间点', async () => {
    let currentTime = 0
    let playCount = 0
    let pauseCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '受控测试视频', platform: '测试平台' })
    services.player.load = async () => undefined
    services.player.play = async () => { playCount += 1 }
    services.player.pause = async () => { pauseCount += 1 }
    services.player.seek = async (seconds) => { currentTime = seconds }
    services.player.currentTime = async () => currentTime
    services.player.duration = async () => 125

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/video/controlled-player' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: '受控测试视频' })).toBeVisible())

    fireEvent.click(screen.getByRole('button', { name: '播放' }))
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    expect(playCount).toBe(1)
    expect(pauseCount).toBe(1)

    fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '42' } })
    await waitFor(() => expect(screen.getByText('当前时间：00:42')).toBeVisible())

    fireEvent.change(screen.getByRole('spinbutton', { name: '跳转时间（秒）' }), { target: { value: '88' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    await waitFor(() => expect(screen.getByText('当前时间：01:28')).toBeVisible())
    expect(screen.getByText('总时长：02:05')).toBeVisible()
  })

  it('测试平台拒绝无效视频 URL 时显示明确错误', async () => {
    const services = createJourneyServices()
    services.platform.openVideo = async () => {
      throw new Error('不支持的视频 URL')
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://fixture.test/not-supported' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('不支持的视频 URL')
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
  })

  it('加载 Bilibili 视频后显示带时间信息的字幕并交给本地保存边界', async () => {
    const saved: Array<{ video: string; transcript: string }> = []
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({
      url,
      title: 'Bilibili 测试视频',
      platform: 'Bilibili',
      duration: 125,
    })
    services.platform.getTranscript = async () => ({
      language: '中文',
      text: '第一段字幕\\n第二段字幕',
      cues: [
        { startTime: 0, endTime: 4, text: '第一段字幕' },
        { startTime: 4, endTime: 9, text: '第二段字幕' },
      ],
    })
    services.persistence = {
      saveWorkspace: async (video, transcript) => {
        saved.push({ video: video.title, transcript: transcript.text })
      },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.bilibili.com/video/BV1fixture' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: 'Bilibili 测试视频' })).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(screen.getByRole('button', { name: /00:00第一段字幕/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /00:04第二段字幕/ })).toBeVisible()
    await waitFor(() => expect(saved).toEqual([{ video: 'Bilibili 测试视频', transcript: '第一段字幕\\n第二段字幕' }]))
  })

  it('加载 YouTube 公共视频后显示元数据、播放器和带时间信息的字幕', async () => {
    const youtubePlatform = new YouTubePublicPlatform({
      fetch: async (input) => {
        if (input.includes('/oembed')) {
          return new Response(JSON.stringify({ title: 'YouTube 测试视频' }), { status: 200 })
        }
        if (input.includes('youtube.com/watch')) {
          return new Response('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"YouTube 测试视频","lengthSeconds":"125"},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://fixture.youtube.test/captions","languageCode":"zh-CN","name":{"simpleText":"中文"}}]}}};</script>', { status: 200 })
        }
        return new Response('<text start="0" dur="4">第一句</text><text start="4" dur="5">第二句</text>', { status: 200 })
      },
    })
    const services: ApplicationServices = {
      ...createJourneyServices(),
      platform: youtubePlatform,
      player: {
        name: 'YouTube 测试播放器',
        load: async () => undefined,
        play: async () => undefined,
        pause: async () => undefined,
        seek: async () => undefined,
        currentTime: async () => 0,
        duration: async () => 125,
      },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.youtube.com/watch?v=ytfixture' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('heading', { name: 'YouTube 测试视频' })).toBeVisible()
    expect(screen.getByText('来源：YouTube')).toBeVisible()
    expect(screen.getByText('时长：02:05')).toBeVisible()
    expect(screen.getByText('字幕语言：中文')).toBeVisible()
    expect(screen.getByRole('button', { name: /00:04第二句/ })).toBeVisible()
  })

  it('Bilibili 视频分析同时展示看点、视频笔记并支持时间戳跳转和失败重试', async () => {
    let currentTime = 0
    let analyzeCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '待分析的 Bilibili 视频', platform: 'Bilibili', duration: 300 })
    services.platform.getTranscript = async () => ({
      language: '中文',
      text: '第一段字幕\\n第二段字幕',
      cues: [{ startTime: 0, endTime: 4, text: '第一段字幕' }, { startTime: 4, endTime: 9, text: '第二段字幕' }],
    })
    services.player.duration = async () => 300
    services.player.currentTime = async () => currentTime
    services.player.seek = async (seconds) => { currentTime = seconds }
    services.ai.analyze = async () => {
      analyzeCount += 1
      if (analyzeCount === 1) throw new Error('AI 暂时不可用')
      return {
        highlights: [{ startTime: 42, title: '关键转折', description: '视频在这里提出核心方法。' }],
        note: {
          overview: '视频介绍一种有效的方法。',
          keyPoints: [{ text: '核心方法可以拆成几个步骤。', timestamp: 42 }],
          actionItems: ['实践这个方法'],
          summary: '一个值得实践的方法。',
        },
      }
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), { target: { value: 'https://www.bilibili.com/video/BV1analysis' } })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))
    expect(await screen.findByRole('heading', { name: '待分析的 Bilibili 视频' })).toBeVisible()
    expect(screen.getByText('实际使用字幕：中文')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '生成视频笔记' }))
    expect(await screen.findByText('分析失败：AI 暂时不可用')).toBeVisible()
    expect(screen.getByRole('button', { name: '重试分析' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '重试分析' }))
    expect(await screen.findByRole('tab', { name: '视频看点' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: '视频看点' }))
    expect(screen.getByText('关键转折')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /00:42关键转折/ }))
    await waitFor(() => expect(screen.getByText('当前时间：00:42')).toBeVisible())

    fireEvent.click(screen.getByRole('tab', { name: '视频笔记' }))
    expect(screen.getByText('视频概览')).toBeVisible()
    expect(screen.getByText('视频介绍一种有效的方法。')).toBeVisible()
    expect(screen.getByText('核心方法可以拆成几个步骤。')).toBeVisible()
    expect(screen.getByText('实践这个方法')).toBeVisible()
    expect(screen.getByText('一个值得实践的方法。')).toBeVisible()
  })

  it('Bilibili 视频没有字幕时显示明确提示且不进入保存边界', async () => {
    let saveCount = 0
    const services = createJourneyServices()
    services.platform.openVideo = async (url) => ({ url, title: '无字幕视频', platform: 'Bilibili', duration: 60 })
    services.platform.getTranscript = async () => {
      throw new Error('视频没有可用字幕')
    }
    services.persistence = {
      saveWorkspace: async () => { saveCount += 1 },
    }

    render(<EasyNoteApp services={services} />)
    loginToWorkspace()
    fireEvent.change(screen.getByRole('textbox', { name: '视频 URL' }), {
      target: { value: 'https://www.bilibili.com/video/BV1nosubtitle' },
    })
    fireEvent.click(screen.getByRole('button', { name: '加载视频' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('视频没有可用字幕')
    expect(screen.getByRole('heading', { name: '准备开始' })).toBeVisible()
    expect(saveCount).toBe(0)
  })
})
