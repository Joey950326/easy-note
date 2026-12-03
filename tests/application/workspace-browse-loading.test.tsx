import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@en-i18n'
import { WorkspaceWebBrowse } from '@en-ui/renderer/workspace-web-browse'

function mockWebviewCreateElement() {
  const realCreate = Document.prototype.createElement
  vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (
    this: Document,
    tag: string,
    options?: ElementCreationOptions,
  ) {
    const element = realCreate.call(this, tag, options)
    if (tag !== 'webview') return element
    let srcValue = ''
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
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('工作区浏览加载态', () => {
  it('开始加载时显示占位提示，dom-ready 后隐藏', async () => {
    mockWebviewCreateElement()
    await initI18n({ lng: 'zh-CN' })
    render(<WorkspaceWebBrowse url="https://www.youtube.com/" onNavigate={() => undefined} />)
    const webview = document.querySelector('webview')
    expect(webview).not.toBeNull()
    expect(webview).toHaveAttribute('src', 'https://www.youtube.com/?themeRefresh=1')

    fireEvent(webview!, new Event('did-start-loading'))
    expect(screen.getByRole('status')).toHaveTextContent('正在加载网页…')

    fireEvent(webview!, new Event('dom-ready'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('被取消的导航不会盖住正在加载的网页', async () => {
    mockWebviewCreateElement()
    await initI18n({ lng: 'zh-CN' })
    render(<WorkspaceWebBrowse url="https://www.youtube.com/" onNavigate={() => undefined} />)
    const webview = document.querySelector('webview')
    expect(webview).not.toBeNull()

    fireEvent(webview!, new Event('did-start-loading'))
    const aborted = new Event('did-fail-load')
    Object.assign(aborted, { errorCode: -3, isMainFrame: true })
    fireEvent(webview!, aborted)
    expect(screen.getByRole('status')).toHaveTextContent('正在加载网页…')

    const failed = new Event('did-fail-load')
    Object.assign(failed, { errorCode: -105, isMainFrame: true })
    fireEvent(webview!, failed)
    expect(screen.getByRole('alert')).toHaveTextContent('网页加载失败，请检查网络或 YouTube 代理设置后刷新。')
  })

  it('首页已经显示后，页内改地址不再盖上加载遮罩', async () => {
    mockWebviewCreateElement()
    await initI18n({ lng: 'zh-CN' })
    render(<WorkspaceWebBrowse url="https://www.youtube.com/" onNavigate={() => undefined} />)
    const webview = document.querySelector('webview')
    expect(webview).not.toBeNull()

    fireEvent(webview!, new Event('dom-ready'))
    expect(screen.queryByRole('status')).toBeNull()

    fireEvent(webview!, new Event('did-start-loading'))
    expect(screen.queryByRole('status')).toBeNull()
  })
})