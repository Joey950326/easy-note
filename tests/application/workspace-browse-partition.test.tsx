import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceWebBrowse } from '@en-ui/renderer/workspace-web-browse'

const bilibiliPartition = 'persist:easy-note-platform-bilibili'
const appPartition = 'persist:easy-note-app'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('工作区浏览沿用已绑定的 Bilibili 平台会话', () => {
  it('打开 B 站首页时，webview 先挂上登录分区再加载地址', () => {
    const events: string[] = []
    const realCreate = Document.prototype.createElement
    vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (this: Document, tag: string, options?: ElementCreationOptions) {
      const element = realCreate.call(this, tag, options)
      if (tag !== 'webview') return element
      let partitionValue: string | null = null
      let srcValue = ''
      Object.defineProperty(element, 'partition', {
        configurable: true,
        get: () => partitionValue,
        set: (value: string) => {
          partitionValue = value
          events.push(`partition:${value}`)
          element.setAttribute('partition', value)
        },
      })
      Object.defineProperty(element, 'src', {
        configurable: true,
        get: () => srcValue,
        set: (value: string) => {
          srcValue = value
          events.push(`src:${value}`)
          element.setAttribute('src', value)
        },
      })
      return element
    })

    render(<WorkspaceWebBrowse url="https://www.bilibili.com/" onNavigate={() => undefined} />)

    expect(events).toEqual([
      `partition:${bilibiliPartition}`,
      'src:https://www.bilibili.com/',
    ])
    expect(document.querySelector('webview')?.getAttribute('partition')).toBe(bilibiliPartition)
  })

  it('切换到非平台站点时销毁旧 webview 并按 persist:easy-note-app 分区再加载', () => {
    const events: string[] = []
    const createdWebviews: HTMLElement[] = []
    const realCreate = Document.prototype.createElement
    vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (this: Document, tag: string, options?: ElementCreationOptions) {
      const element = realCreate.call(this, tag, options)
      if (tag !== 'webview') return element
      createdWebviews.push(element)
      let partitionValue: string | null = null
      let srcValue = ''
      Object.defineProperty(element, 'partition', {
        configurable: true,
        get: () => partitionValue,
        set: (value: string) => {
          partitionValue = value
          events.push(`partition:${value}`)
          element.setAttribute('partition', value)
        },
      })
      Object.defineProperty(element, 'src', {
        configurable: true,
        get: () => srcValue,
        set: (value: string) => {
          srcValue = value
          events.push(`src:${value}`)
          element.setAttribute('src', value)
        },
      })
      return element
    })

    const onNavigate = vi.fn()
    const view = render(
      <WorkspaceWebBrowse url="https://www.bilibili.com/" onNavigate={onNavigate} />,
    )
    const firstWebview = document.querySelector('webview')
    expect(firstWebview).not.toBeNull()
    expect(createdWebviews).toHaveLength(1)

    view.rerender(
      <WorkspaceWebBrowse url="https://example.com/" onNavigate={onNavigate} />,
    )

    expect(firstWebview?.isConnected).toBe(false)
    expect(document.querySelectorAll('webview')).toHaveLength(1)
    const secondWebview = document.querySelector('webview')
    expect(secondWebview).not.toBe(firstWebview)
    expect(createdWebviews).toHaveLength(2)
    expect(events).toEqual([
      `partition:${bilibiliPartition}`,
      'src:https://www.bilibili.com/',
      `partition:${appPartition}`,
      'src:https://example.com/',
    ])
    expect(secondWebview?.getAttribute('partition')).toBe(appPartition)
  })

  it('同分区内 URL 变化时不重复设置 partition', () => {
    const partitionSets: string[] = []
    const realCreate = Document.prototype.createElement
    vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (this: Document, tag: string, options?: ElementCreationOptions) {
      const element = realCreate.call(this, tag, options)
      if (tag !== 'webview') return element
      let partitionValue: string | null = null
      let srcValue = ''
      Object.defineProperty(element, 'partition', {
        configurable: true,
        get: () => partitionValue,
        set: (value: string) => {
          if (srcValue) throw new Error('The object has already navigated, so its partition cannot be changed')
          partitionValue = value
          partitionSets.push(value)
          element.setAttribute('partition', value)
        },
      })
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

    const onNavigate = vi.fn()
    const view = render(
      <WorkspaceWebBrowse url="https://www.bilibili.com/" onNavigate={onNavigate} />,
    )
    expect(partitionSets).toEqual([bilibiliPartition])

    view.rerender(
      <WorkspaceWebBrowse url="https://www.bilibili.com/video/BV1partitiontest" onNavigate={onNavigate} />,
    )

    expect(partitionSets).toEqual([bilibiliPartition])
    expect(document.querySelector('webview')?.getAttribute('src')).toBe('https://www.bilibili.com/video/BV1partitiontest')
  })
})
