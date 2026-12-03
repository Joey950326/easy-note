import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

const { disableDefaultContentContextMenus } = createRequire(import.meta.url)('../../packages/en-windows/content-context-menu.cjs')

it('只取消应用窗口及内嵌网页的默认内容菜单，不处理 Windows 系统菜单', () => {
  const app = new EventEmitter()
  disableDefaultContentContextMenus(app)

  for (const [type, shouldPrevent] of [['window', true], ['webview', true], ['remote', false]] as const) {
    const contents = Object.assign(new EventEmitter(), { getType: () => type })
    const event = { preventDefault: vi.fn() }
    app.emit('web-contents-created', {}, contents)
    contents.emit('system-context-menu', event)
    expect(event.preventDefault).not.toHaveBeenCalled()
    contents.emit('context-menu', event)
    expect(event.preventDefault).toHaveBeenCalledTimes(shouldPrevent ? 1 : 0)
  }
})
