import { createRequire } from 'node:module'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { loadMainWithElectronFixture, FakeBrowserWindow, type ElectronMainFixture } from '../fixtures/electron-main.fixture'

const require = createRequire(import.meta.url)
const { createCompleteNoteWindowHost } = require('../../electron/complete-note-window.cjs') as {
  createCompleteNoteWindowHost: (deps: Record<string, unknown>) => {
    open: (input: unknown) => Promise<TestBrowserWindow>
    read: (sender: unknown) => { video: { title: string }; markdown: string; filename: string; locale: 'en' | 'zh-CN' }
    openLink: (url: string) => Promise<void>
  }
}

class TestBrowserWindow extends EventEmitter {
  readonly options: Record<string, unknown>
  readonly webContents = new EventEmitter() as EventEmitter & {
    setWindowOpenHandler?: (handler: () => { action: string }) => void
    session?: unknown
  }
  loadedUrl = ''
  loadedFile = ''

  constructor(options: Record<string, unknown> = {}) {
    super()
    this.options = options
  }

  loadURL(url: string) {
    this.loadedUrl = url
    return Promise.resolve()
  }

  loadFile(filePath: string) {
    this.loadedFile = filePath
    return Promise.resolve()
  }

  show() {}

  focus() {}
}

const validInput = {
  video: { title: '示例视频' },
  markdown: '# 标题\n\n正文',
  filename: 'note.md',
  locale: 'zh-CN' as const,
}

function createTestHost(overrides: Record<string, unknown> = {}) {
  const openExternal = vi.fn(async () => undefined)
  const host = createCompleteNoteWindowHost({
    BrowserWindow: TestBrowserWindow,
    shell: { openExternal },
    preloadPath: '/fake/preload.cjs',
    partition: 'easy-note-complete-note',
    resolvePage: () => ({ kind: 'url', url: 'http://127.0.0.1:5173/complete-note.html' }),
    stripMenu: () => undefined,
    ...overrides,
  })
  return { host, openExternal }
}

let fixture: ElectronMainFixture | undefined
const originalRendererUrl = process.env.ELECTRON_RENDERER_URL

afterEach(() => {
  fixture?.dispose()
  fixture = undefined
  if (originalRendererUrl === undefined) delete process.env.ELECTRON_RENDERER_URL
  else process.env.ELECTRON_RENDERER_URL = originalRendererUrl
})

describe('createCompleteNoteWindowHost', () => {
  it('open 创建窗口并使用独立分区与深色背景', async () => {
    const { host } = createTestHost()
    const noteWindow = await host.open(validInput)
    const webPreferences = noteWindow.options.webPreferences as Record<string, unknown>
    expect(webPreferences.partition).toBe('easy-note-complete-note')
    expect(webPreferences.partition).not.toBe('persist:easy-note-app')
    expect(noteWindow.options.backgroundColor).toBe('#141414')
    expect(noteWindow.options.title).toBe('完整笔记 - 示例视频')
  })

  it('locale 为 en 时窗口标题为 Full note - 视频名', async () => {
    const { host } = createTestHost()
    const noteWindow = await host.open({ ...validInput, locale: 'en' })
    expect(noteWindow.options.title).toBe('Full note - 示例视频')
  })

  it('locale 为 zh-CN 时窗口标题仍为中文', async () => {
    const { host } = createTestHost()
    const noteWindow = await host.open({ ...validInput, locale: 'zh-CN' })
    expect(noteWindow.options.title).toBe('完整笔记 - 示例视频')
  })

  it('resolvePage 为 url 时 loadURL 且不携带笔记正文', async () => {
    const { host } = createTestHost({
      resolvePage: () => ({ kind: 'url', url: 'http://127.0.0.1:5173/complete-note.html' }),
    })
    const noteWindow = await host.open(validInput)
    expect(noteWindow.loadedUrl).toBe('http://127.0.0.1:5173/complete-note.html')
    expect(noteWindow.loadedUrl).not.toContain(validInput.markdown)
    expect(noteWindow.loadedFile).toBe('')
  })

  it('resolvePage 为 file 时 loadFile dist/complete-note.html', async () => {
    const filePath = path.join('C:', 'app', 'dist', 'complete-note.html')
    const { host } = createTestHost({
      resolvePage: () => ({ kind: 'file', filePath }),
    })
    const noteWindow = await host.open(validInput)
    expect(noteWindow.loadedFile).toBe(filePath)
    expect(noteWindow.loadedFile.endsWith(`${path.sep}dist${path.sep}complete-note.html`)).toBe(true)
    expect(noteWindow.loadedUrl).toBe('')
  })

  it('再次打开只聚焦已有窗口并保持打开当时的全文', async () => {
    const { host } = createTestHost()
    const first = await host.open(validInput)
    const show = vi.spyOn(first, 'show')
    const focus = vi.spyOn(first, 'focus')
    const second = await host.open({
      ...validInput,
      video: { title: '另一集' },
      markdown: '另一份正文',
    })
    expect(second).toBe(first)
    expect(show).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledOnce()
    expect(host.read(first.webContents)).toEqual({
      video: { title: '示例视频' },
      markdown: '# 标题\n\n正文',
      filename: 'note.md',
      locale: 'zh-CN',
    })
  })

  it('窗口关闭后再打开使用新的全文', async () => {
    const { host } = createTestHost()
    const first = await host.open(validInput)
    first.emit('closed')
    const second = await host.open({
      ...validInput,
      video: { title: '另一集' },
      markdown: '另一份正文',
    })
    expect(second).not.toBe(first)
    expect(host.read(second.webContents)).toEqual({
      video: { title: '另一集' },
      markdown: '另一份正文',
      filename: 'note.md',
      locale: 'zh-CN',
    })
    expect(() => host.read(first.webContents)).toThrow('完整笔记窗口内容无效')
  })

  it('openLink 仅允许 http/https 并调用 openExternal', async () => {
    const { host, openExternal } = createTestHost()
    await host.openLink('https://example.com/watch')
    expect(openExternal).toHaveBeenCalledOnce()
    expect(openExternal).toHaveBeenCalledWith('https://example.com/watch')

    openExternal.mockClear()
    await expect(host.openLink('javascript:alert(1)')).rejects.toThrow('链接无法打开')
    expect(openExternal).not.toHaveBeenCalled()

    await expect(host.openLink('file:///C:/secret.txt')).rejects.toThrow('链接无法打开')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('输入无效时 throw', async () => {
    const { host } = createTestHost()
    await expect(host.open({ video: { title: 'x' } })).rejects.toThrow('完整笔记窗口内容无效')
  })
})

describe('完整笔记主进程桥接', () => {
  it('open 加载 complete-note.html 且分区为 easy-note-complete-note', async () => {
    delete process.env.ELECTRON_RENDERER_URL
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-complete-note-bridge' })
    await fixture.bridge.completeNoteWindow.open(validInput)
    const window = FakeBrowserWindow.lastCreated
    expect(window).not.toBeNull()
    const webPreferences = window!.options.webPreferences as Record<string, unknown>
    expect(webPreferences.partition).toBe('easy-note-complete-note')
    const loaded = window!.loadedUrl || window!.loadedFile
    expect(loaded.includes('complete-note.html')).toBe(true)
    expect(loaded).not.toContain(validInput.markdown)
  })

  it('再次打开仍是同一个窗口，关闭监听只登记一次', async () => {
    delete process.env.ELECTRON_RENDERER_URL
    fixture = loadMainWithElectronFixture({ appPath: '/tmp/easy-note-complete-note-focus' })
    await fixture.bridge.completeNoteWindow.open(validInput)
    const window = FakeBrowserWindow.lastCreated
    const closedListeners = window?.listenerCount('closed')
    await fixture.bridge.completeNoteWindow.open({
      ...validInput,
      video: { title: '另一集' },
      markdown: '另一份正文',
    })
    expect(FakeBrowserWindow.lastCreated).toBe(window)
    expect(window?.listenerCount('closed')).toBe(closedListeners)
  })
})