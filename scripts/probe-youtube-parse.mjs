import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const htmlPath = path.join(os.tmpdir(), 'yt-watch-ua.html')
if (!fs.existsSync(htmlPath)) {
  console.error('Missing', htmlPath)
  process.exit(1)
}
const html = fs.readFileSync(htmlPath, 'utf8')
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const { YouTubePublicPlatform } = await import(pathToFileURL(path.join(root, 'packages/en-platform/youtube/youtube.ts')).href)

const platform = new YouTubePublicPlatform({
  fetch: async (input) => {
    if (input.includes('/oembed')) return new Response(JSON.stringify({ title: 'fixture' }), { status: 200 })
    if (input.includes('/watch')) return new Response(html, { status: 200 })
    if (input.includes('timedtext') || input.includes('/api/timedtext')) {
      return new Response(JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'probe' }] }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response('', { status: 404 })
  },
})

const video = await platform.openVideo('https://www.youtube.com/watch?v=5B1FGk3CMyg')
const options = await platform.getSubtitleOptions(video)
const transcript = await platform.getTranscript(video, 'en')
console.log(JSON.stringify({
  title: video.title,
  duration: video.duration,
  optionsCount: options.length,
  options: options.slice(0, 8),
  cues: transcript.cues.length,
  preview: transcript.text.slice(0, 120),
}, null, 2))
