const fs = require('node:fs')
const fsp = fs.promises
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')

const requestedSamplePath = process.env.EASY_NOTE_NATIVE_MEDIA_SAMPLE
const electronBinary = resolveElectronBinary()

run().catch((error) => {
  console.error(`NATIVE_MEDIA_SMOKE_FAILED: ${error?.stack || error}`)
  process.exitCode = 1
})

async function run() {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'easy-note-native-media-'))
  const samplePath = requestedSamplePath || path.join(tempDir, 'synthetic-muxed.mp4')
  let server
  let child
  try {
    if (requestedSamplePath) {
      if (!fs.existsSync(requestedSamplePath)) throw new Error(`local sample not found: ${requestedSamplePath}`)
      const stat = await fsp.stat(requestedSamplePath)
      if (!stat.isFile() || stat.size < 1) throw new Error('local media sample is empty')
    } else {
      await createSyntheticSample(samplePath)
    }
    const stat = await fsp.stat(samplePath)
    if (!stat.isFile() || stat.size < 1) throw new Error('local media sample is empty')

    server = http.createServer((request, response) => {
      if (request.url === '/smoke.js') {
        response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
        response.end(rendererScript())
        return
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end('<!doctype html><meta charset="utf-8"><title>native media smoke</title><video id="video" controls></video><pre id="result"></pre><script src="/smoke.js"></script>')
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const port = server.address().port
    const productionBridge = path.resolve(__dirname, '../electron/media-bridge.cjs')
    const productionProtocol = path.resolve(__dirname, '../electron/media-protocol.cjs')
    const preloadPath = path.join(tempDir, 'preload.cjs')
    const mainPath = path.join(tempDir, 'main.cjs')
    await fsp.writeFile(preloadPath, `
      const { contextBridge, ipcRenderer } = require('electron')
      contextBridge.exposeInMainWorld('easyNote', {
        mediaBridge: {
          open: (video, context) => ipcRenderer.invoke('smoke:open', video, context),
          close: (handle) => ipcRenderer.invoke('smoke:close', handle),
          probeUntrusted: (source) => ipcRenderer.invoke('smoke:probe-untrusted', source),
        },
        report: (value) => ipcRenderer.send('smoke:result', value),
      })
    `)
    await fsp.writeFile(mainPath, mainProcessScript({
      port,
      samplePath,
      sampleSize: stat.size,
      preloadPath,
      productionBridge,
      productionProtocol,
    }))

    const profileDir = path.join(tempDir, 'electron-profile')
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    child = spawn(electronBinary, [
      '--autoplay-policy=no-user-gesture-required',
      mainPath,
      '--user-data-dir=' + profileDir,
    ], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk.toString(); process.stdout.write(chunk) })
    child.stderr.on('data', (chunk) => { output += chunk.toString(); process.stderr.write(chunk) })
    child.on('error', (error) => { output += `\\nCHILD_ERROR:${error.message}\\n`; console.error('CHILD_ERROR:' + error.message) })
    const timeout = setTimeout(() => { console.error('NATIVE_MEDIA_SMOKE_TIMEOUT'); child.kill() }, 60000)
    const [exitCode] = await once(child, 'close')
    clearTimeout(timeout)
    const match = output.match(/SMOKE_RESULT:(\{.*\})/)
    if (!match) throw new Error(`Electron smoke exited ${exitCode} without a result`)
    const report = JSON.parse(match[1])
    if (!report.pass) throw new Error(`${report.error || 'native media smoke failed'}; requestAudit=${JSON.stringify(report.requestAudit || [])}; sessionAudit=${JSON.stringify(report.sessionAudit || [])}`)
    console.log(`NATIVE_MEDIA_SMOKE_PASS: metadata=${report.metadata} progressed=${report.progressed} paused=${report.paused} seeked=${report.seeked} audioOutput=${report.audioOutput} released=${report.released} untrustedStatus=${report.untrustedStatus}`)
  } finally {
    if (child && child.exitCode === null) child.kill()
    if (server) await new Promise((resolve) => server.close(resolve))
    await fsp.rm(tempDir, { recursive: true, force: true })
  }
}

function resolveElectronBinary() {
  if (process.env.EASY_NOTE_ELECTRON_BINARY) return process.env.EASY_NOTE_ELECTRON_BINARY
  try {
    const packageJson = require.resolve('electron/package.json')
    return path.join(path.dirname(packageJson), 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')
  } catch {
    throw new Error('set EASY_NOTE_ELECTRON_BINARY to the actual Electron executable')
  }
}

async function createSyntheticSample(outputPath) {
  const ffmpeg = process.env.FFMPEG_BINARY || 'ffmpeg'
  await runCommand(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=24',
    '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000',
    '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath,
  ])
  const stat = await fsp.stat(outputPath)
  if (!stat.isFile() || stat.size < 1) throw new Error('ffmpeg produced an empty local media sample')
  console.log(`NATIVE_MEDIA_SAMPLE_GENERATED: bytes=${stat.size}`)
}

async function runCommand(command, args) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
  const [code] = await once(child, 'close')
  if (code !== 0) throw new Error(`${command} exited ${code}: ${stderr.trim()}`)
}

function rendererScript() {
  return `
    (async () => {
      const video = document.getElementById('video')
      const waitFor = (event, timeout = 10000) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(event + ' timeout')), timeout)
        video.addEventListener(event, () => { clearTimeout(timer); resolve() }, { once: true })
      })
      const report = (value) => { document.getElementById('result').textContent = JSON.stringify(value); window.easyNote.report(value) }
      const evidence = {}
      try {
        const opened = await window.easyNote.mediaBridge.open(
          { platform: 'Bilibili', platformVideoId: 'BVnativefixture', platformContentId: '1' },
          { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' },
        )
        if (opened.sourceKind !== 'muxed' || !opened.source.startsWith('easy-note-media://')) throw new Error('bridge did not return an opaque muxed media source')
        video.muted = false
        video.volume = 1
        const AudioContext = window.AudioContext || window.webkitAudioContext
        if (!AudioContext) throw new Error('AudioContext is unavailable')
        const audioContext = new AudioContext()
        const mediaSource = audioContext.createMediaElementSource(video)
        const analyser = audioContext.createAnalyser()
        analyser.fftSize = 1024
        mediaSource.connect(analyser)
        analyser.connect(audioContext.destination)
        await audioContext.resume()
        video.src = opened.source
        video.load()
        await waitFor('loadedmetadata')
        const duration = video.duration
        if (!(Number.isFinite(duration) && duration > 0)) throw new Error('metadata duration is invalid')
        evidence.metadata = true
        evidence.duration = duration
        await video.play()
        const start = video.currentTime
        await waitFor('timeupdate', 10000)
        await new Promise((resolve) => setTimeout(resolve, 350))
        const progressed = video.currentTime > start
        evidence.progressed = progressed
        const audioData = new Uint8Array(analyser.fftSize)
        analyser.getByteTimeDomainData(audioData)
        const audioVariation = Math.max(...audioData) - Math.min(...audioData)
        const audioTrackCount = typeof video.audioTracks?.length === 'number' ? video.audioTracks.length : 0
        const decodedAudioBytes = Number(video.webkitAudioDecodedByteCount || 0)
        const audioOutput = audioContext.state === 'running' && video.muted === false && video.volume > 0 && (audioVariation > 2 || audioTrackCount > 0 || decodedAudioBytes > 0)
        video.pause()
        if (!video.paused) throw new Error('pause did not take effect')
        evidence.paused = true
        const target = Math.max(0, Math.min(duration - 0.05, duration / 2))
        video.currentTime = target
        await waitFor('seeked')
        if (Math.abs(video.currentTime - target) > 0.5) throw new Error('seek did not take effect')
        evidence.seeked = true
        evidence.audioOutput = audioOutput
        evidence.audioContextState = audioContext.state
        evidence.audioVariation = audioVariation
        evidence.audioTrackCount = audioTrackCount
        evidence.decodedAudioBytes = decodedAudioBytes
        if (!audioOutput) throw new Error('audio was not observably decoded/output: ' + JSON.stringify({ audioContextState: audioContext.state, audioVariation, audioTrackCount, decodedAudioBytes, muted: video.muted, volume: video.volume }))
        const untrustedStatus = await window.easyNote.mediaBridge.probeUntrusted(opened.source)
        evidence.untrustedStatus = untrustedStatus
        if (untrustedStatus !== 0) throw new Error('untrusted same-origin window was not rejected: ' + untrustedStatus)
        await window.easyNote.mediaBridge.close(opened.handle)
        const released = await fetch(opened.source, { headers: { Range: 'bytes=0-1' } })
        if (released.status !== 410) throw new Error('closed handle remained readable: ' + released.status)
        evidence.released = true
        if (!progressed) throw new Error('play did not advance currentTime')
        report({ pass: true, ...evidence })
      } catch (error) {
        report({ pass: false, ...evidence, error: String(error?.message || error) })
      }
    })()
  `
}

function mainProcessScript({ port, samplePath, sampleSize, preloadPath, productionBridge, productionProtocol }) {
  return `
    const { app, BrowserWindow, ipcMain, protocol, session } = require('electron')
    const fs = require('node:fs')
    const { Readable } = require('node:stream')
    const { createMediaBridge } = require(${JSON.stringify(productionBridge)})
    const { createMediaProtocolHandler } = require(${JSON.stringify(productionProtocol)})
    const sample = ${JSON.stringify(samplePath)}
    const sampleSize = ${sampleSize}
    const appPartition = 'persist:easy-note-native-media-smoke'
    const mediaPartition = 'persist:easy-note-platform-bilibili'
    const owners = new Map()
    const requestAudit = []
    const sessionAudit = []
    let trustedWindow
    const bridge = createMediaBridge({
      playUrlEndpoint: 'https://api.bilibili.com/x/player/playurl',
      sessionForPartition: (partition) => {
        if (partition !== mediaPartition) throw new Error('unexpected partition: ' + partition)
        return { fetch: async (_url, init = {}) => {
          sessionAudit.push({ method: init.method || 'GET', hasRange: Boolean(init.headers?.Range), referer: init.headers?.Referer || null })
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
      const senderUrl = event.sender.getURL()
      const origin = new URL(senderUrl).origin
      trustedWindow = BrowserWindow.fromWebContents(event.sender)
      owners.set(opened.handle, { sender: event.sender, origin })
      return opened
    })
    ipcMain.handle('smoke:close', async (event, handle) => {
      const owner = owners.get(handle)
      if (!owner || owner.sender !== event.sender) throw new Error('not owner')
      owners.delete(handle)
      await bridge.close(handle)
    })
    ipcMain.handle('smoke:probe-untrusted', async (_event, source) => {
      const untrusted = new BrowserWindow({ show: false, webPreferences: { partition: appPartition, contextIsolation: true, nodeIntegration: false } })
      try {
        await untrusted.loadURL('http://127.0.0.1:${port}/index.html')
        return await untrusted.webContents.executeJavaScript('(async () => { const video = document.createElement("video"); video.src = ' + JSON.stringify(source) + '; video.load(); return await new Promise((resolve) => { video.addEventListener("loadedmetadata", () => resolve(1), { once: true }); video.addEventListener("error", () => resolve(0), { once: true }); setTimeout(() => resolve(0), 10000) }) })()')
      } finally {
        if (!untrusted.isDestroyed()) untrusted.destroy()
      }
    })
    app.whenReady().then(() => {
      const appProtocol = session.fromPartition(appPartition).protocol
      appProtocol.handle('easy-note-media', createMediaProtocolHandler({
        bridge,
        owners,
        isAuthorizedRequest: (request, owner) => {
          requestAudit.push({
            keys: Object.keys(request).sort(),
            method: request.method,
            scheme: (() => { try { return new URL(request.url).protocol } catch { return 'invalid' } })(),
            referrer: request.referrer,
            initiatorOrigin: request.initiatorOrigin,
            webContentsId: request.webContentsId,
          })
          return trustedWindow && !trustedWindow.isDestroyed() && trustedWindow.webContents === owner.sender && request.initiatorOrigin === owner.origin
        },
      }))
      const window = new BrowserWindow({ show: false, webPreferences: { partition: appPartition, contextIsolation: true, nodeIntegration: false, preload: ${JSON.stringify(preloadPath)} } })
      trustedWindow = window
      ipcMain.on('smoke:result', (_event, result) => {
        console.log('SMOKE_RESULT:' + JSON.stringify({ ...result, requestAudit, sessionAudit }))
        setTimeout(() => app.quit(), 50)
      })
      window.webContents.on('did-fail-load', (_event, code, description, url) => console.error('RENDERER_LOAD_FAILED:' + JSON.stringify({ code, description, url })))
      window.webContents.on('render-process-gone', (_event, details) => console.error('RENDERER_GONE:' + JSON.stringify(details)))
      window.loadURL('http://127.0.0.1:${port}/index.html').catch((error) => console.error('RENDERER_LOAD_ERROR:' + error.message))
    })
  `
}
