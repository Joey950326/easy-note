const fs = require('node:fs')
const path = require('node:path')

function readEnvironmentFile(filename) {
  if (!filename || !fs.existsSync(filename)) return false
  for (const line of fs.readFileSync(filename, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
  return true
}

/** 从打包应用外部读取 AI 配置；密钥只留在 Electron 主进程。 */
function loadExternalEnvironment({ app, cwd = process.cwd(), dirname = __dirname, execPath = process.execPath } = {}) {
  const configuredPath = process.env.EASY_NOTE_CONFIG_PATH
  const candidates = [
    configuredPath,
    app && path.join(app.getPath('userData'), 'config.env'),
    app && path.join(app.getPath('userData'), '.env'),
    path.join(path.dirname(execPath), '.env'),
    path.join(cwd, '.env'),
    path.join(dirname, '../.env'),
  ].filter(Boolean)
  const loaded = candidates.find(readEnvironmentFile)
  return loaded || null
}

module.exports = { loadExternalEnvironment, readEnvironmentFile }
