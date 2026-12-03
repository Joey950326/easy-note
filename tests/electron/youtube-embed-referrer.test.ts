import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { expect, it, vi } from 'vitest'

const { installYouTubeEmbedReferrer } = createRequire(import.meta.url)('../../packages/en-windows/youtube-embed-referrer.cjs')
const file = pathToFileURL('dist/index.html').href
const appFrame = { url: file, parent: null }
const contents = { id: 8, mainFrame: appFrame }
const embedUrl = 'https://www.youtube.com/embed/FVzHpiMbRFA?enablejsapi=1'

function setup() {
  const onBeforeSendHeaders = vi.fn()
  installYouTubeEmbedReferrer({ webRequest: { onBeforeSendHeaders } }, file, () => contents)
  const [filter, listener] = onBeforeSendHeaders.mock.calls[0]
  return { filter, send: (details: Record<string, unknown> = {}) => {
    const reply = vi.fn()
    listener({ resourceType: 'subFrame', url: embedUrl, webContentsId: contents.id, frame: { parent: appFrame }, requestHeaders: {}, ...details }, reply)
    return reply.mock.calls[0][0].requestHeaders
  } }
}

it('adds the application identity only for the packaged main renderer YouTube player', () => {
  const { filter, send } = setup()
  expect(filter).toEqual({ urls: ['https://www.youtube.com/embed/*'] })
  expect(send({ requestHeaders: { Accept: 'text/html' } })).toEqual({ Accept: 'text/html', Referer: 'https://com.easynote.app/' })
  expect(send({ requestHeaders: { referer: 'https://example.test/' } })).toEqual({ referer: 'https://example.test/' })
  expect(send({ webContentsId: 9 })).toEqual({})
  expect(send({ frame: { parent: { url: file } } })).toEqual({})
  expect(send({ resourceType: 'mainFrame' })).toEqual({})
  expect(send({ url: 'https://www.youtube.com/watch?v=FVzHpiMbRFA' })).toEqual({})
})
