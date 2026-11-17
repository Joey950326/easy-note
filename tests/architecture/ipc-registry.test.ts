import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { IPC_DOMAINS } from '@en-app/ipc/domains'
import { IPC_INVOKE_CHANNELS } from '@en-app/ipc/channels'

const root = path.resolve(import.meta.dirname, '../..')
const preloadPath = path.join(root, 'electron/preload.cjs')

function readPreloadInvokeChannels(): string[] {
  const source = fs.readFileSync(preloadPath, 'utf8')
  const patterns = [
    /ipcRenderer\.invoke\(\s*['"]([^'"]+)['"]/g,
    /invokeWithSafeError\(\s*['"]([^'"]+)['"]/g,
  ]
  const channels: string[] = []
  for (const pattern of patterns) {
    let match: RegExpExecArray | null
    while ((match = pattern.exec(source)) !== null) {
      channels.push(match[1])
    }
  }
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