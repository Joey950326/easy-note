const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')

run().catch((error) => { console.error(error); process.exitCode = 1 })

async function run() {
  const { createServer } = await import('vite')
  const server = await createServer({ envDir: false, server: { host: '127.0.0.1', port: 0 } })
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'easy-note-ui-layout-'))
  let child
  try {
    await server.listen()
    const address = server.httpServer.address()
    const origin = `http://127.0.0.1:${address.port}`
    const mainPath = path.join(outputDir, 'main.cjs')
    await fs.writeFile(mainPath, `
      const { app, BrowserWindow } = require('electron')
      const fs = require('node:fs/promises')
      app.setPath('userData', ${JSON.stringify(path.join(outputDir, 'fresh-profile'))})
      app.whenReady().then(async () => {
        const window = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } })
        window.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith(${JSON.stringify(origin + '/')}) }))
        try {
          await window.loadURL(${JSON.stringify(origin + '/tests/fixtures/ui-layout.html')})
          if (process.argv.includes('--restore-subtitle-preference')) {
            await window.webContents.executeJavaScript('(' + ${rendererRestoreChecks.toString()} + ')()')
            console.log('UI_PREFERENCE_RESTART_PASS')
            app.quit()
            return
          }
          const results = []
          for (const [width, height, zoom] of [[1280, 800, 1], [1440, 900, 1], [1280, 800, 1.25], [1440, 900, 1.5]]) {
            window.setContentSize(width, height)
            window.webContents.setZoomFactor(zoom)
            await window.webContents.reload()
            await new Promise((resolve) => setTimeout(resolve, 500))
            const result = await window.webContents.executeJavaScript('(' + ${rendererChecks.toString()} + ')()')
            await new Promise((resolve) => setTimeout(resolve, 200))
            await fs.writeFile(${JSON.stringify(outputDir)} + '/' + width + 'x' + height + '-zoom' + zoom + '.png', (await window.webContents.capturePage()).toPNG())
            results.push({ width, height, zoom, ...result })
          }
          console.log('UI_LAYOUT_PASS:' + JSON.stringify({ outputDir: ${JSON.stringify(outputDir)}, results }))
          window.webContents.session.flushStorageData()
          app.quit()
        } catch (error) { console.error('UI_LAYOUT_FAILED:' + error.stack); app.exit(1) }
      })
    `)
    const electronPackage = path.dirname(require.resolve('electron/package.json'))
    const binary = path.join(electronPackage, 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    for (const [args, marker] of [[[], 'UI_LAYOUT_PASS:'], [['--restore-subtitle-preference'], 'UI_PREFERENCE_RESTART_PASS']]) {
      child = spawn(binary, ['--force-device-scale-factor=1', mainPath, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
      let output = ''
      child.stdout.on('data', (data) => { output += data; process.stdout.write(data) })
      child.stderr.on('data', (data) => process.stderr.write(data))
      const timeout = setTimeout(() => child.kill(), 60000)
      const [code] = await once(child, 'close')
      clearTimeout(timeout)
      if (code !== 0 || !output.includes(marker)) throw new Error(`UI layout/preference check failed (${code}, ${marker})`)
    }
  } finally {
    if (child && child.exitCode === null) child.kill()
    await server.close()
    await fs.rm(path.join(outputDir, 'fresh-profile'), { recursive: true, force: true })
  }
}

async function rendererChecks() {
  const assert = (condition, message) => { if (!condition) throw new Error(message) }
  const waitFor = async (query) => {
    for (let index = 0; index < 100; index++) {
      if (query()) return
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error('fixture UI timeout')
  }
  const button = (name) => [...document.querySelectorAll('button')].find((element) => element.textContent === name || element.getAttribute('aria-label') === name)
  const setInput = (selector, value) => {
    const input = document.querySelector(selector)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await waitFor(() => button('登录'))
  setInput('input[name="username"]', 'user')
  setInput('input[name="password"]', '123456')
  button('登录').click()
  await waitFor(() => button('加载视频'))
  setInput('input[type="url"]', 'https://fixture.invalid/offline')
  button('加载视频').click()
  await waitFor(() => document.querySelectorAll('.transcript-cue').length === 1000)
  const surface = document.querySelector('.player-video-surface')
  const initialVideo = surface.getBoundingClientRect().toJSON()
  const visiblePanel = () => document.querySelector('.tab-viewport:not([hidden])')
  const assertScroll = () => {
    const viewport = visiblePanel()
    assert(document.documentElement.scrollHeight <= innerHeight, 'document vertically scrolls')
    assert(document.body.scrollHeight <= document.body.clientHeight, `body vertically scrolls: ${document.body.scrollHeight}/${document.body.clientHeight}; inner=${innerHeight}`)
    assert(document.documentElement.scrollWidth <= innerWidth, 'document horizontally scrolls')
    const scrollContainers = [...document.querySelectorAll('*')].filter((element) => element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
    assert(scrollContainers.length === 1 && scrollContainers[0] === viewport, 'only the right tab viewport may scroll')
    viewport.scrollTop = viewport.scrollHeight
    assert(viewport.scrollTop > 0, 'right tab does not scroll')
    assert(surface.getBoundingClientRect().top === initialVideo.top, 'video moves when tab scrolls')
    assert(initialVideo.height > 100 && initialVideo.bottom <= innerHeight, 'video is clipped or too short')
    const controls = document.querySelector('.progress-field').getBoundingClientRect()
    assert(controls.bottom <= innerHeight, 'video controls clipped')
    return { scrollHeight: viewport.scrollHeight, clientHeight: viewport.clientHeight }
  }
  const subtitle = assertScroll()
  button('视频笔记').click()
  await waitFor(() => document.querySelector('.tab-loading'))
  const overlay = document.querySelector('.tab-loading').getBoundingClientRect()
  const body = document.querySelector('.tab-body').getBoundingClientRect()
  const tabs = document.querySelector('.analysis-tabs').getBoundingClientRect()
  assert(overlay.top === body.top && overlay.bottom === body.bottom && overlay.left === body.left && overlay.right === body.right, 'loading overlay escapes tab body')
  assert(overlay.top >= tabs.bottom - 0.5 && overlay.left >= initialVideo.right, `loading covers tabs or video: ${overlay.top}/${tabs.bottom}; ${overlay.left}/${initialVideo.right}`)
  window.finishFixtureAnalysis()
  await waitFor(() => document.querySelector('.note-result'))
  const note = assertScroll()
  button('视频看点').click()
  await waitFor(() => document.querySelectorAll('.highlight-item').length === 10)
  const items = [...document.querySelectorAll('.highlight-item')].map((item) => item.getBoundingClientRect())
  assert(items.every((item, index) => index === 0 || item.top > items[index - 1].bottom), 'timeline is not vertical')
  assert(!document.querySelector('.conversation-form'), 'highlights contains composer')
  button('设置').click()
  await waitFor(() => button('字幕偏好'))
  button('字幕偏好').click()
  await waitFor(() => document.querySelector('select:not(:disabled)'))
  const select = document.querySelector('select')
  assert(select.labels[0].textContent.includes('字幕偏好'), 'subtitle select has no accessible label')
  assert(select.options.length === 3, 'subtitle preference choices missing')
  select.value = 'en'
  select.dispatchEvent(new Event('change', { bubbles: true }))
  button('保存字幕偏好').click()
  await waitFor(() => document.querySelector('[role="status"]')?.textContent.includes('已保存'))
  assert(document.documentElement.scrollWidth <= innerWidth, 'settings horizontally overflow')
  assert(surface.getBoundingClientRect().top === initialVideo.top, 'subtitle settings move video')
  assert(surface.querySelector('video'), 'subtitle settings unmounted video')
  return { subtitlePreferenceSaved: true, clientWidth: innerWidth, clientHeight: innerHeight, bodyScrollHeight: document.body.scrollHeight, subtitle, note, video: initialVideo, overlayWithinBody: true }
}


async function rendererRestoreChecks() {
  const waitFor = async (query) => {
    for (let index = 0; index < 100; index++) {
      if (query()) return
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error('subtitle preference restart check timeout')
  }
  const button = (name) => [...document.querySelectorAll('button')].find((element) => element.textContent === name || element.getAttribute('aria-label') === name)
  await waitFor(() => button('登录'))
  for (const [name, value] of [['username', 'user'], ['password', '123456']]) {
    const input = document.querySelector('input[name="' + name + '"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  button('登录').click()
  await waitFor(() => button('设置'))
  button('设置').click()
  await waitFor(() => button('字幕偏好'))
  button('字幕偏好').click()
  await waitFor(() => document.querySelector('select:not(:disabled)'))
  if (document.querySelector('select').value !== 'en') throw new Error('subtitle preference did not survive Electron process restart')
}
