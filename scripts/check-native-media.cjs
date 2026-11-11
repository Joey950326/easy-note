const fs = require('node:fs')
const fsp = fs.promises
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')

const samplePath = process.env.EASY_NOTE_NATIVE_MEDIA_SAMPLE
if (!samplePath) {
  console.error('NATIVE_MEDIA_SMOKE_PENDING: set EASY_NOTE_NATIVE_MEDIA_SAMPLE to a local muxed audio/video sample')
  process.exitCode = 2
} else if (!fs.existsSync(samplePath)) {
  console.error(`NATIVE_MEDIA_SMOKE_PENDING: local sample not found: ${samplePath}`)
  process.exitCode = 2
} else {
  run().catch((error) => {
    console.error(`NATIVE_MEDIA_SMOKE_FAILED: ${error?.stack || error}`)
    process.exitCode = 1
  })
}

async function run() {
  const stat = await fsp.stat(samplePath)
  if (!stat.isFile() || stat.size < 1) throw new Error('local media sample is empty')
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'easy-note-native-media-'))
  let server
  let child
  try {
    server = http.createServer((request, response) => {
      if (request.url !== '/smoke.js') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        response.end(`<!doctype html><meta charset="utf-8"><title>native media smoke</title><video id="video" controls></video><pre id="result"></pre><script src="/smoke.js"></script>`)
        return
      }
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
      response.end(`
        (async () => {
          const video = document.getElementById('video')
          const waitFor = (event, timeout = 10000) => new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(event + ' timeout')), timeout)
            video.addEventListener(event, () => { clearTimeout(timer); resolve() }, { once: true })
          })
          const report = (value) => { document.getElementById('result').textContent = JSON.stringify(value); window.easyNote.report(value) }
          try {
            const opened = await window.easyNote.mediaBridge.open(${JSON.stringify({ platform: 'Bilibili', platformVideoId: 'BVnativefixture', platformContentId: '1' })}, ${JSON.stringify({ platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' })})
            video.src = opened.source
            video.load()
            await waitFor('loadedmetadata')
            const duration = video.duration
            if (!(Number.isFinite(duration) && duration > 0)) throw new Error('metadata duration is invalid')
            await video.play()
            const start = video.currentTime
            await waitFor('timeupdate', 10000)
            await new Promise((resolve) => setTimeout(resolve, 300))
            const progressed = video.currentTime > start
            video.pause()
            if (!video.paused) throw new Error('pause did not take effect')
            const target = Math.max(0, Math.min(duration - 0.05, duration / 2))
            video.currentTime = target
            await waitFor('seeked')
            if (Math.abs(video.currentTime - target) > 0.5) throw new Error('seek did not take effect')
            const audioTrackCount = typeof video.audioTracks?.length === 'number' ? video.audioTracks.length : 0
            const decodedAudioBytes = Number(video.webkitAudioDecodedByteCount || 0)
            const soundVerified = audioTrackCount > 0 || decodedAudioBytes > 0
            await window.easyNote.mediaBridge.close(opened.handle)
            const released = await fetch(opened.source, { headers: { Range: 'bytes=0-1' } })
            if (released.status !== 410) throw new Error('closed handle remained readable: ' + released.status)
            report({ pass: true, metadata: true, progressed, paused: true, seeked: true, released: true, soundVerified, audioTrackCount, decodedAudioBytes })
          } catch (error) {
            report({ pass: false, error: String(error?.message || error) })
          }
        })()
      `)
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const port = server.address().port
    const productionBridge = path.resolve(__dirname, '../electron/media-bridge.cjs')
    const productionProtocol = path.resolve(__dirname, '../electron/media-protocol.cjs')
    await fsp.writeFile(path.join(tempDir, 'preload.cjs'), `
      const { contextBridge, ipcRenderer } = require('electron')
      contextBridge.exposeInMainWorld('easyNote', {
        mediaBridge: { open: (video, context) => ipcRenderer.invoke('smoke:open', video, context), close: (handle) => ipcRenderer.invoke('smoke:close', handle) },
        report: (value) => ipcRenderer.send('smoke:result', value),
      })
    `)
    await fsp.writeFile(path.join(tempDir, 'main.cjs'), `
      const { app, BrowserWindow, ipcMain, protocol, session } = require('electron')
      const fs = require('node:fs')
      const { Readable } = require('node:stream')
      const { createMediaBridge } = require(${JSON.stringify(productionBridge)})
      const { createMediaProtocolHandler } = require(${JSON.stringify(productionProtocol)})
      const sample = ${JSON.stringify(samplePath)}
      const sampleSize = ${stat.size}
      const appPartition = 'persist:easy-note-native-media-smoke'
      const mediaPartition = 'persist:easy-note-platform-bilibili'
      const owners = new Map()
      const bridge = createMediaBridge({
        playUrlEndpoint: 'https://api.bilibili.com/x/player/playurl',
        sessionForPartition: (partition) => {
          if (partition !== mediaPartition) throw new Error('unexpected partition')
          return { fetch: async (_url, init = {}) => {
            if (!init.headers?.Range) return new Response(JSON.stringify({ code: 0, data: { durl: [{ url: 'https://xy123.hdslb.com/video.mp4' }] } }), { headers: { 'content-type': 'application/json' } })
            const match = String(init.headers.Range).match(/^bytes=(\\d+)-(\\d*)$/)
            if (!match) return new Response(null, { status: 416 })
            const start = Number(match[1])
            const end = match[2] ? Math.min(Number(match[2]), sampleSize - 1) : sampleSize - 1
            if (start >= sampleSize || end < start) return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + sampleSize } })
            return new Response(Readable.toWeb(fs.createReadStream(sample, { start, end })), { status: 206, headers: { 'content-type': 'video/mp4', 'content-length': String(end - start + 1), 'accept-ranges': 'bytes', 'content-range': 'bytes ' + start + '-' + end + '/' + sampleSize } })
          } }
        },
      })
      protocol.registerSchemesAsPrivileged([{ scheme: 'easy-note-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
      ipcMain.handle('smoke:open', async (event, video, context) => {
        const opened = await bridge.open(video, context)
        owners.set(opened.handle, { sender: event.sender, origin: 'http://127.0.0.1:${port}' })
        return opened
      })
      ipcMain.handle('smoke:close', async (event, handle) => {
        const owner = owners.get(handle)
        if (!owner || owner.sender !== event.sender) throw new Error('not owner')
        owners.delete(handle)
        await bridge.close(handle)
      })
      app.whenReady().then(() => {
        const appProtocol = session.fromPartition(appPartition).protocol
        appProtocol.handle('easy-note-media', createMediaProtocolHandler({ bridge, owners, isAuthorizedRequest: (request, owner) => request.initiatorOrigin === owner.origin && !owner.sender.isDestroyed() }))
        const window = new BrowserWindow({ show: false, webPreferences: { partition: appPartition, contextIsolation: true, nodeIntegration: false, preload: ${JSON.stringify(path.join(tempDir, 'preload.cjs'))} } })
        ipcMain.on('smoke:result', (_event, result) => { console.log('SMOKE_RESULT:' + JSON.stringify(result)); setTimeout(() => app.quit(), 50) })
        window.loadURL('http://127.0.0.1:${port}/index.html')
      })
    `)
    const electronBinary = require('electron')
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    child = spawn(electronBinary, ['--autoplay-policy=no-user-gesture-required', path.join(tempDir, 'main.cjs')], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk.toString(); process.stdout.write(chunk) })
    child.stderr.on('data', (chunk) => { output += chunk.toString(); process.stderr.write(chunk) })
    const timeout = setTimeout(() => child.kill(), 60000)
    const [result] = await once(child, 'close')
    clearTimeout(timeout)
    const match = output.match(/SMOKE_RESULT:(\{.*\})/)
    if (!match) throw new Error(`Electron smoke exited ${result} without a result`)
    const report = JSON.parse(match[1])
    if (!report.pass) throw new Error(report.error || 'native media smoke failed')
    console.log(`NATIVE_MEDIA_SMOKE_PASS: metadata=${report.metadata} progressed=${report.progressed} paused=${report.paused} seeked=${report.seeked} released=${report.released} soundVerified=${report.soundVerified}`)
    if (!report.soundVerified) console.log('NATIVE_MEDIA_SOUND_PENDING: browser did not expose verifiable audio track counters')
  } finally {
    if (child && child.exitCode === null) child.kill()
    if (server) await new Promise((resolve) => server.close(resolve))
    await fsp.rm(tempDir, { recursive: true, force: true })
  }
}
