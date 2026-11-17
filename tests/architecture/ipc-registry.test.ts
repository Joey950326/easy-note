import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { IPC_DOMAINS } from '@en-app/ipc/domains'
import { IPC_INVOKE_CHANNELS } from '@en-app/ipc/channels'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '../..')
const preloadDir = path.join(root, 'packages/en-windows/preload')
const { INVOKE_CHANNELS } = require('../../packages/en-core/generated/invoke-channels.cjs') as {
  INVOKE_CHANNELS: Record<string, string>
}

function readPreloadSources(): string {
  const files = fs
    .readdirSync(preloadDir)
    .filter((name) => name.endsWith('.cjs'))
    .sort()
    .map((name) => fs.readFileSync(path.join(preloadDir, name), 'utf8'))
  return files.join('\n')
}

function readPreloadInvokeChannels(): string[] {
  const source = readPreloadSources()
  const channelConstantPattern = /channels\.([A-Z0-9_]+)/g
  const keys = new Set<string>()
  let match: RegExpExecArray | null
  while ((match = channelConstantPattern.exec(source)) !== null) {
    keys.add(match[1])
  }
  const channels = [...keys]
    .map((key) => INVOKE_CHANNELS[key])
    .filter((channel): channel is string => typeof channel === 'string')
  return [...new Set(channels)].sort()
}

describe('en-app IPC registry', () => {
  it('uses unique channel names', () => {
    const channels = IPC_INVOKE_CHANNELS.map((entry) => entry.channel)
    expect(new Set(channels).size).toBe(channels.length)
  })

  it('assigns every channel to a known domain', () => {
    for (const entry of IPC_INVOKE_CHANNELS) {
      expect(IPC_DOMAINS).toContain(entry.domain)
    }
  })

  it('matches every invoke channel exposed in preload', () => {
    const registry = IPC_INVOKE_CHANNELS.map((entry) => entry.channel).sort()
    expect(registry).toEqual(readPreloadInvokeChannels())
  })
})