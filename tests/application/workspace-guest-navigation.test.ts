import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { attachWorkspaceGuestNavigation } = require('../../electron/workspace-guest-navigation.cjs') as {
  attachWorkspaceGuestNavigation: (host: EventEmitter) => void
}

describe('工作区浏览的新窗口留在当前网页', () => {
  it('B 站视频的 window.open 改为当前 webview 跳转，并且不创建新窗口', () => {
    const host = new EventEmitter()
    attachWorkspaceGuestNavigation(host)
    const loaded: string[] = []
    let handler: ((details: { url: string }) => { action: string }) | undefined
    const guest = {
      loadURL(url: string) { loaded.push(url) },
      setWindowOpenHandler(next: (details: { url: string }) => { action: string }) { handler = next },
    }

    host.emit('did-attach-webview', {}, guest)

    expect(handler).toBeTypeOf('function')
    expect(handler?.({ url: 'https://www.bilibili.com/video/BV1xx411c7mD' })).toEqual({ action: 'deny' })
    expect(loaded).toEqual(['https://www.bilibili.com/video/BV1xx411c7mD'])
  })

  it('拒绝非 http(s) 地址，避免在当前网页打开', () => {
    const host = new EventEmitter()
    attachWorkspaceGuestNavigation(host)
    const loaded: string[] = []
    let handler: ((details: { url: string }) => { action: string }) | undefined
    host.emit('did-attach-webview', {}, {
      loadURL(url: string) { loaded.push(url) },
      setWindowOpenHandler(next: (details: { url: string }) => { action: string }) { handler = next },
    })

    expect(handler?.({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' })
    expect(loaded).toEqual([])
  })

  it('网页进程在窗口看起来被挡住时仍然继续跑定时器', () => {
    const host = new EventEmitter()
    attachWorkspaceGuestNavigation(host)
    const throttling: boolean[] = []
    host.emit('did-attach-webview', {}, {
      setBackgroundThrottling(enabled: boolean) { throttling.push(enabled) },
      setWindowOpenHandler() { /* 本例不关心弹窗 */ },
    })

    expect(throttling).toEqual([false])
  })

  it('主窗口在 webview 挂上后安装同一套跳转', () => {
    const source = readFileSync(path.join(process.cwd(), 'packages/en-windows/application-window.cjs'), 'utf8')
    expect(source).toContain('attachWorkspaceGuestNavigation(windowWebContents)')
    const main = readFileSync(path.join(process.cwd(), 'packages/en-windows/app.cjs'), 'utf8')
    expect(main).toContain("appendSwitch('disable-backgrounding-occluded-windows')")
  })
})
