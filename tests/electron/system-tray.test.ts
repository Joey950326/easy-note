import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

type MenuItem = { label?: string; click?: () => void }

function setup() {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
  const tray = Object.assign(new EventEmitter(), { setToolTip: vi.fn(), setContextMenu: vi.fn(), setImage: vi.fn() })
  const resize = vi.fn()
  const nativeImage = { createFromPath: vi.fn(() => ({ isEmpty: () => false, getSize: () => ({ width: 32, height: 32 }), resize })) }
  const nativeTheme = Object.assign(new EventEmitter(), { shouldUseDarkColorsForSystemIntegratedUI: true })
  const createTray = vi.fn(function () { return tray })
  const { resolveTrayIconPath } = createRequire(import.meta.url)('../../packages/en-envs/icon-paths.cjs')
  const Menu = { buildFromTemplate: (items: MenuItem[]) => items }
  const module = { exports: {} as { createSystemTray?: (input: unknown) => { init(): void; attachWindowCloseToTray(window: unknown): void } } }
  const source = createRequire(import.meta.url).resolve('../../packages/en-windows/system-tray.cjs')
  runInNewContext(readFileSync(source, 'utf8'), {
    module,
    process: { platform: 'win32' },
    require: () => ({ nativeImage, nativeTheme, Menu, Tray: createTray }),
  })
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    hide: vi.fn(), show: vi.fn(), restore: vi.fn(), focus: vi.fn(),
  })
  const getTrayIconPath = (darkTaskbar: boolean) => resolveTrayIconPath('', darkTaskbar, 'win32') as string
  const trayIconPath = getTrayIconPath(true)
  const controller = module.exports.createSystemTray!({ app, getTrayIconPath, getMainWindow: () => window })
  return { app, controller, nativeImage, nativeTheme, tray, trayIconPath, resize, createTray, getTrayIconPath, window }
}

it('托盘使用设计图标；重复挂接时主窗口关闭只隐藏一次，点击托盘恢复原窗口', () => {
  const { controller, nativeImage, tray, trayIconPath, window } = setup()
  controller.init()
  controller.init()
  controller.attachWindowCloseToTray(window)
  expect(nativeImage.createFromPath).toHaveBeenCalledExactlyOnceWith(trayIconPath)
  const event = { preventDefault: vi.fn() }
  window.emit('close', event)
  expect(event.preventDefault).toHaveBeenCalledTimes(1)
  expect(window.hide).toHaveBeenCalledTimes(1)
  tray.emit('click')
  expect(window.show).toHaveBeenCalledTimes(1)
  expect(window.focus).toHaveBeenCalledTimes(1)
  window.isMinimized.mockReturnValue(true)
  tray.emit('click')
  expect(window.restore).toHaveBeenCalledTimes(1)
})

it('Windows 托盘保留原始多 DPI 图像，系统主题变化时只更新现有托盘', () => {
  const { controller, nativeImage, nativeTheme, tray, resize, createTray, getTrayIconPath } = setup()
  const darkTaskbar = getTrayIconPath(true)
  const lightTaskbar = getTrayIconPath(false)
  expect(darkTaskbar).toMatch(/tray\.ico$/)
  expect(lightTaskbar).toMatch(/tray-dark\.ico$/)
  for (const filename of [darkTaskbar, lightTaskbar]) {
    const ico = readFileSync(filename)
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => ico[6 + index * 16])
    expect(sizes).toEqual(expect.arrayContaining([16, 20, 24, 32]))
  }
  controller.init()
  expect(resize).not.toHaveBeenCalled()
  expect(createTray).toHaveBeenCalledExactlyOnceWith(nativeImage.createFromPath.mock.results[0].value)
  nativeTheme.emit('updated')
  expect(tray.setImage).not.toHaveBeenCalled()
  nativeTheme.shouldUseDarkColorsForSystemIntegratedUI = false
  nativeTheme.emit('updated')
  expect(createTray).toHaveBeenCalledTimes(1)
  expect(nativeImage.createFromPath).toHaveBeenLastCalledWith(lightTaskbar)
  expect(tray.setImage).toHaveBeenCalledExactlyOnceWith(nativeImage.createFromPath.mock.results[1].value)
})

it('退出 Easy Note 后不再拦截主窗口关闭', () => {
  const { app, controller, tray, window } = setup()
  controller.init()
  const [menu] = tray.setContextMenu.mock.calls[0] as unknown as [MenuItem[]]
  menu.find(({ label }) => label === '退出 Easy Note')!.click!()
  expect(app.quit).toHaveBeenCalledTimes(1)
  const event = { preventDefault: vi.fn() }
  window.emit('close', event)
  expect(event.preventDefault).not.toHaveBeenCalled()
  expect(window.hide).not.toHaveBeenCalled()
})
