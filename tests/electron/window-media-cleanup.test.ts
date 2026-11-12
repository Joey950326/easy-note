import { describe, expect, it, vi } from 'vitest'

const { closeWindowMediaHandles } = require('../../electron/window-media-cleanup.cjs') as {
  closeWindowMediaHandles: (owners: Map<string, { sender: unknown }>, sender: unknown, bridge: { close: (handle: string) => Promise<void> }) => Promise<unknown>
}

describe('主窗口关闭时的媒体句柄清理', () => {
  it('窗口已销毁后仍能清理，不访问已销毁的 BrowserWindow.webContents', async () => {
    const sender = {}
    const owners = new Map([['handle-1', { sender }]])
    const bridge = { close: vi.fn(async () => undefined) }
    await expect(closeWindowMediaHandles(owners, sender, bridge)).resolves.toBeDefined()
    expect(owners).toHaveLength(0)
    expect(bridge.close).toHaveBeenCalledWith('handle-1')
  })
})
