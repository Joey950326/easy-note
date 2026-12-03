import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isYouTubeLoginAuxiliaryUrl,
  partitionForWorkspaceBrowseUrl,
} from '@en-app/browse-address'
import { WorkspaceWebBrowse } from '@en-ui/renderer/workspace-web-browse'

const youtubePartition = 'persist:easy-note-platform-youtube'
const appPartition = 'persist:easy-note-app'
const googleSignIn = 'https://accounts.google.com/v2/signin/identifier?continue=https%3A%2F%2Fwww.youtube.com%2F'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('YouTube 登录 OAuth 跳转时不应切换 persist 分区', () => {
  it('识别 Google 账户登录页为 YouTube 登录辅助地址', () => {
    expect(isYouTubeLoginAuxiliaryUrl(googleSignIn)).toBe(true)
    expect(isYouTubeLoginAuxiliaryUrl('https://example.com/')).toBe(false)
  })

  it('辅助地址在 YouTube 粘滞上下文中仍使用平台分区', () => {
    expect(partitionForWorkspaceBrowseUrl(googleSignIn, appPartition, 'YouTube')).toBe(youtubePartition)
    expect(partitionForWorkspaceBrowseUrl('https://example.com/', appPartition, 'YouTube')).toBe(appPartition)
  })

  it('OAuth 跳转导致父级 url 变化时仍保留同一 YouTube 分区 webview', () => {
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

    const onNavigate = vi.fn()
    const view = render(
      <WorkspaceWebBrowse url="https://www.youtube.com/" onNavigate={onNavigate} />,
    )
    const first = createdWebviews[0]
    expect(first.getAttribute('partition')).toBe(youtubePartition)

    view.rerender(<WorkspaceWebBrowse url={googleSignIn} onNavigate={onNavigate} />)

    expect(createdWebviews).toHaveLength(1)
    expect(first.isConnected).toBe(true)
    expect(first.getAttribute('partition')).toBe(youtubePartition)
  })
})