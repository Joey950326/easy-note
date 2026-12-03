import path from 'node:path'
import icons from './icons.json'

export const ICON_PATHS = Object.freeze({ ...icons })

export type IconPathKey = keyof typeof ICON_PATHS

export function resolveIconPath(repoRoot: string, key: IconPathKey): string {
  return path.join(repoRoot, ICON_PATHS[key])
}

/** Electron 主窗口与应用菜单使用的 PNG 图标（相对仓库根目录见 `icons.json`）。 */
export function resolveApplicationIconPath(repoRoot: string): string {
  return resolveIconPath(repoRoot, 'png')
}

export function resolveTrayIconPath(repoRoot: string, darkTaskbar = true, platform = process.platform): string {
  if (platform !== 'win32') return resolveIconPath(repoRoot, 'tray16')
  return resolveIconPath(repoRoot, darkTaskbar ? 'trayIco' : 'trayDarkIco')
}