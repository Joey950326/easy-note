import { cleanup, fireEvent, render, screen, waitFor, act, within } from '@testing-library/react'
import { loadWorkspaceVideo, waitForVideoLoadIdle } from './workspace-load-helpers'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EasyNoteApp } from '@en-ui/renderer/App'
import { BilibiliSessionPlayer, type BilibiliMediaOpenResult } from '@en-platform/bilibili/bilibili-session-player'
import { PublicVideoPlayer } from '@en-platform/common/video-player'
import type { AnalysisResult, ApplicationServices, PersistedWorkspace, PlayerBoundary, VideoReference } from '@en-app/ports'

// Hold scheduler host turns, not promises: metadata acceptance and stale media can
// settle before React's passive effects, without a wall-clock delay or a retry.
const schedulerTurns = vi.hoisted(() => {
  const immediate = globalThis.setImmediate
  let held = false
  const pending: (() => void)[] = []
  globalThis.setImmediate = ((callback: (...args: unknown[]) => void, ...args: unknown[]) =>
    immediate(() => { if (held) pending.push(() => callback(...args)); else callback(...args) })) as typeof setImmediate
  return {
    hold: () => { held = true },
    checkpoint: () => new Promise<void>((resolve) => immediate(resolve)),
    release: () => { held = false; pending.splice(0).forEach((run) => immediate(run)) },
    restore: () => { globalThis.setImmediate = immediate },
  }
})

const context = { platform: 'Bilibili' as const, partition: 'persist:easy-note-platform-bilibili' }
const videoA = { url: 'https://fixture.test/a', title: 'A-visible-video', platform: 'Bilibili', platformVideoId: 'BVfixtureA', platformContentId: '1', duration: 120 }
const videoB = { ...videoA, url: 'https://fixture.test/b', title: 'B-metadata-success', platformVideoId: 'BVfixtureB', platformContentId: '2' }
const videoC = { ...videoB, url: 'https://fixture.test/c', platformVideoId: 'BVfixtureC', platformContentId: '3', title: 'C-video' }
const transcriptA = { language: '中文', text: 'A-transcript', cues: [{ startTime: 10, endTime: 12, text: 'A-transcript' }] }
const resultA = { highlights: [{ startTime: 42, title: 'A-highlight', description: 'fixture' }], note: { overview: 'A-note', keyPoints: [], actionItems: [], summary: 'A-summary' } }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r }); return { resolve, promise } }
function openPlaybackPage() {
  fireEvent.click(screen.getByRole('button', { name: '视频播放' }))
}
function tab(name: string) {
  if (!screen.queryByRole('tablist', { name: '视频内容' })) openPlaybackPage()
  fireEvent.click(screen.getByRole('tab', { name }))
}
function load(url: string) {
  loadWorkspaceVideo(url)
}
function supersedeWith(video: VideoReference) { load(video.url) }
function ask(question: string) { fireEvent.change(screen.getByRole('textbox', { name: '向 AI 提问' }), { target: { value: question } }); fireEvent.click(screen.getByRole('button', { name: '发送' })) }
function expandNoteEntry() {
  const toggle = screen.getByLabelText('笔记条目').querySelector('.note-entry-summary') as HTMLButtonElement | null
  if (toggle && toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
}
function expectNoteOverview(text: string) { expandNoteEntry(); expect(screen.getByText(text)).toBeVisible() }
function logout() {
  fireEvent.click(screen.getByRole('button', { name: '账户：user' }))
  fireEvent.click(screen.getByRole('button', { name: '退出当前账户' }))
}

afterAll(() => schedulerTurns.restore())
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline fixture forbids fetch') }))
  vi.stubGlobal('confirm', vi.fn(() => true))
})
afterEach(() => { schedulerTurns.release(); cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function fixture(message = 'fixture B media network rejection') {
  const calls: string[] = []
  const saves: unknown[] = []
  let persisted: PersistedWorkspace | null = null
  let openedCount = 0
  // Same DOM video fixture shape as media-subtitles-integration.test.tsx: no media decoding or network.
  const element = document.createElement('video')
  Object.assign(element, { load: () => calls.push('element.load'), pause: () => calls.push('element.pause'), play: async () => { calls.push('element.play') } })
  Object.defineProperty(element, 'duration', { configurable: true, value: 120 })
  const bridge = {
    open: vi.fn(async (video: VideoReference, _session = context): Promise<BilibiliMediaOpenResult> => {
      calls.push(`bridge.open:${video.title}`)
      if (video.title === videoB.title) { calls.push('bridge.reject:B'); throw new Error(message) }
      return opened(video)
    }),
    close: async (handle: string) => { calls.push(`bridge.close:${handle}`) },
  }
  function opened(video: VideoReference): BilibiliMediaOpenResult {
    const handle = `fixture-handle-${video.platformVideoId}-${++openedCount}`
    return { handle, source: `easy-note-media://${handle}`, sourceKind: 'muxed' }
  }
  const nativePlayer = new BilibiliSessionPlayer({ bridge, document: { createElement: () => element } })
  const inert: PlayerBoundary = { name: 'unused', load: async () => undefined, play: async () => undefined, pause: async () => undefined, seek: async () => undefined, currentTime: async () => 0, duration: async () => 0 }
  // Actual production composition; rejection propagates bridge.open -> native.load -> public.load -> App.
  const player = new PublicVideoPlayer(inert, inert, nativePlayer, inert)
  const actualLoad = player.load.bind(player)
  player.load = async (video, session) => { calls.push(`player.load:${video.title}`); try { await actualLoad(video, session); calls.push(`player.loaded:${video.title}`) } catch (e) { calls.push(`player.rejected:${video.title}`); throw e } }
  const services: ApplicationServices = {
    platform: { name: 'offline-fixture', openVideo: async (url) => { calls.push(`openVideo:${url.endsWith('/a') ? 'A' : 'B'}`); return url.endsWith('/a') ? videoA : videoB }, getTranscript: async (video) => { calls.push(`getTranscript:${video.title}`); return transcriptA } },
    platformBrowser: { platforms: ['Bilibili'], getSession: async () => ({ platform: 'Bilibili', session: 'synthetic-not-a-credential', sessionContext: context }), open: async () => undefined, login: async () => ({ platform: 'Bilibili', session: 'synthetic-not-a-credential', sessionContext: context }), unbind: async () => undefined, selectVideo: async () => videoB },
    platformSessionStore: { get: async () => null, save: async () => undefined, remove: async () => undefined },
    player,
    ai: { name: 'offline-ai-fixture', analyze: async () => { calls.push('ai.analyze:A'); return resultA }, ask: async () => { calls.push('ai.ask:A'); return 'A-answer' } },
    persistence: {
      saveWorkspace: async (video, transcript) => { calls.push(`saveWorkspace:${video.title}`); saves.push({ operation: 'workspace', video: video.title, transcript: transcript.text }); persisted = { video, transcript } },
      saveAnalysis: async (video, _transcript, analysisResult) => { calls.push(`saveAnalysis:${video.title}`); saves.push({ operation: 'analysis', video: video.title, note: analysisResult.note }); persisted = { video, transcript: _transcript, ...persisted, analysisResult } },
      saveConversation: async (video, conversation) => { calls.push(`saveConversation:${video.title}`); saves.push({ operation: 'conversation', video: video.title, messages: conversation.map((m) => m.content) }); if (persisted) persisted = { ...persisted, conversation } },
      clearData: async () => { calls.push('clearData'); persisted = null },
    },
  }
  render(<EasyNoteApp services={services} />)
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  load(videoA.url)
  await screen.findByRole('button', { name: /00:10A-transcript/ })
  expect(element.isConnected).toBe(true)
  tab('视频看点')
  await screen.findByText('A-highlight')
  tab('视频笔记')
  expect(screen.getByText('A-summary')).toBeVisible()
  ask('A-question')
  await screen.findByText('A-answer')
  await waitFor(() => expect(saves).toHaveLength(3))
  return { services, calls, saves, element, bridge, opened, persisted: () => persisted }
}

async function rejectB(message: string) {
  load(videoB.url)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message))
  await waitForVideoLoadIdle()
}

it('网页加载新视频等待或元数据失败时留在当前网页，保留原视频和笔记', async () => {
  const f = await fixture()
  const pending = deferred<VideoReference>()
  const open = vi.fn(async () => { await pending.promise; throw new Error('B 元数据加载失败') })
  f.services.platform.openVideo = open
  const playingSource = f.element.src
  load(videoB.url)
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(screen.getByRole('region', { name: '播放小窗' })).toContainElement(f.element)
  expect(f.element.src).toBe(playingSource)
  await act(async () => { pending.resolve(videoB) })
  expect(await screen.findByRole('alert')).toHaveTextContent('B 元数据加载失败')
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(screen.getByRole('textbox', { name: '浏览地址' })).toHaveValue(videoB.url)
  expect(f.bridge.open).toHaveBeenCalledTimes(1)
  expect(f.saves).toHaveLength(3)

  fireEvent.click(screen.getByRole('button', { name: '返回播放页' }))
  expect(screen.getByRole('heading', { name: videoA.title })).toBeVisible()
  tab('视频笔记')
  expect(screen.getByText('A-summary')).toBeVisible()
  expect(screen.getByText('A-answer')).toBeVisible()
})

it.each(['fixture B media network rejection', '平台会话已过期，请重新登录 Bilibili'])('old preservation contract: A survives B player.load rejection (%s)', async (message) => {
  const f = await fixture(message)
  tab('视频看点')
  fireEvent.click(screen.getByRole('button', { name: /00:42A-highlight/ }))
  await waitFor(() => expect(f.element.currentTime).toBe(42))
  await rejectB(message)
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(screen.getByRole('region', { name: '播放小窗' })).toContainElement(f.element)
  tab('视频笔记')
  // Genuine contract assertions, not artificial failing sentinels. Metadata alone is insufficient.
  expect.soft(screen.queryByRole('heading', { name: videoA.title })).toBeVisible()
  expect.soft(screen.queryByRole('heading', { name: videoB.title })).not.toBeInTheDocument()
  expect.soft(f.element.isConnected).toBe(true)
  expect.soft(f.element.src).toBe('easy-note-media://fixture-handle-BVfixtureA-2')
  expect(f.element.currentTime).toBe(42)
  expect(f.bridge.open).toHaveBeenLastCalledWith(videoA, context)
  expect(f.calls.filter((call) => call.startsWith('bridge.'))).toEqual([
    'bridge.open:A-visible-video', 'bridge.close:fixture-handle-BVfixtureA-1',
    'bridge.open:B-metadata-success', 'bridge.reject:B', 'bridge.open:B-metadata-success', 'bridge.reject:B', 'bridge.open:A-visible-video',
  ])
  expect.soft(screen.queryByText('A-summary')).toBeVisible()
  expect.soft(screen.queryByText('A-answer')).toBeVisible()
  tab('字幕')
  expect.soft(screen.queryByRole('button', { name: /00:10A-transcript/ })).toBeVisible()
  // Saved A remains intact: this deliberately distinguishes UI loss from storage deletion.
  expect(f.persisted()).toMatchObject({ video: videoA, transcript: transcriptA, analysisResult: resultA, conversation: [{ role: 'user', content: 'A-question' }, { role: 'assistant', content: 'A-answer' }] })
  expect(f.saves).toHaveLength(3)
  fireEvent.click(screen.getByLabelText('视频播放画面'))
  await waitFor(() => expect(f.calls.filter((call) => call === 'element.play')).toHaveLength(2))
})

it('generation guards discard late A analysis and conversation after B player.load rejection', async () => {
  const f = await fixture()
  const lateAnalysis = deferred<AnalysisResult>()
  const lateAnswer = deferred<string>()
  f.services.ai.ask = async () => { f.calls.push('ai.ask:late-A'); return lateAnswer.promise }
  f.services.ai.analyze = async () => { f.calls.push('ai.analyze:late-A'); return lateAnalysis.promise }
  ask('late-A-question')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: '重新生成视频笔记' }))
  load(videoB.url)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('fixture B media network rejection'))
  const saveCountBeforeLateResults = f.saves.length
  await act(async () => { lateAnalysis.resolve({ highlights: [], note: 'late-A-note-MUST-NOT-WRITE' }); lateAnswer.resolve('late-A-answer-MUST-NOT-WRITE'); await Promise.resolve() })
  expect(screen.queryByText('late-A-note-MUST-NOT-WRITE')).not.toBeInTheDocument()
  expect(screen.queryByText('late-A-answer-MUST-NOT-WRITE')).not.toBeInTheDocument()
  expect(f.saves).toHaveLength(saveCountBeforeLateResults)
  expect(f.persisted()).toMatchObject({ analysisResult: resultA, conversation: [{ role: 'user', content: 'A-question' }, { role: 'assistant', content: 'A-answer' }] })
  openPlaybackPage()
  expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false')
})

it('same-video reload clears completed notes and conversation without closing the new handle', async () => {
  const f = await fixture()
  load(videoA.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  await waitForVideoLoadIdle()
  tab('视频笔记')
  expect(screen.queryByText('A-note')).not.toBeInTheDocument()
  expect(screen.queryByText('A-answer')).not.toBeInTheDocument()
  expect(f.element.isConnected).toBe(true)
  expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual(['bridge.close:fixture-handle-BVfixtureA-1'])
  expect(f.persisted()?.analysisResult).toBeUndefined()
})

it.each([false, true])('B succeeds (retry=%s): commits B and clears A content only after media load succeeds', async (retry) => {
  const f = await fixture()
  if (retry) await rejectB('fixture B media network rejection')
  const pending = deferred<BilibiliMediaOpenResult>()
  f.bridge.open.mockImplementationOnce(async () => pending.promise)
  f.services.platform.getTranscript = async () => ({ ...transcriptA, text: 'B-transcript', cues: [{ startTime: 20, endTime: 22, text: 'B-transcript' }] })
  f.services.ai.analyze = async () => ({ highlights: [], note: 'B-note' })
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(retry ? 4 : 2))
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(screen.getByRole('region', { name: '播放小窗' })).toBeVisible()
  tab('视频笔记')
  expect(screen.getByText('A-summary')).toBeVisible()
  expect(screen.getByText('A-answer')).toBeVisible()
  await act(async () => { pending.resolve(f.opened(videoB)) })
  await screen.findByRole('heading', { name: videoB.title })
  tab('字幕')
  await screen.findByText('B-transcript')
  expect(screen.queryByText('A-transcript')).not.toBeInTheDocument()
  expect(f.element.isConnected).toBe(true)
  tab('视频笔记')
  await screen.findAllByText('B-note')
  expect(screen.queryByText('A-note')).not.toBeInTheDocument()
  expect(screen.queryByText('A-answer')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '设置' }))
  fireEvent.click(screen.getByRole('button', { name: '账户' }))
  expect(f.element.isConnected).toBe(true)
  expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', ...(retry ? ['bridge.close:fixture-handle-BVfixtureA-2'] : []),
  ])
  logout()
  await waitFor(() => expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', ...(retry ? ['bridge.close:fixture-handle-BVfixtureA-2'] : []), `bridge.close:fixture-handle-BVfixtureB-${retry ? 3 : 2}`,
  ]))
})

it.each(['logout', 'clear'] as const)('%s during pending B load releases its late handle without restoring A or saving B', async (exit) => {
  const f = await fixture()
  const pending = deferred<BilibiliMediaOpenResult>()
  f.bridge.open.mockImplementationOnce(async () => pending.promise)
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  if (exit === 'clear') {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
    fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
  } else {
    logout()
  }
  await screen.findByRole('button', { name: '登录' })
  await act(async () => { pending.resolve(f.opened(videoB)) })
  expect(f.element.isConnected).toBe(false)
  expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', 'bridge.close:fixture-handle-BVfixtureB-2',
  ])
  expect(f.bridge.open).toHaveBeenCalledTimes(2)
  expect(f.saves).toHaveLength(3)
  if (exit === 'clear') expect(f.persisted()).toBeNull()
  else expect(f.persisted()?.video).toEqual(videoA)
})

it('same-video reload failure automatically recovers and permits a subsequent reload', async () => {
  const f = await fixture()
  f.bridge.open.mockRejectedValueOnce(new Error('same-video load rejected'))
  load(videoA.url)
  await waitFor(() => expect(f.saves).toHaveLength(4))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(f.element.isConnected).toBe(true)
  tab('视频笔记')
  expect(screen.queryByText('A-note')).not.toBeInTheDocument()
  expect(screen.queryByText('A-answer')).not.toBeInTheDocument()
  load(videoA.url)
  await waitFor(() => expect(f.saves).toHaveLength(5))
  expect(f.element.isConnected).toBe(true)
  expect(f.element.src).toBe('easy-note-media://fixture-handle-BVfixtureA-3')
  expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', 'bridge.close:fixture-handle-BVfixtureA-2',
  ])
})

it('recovery rejection keeps notes and both errors visible and allows reconnecting A', async () => {
  const f = await fixture()
  f.bridge.open.mockRejectedValueOnce(new Error('B load rejected')).mockRejectedValueOnce(new Error('A reconnect rejected'))
  load(videoB.url)
  expect(await screen.findByRole('alert')).toHaveTextContent('A reconnect rejected')
  tab('视频笔记')
  expect(screen.getByText('A-summary')).toBeVisible()
  expect(screen.getByText('A-answer')).toBeVisible()
  tab('字幕')
  expect(screen.getByText('A-transcript')).toBeVisible()
  expect(f.saves).toHaveLength(3)
  load(videoA.url)
  await waitFor(() => expect(f.saves).toHaveLength(4))
  expect(f.element.isConnected).toBe(true)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('logout while A recovery is pending releases its late handle and never remounts it', async () => {
  const f = await fixture()
  const pending = deferred<BilibiliMediaOpenResult>()
  f.bridge.open.mockRejectedValueOnce(new Error('B rejected')).mockImplementationOnce(async () => pending.promise)
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(3))
  logout()
  await screen.findByRole('button', { name: '登录' })
  await act(async () => { pending.resolve(f.opened(videoA)) })
  expect(f.element.isConnected).toBe(false)
  expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', 'bridge.close:fixture-handle-BVfixtureA-2',
  ])
  expect(f.saves).toHaveLength(3)
})

it('superseding selection waits for stale media load and never closes the new selection handle', async () => {
  const f = await fixture()
  const pending = deferred<BilibiliMediaOpenResult>()
  f.bridge.open.mockImplementationOnce(async () => pending.promise)
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  const videoC = { ...videoB, title: 'C-video', url: 'https://fixture.test/c', platformVideoId: 'BVfixtureC', platformContentId: '3' }
  f.services.platformBrowser!.selectVideo = async () => videoC
  f.services.platform.openVideo = async () => videoC
  f.bridge.open.mockImplementationOnce(async (video) => { f.calls.push(`bridge.open:${video.title}`); return f.opened(video) })
  supersedeWith(videoC)
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(f.bridge.open).toHaveBeenCalledTimes(2)
  await act(async () => { pending.resolve(f.opened(videoB)) })
  await screen.findByRole('heading', { name: videoC.title })
  await waitForVideoLoadIdle()
  expect(f.element.isConnected).toBe(true)
  expect(f.element.src).toBe('easy-note-media://fixture-handle-BVfixtureC-3')
  expect(f.calls.filter((call) => call.startsWith('bridge.'))).toEqual([
    'bridge.open:A-visible-video', 'bridge.close:fixture-handle-BVfixtureA-1',
    'bridge.close:fixture-handle-BVfixtureB-2', 'bridge.open:C-video',
  ])
  expect(f.saves).toHaveLength(4)
  expect(f.persisted()?.video).toEqual(videoC)
})

it('late transcript from an earlier reload cannot overwrite restored A after B rejects', async () => {
  const f = await fixture()
  const lateTranscript = deferred<typeof transcriptA>()
  f.services.platform.getTranscript = async () => lateTranscript.promise
  load(videoA.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  // Platform selection can supersede a load while its transcript is still pending.
  supersedeWith(videoC)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('fixture B media network rejection'))
  await act(async () => { lateTranscript.resolve({ ...transcriptA, text: 'late-transcript', cues: [{ startTime: 1, endTime: 2, text: 'late-transcript' }] }) })
  expect(screen.queryByText('A-transcript')).not.toBeInTheDocument()
  expect(screen.queryByText('late-transcript')).not.toBeInTheDocument()
  expect(f.element.isConnected).toBe(true)
  expect(f.saves).toHaveLength(3)
})

it('A requests started while B is loading cannot populate B after the successful commit', async () => {
  const f = await fixture()
  const pending = deferred<BilibiliMediaOpenResult>()
  const lateAnswer = deferred<string>()
  const lateAnalysis = deferred<AnalysisResult>()
  f.bridge.open.mockImplementationOnce(async () => pending.promise)
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  tab('视频笔记')
  f.services.ai.ask = async () => lateAnswer.promise
  const pendingBAnalysis = deferred<AnalysisResult>()
  const analyzeDuringLoad = vi.fn(async (input: { video: VideoReference }) => input.video === videoA ? lateAnalysis.promise : pendingBAnalysis.promise)
  f.services.ai.analyze = analyzeDuringLoad
  ask('A-question-during-load')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: '重新生成视频笔记' }))
  await act(async () => { pending.resolve(f.opened(videoB)) })
  await screen.findByRole('heading', { name: videoB.title })
  await waitFor(() => expect(f.saves).toHaveLength(4))
  expect(analyzeDuringLoad.mock.calls.filter(([input]) => input.video === videoB)).toHaveLength(1)
  await act(async () => { lateAnswer.resolve('late-during-load-answer'); lateAnalysis.resolve({ highlights: [], note: 'late-during-load-note' }) })
  tab('视频笔记')
  expect(screen.queryByText('late-during-load-answer')).not.toBeInTheDocument()
  expect(screen.queryByText('late-during-load-note')).not.toBeInTheDocument()
  expect(f.saves).toHaveLength(4)
  expect(f.persisted()).toMatchObject({ video: videoB })
  expect(f.persisted()?.conversation).toBeUndefined()
  expect(f.persisted()?.analysisResult).toBeUndefined()
})

it('cross-mount ownership: late B after logout/login cannot replace or close current C', async () => {
  const f = await fixture()
  const pending = deferred<BilibiliMediaOpenResult>()
  f.bridge.open.mockImplementationOnce(async () => pending.promise)
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  logout()
  await screen.findByRole('button', { name: '登录' })
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  const videoC = { ...videoB, title: 'C-current-owner', url: 'https://fixture.test/c', platformVideoId: 'BVfixtureC', platformContentId: '3' }
  f.services.platform.openVideo = async () => videoC
  f.services.platform.getTranscript = async () => ({ ...transcriptA, text: 'C-transcript', cues: [{ startTime: 1, endTime: 2, text: 'C-transcript' }] })
  load(videoC.url)
  await screen.findByText('C-transcript')
  const sourceC = f.element.src
  expect(sourceC).toBe('easy-note-media://fixture-handle-BVfixtureC-2')
  const savesBeforeLateB = f.saves.length
  await act(async () => { pending.resolve(f.opened(videoB)) })
  expect.soft(f.element.src).toBe(sourceC)
  expect.soft(f.element.isConnected).toBe(true)
  expect.soft(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', 'bridge.close:fixture-handle-BVfixtureB-3',
  ])
  fireEvent.click(screen.getByLabelText('视频播放画面'))
  await waitFor(() => expect(f.calls).toContain('element.play'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: videoC.title })).toBeVisible()
  expect(screen.getByText('C-transcript')).toBeVisible()
  expect(f.saves).toHaveLength(savesBeforeLateB)
  expect(f.persisted()?.video).toEqual(videoC)
  logout()
  await waitFor(() => expect(f.calls.filter((call) => call === 'bridge.close:fixture-handle-BVfixtureC-2')).toHaveLength(1))
})

it('metadata pending tab intent: B keeps the note tab and analyzes once without a second click', async () => {
  const f = await fixture()
  const pendingMetadata = deferred<VideoReference>()
  const pendingAnalysis = deferred<AnalysisResult>()
  const openVideo = vi.fn(async () => pendingMetadata.promise)
  f.services.platform.openVideo = openVideo
  f.bridge.open.mockImplementationOnce(async (video) => f.opened(video))
  f.services.platform.getTranscript = async (video) => video === videoB
    ? { ...transcriptA, text: 'B-transcript', cues: [{ startTime: 20, endTime: 22, text: 'B-transcript' }] }
    : transcriptA
  const analyze = vi.fn(async (input: { video: VideoReference }) => input.video === videoB ? pendingAnalysis.promise : resultA)
  f.services.ai.analyze = analyze
  load(videoB.url)
  await waitFor(() => expect(openVideo).toHaveBeenCalledWith(videoB.url, undefined))
  expect(f.bridge.open).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: '加载中…' })).toHaveAttribute('aria-busy', 'true')
  tab('视频笔记')
  expect(screen.getByText('A-summary')).toBeVisible()
  expect(analyze).not.toHaveBeenCalled()
  await act(async () => { pendingMetadata.resolve(videoB) })
  await screen.findByRole('heading', { name: videoB.title })
  await waitForVideoLoadIdle()
  expect.soft(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
  expect.soft(analyze).toHaveBeenCalledTimes(1)
  expect(analyze).toHaveBeenCalledWith({ video: videoB, transcript: 'B-transcript' })
  tab('视频看点')
  tab('视频笔记')
  expect(analyze).toHaveBeenCalledTimes(1)
  await act(async () => { pendingAnalysis.resolve({ highlights: [], note: 'B-metadata-intended-note' }) })
  await screen.findAllByText('B-metadata-intended-note')
  tab('视频看点')
  tab('视频笔记')
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
})

it('pending replacement tab intent: B analyzes once when its transcript arrives without a second click', async () => {
  const f = await fixture()
  const pendingMedia = deferred<BilibiliMediaOpenResult>()
  const pendingTranscript = deferred<typeof transcriptA>()
  const pendingAnalysis = deferred<AnalysisResult>()
  f.bridge.open.mockImplementationOnce(async () => pendingMedia.promise)
  f.services.platform.getTranscript = async () => pendingTranscript.promise
  const analyze = vi.fn(async () => pendingAnalysis.promise)
  f.services.ai.analyze = analyze
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  tab('视频笔记')
  expect(screen.getByText('A-summary')).toBeVisible()
  expect(analyze).not.toHaveBeenCalled()
  await act(async () => { pendingMedia.resolve(f.opened(videoB)) })
  await screen.findByRole('heading', { name: videoB.title })
  expect(analyze).not.toHaveBeenCalled()
  await act(async () => { pendingTranscript.resolve({ ...transcriptA, text: 'B-transcript', cues: [{ startTime: 20, endTime: 22, text: 'B-transcript' }] }) })
  await waitFor(() => expect(analyze).toHaveBeenCalledTimes(1))
  expect(analyze).toHaveBeenCalledWith({ video: videoB, transcript: 'B-transcript' })
  expect(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
  tab('视频看点')
  tab('视频笔记')
  expect(analyze).toHaveBeenCalledTimes(1)
  await act(async () => { pendingAnalysis.resolve({ highlights: [], note: 'B-intended-note' }) })
  await screen.findAllByText('B-intended-note')
  tab('视频看点')
  tab('视频笔记')
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('tab', { name: '视频笔记' })).toHaveAttribute('aria-selected', 'true')
})

it('accepted C before old B settles discards B intent and only commits C', async () => {
  const f = await fixture()
  const pendingMedia = deferred<BilibiliMediaOpenResult>()
  const pendingMetadata = deferred<VideoReference>()
  const videoC = { ...videoB, url: 'https://fixture.test/c', title: 'C-accepted-selection', platformVideoId: 'BVfixtureC', platformContentId: '3' }
  const transcriptB = { ...transcriptA, text: 'B-transcript', cues: [{ startTime: 20, endTime: 22, text: 'B-transcript' }] }
  const transcriptC = { ...transcriptA, text: 'C-transcript', cues: [{ startTime: 30, endTime: 32, text: 'C-transcript' }] }
  f.bridge.open.mockImplementationOnce(async () => pendingMedia.promise)
  f.bridge.open.mockImplementation(async (video) => f.opened(video))
  const openVideo = vi.fn((url: string) => url === videoC.url ? pendingMetadata.promise : Promise.resolve(videoB))
  f.services.platform.openVideo = openVideo
  f.services.platform.getTranscript = async (video) => video.platformVideoId === videoB.platformVideoId ? transcriptB : transcriptC
  const analyze = vi.fn(async ({ video }: { video: VideoReference }) => ({ highlights: [], note: video.platformVideoId === videoB.platformVideoId ? 'B-stale-note' : 'C-explicit-note' }))
  f.services.ai.analyze = analyze
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  tab('视频笔记')
  f.services.platformBrowser!.selectVideo = async () => videoC
  supersedeWith(videoC)
  await waitFor(() => expect(openVideo).toHaveBeenCalledWith(videoC.url, undefined))
  schedulerTurns.hold()
  // select() already awaits this exact metadata promise. Its continuation accepts
  // C synchronously before ours resumes; no render/passive host turn can run yet.
  // Deliberately outside act, which would flush that effect and hide the race.
  pendingMetadata.resolve(videoC)
  await pendingMetadata.promise
  expect(screen.getByLabelText('网页浏览')).toBeVisible()
  expect(screen.getByRole('region', { name: '播放小窗' })).toBeVisible()
  expect(f.bridge.open).toHaveBeenCalledTimes(2)
  pendingMedia.resolve(f.opened(videoB))
  await schedulerTurns.checkpoint()
  expect(f.calls).toContain(`player.loaded:${videoB.title}`)
  expect.soft(analyze).not.toHaveBeenCalled()
  expect.soft(f.saves.filter((save) => (save as { video: string }).video === videoB.title)).toHaveLength(0)
  schedulerTurns.release()
  await screen.findByText('C-transcript')
  await waitForVideoLoadIdle()
  expect.soft(analyze).not.toHaveBeenCalled()
  expect.soft(f.saves.filter((save) => (save as { video: string }).video === videoB.title)).toHaveLength(0)
  expect(f.persisted()).toMatchObject({ video: videoC, transcript: transcriptC })
  expect(f.saves).toHaveLength(4)
  expect(f.calls.filter((call) => call.startsWith('bridge.close:'))).toEqual([
    'bridge.close:fixture-handle-BVfixtureA-1', 'bridge.close:fixture-handle-BVfixtureB-2',
  ])
  expect(f.element.src).toBe('easy-note-media://fixture-handle-BVfixtureC-3')
  expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
  tab('视频笔记')
  await screen.findAllByText('C-explicit-note')
  expect(analyze).toHaveBeenCalledExactlyOnceWith({ video: videoC, transcript: 'C-transcript' })
})

it.each(['media-failure', 'subtitle-failure', 'supersede', 'logout', 'clear', 'subtitle-tab'] as const)('pending replacement intent is discarded on %s and never analyzes an unrequested selection', async (cancel) => {
  const f = await fixture()
  let rejectMedia!: (error: Error) => void
  const pending = deferred<BilibiliMediaOpenResult>()
  const media = new Promise<BilibiliMediaOpenResult>((resolve, reject) => { pending.promise.then(resolve); rejectMedia = reject })
  f.bridge.open.mockImplementationOnce(async () => media)
  const analyze = vi.fn(async () => ({ highlights: [], note: 'unrequested-note' }))
  f.services.ai.analyze = analyze
  const videoC = { ...videoB, url: 'https://fixture.test/c', title: 'C-no-tab-intent', platformVideoId: 'BVfixtureC', platformContentId: '3' }
  const transcriptB = { ...transcriptA, text: 'B-transcript', cues: [{ startTime: 20, endTime: 22, text: 'B-transcript' }] }
  const transcriptC = { ...transcriptA, text: 'C-transcript', cues: [{ startTime: 30, endTime: 32, text: 'C-transcript' }] }
  f.services.platform.getTranscript = async (video) => {
    if (cancel === 'subtitle-failure') throw new Error('fixture subtitle rejected')
    return video.platformVideoId === videoB.platformVideoId ? transcriptB : transcriptC
  }
  load(videoB.url)
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(2))
  tab('视频笔记')
  if (cancel === 'subtitle-tab') tab('字幕')
  if (cancel === 'logout' || cancel === 'clear') {
    if (cancel === 'clear') {
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      fireEvent.click(screen.getByRole('button', { name: '设置' }))
      fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
      fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
    } else logout()
    await screen.findByRole('button', { name: '登录' })
    await act(async () => { pending.resolve(f.opened(videoB)) })
    expect(analyze).not.toHaveBeenCalled()
    expect(f.saves.filter((save) => (save as { video: string }).video === videoB.title)).toHaveLength(0)
    return
  }
  if (cancel === 'supersede') {
    f.services.platform.openVideo = async (url) => url === videoC.url ? videoC : videoB
    f.services.platformBrowser!.selectVideo = async () => videoC
    supersedeWith(videoC)
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    expect(screen.queryByRole('tablist', { name: '视频内容' })).not.toBeInTheDocument()
  }
  await act(async () => {
    if (cancel === 'media-failure') rejectMedia(new Error('fixture B rejected'))
    else pending.resolve(f.opened(videoB))
  })
  if (cancel === 'supersede') {
    // Enabled alone can be the acceptance render, before C's load effect starts.
    await screen.findByRole('heading', { name: videoC.title })
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(f.persisted()?.video).toEqual(videoC))
    expect(f.saves.filter((save) => (save as { video: string }).video === videoB.title)).toHaveLength(0)
  }
  await waitForVideoLoadIdle()
  if (cancel !== 'media-failure') expect(analyze).not.toHaveBeenCalled()
  if (cancel === 'media-failure') expect(screen.getByRole('alert')).toHaveTextContent('fixture B media network rejection')
  if (cancel === 'subtitle-failure') expect(screen.getByText('fixture subtitle rejected')).toBeVisible()
  f.services.platform.openVideo = async () => videoC
  f.services.platform.getTranscript = async () => transcriptC
  load(videoC.url)
  await screen.findByRole('heading', { name: videoC.title })
  await waitForVideoLoadIdle()
  expect(analyze).not.toHaveBeenCalled()
})

it.each(['metadata-failure', 'media-failure', 'subtitle-failure', 'supersede', 'logout', 'clear', 'subtitle-tab', 'no-intent'] as const)('metadata pending intent does not leak after %s', async (cancel) => {
  const f = await fixture()
  const pendingMetadata = deferred<VideoReference>()
  const openVideo = vi.fn(async () => {
    const video = await pendingMetadata.promise
    if (cancel === 'metadata-failure') throw new Error('fixture metadata rejected')
    return video
  })
  f.services.platform.openVideo = openVideo
  f.bridge.open.mockImplementation(async (video) => f.opened(video))
  if (cancel === 'media-failure') f.bridge.open.mockRejectedValueOnce(new Error('fixture media rejected'))
  const transcriptB = { ...transcriptA, text: 'B-transcript', cues: [{ startTime: 20, endTime: 22, text: 'B-transcript' }] }
  f.services.platform.getTranscript = async (video) => {
    if (video === videoB && cancel === 'subtitle-failure') throw new Error('fixture subtitle rejected')
    return video === videoB ? transcriptB : transcriptA
  }
  const analyze = vi.fn(async (input: { video: VideoReference }) => input.video === videoA ? resultA : { highlights: [], note: 'unrequested-note' })
  f.services.ai.analyze = analyze
  load(videoB.url)
  await waitFor(() => expect(openVideo).toHaveBeenCalledTimes(1))
  expect(f.bridge.open).toHaveBeenCalledTimes(1)
  if (cancel !== 'no-intent') {
    tab('视频笔记')
    expect(screen.getByText('A-summary')).toBeVisible()
  }
  if (cancel === 'subtitle-tab') tab('字幕')
  if (cancel === 'metadata-failure') fireEvent.click(screen.getByRole('button', { name: '笔记工作区' }))
  if (cancel === 'logout' || cancel === 'clear') {
    if (cancel === 'clear') {
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      fireEvent.click(screen.getByRole('button', { name: '设置' }))
      fireEvent.click(screen.getByRole('button', { name: '本地数据' }))
      fireEvent.click(screen.getByRole('button', { name: '清除本地数据' }))
    } else logout()
    await screen.findByRole('button', { name: '登录' })
    await act(async () => { pendingMetadata.resolve(videoB) })
    expect(f.bridge.open).toHaveBeenCalledTimes(1)
    expect(analyze).not.toHaveBeenCalled()
    expect(f.saves).toHaveLength(3)
    if (cancel === 'clear') expect(f.persisted()).toBeNull()
    else expect(f.persisted()?.video).toEqual(videoA)
    return
  }
  const videoC = { ...videoB, title: 'C-after-metadata', url: 'https://fixture.test/c', platformVideoId: 'BVfixtureC', platformContentId: '3' }
  if (cancel === 'supersede') {
    f.services.platform.openVideo = async () => videoC
    f.services.platformBrowser!.selectVideo = async () => videoC
    supersedeWith(videoC)
    await screen.findByRole('heading', { name: videoC.title })
    await waitFor(() => expect(f.persisted()?.video).toEqual(videoC))
  }
  await act(async () => { pendingMetadata.resolve(videoB) })
  await waitForVideoLoadIdle()
  if (cancel === 'metadata-failure') {
    expect(analyze).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('fixture metadata rejected')
    expect(screen.getByLabelText('网页浏览')).toBeVisible()
    expect(screen.getByRole('region', { name: '播放小窗' })).toContainElement(f.element)
    openPlaybackPage()
    expect(screen.getByText('A-summary')).toBeVisible()
    expect(f.persisted()).toMatchObject({ video: videoA, transcript: transcriptA, analysisResult: resultA })
    expect(f.saves).toHaveLength(3)
  }
  if (cancel === 'media-failure') {
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: videoB.title })).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(f.persisted()?.video).toEqual(videoB)
  }
  if (cancel === 'subtitle-failure') expect(screen.getByText('fixture subtitle rejected')).toBeVisible()
  if (cancel === 'subtitle-tab' || cancel === 'no-intent') {
    expect(screen.getByText('B-transcript')).toBeVisible()
    expect(screen.getByRole('tab', { name: '字幕' })).toHaveAttribute('aria-selected', 'true')
  }
  if (cancel === 'supersede') {
    expect(screen.queryByRole('heading', { name: videoB.title })).not.toBeInTheDocument()
    expect(f.persisted()?.video).toEqual(videoC)
    expect(f.saves).toHaveLength(4)
    expect(f.bridge.open).toHaveBeenCalledTimes(2)
  } else {
    f.services.platform.openVideo = async () => videoC
    load(videoC.url)
    await screen.findByRole('heading', { name: videoC.title })
    await waitForVideoLoadIdle()
    expect(f.persisted()?.video).toEqual(videoC)
  }
  if (cancel !== 'media-failure') expect(analyze).not.toHaveBeenCalled()
})
