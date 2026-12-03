import { fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceWebBrowse } from '@en-ui/renderer/workspace-web-browse'

const youtubePartition = 'persist:easy-note-platform-youtube'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('工作区浏览在同分区切换 YouTube 地址', () => {
  it('新 webview 就绪后才导航到 YouTube 首页，不展示初始化空白页', () => {
    const home = 'https://www.youtube.com/'
    const target = 'https://www.youtube.com/?themeRefresh=1'
    const navigate = vi.fn(async (_url: string) => undefined)
    const clearHistory = vi.fn()
    const created: Array<HTMLElement & { src: string }> = []
    const realCreate = Document.prototype.createElement
    vi.spyOn(Document.prototype, 'createElement').mockImplementation(function (this: Document, tag: string, options?: ElementCreationOptions) {
      const element = realCreate.call(this, tag, options)
      if (tag !== 'webview') return element
      const view = Object.assign(element, { src: '', loadURL: navigate, clearHistory, getURL: () => view.src })
      created.push(view)
      return view
    })
    const onNavigate = vi.fn()
    render(<StrictMode><WorkspaceWebBrowse url={home} onNavigate={onNavigate} /></StrictMode>)

    const guest = document.querySelector('webview')!
    for (const detached of created.filter((element) => element !== guest)) {
      expect(detached.src).not.toBe(target)
      fireEvent(detached, new Event('dom-ready'))
    }
    expect(navigate).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toBeVisible()

    fireEvent(guest, new Event('did-navigate'))
    fireEvent(guest, new Event('dom-ready'))
    expect(navigate.mock.calls).toEqual([[target]])
    expect(onNavigate).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toBeVisible()
    expect(clearHistory).not.toHaveBeenCalled()

    created.find((element) => element === guest)!.src = target
    fireEvent(guest, new Event('did-navigate'))
    fireEvent(guest, new Event('dom-ready'))
    expect(navigate.mock.calls).toEqual([[target]])
    expect(clearHistory).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenLastCalledWith(target)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('从观看页切到首页只发起一次导航，并复用现有 YouTube webview', () => {
    const watchUrl = 'https://www.youtube.com/watch?v=partition-queue'
    const homeUrl = 'https://www.youtube.com/'
    const homeLoadUrl = 'https://www.youtube.com/?themeRefresh=1'
    const navigate = vi.fn()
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
          element.setAttribute('partition', value)
        },
      })
      Object.defineProperty(element, 'src', {
        configurable: true,
        get: () => srcValue,
        set: (value: string) => {
          srcValue = value
          navigate(value)
          element.setAttribute('src', value)
        },
      })
      Object.assign(element, { loadURL: navigate })
      return element
    })

    const onNavigate = vi.fn()
    const view = render(<WorkspaceWebBrowse url={watchUrl} onNavigate={onNavigate} />)
    const webview = document.querySelector('webview')
    expect(webview?.getAttribute('partition')).toBe(youtubePartition)
    expect(webview?.getAttribute('src')).toBe(watchUrl)
    expect(navigate.mock.calls).toEqual([[watchUrl]])
    navigate.mockClear()

    view.rerender(<WorkspaceWebBrowse url={homeUrl} onNavigate={onNavigate} />)

    expect(navigate.mock.calls).toEqual([[homeLoadUrl]])
    expect(document.querySelector('webview')).toBe(webview)
    expect(webview?.getAttribute('partition')).toBe(youtubePartition)
  })
})