import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import path from 'node:path'

type IpcHandler = (event: { sender: unknown }, ...args: any[]) => unknown

type PlatformSessionFixture = {
  cookies: { get: () => Promise<Array<{ name: string }>> }
  fetch?: (...args: any[]) => Promise<any>
  webRequest?: { onHeadersReceived: (...args: any[]) => void }
}

type FixturePrismaClient = new (...args: any[]) => unknown

export type ElectronMainFixtureOptions = {
  appPath: string
  platformSession?: PlatformSessionFixture
  prismaClient?: FixturePrismaClient
}

export type ElectronPreloadBridge = {
  ai: {
    analyze: (input: unknown) => Promise<unknown>
    ask: (input: unknown) => Promise<unknown>
  }
  platformFetch: (input: string, init: RequestInit | undefined, sessionContext: unknown) => Promise<unknown>
  platformBrowser: {
    open: (platform: string) => Promise<void>
    login: (platform: string) => Promise<unknown>
    selectVideo: (platform: string) => Promise<unknown>
    getSession: (platform: string) => Promise<unknown>
    unbind: (platform: string) => Promise<void>
  }
  completeNoteWindow: { open: (input: unknown) => Promise<void> }
  completeNote: {
    read: () => Promise<unknown>
    copy: (content: string) => Promise<void>
    exportMarkdown: (filename: string, content: string) => Promise<void>
    openLink: (url: string) => Promise<void>
  }
  workspacePersistence: {
    saveWorkspace: (video: unknown, transcript: unknown) => Promise<void>
    loadWorkspace: () => Promise<unknown>
  }
  mediaBridge: {
    open: (video: unknown, sessionContext: unknown) => Promise<unknown>
    close: (handle: string) => Promise<void>
  }
  aiConfig: {
    get: () => Promise<{ saved: boolean; hasApiKey: boolean; baseUrl: string; model: string }>
    save: (input: { apiKey?: string; baseUrl?: string; model?: string }) => Promise<{ saved: boolean; hasApiKey: boolean; baseUrl: string; model: string }>
  }
}

export type ElectronMainFixture = {
  bridge: ElectronPreloadBridge
  simulatePlatformBrowserPage: (url: string, title: string) => void
  closePlatformBrowser: () => void
  dispose: () => void
}

export class FakeBrowserWindow extends EventEmitter {
  static lastCreated: FakeBrowserWindow | null = null
  readonly webContents = new EventEmitter() as EventEmitter & { session?: PlatformSessionFixture }
  readonly options: Record<string, unknown>
  loadedUrl = ''
  loadedFile = ''
  private destroyed = false

  constructor(options: Record<string, unknown> = {}) {
    super()
    this.options = options
    FakeBrowserWindow.lastCreated = this
  }

  isDestroyed() { return this.destroyed }
  show() {}
  focus() {}
  close() { this.destroyed = true; this.emit('closed') }
  loadURL(url: string) { this.loadedUrl = url; return Promise.resolve() }
  loadFile(filePath: string) { this.loadedFile = filePath; return Promise.resolve() }
}

function clearCachedPackageModules(require: NodeRequire, packageName: string) {
  const marker = `${path.sep}packages${path.sep}${packageName}${path.sep}`
  for (const modulePath of Object.keys(require.cache)) {
    if (modulePath.includes(marker)) delete require.cache[modulePath]
  }
}

export function loadMainWithElectronFixture(options: ElectronMainFixtureOptions): ElectronMainFixture {
  const require = createRequire(import.meta.url)
  const handlers = new Map<string, IpcHandler>()
  const exposed: Record<string, unknown> = {}
  const originalModules = new Map<string, NodeModule | undefined>()
  const processWithResources = process as NodeJS.Process & { resourcesPath?: string }
  const originalResourcesPath = processWithResources.resourcesPath
  Object.defineProperty(processWithResources, 'resourcesPath', { configurable: true, value: path.join(process.cwd(), '.test-resources-do-not-exist') })
  const electronPath = require.resolve('electron')
  const mainPath = require.resolve('../../electron/main.cjs')
  const preloadPath = require.resolve('../../electron/preload.cjs')
  const prismaPath = (() => {
    try { return require.resolve('@prisma/client') } catch { return null }
  })()
  const generatedPrismaPath = path.resolve('node_modules/.prisma/client/default.js')
  const platformSession = options.platformSession ?? { cookies: { get: async () => [] } }
  const rendererSender = {}
  const ipcRenderer = {
    invoke: async (channel: string, ...args: any[]) => {
      const handler = handlers.get(channel)
      if (!handler) throw new Error(`IPC channel 未注册: ${channel}`)
      try {
        return await handler({ sender: rendererSender }, ...args)
      } catch (cause) {
        // Electron's invoke rejects with an Error for a plain object thrown by ipcMain.
        if (cause && typeof cause === 'object' && !(cause instanceof Error)) throw new Error(String(cause))
        throw cause
      }
    },
    on: () => undefined,
    removeListener: () => undefined,
  }
  const fakeElectron = {
    app: {
      getPath: () => options.appPath,
      whenReady: () => new Promise<void>(() => undefined),
      on: () => undefined,
      quit: () => undefined,
    },
    BrowserWindow: class extends FakeBrowserWindow {
      static fromWebContents() { return null }
      static getAllWindows() { return FakeBrowserWindow.lastCreated ? [FakeBrowserWindow.lastCreated] : [] }
      constructor(windowOptions: Record<string, unknown> = {}) {
        super(windowOptions)
        const partition = (windowOptions.webPreferences as Record<string, unknown> | undefined)?.partition
        this.webContents.session = partition ? platformSession : undefined
      }
    },
    clipboard: { writeText: () => undefined },
    contextBridge: { exposeInMainWorld: (name: string, value: unknown) => { exposed[name] = value } },
    dialog: { showSaveDialog: async () => ({ canceled: true }) },
    Menu: { setApplicationMenu: () => undefined },
    ipcMain: { handle: (channel: string, handler: IpcHandler) => { handlers.set(channel, handler) } },
    ipcRenderer,
    safeStorage: { isEncryptionAvailable: () => false },
    session: { fromPartition: () => platformSession },
    shell: { openExternal: async () => undefined },
  }

  const setModule = (modulePath: string, exports: unknown) => {
    originalModules.set(modulePath, require.cache[modulePath])
    require.cache[modulePath] = { id: modulePath, filename: modulePath, loaded: true, exports } as NodeModule
  }

  setModule(electronPath, fakeElectron)
  if (options.prismaClient) {
    setModule(generatedPrismaPath, { PrismaClient: options.prismaClient })
    if (prismaPath) setModule(prismaPath, { PrismaClient: options.prismaClient })
  }
  delete require.cache[mainPath]
  delete require.cache[preloadPath]
  clearCachedPackageModules(require, 'en-windows')
  require(mainPath)
  require(preloadPath)

  const bridge = exposed.easyNote as ElectronPreloadBridge
  return {
    bridge,
    simulatePlatformBrowserPage: (url, title) => {
      const window = FakeBrowserWindow.lastCreated
      if (!window) throw new Error('平台浏览窗口尚未打开')
      window.webContents.emit('did-navigate', {}, url)
      window.webContents.emit('page-title-updated', {}, title)
    },
    closePlatformBrowser: () => {
      const window = FakeBrowserWindow.lastCreated
      if (!window) throw new Error('平台浏览窗口尚未打开')
      window.close()
    },
    dispose: () => {
      delete require.cache[mainPath]
      delete require.cache[preloadPath]
      clearCachedPackageModules(require, 'en-windows')
      FakeBrowserWindow.lastCreated = null
      Object.defineProperty(processWithResources, 'resourcesPath', { configurable: true, value: originalResourcesPath })
      for (const [modulePath, original] of originalModules) {
        if (original) require.cache[modulePath] = original
        else delete require.cache[modulePath]
      }
    },
  }
}
