const path = require('node:path')
const icons = require('./icons.json')

const ICON_PATHS = Object.freeze({ ...icons })

function resolveIconPath(repoRoot, key) {
  const relative = ICON_PATHS[key]
  if (!relative) throw new Error(`Unknown icon key: ${key}`)
  return path.join(repoRoot, relative)
}

function resolveApplicationIconPath(repoRoot) {
  return resolveIconPath(repoRoot, 'png')
}

function resolveTrayIconPath(repoRoot, darkTaskbar = true, platform = process.platform) {
  if (platform !== 'win32') return resolveIconPath(repoRoot, 'tray16')
  return resolveIconPath(repoRoot, darkTaskbar ? 'trayIco' : 'trayDarkIco')
}

module.exports = {
  ICON_PATHS,
  resolveIconPath,
  resolveApplicationIconPath,
  resolveTrayIconPath,
}