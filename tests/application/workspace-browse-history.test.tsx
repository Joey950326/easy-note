import { fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  WorkspaceWebBrowse,
  type WorkspaceBrowseControls,
  type WorkspaceBrowseHistory,
} from '../../src/renderer/workspace-web-browse'

const bilibiliPartition = 'persist:easy-note-platform-bilibili'
const appPartition = 'persist:easy-note-app'

function mockWebviewCreateElement() {
  const createdWebviews: HTMLElement[] = []
  const realCreate = Document.prototype.createElement
  vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (
    this: Document,
    tag: string,
    options?: ElementCreationOptions,
  ) {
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
  return { createdWebviews }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('工作区浏览 webview 历史与控制', () => {
  it('同一分区连续打开两个 B 站地址仍是同一个 webview；did-navigate 后 onHistoryChange 报告 canGoBack', () => {
    const { createdWebviews } = mockWebviewCreateElement()
    const historyReports: WorkspaceBrowseHistory[] = []
    const onHistoryChange = vi.fn((history: WorkspaceBrowseHistory) => {
      historyReports.push(history)
    })
    const onNavigate = vi.fn()
    const controlsRef: { current: WorkspaceBrowseControls | null } = { current: null }

    const view = render(
      <WorkspaceWebBrowse
        url="https://www.bilibili.com/"
        onNavigate={onNavigate}
        onHistoryChange={onHistoryChange}
        controlsRef={controlsRef}
      />,
    )

    expect(createdWebviews).toHaveLength(1)
    const webview = createdWebviews[0] as HTMLElement & {
      canGoBack?: () => boolean
      canGoForward?: () => boolean
    }
    webview.canGoBack = vi.fn(() => true)
    webview.canGoForward = vi.fn(() => false)

    view.rerender(
      <WorkspaceWebBrowse
        url="https://www.bilibili.com/video/BV1"
        onNavigate={onNavigate}
        onHistoryChange={onHistoryChange}
        controlsRef={controlsRef}
      />,
    )

    expect(createdWebviews).toHaveLength(1)
    expect(document.querySelectorAll('webview')).toHaveLength(1)

    fireEvent(webview, new Event('did-navigate'))

    expect(onHistoryChange).toHaveBeenCalled()
    const lastCall = onHistoryChange.mock.calls.at(-1)?.[0]
    expect(lastCall).toEqual({ canGoBack: true, canGoForward: false })
  })

  it('controlsRef 的 goBack 会调用 webview.goBack', () => {
    const { createdWebviews } = mockWebviewCreateElement()
    const controlsRef: { current: WorkspaceBrowseControls | null } = { current: null }

    render(
      <WorkspaceWebBrowse
        url="https://www.bilibili.com/"
        onNavigate={() => undefined}
        controlsRef={controlsRef}
      />,
    )

    const webview = createdWebviews[0] as HTMLElement & { goBack?: () => void }
    webview.goBack = vi.fn()

    expect(controlsRef.current).not.toBeNull()
    controlsRef.current!.goBack()
    expect(webview.goBack).toHaveBeenCalled()
  })

  it('从 Bilibili 换到 example.com 后旧 webview 离开文档，onHistoryChange 收到全 false', () => {
    const { createdWebviews } = mockWebviewCreateElement()
    const onHistoryChange = vi.fn()

    const view = render(
      <WorkspaceWebBrowse
        url="https://www.bilibili.com/"
        onNavigate={() => undefined}
        onHistoryChange={onHistoryChange}
      />,
    )

    const firstWebview = createdWebviews[0]
    expect(firstWebview.isConnected).toBe(true)

    onHistoryChange.mockClear()

    view.rerender(
      <WorkspaceWebBrowse
        url="https://example.com/"
        onNavigate={() => undefined}
        onHistoryChange={onHistoryChange}
      />,
    )

    expect(firstWebview.isConnected).toBe(false)
    expect(createdWebviews).toHaveLength(2)
    expect(onHistoryChange).toHaveBeenCalled()
    const falseReport = onHistoryChange.mock.calls.find(
      ([h]) => h.canGoBack === false && h.canGoForward === false,
    )
    expect(falseReport).toBeDefined()
  })

  it('reload 调用 webview.reload，且不因 reload 更换 webview', () => {
    const { createdWebviews } = mockWebviewCreateElement()
    const controlsRef: { current: WorkspaceBrowseControls | null } = { current: null }

    render(
      <WorkspaceWebBrowse
        url="https://www.bilibili.com/"
        onNavigate={() => undefined}
        controlsRef={controlsRef}
      />,
    )

    const webview = createdWebviews[0] as HTMLElement & { reload?: () => void }
    webview.reload = vi.fn()

    expect(controlsRef.current).not.toBeNull()
    controlsRef.current!.reload()

    expect(webview.reload).toHaveBeenCalled()
    expect(createdWebviews).toHaveLength(1)
    expect(document.querySelector('webview')).toBe(webview)
  })
})