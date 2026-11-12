import { describe, expect, it } from 'vitest'
import { loadMainWithElectronFixture } from '../fixtures/electron-main.fixture'

const video = { platform: 'Bilibili', platformVideoId: 'BV1fixture', platformContentId: '9876' }
const sessionContext = { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' }

function response(body: unknown) {
  return {
    status: 200,
    ok: true,
    url: 'https://api.bilibili.com/x/player/playurl',
    headers: new Map<string, string>(),
    json: async () => body,
  }
}

describe('媒体桥 IPC 错误', () => {
  it('保留 Bilibili 媒体错误类型和可读消息，而不是变成 [object Object]', async () => {
    const fixture = loadMainWithElectronFixture({
      appPath: '.test-user-data',
      platformSession: {
        cookies: { get: async () => [] },
        fetch: async () => response({ code: -403, message: '无权访问' }),
      },
    })

    try {
      await expect(fixture.bridge.mediaBridge.open(video, sessionContext)).rejects.toMatchObject({
        name: 'MediaBridgeError',
        kind: 'permission-denied',
        message: '当前 Bilibili 会话无权播放该视频',
      })
    } finally {
      fixture.dispose()
    }
  })
})
