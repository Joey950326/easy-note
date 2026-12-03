import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

type MenuItem = { label?: string; click?: () => void }

function setup() {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
  const tray = Object.assign(new EventEmitter(), { setToolTip: vi.fn(), setContextMenu: vi.fn() })
  const nativeImage = { createFromPath: vi.fn(() => ({ isEmpty: () => false, getSize: () => ({ width: 16, height: 16 }) })) }
  const Menu = { buildFromTemplate: (items: MenuItem[]) => items }
  const module = { exports: {} as { createSystemTray?: (input: unknown) => { init(): void; attachWindowCloseToTray(window: unknown): void } } }
  const source = createRequire(import.meta.url).resolve('../../packages/en-windows/system-tray.cjs')
  runInNewContext(readFileSync(source, 'utf8'), {
    module,
    process: { platform: 'win32' },
    require: () => ({ nativeImage, Menu, Tray: class { constructor() { return tray } } }),
  })
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    hide: vi.fn(), show: vi.fn(), restore: vi.fn(), focus: vi.fn(),
  })
  const trayIconPath = 'build/logo/png/tray-16.png'
  const controller = module.exports.createSystemTray!({ app, trayIconPath, getMainWindow: () => window })
  return { app, controller, nativeImage, tray, trayIconPath, window }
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
