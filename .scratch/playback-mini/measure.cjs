// Local ADR 0013 runner; uses the actual app/Electron/window and public test videos.
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { app, screen, webContents } = require('electron')
const root = path.resolve(__dirname, '../..')
const dist = path.resolve(__dirname, process.env.MEASURE_DIST || 'baseline-dist')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-note-playback-perf-'))
const source = path.join(process.env.APPDATA, 'easy-note')
const profile = path.join(tmp, 'profile')
fs.mkdirSync(profile)
app.setPath('userData', profile)
app.setPath('sessionData', profile)
const inherited = []
for (const rel of ['Local State', 'platform-sessions.json', 'youtube-proxy.json', ...['bilibili', 'youtube', 'app'].map(p => `Partitions/easy-note-${p === 'app' ? p : 'platform-' + p}/Network/Cookies`)]) {
  const dest = path.join(profile, rel)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  try { fs.copyFileSync(path.join(source, rel), dest); inherited.push(rel) }
  catch (error) { console.log('snapshot skipped:', rel, error.code) }
}
const port = 43871
process.env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${port}/`
const server = http.createServer((request, response) => {
  const rel = new URL(request.url, 'http://localhost').pathname
  const file = path.join(dist, rel === '/' ? 'index.html' : rel)
  const mime = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' }
  if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file)) { response.writeHead(404).end(); return }
  response.setHeader('content-type', mime[path.extname(file)] || 'application/octet-stream')
  fs.createReadStream(file).pipe(response)
})
const result = { inherited, coldCache: true, videos: {} }
let window
let done = false
const report = (stage, data) => console.log('PERF', stage, JSON.stringify(data))
const stop = (code) => {
  if (done) return
  done = true
  clearTimeout(deadline)
  report('result', result)
  fs.writeFileSync(path.join(__dirname, process.env.MEASURE_OUTPUT || 'baseline.json'), JSON.stringify(result, null, 2))
  server.close()
  app.quit()
  setTimeout(() => app.exit(code), 2500).unref()
}
const deadline = setTimeout(() => { result.error = 'overall timeout'; stop(1) }, 175_000)
app.once('browser-window-created', (_event, actual) => {
  window = actual
  actual.webContents.once('did-finish-load', () => void main().then(() => stop(0)).catch(error => { result.error = error.message; stop(1) }))
})
app.on('quit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch {} })
server.listen(port, '127.0.0.1', () => require(path.join(root, 'electron/main.cjs')))
const evaluate = (fn, ...args) => window.webContents.executeJavaScript(`(${fn})(${args.map(x => JSON.stringify(x)).join(',')})`)
async function until(fn, label, timeout = 15_000) {
  const end = performance.now() + timeout
  do {
    const value = await fn()
    if (value) return value
    await sleep(80)
  } while (performance.now() < end)
  throw new Error(`${label}: timeout at ${timeout} ms`)
}
function visibleClick(selector) {
  return evaluate(s => {
    const node = [...document.querySelectorAll(s)].find(x => x.getClientRects().length && !x.disabled)
    if (!node) return false
    node.click()
    return true
  }, selector)
}
const targets = {
  YouTube: { homepage: 'https://www.youtube.com/', watch: 'https://www.youtube.com/watch?v=5B1FGk3CMyg', ready: 'ytd-rich-item-renderer a[href*="watch"], ytd-grid-video-renderer a[href*="watch"], ytd-feed-nudge-renderer, ytd-two-column-browse-results-renderer ytd-message-renderer, #contents yt-lockup-view-model, ytd-searchbox input, yt-searchbox input' },
  Bilibili: { homepage: 'https://www.bilibili.com/', watch: 'https://www.bilibili.com/video/BV1cr476pETN', ready: '.bili-video-card:has(a[href*="/video/"]), .feed-card:has(a[href*="/video/"])' },
}
const currentMedia = `(() => {
 const v = document.querySelector('.player-video-surface video') || document.querySelector('video.html5-main-video');
 if (!v) return null;
 const quality = v.getVideoPlaybackQuality();
 return { time:v.currentTime, paused:v.paused, ready:v.readyState, size:[v.videoWidth,v.videoHeight], total:quality.totalVideoFrames, dropped:quality.droppedVideoFrames, audioBytes:v.webkitAudioDecodedByteCount };
})()`
async function media() {
  const videos = await window.webContents.executeJavaScript(currentMedia).catch(() => null)
  if (videos) return videos
  for (const frame of window.webContents.mainFrame.framesInSubtree) {
    if (!frame.url.includes('youtube.com/embed/')) continue
    const data = await frame.executeJavaScript(currentMedia).catch(() => null)
    if (data) return data
  }
  return null
}
async function browse(target, viaCard = false) {
  const began = performance.now()
  if (viaCard) {
    const opened = await visibleClick(`.workspace-shortcut[aria-label*="${target === targets.YouTube ? 'YouTube' : 'Bilibili'}"]`)
    if (!opened) throw new Error('shortcut not available')
  } else {
    await evaluate(url => {
      const address = document.querySelector('#browse-address')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(address, url)
      address.dispatchEvent(new Event('input', { bubbles: true }))
      address.form.requestSubmit()
    }, target.homepage)
  }
  const hostTiming = await until(async () => {
    const ready = await evaluate(() => {
      const guest = document.querySelector('.workspace-webview')
      const address = document.querySelector('#browse-address')?.value
      return guest?.getClientRects().length && address?.startsWith('https:') && !guest.parentElement.parentElement.querySelector('[aria-live]') ? true : false
    })
    return ready && Math.round(performance.now() - began)
  }, 'browse shell', 28_000).catch(() => null)
  const content = await until(async () => {
    const guest = (await evaluate(() => { try { return document.querySelector('.workspace-webview')?.getWebContentsId() } catch { return null } }))
    const contents = guest && webContents.fromId(guest)
    if (!contents || !contents.getURL().startsWith(target.homepage)) return false
    const match = await contents.executeJavaScript(`Array.from(document.querySelectorAll(${JSON.stringify(target.ready)})).some(x => {const r=x.getBoundingClientRect();return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0;})`).catch(() => false)
    return match && Math.round(performance.now() - began)
  }, 'first visible feed item', Math.max(1000, 29_000 - (performance.now() - began))).catch(() => null)
  return { shellMs: hostTiming, visiblePageMs: content }
}
async function watch(url, expectedVideo) {
  await evaluate(url => {
    const input = document.querySelector('#browse-address');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, url);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.form.requestSubmit();
  }, url)
  await until(() => visibleClick('.workspace-btn-load:not([aria-busy="true"])'), 'load video button')
  await until(() => evaluate(expected => {
    const title = document.querySelector('.workspace-title-bar h3')?.textContent;
    return Boolean(title && title !== expected && document.querySelector('.player-video-surface video,.player-video-surface iframe'));
  }, expectedVideo), 'playback surface', 25_000)
  const title = await evaluate(() => document.querySelector('.workspace-title-bar h3')?.textContent)
  await until(() => visibleClick('.player-controls button[aria-label="开始播放"],.player-controls button[aria-label="Play"]'), 'play button')
  return title
}
async function samplePlaying() {
  const start = await until(async () => { const m = await media(); return m?.ready >= 2 && !m.paused && m.time > 0.2 && m.size[0] > 0 ? m : null }, 'decoded playback')
  const samples = []
  for (let i = 0; i < 8; i++) {
    await sleep(800)
    samples.push(Math.round(app.getAppMetrics().reduce((sum, p) => sum + p.cpu.percentCPUUsage, 0) * 100) / 100)
  }
  const stop = await media()
  if (!stop || stop.time <= start.time) throw new Error('video stopped moving while sampling')
  return { start, stop, cpu: samples, medianCpu: [...samples].sort((a,b) => a-b).slice(3,5).reduce((a,b)=>a+b)/2, decoded: stop.total - start.total, dropped: stop.dropped - start.dropped }
}
function p95(samples) { return [...samples].sort((a,b) => a-b)[Math.ceil(samples.length * 0.95) - 1] }
async function roundTrips() {
  const stateBefore = await media()
  const inspector = window.webContents.debugger
  inspector.attach()
  const dom = async () => {
    await inspector.sendCommand('HeapProfiler.collectGarbage')
    return inspector.sendCommand('Memory.getDOMCounters')
  }
  const beforeDom = await dom()
  const rss = () => app.getAppMetrics().reduce((sum, p) => sum + p.memory.workingSetSize, 0)
  const attachments = () => window.webContents.mainFrame.framesInSubtree.length
  const before = { rssKiB: rss(), frames: attachments() }
  const cycles = await evaluate(async () => {
    const media = document.querySelector('.player-video-surface :is(video,iframe,webview)')
    const getMount = () => document.querySelector('.player-video-surface :is(video,iframe,webview)')
    const source = media?.getAttribute('src')
    const timings = []
    let records = 0
    const observer = new MutationObserver(list => { records += list.length })
    observer.observe(media.parentElement, { childList: true })
    observer.observe(media, { attributes: true, attributeFilter: ['src'] })
    let error = null
    for (let i = 0; i < 60; i++) {
      const mini = i % 2 === 0
      const selector = mini ? 'button[aria-label="卡片首页"]' : '.workspace-mini-controls button:last-child'
      const button = document.querySelector(selector)
      if (!button) { error = 'route button absent'; break }
      const start = performance.now()
      button.click()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const rect = media?.getBoundingClientRect()
      if (media !== getMount() || media?.getAttribute('src') !== source) { error = 'media identity or source changed'; break }
      if (mini !== Boolean(media?.closest('.workspace-mini-player')) || !rect.width || !rect.height) { error = 'surface not painted in expected layout'; break }
      timings.push(performance.now() - start)
    }
    observer.disconnect()
    return { timings, error, records }
  })
  const immediate = { rssKiB: rss(), frames: attachments() }
  const stateAfter = await media()
  await sleep(3500)
  const afterDom = await dom()
  const idle = { rssKiB: rss(), frames: attachments() }
  inspector.detach()
  return { swaps: cycles.timings.length, p95: p95(cycles.timings), max: Math.max(...cycles.timings), mediaMutations: cycles.records, error: cycles.error, before, immediate, idle, beforeDom, afterDom, stateBefore, stateAfter }
}
async function dragWindow() {
  await visibleClick('button[aria-label="卡片首页"]')
  const start = await evaluate(() => {
    const floating = document.querySelector('.workspace-mini-player')
    const r = floating.getBoundingClientRect()
    const frames = []
    const durations = []
    let prev
    window.__dragMeasure = { frames, durations, id: 0 }
    const observe = t => {
      if (prev) frames.push(t - prev)
      prev = t
      const v = floating.getBoundingClientRect()
      durations.push([v.x, v.y, v.width, v.height])
      window.__dragMeasure.id = requestAnimationFrame(observe)
    }
    window.__dragMeasure.id = requestAnimationFrame(observe)
    return { x: Math.round(r.x + 45), y: Math.round(r.y + 43) }
  })
  const send = (type, x, y) => window.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount:1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] })
  send('mouseDown', start.x, start.y)
  for (let i = 1; i <= 70; i++) {
    send('mouseMove', start.x - 3*i, start.y - 2*i)
    await sleep(13)
  }
  send('mouseUp', start.x - 210, start.y - 140)
  await sleep(35)
  const { frames, durations } = await evaluate(() => {
    const data = window.__dragMeasure
    cancelAnimationFrame(data.id)
    delete window.__dragMeasure
    return data
  })
  const [fx, fy] = durations[0], [lx, ly] = durations.at(-1)
  await visibleClick('.workspace-mini-controls button:last-child')
  return { frameCount: frames.length, p95: p95(frames), offset: [lx-fx, ly-fy], mediaSizes: [...new Set(durations.map(r => `${r[2]}×${r[3]}`))] }
}
async function verifySource() {
  await visibleClick('button[aria-label="网页后退"]')
  await sleep(850)
  const guestId = await evaluate(() => document.querySelector('.workspace-webview')?.getWebContentsId())
  const guest = guestId && webContents.fromId(guestId)
  const result = { guestMuted: guest?.audioMuted, guestAudible: guest?.isCurrentlyAudible(), mainAudible: window.webContents.isCurrentlyAudible(), miniPlaying: (await media())?.paused === false }
  const samplePicture = async () => {
    const rect = await evaluate(() => {
      const {x,y,width,height} = document.querySelector('.player-video-surface').getBoundingClientRect()
      return { x:Math.floor(x + width*0.25), y:Math.floor(y + height*0.25), width:Math.floor(width/2), height:Math.floor(height/2) }
    })
    const image = (await window.webContents.capturePage(rect)).resize({ width: 48, height: 27 }).toBitmap()
    let nonBlack = 0
    for (let i=0;i<image.length;i+=4) if (Math.max(image[i], image[i+1], image[i+2]) > 18) nonBlack++
    return Math.round(nonBlack * 400 / image.length)
  }
  result.nonBlackMiniPercent = await samplePicture()
  await visibleClick('.workspace-mini-controls button:last-child')
  await sleep(100)
  result.nonBlackFullPercent = await samplePicture()
  return result
}
async function verifyWindow() {
  const original = window.getBounds()
  await visibleClick('button[aria-label="卡片首页"]')
  const rect = () => evaluate(() => {
    const el = document.querySelector('.workspace-mini-player')
    const {x,y,right,bottom,width,height} = el.getBoundingClientRect()
    return { x, y, width, height, inside: x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight }
  })
  const before = await rect()
  await visibleClick('.workspace-mini-controls button:last-child')
  await visibleClick('button[aria-label="卡片首页"]')
  const restored = await rect()
  window.setSize(1280, 800)
  await sleep(200)
  const resized = await rect()
  window.setBounds(original)
  await visibleClick('button[aria-label^="账户："]')
  await sleep(140)
  const modal = await evaluate(() => {
    const mini = document.querySelector('.workspace-mini-player')
    const r = mini.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + 5, r.y + 5)
    const dialog = document.querySelector('[role=dialog]')
    return { dialogExists: !!dialog, focusInDialog: dialog?.contains(document.activeElement), miniReceivesPointer: mini.contains(hit), mediaStillMounted: !!mini.querySelector('iframe, video, webview') }
  })
  await visibleClick('[role=dialog] button[aria-label="关闭"],[role=dialog] button[data-slot="dialog-close"]')
  if (await evaluate(() => !!document.querySelector('[role=dialog]'))) {
    window.webContents.sendInputEvent({ type:'keyDown', keyCode:'Escape' })
    window.webContents.sendInputEvent({ type:'keyUp', keyCode:'Escape' })
    await sleep(300)
  }
  await visibleClick('.workspace-mini-controls button[aria-label="开始播放"]')
  const playing = await until(async () => { const m = await media(); return m && !m.paused && m.time > 0 ? m : null }, 'play mini before hiding')
  window.minimize()
  await sleep(650)
  const minimized = { native: window.isMinimized(), media: await media() }
  window.restore()
  await sleep(200)
  window.close()
  await sleep(650)
  const tray = { native: !window.isDestroyed() && !window.isVisible(), media: await media() }
  window.show()
  await sleep(200)
  if (await evaluate(() => !!document.querySelector('.workspace-mini-player'))) await visibleClick('.workspace-mini-controls button:last-child')
  return { positionRemembered: before.x === restored.x && before.y === restored.y, resized, modal, playingTime: playing.time, minimized, tray }
}
async function main() {
  await evaluate(() => localStorage.setItem('easy-note.local-session', '{"username":"user"}'))
  await window.webContents.reload()
  await until(() => evaluate(() => Boolean(document.querySelector('#browse-address'))), 'open workspace')
  result.runtime = { electron: process.versions.electron, chrome: process.versions.chrome, display: screen.getDisplayMatching(window.getBounds()).size, scaleFactor: screen.getDisplayMatching(window.getBounds()).scaleFactor, viewport: await evaluate(() => [innerWidth, innerHeight]) }
  report('runtime', result.runtime)
  let previousTitle = null
  for (const [platform, target] of Object.entries(targets).sort(([a],[b]) => Number(b === process.env.MEASURE_FIRST) - Number(a === process.env.MEASURE_FIRST))) {
    const run = result.videos[platform] = { watch: target.watch }
    try {
      if (!await visibleClick('button[aria-label="卡片首页"],button[aria-label="Card home"]')) {
        if (!await evaluate(() => !!document.querySelector('.workspace-shortcut'))) throw new Error('workspace home unavailable')
      }
      run.firstHome = await browse(target, true)
      report(platform + ' firstHome', run.firstHome)
      previousTitle = await watch(target.watch, previousTitle)
      if (process.env.MEASURE_STABLE) {
        if (platform === 'YouTube') {
          await until(async () => {
            for (const frame of window.webContents.mainFrame.framesInSubtree) {
              if (!frame.url.includes('youtube.com/embed/')) continue
              return frame.executeJavaScript(`(() => { const p = document.getElementById('movie_player'); if (!p?.setPlaybackQualityRange || !p.getAvailableQualityLevels?.().includes('large')) return false; p.setPlaybackQualityRange('large', 'large'); return true; })()`).catch(() => false)
            }
            return false
          }, '480p selection', 8_000).catch(() => false)
        }
        await until(async () => { const m = await media(); return m?.time >= 10 }, 'playback warmup', 20_000)
      }
      run.playback = await samplePlaying()
      report(platform + ' playback', run.playback)
      if (process.env.MEASURE_FINAL) {
        run.source = await verifySource()
        report(platform + ' source audio', run.source)
      }
      if (process.env.MEASURE_DIST) {
        run.roundTrips = await roundTrips()
        report(platform + ' roundTrips', run.roundTrips)
        run.drag = await dragWindow()
        report(platform + ' drag', run.drag)
        if (process.env.MEASURE_STABLE) {
          run.secondRoundTrips = await roundTrips()
          report(platform + ' second roundTrips', run.secondRoundTrips)
        }
      }
      run.homeWhilePlaying = await browse(target)
      report(platform + ' home while entering from playing', run.homeWhilePlaying)
      run.afterBrowse = await media()
      if (process.env.MEASURE_DIST) {
        run.miniPlayback = await samplePlaying()
        report(platform + ' miniPlayback', run.miniPlayback)
      }
      if (await visibleClick('.workspace-return-playback button,.workspace-mini-controls button:last-child')) {
        await visibleClick('.player-controls button[aria-label="暂停播放"],.player-controls button[aria-label="Pause"]')
        await until(async () => (await media())?.paused, 'pause')
        run.homeWhilePaused = await browse(target)
        run.afterPausedBrowse = await media()
        report(platform + ' home while entering from paused', run.homeWhilePaused)
      }
      if (process.env.MEASURE_FINAL && platform === 'Bilibili') {
        run.window = await verifyWindow()
        report(platform + ' window', run.window)
      }
    } catch (error) {
      run.error = error.message
      run.surface = await evaluate(() => ({ loading: document.querySelector('.workspace-btn-load')?.getAttribute('aria-busy'), mounted: !!document.querySelector('.player-video-surface iframe,.player-video-surface video'), alert: document.querySelector('.workspace-main [role="alert"]')?.textContent?.slice(0, 160), playbackLabel: document.querySelector('.player-time span')?.textContent }))
      report(platform + ' error', { error: run.error, surface: run.surface })
    }
  }
}
