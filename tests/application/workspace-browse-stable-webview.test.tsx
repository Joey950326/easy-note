import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceWebBrowse } from '../../src/renderer/workspace-web-browse'

const bilibiliPartition = 'persist:easy-note-platform-bilibili'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function ParentWithFreshOnNavigate() {
  const [tick, setTick] = useState(0)

  return (
    <>
      <button type="button" onClick={() => setTick((n) => n + 1)}>
        tick {tick}
      </button>
      <WorkspaceWebBrowse
        url="https://www.bilibili.com/"
        onNavigate={() => undefined}
      />
    </>
  )
}

describe('工作区浏览在父组件重渲染时保持同一 webview', () => {
  it('onNavigate 引用变化时不销毁 webview', () => {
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

    render(<ParentWithFreshOnNavigate />)

    const webview = document.querySelector('webview')
    expect(webview).not.toBeNull()
    expect(createdWebviews).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: /tick/ }))

    const currentWebview = document.querySelector('webview')
    expect(createdWebviews).toHaveLength(1)
    expect(currentWebview).toBe(webview)
    expect(webview?.isConnected).toBe(true)
    expect(webview?.getAttribute('src')).toBe('https://www.bilibili.com/')
    expect(webview?.getAttribute('partition')).toBe(bilibiliPartition)
  })
})
