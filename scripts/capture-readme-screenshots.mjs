/**
 * Capture Easy Note README screenshots from the real Electron window.
 *
 * Uses the signed-in local profile so Bilibili / YouTube sessions, the YouTube
 * proxy, and already generated notes are available. The current workspace row
 * is pointed at a YouTube video for the second pass, then restored.
 * Loading a new video is avoided: that path rewrites notes for the opened title.
 *
 * Prerequisites: `npm run dev` is not required. This script starts Vite if port
 * 5173 is closed, then launches Electron against http://127.0.0.1:5173.
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'docs', 'screenshots')
const dbPath = path.join(process.env.APPDATA ?? '', 'easy-note', 'easy-note.sqlite')
const electronPath = require('electron')
const debugPort = 9223
const youtubeUrl = 'https://www.youtube.com/watch?v=3kaql-QJgrA'

fs.mkdirSync(outDir, { recursive: true })

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port }, () => {
      socket.end()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
  })
}

function openDb(readOnly = false) {
  return new DatabaseSync(dbPath, { readOnly })
}

function workspaceVideoId() {
  const db = openDb(true)
  try {
    return db.prepare('SELECT videoId FROM Workspace LIMIT 1').get()?.videoId ?? ''
  } finally {
    db.close()
  }
}

function videoIdForUrl(url) {
  const db = openDb(true)
  try {
    return db.prepare('SELECT id FROM Video WHERE url = ?').get(url)?.id ?? ''
  } finally {
    db.close()
  }
}

function setWorkspaceVideoId(videoId) {
  const db = openDb(false)
  try {
    db.prepare('UPDATE Workspace SET videoId = ?').run(videoId)
  } finally {
    db.close()
  }
}

async function ensureVite() {
  if (await portOpen(5173)) return null
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], {
    cwd: root,
    stdio: 'ignore',
    windowsHide: true,
  })
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await portOpen(5173)) return child
    await sleep(500)
  }
  child.kill()
  throw new Error('Vite did not start on 127.0.0.1:5173')
}

function launchElectron() {
  const env = { ...process.env, ELECTRON_RENDERER_URL: 'http://127.0.0.1:5173' }
  delete env.ELECTRON_RUN_AS_NODE
  return spawn(electronPath, ['.', `--remote-debugging-port=${debugPort}`], {
    cwd: root,
    env,
    stdio: 'ignore',
    windowsHide: false,
  })
}

async function connectRenderer() {
  let webSocketDebuggerUrl = ''
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`)
      const body = await response.json()
      webSocketDebuggerUrl = body.webSocketDebuggerUrl ?? ''
      if (webSocketDebuggerUrl) break
    } catch {
      // Electron is still starting.
    }
    await sleep(500)
  }
  if (!webSocketDebuggerUrl) throw new Error('Electron remote debugging port did not open')
  const browser = await chromium.connectOverCDP(webSocketDebuggerUrl)
  for (let attempt = 0; attempt < 40; attempt += 1) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        if (page.url().includes('127.0.0.1:5173')) return { browser, page }
      }
    }
    await sleep(500)
  }
  throw new Error('Renderer page was not found')
}

function runProcess(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(stderr || `${command} exited ${code}`))
    })
  })
}

function captureWindow(file) {
  const scriptPath = path.join(os.tmpdir(), 'easy-note-capture-window.ps1')
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true })
  fs.writeFileSync(scriptPath, `
param([Parameter(Mandatory = $true)][string]$OutFile)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinCap {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
[WinCap]::SetProcessDPIAware() | Out-Null
$proc = Get-Process | Where-Object { $_.MainWindowTitle -eq 'Easy Note' } | Select-Object -First 1
if (-not $proc) { throw 'Easy Note window was not found' }
$hwnd = $proc.MainWindowHandle
[WinCap]::ShowWindow($hwnd, 9) | Out-Null
[WinCap]::SetWindowPos($hwnd, [IntPtr](-1), 40, 40, 0, 0, 0x0001 -bor 0x0040) | Out-Null
[WinCap]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 700
$rect = New-Object WinCap+RECT
[WinCap]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
$width = $rect.Right - $rect.Left
$height = $rect.Bottom - $rect.Top
if ($width -lt 200 -or $height -lt 200) { throw "window rect too small: $width x $height" }
$bitmap = New-Object System.Drawing.Bitmap $width, $height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, (New-Object System.Drawing.Size $width, $height))
$bitmap.Save($OutFile, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
[WinCap]::SetWindowPos($hwnd, [IntPtr](-2), 0, 0, 0, 0, 0x0001 -bor 0x0002) | Out-Null
`)
  return runProcess('powershell.exe', ['-NoProfile', '-File', scriptPath, '-OutFile', file])
}

async function signInIfNeeded(page) {
  const username = page.getByLabel(/用户名|Username/i)
  if (!(await username.isVisible().catch(() => false))) return
  await username.fill('user')
  await page.getByLabel(/密码|Password/i).fill('123456')
  await page.getByRole('button', { name: /登录|Sign in/i }).click()
}

async function waitForWorkspace(page) {
  await signInIfNeeded(page)
  await page.getByRole('region', { name: /视频工作区|Video workspace/i }).waitFor({ timeout: 30_000 })
}

async function waitForPlayback(page) {
  try {
    await page.getByRole('heading', { level: 3 }).waitFor({ timeout: 60_000 })
  } catch (error) {
    const text = await page.locator('body').innerText().catch(() => '')
    const file = path.join(outDir, '_debug-playback.png')
    await captureWindow(file).catch((captureError) => console.error('debug capture failed', captureError))
    throw new Error(`${error.message}\nurl=${page.url()}\n---\n${text.slice(0, 1200)}`)
  }
  await sleep(2500)
  const pause = page.getByRole('button', { name: /暂停播放|Pause/i })
  if (await pause.isVisible().catch(() => false)) await pause.click()
}

async function openNote(page) {
  await page.getByRole('tab', { name: /视频笔记|Video note/i }).click()
  const entry = page.locator('button.note-entry-summary')
  await entry.waitFor({ timeout: 20_000 })
  if ((await entry.getAttribute('aria-expanded')) !== 'true') await entry.click()
  await sleep(400)
}

async function openHighlights(page) {
  await page.getByRole('tab', { name: /视频看点|Highlights/i }).click()
  await page.getByRole('heading', { name: /视频看点|Highlights/i }).waitFor({ timeout: 15_000 })
  await sleep(400)
}

async function openPlatformHome(page, platform) {
  await page.getByRole('button', { name: /卡片首页|Card home/i }).click()
  await page.getByRole('heading', { name: /选择平台开始|Pick a platform/i }).waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: new RegExp(`打开 ${platform} 首页|Open ${platform} home`, 'i') }).click()
  await page.waitForFunction((host) => {
    const webview = document.querySelector('webview')
    if (!webview || typeof webview.getURL !== 'function') return false
    return webview.getURL().includes(host)
  }, platform === 'Bilibili' ? 'bilibili.com' : 'youtube.com', { timeout: 45_000 })
  await sleep(3500)
}

async function shot(page, name) {
  await page.bringToFront().catch(() => undefined)
  const file = path.join(outDir, name)
  await captureWindow(file)
  console.log('wrote', path.relative(root, file))
}

async function runPass(kind) {
  const electron = launchElectron()
  try {
    const { browser, page } = await connectRenderer()
    try {
      await waitForWorkspace(page)
      await waitForPlayback(page)
      await shot(page, `${kind}-playback.png`)
      await openHighlights(page)
      await shot(page, `${kind}-highlights.png`)
      await openNote(page)
      await shot(page, `${kind}-notes.png`)
      await openPlatformHome(page, kind === 'bilibili' ? 'Bilibili' : 'YouTube')
      await shot(page, `${kind}-home.png`)
    } finally {
      await browser.close().catch(() => undefined)
    }
  } finally {
    if (electron.pid) await runProcess('taskkill', ['/PID', String(electron.pid), '/T', '/F']).catch(() => undefined)
    await sleep(1500)
  }
}

const originalVideoId = workspaceVideoId()
const youtubeVideoId = videoIdForUrl(youtubeUrl)
if (!originalVideoId || !youtubeVideoId) {
  throw new Error('Missing workspace video or the YouTube sample in the local database')
}

const vite = await ensureVite()
try {
  await runPass('bilibili')
  setWorkspaceVideoId(youtubeVideoId)
  await runPass('youtube')
} finally {
  setWorkspaceVideoId(originalVideoId)
  if (vite?.pid) spawn('taskkill', ['/PID', String(vite.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
}
