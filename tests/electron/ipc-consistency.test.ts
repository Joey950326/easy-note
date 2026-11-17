import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { IPC_EVENT_CHANNELS } from '@en-app/ipc/events'
import { IPC_DOMAINS } from '@en-app/ipc/domains'
import {
  assertRegistryInvokeChannelsMatch,
  findRawEasyNoteChannelLiterals,
  loadBundledEventChannels,
  loadBundledInvokeChannels,
  missingRegistryChannels,
  readMainInvokeChannels,
  readPreloadInvokeChannels,
  registryInvokeChannels,
} from '../helpers/ipc-consistency'

const root = path.resolve(import.meta.dirname, '../..')

describe('IPC 契约一致性（electron 接缝）', () => {
  const invokeChannels = loadBundledInvokeChannels(root)

  it('注册表 invoke 通道与 preload 暴露能力一致', () => {
    const preloadChannels = readPreloadInvokeChannels(root, invokeChannels)
    assertRegistryInvokeChannelsMatch(preloadChannels, 'preload')
    expect(preloadChannels).toEqual(registryInvokeChannels())
  })

  it('注册表 invoke 通道与主进程 handler 注册一致（en-core + en-windows）', () => {
    const mainChannels = readMainInvokeChannels(root, invokeChannels)
    assertRegistryInvokeChannelsMatch(mainChannels, 'ipcMain 注册')
    expect(mainChannels).toEqual(registryInvokeChannels())
  })

  it('事件通道在 bundle 中与 en-app 注册表一致', () => {
    const bundled = loadBundledEventChannels(root)
    const registry = IPC_EVENT_CHANNELS.map((entry) => entry.channel).sort()
  const bundledValues = [...new Set(Object.values(bundled))].sort()
    expect(bundledValues).toEqual(registry)
    for (const entry of IPC_EVENT_CHANNELS) {
      expect(IPC_DOMAINS).toContain(entry.domain)
    }
  })

  it('preload 与主进程不出现 easy-note 通道字面量', () => {
    expect(findRawEasyNoteChannelLiterals(root)).toEqual([])
  })

  it('漏登记任一注册表通道时一致性检查失败', () => {
    const registry = registryInvokeChannels()
    const incomplete = registry.filter((_, index) => index !== 0)

    expect(missingRegistryChannels(registry, incomplete)).toEqual([registry[0]])
    expect(() => assertRegistryInvokeChannelsMatch(incomplete, 'fixture')).toThrow(/缺失:/)
  })
})