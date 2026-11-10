const { app, BrowserWindow, dialog, ipcMain, safeStorage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

function loadEnvFile() {
  const candidates = [path.join(process.cwd(), '.env'), path.join(__dirname, '../.env')]
  for (const filename of candidates) {
    if (!fs.existsSync(filename)) continue
    for (const line of fs.readFileSync(filename, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
    }
    break
  }
}

loadEnvFile()

const platformSessionFile = () => path.join(app.getPath('userData'), 'platform-sessions.json')
const supportedPlatforms = new Set(['Bilibili', 'YouTube'])

function readPlatformSessions() {
  try {
    const value = JSON.parse(fs.readFileSync(platformSessionFile(), 'utf8'))
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function writePlatformSessions(value) {
  fs.mkdirSync(path.dirname(platformSessionFile()), { recursive: true })
  fs.writeFileSync(platformSessionFile(), JSON.stringify(value), { mode: 0o600 })
}

function decryptPlatformSession(platform) {
  const encrypted = readPlatformSessions()[platform]
  if (typeof encrypted !== 'string' || !safeStorage.isEncryptionAvailable()) return null
  try {
    return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, 'base64')))
  } catch {
    return null
  }
}

ipcMain.handle('easy-note:platform-session:get', async (_event, platform) => {
  if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
  return decryptPlatformSession(platform)
})

ipcMain.handle('easy-note:platform-session:save', async (_event, session) => {
  if (!session || !supportedPlatforms.has(session.platform) || typeof session.session !== 'string' || !session.session) throw new Error('平台会话无效')
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，无法保存平台会话')
  const sessions = readPlatformSessions()
  sessions[session.platform] = safeStorage.encryptString(JSON.stringify(session)).toString('base64')
  writePlatformSessions(sessions)
})

ipcMain.handle('easy-note:platform-session:remove', async (_event, platform) => {
  if (!supportedPlatforms.has(platform)) throw new Error('不支持的平台')
  const sessions = readPlatformSessions()
  delete sessions[platform]
  writePlatformSessions(sessions)
})

ipcMain.handle('easy-note:markdown-export', async (event, { filename, content }) => {
  if (typeof filename !== 'string' || !filename.trim() || typeof content !== 'string') throw new Error('Markdown 导出内容无效')
  const owner = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(owner, {
    title: '导出 Markdown 笔记',
    defaultPath: filename,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  })
  if (result.canceled || !result.filePath) return
  await fs.promises.writeFile(result.filePath, content, 'utf8')
})

ipcMain.handle('easy-note:deepseek-analyze', async (_event, input) => {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  if (!apiKey) throw new Error('DeepSeek API Key 未配置，请在 .env 或外部配置中设置 DEEPSEEK_API_KEY')
  if (!input || typeof input.transcript !== 'string' || !input.video) throw new Error('视频分析输入无效')
  const endpoint = process.env.DEEPSEEK_API_ENDPOINT || 'https://api.deepseek.com/chat/completions'
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash'
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: '你是视频笔记助手。请默认使用中文，保留必要原文和专有名词。只返回 JSON。' },
        { role: 'user', content: JSON.stringify({ task: '根据带时间字幕生成约 5–8 条视频看点（最多 10 条）和结构化视频笔记', video: { title: input.video.title, platform: input.video.platform }, transcript: input.transcript, output: { highlights: [{ startTime: 'number', title: 'string', description: 'string' }], note: { overview: 'string', keyPoints: [{ text: 'string', timestamp: 'number，可选' }], actionItems: ['string'], summary: 'string' } } }) },
      ],
    }),
  })
  if (!response.ok) throw new Error(`DeepSeek 服务请求失败（HTTP ${response.status}）`)
  const payload = await response.json()
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content !== 'string') throw new Error('DeepSeek 返回内容格式无效')
  try { return JSON.parse(content.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim()) } catch { throw new Error('DeepSeek 返回内容不是有效 JSON') }
})

function createWindow() {
  const window = new BrowserWindow({
    minWidth: 1280,
    minHeight: 800,
    width: 1440,
    height: 900,
    backgroundColor: '#f4f7fa',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  const developmentUrl = process.env.ELECTRON_RENDERER_URL
  if (developmentUrl) {
    window.loadURL(developmentUrl)
  } else {
    window.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
