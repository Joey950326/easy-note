import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { IPC_INVOKE_CHANNELS } from '@en-app/ipc/channels'

const require = createRequire(import.meta.url)

export function registryInvokeChannels(): string[] {
  return IPC_INVOKE_CHANNELS.map((entry) => entry.channel).sort()
}

export function readPreloadInvokeChannels(
  root: string,
  invokeChannels: Record<string, string>,
): string[] {
  const preloadDir = path.join(root, 'packages/en-windows/preload')
  const source = fs
    .readdirSync(preloadDir)
    .filter((name) => name.endsWith('.cjs'))
    .sort()
    .map((name) => fs.readFileSync(path.join(preloadDir, name), 'utf8'))
    .join('\n')

  const channelConstantPattern = /channels\.([A-Z0-9_]+)/g
  const keys = new Set<string>()
  let match: RegExpExecArray | null
  while ((match = channelConstantPattern.exec(source)) !== null) {
    keys.add(match[1])
  }

  const channels = [...keys]
    .map((key) => invokeChannels[key])
    .filter((channel): channel is string => typeof channel === 'string')

  return [...new Set(channels)].sort()
}

export function readMainInvokeChannels(
  root: string,
  invokeChannels: Record<string, string>,
): string[] {
  const handlerFiles = [
    path.join(root, 'packages/en-core/ipc/register-core-handlers.cjs'),
    path.join(root, 'packages/en-windows/ipc/register-window-handlers.cjs'),
  ]

  const keys = new Set<string>()
  const registrationPattern = /ipcMain\.handle\(\s*INVOKE_CHANNELS\.([A-Z0-9_]+)/g

  for (const file of handlerFiles) {
    const source = fs.readFileSync(file, 'utf8')
    let match: RegExpExecArray | null
    while ((match = registrationPattern.exec(source)) !== null) {
      keys.add(match[1])
    }
  }

  const channels = [...keys]
    .map((key) => invokeChannels[key])
    .filter((channel): channel is string => typeof channel === 'string')

  return [...new Set(channels)].sort()
}

export function missingRegistryChannels(registry: string[], actual: string[]): string[] {
  const actualSet = new Set(actual)
  return registry.filter((channel) => !actualSet.has(channel))
}

export function assertRegistryInvokeChannelsMatch(actual: string[], surface: string): void {
  const registry = registryInvokeChannels()
  const missing = missingRegistryChannels(registry, actual)
  const extra = actual.filter((channel) => !registry.includes(channel))
  if (missing.length === 0 && extra.length === 0) return

  const parts: string[] = []
  if (missing.length) parts.push(`缺失: ${missing.join(', ')}`)
  if (extra.length) parts.push(`多余: ${extra.join(', ')}`)
  throw new Error(`IPC 注册表与 ${surface} 不一致（${parts.join('；')}）`)
}

export function loadBundledInvokeChannels(root: string): Record<string, string> {
  const { INVOKE_CHANNELS } = require(path.join(root, 'packages/en-core/generated/invoke-channels.cjs')) as {
    INVOKE_CHANNELS: Record<string, string>
  }
  return INVOKE_CHANNELS
}

export function loadBundledEventChannels(root: string): Record<string, string> {
  const { EVENT_CHANNELS } = require(path.join(root, 'packages/en-core/generated/invoke-channels.cjs')) as {
    EVENT_CHANNELS: Record<string, string>
  }
  return EVENT_CHANNELS
}

const rawEasyNoteChannelPattern = /['"]easy-note:[^'"]+['"]/g

/** 主进程 / preload 中不得手写 easy-note 通道字面量（须用 INVOKE_CHANNELS / EVENT_CHANNELS）。 */
export function findRawEasyNoteChannelLiterals(root: string): Array<{ file: string; match: string }> {
  const preloadDir = path.join(root, 'packages/en-windows/preload')
  const files = [
    ...fs.readdirSync(preloadDir).filter((n) => n.endsWith('.cjs')).map((n) => path.join(preloadDir, n)),
    path.join(root, 'packages/en-core/ipc/register-core-handlers.cjs'),
    path.join(root, 'packages/en-windows/ipc/register-window-handlers.cjs'),
    path.join(root, 'packages/en-windows/app.cjs'),
  ]

  const hits: Array<{ file: string; match: string }> = []
  for (const filePath of files) {
    const source = fs.readFileSync(filePath, 'utf8')
    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const matches = withoutComments.match(rawEasyNoteChannelPattern) ?? []
    for (const match of [...new Set(matches)]) {
      hits.push({ file: path.relative(root, filePath), match })
    }
  }
  return hits
}